package services

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"time"

	"custom-app/backend/internal/cache"

)

const trendingCacheTTL = 5 * time.Minute

// TrendingItem represents a single trending topic
type TrendingItem struct {
	Title string `json:"title"`
	URL   string `json:"url,omitempty"`
	Hot   string `json:"hot,omitempty"`
}

// TrendingService fetches hot search data from various platforms
type TrendingService struct {
	httpClient *http.Client
	cache      *cache.Cache
}

func NewTrendingService() *TrendingService {
	return &TrendingService{
		httpClient: &http.Client{Timeout: 10 * time.Second},
		cache:      cache.New(),
	}
}

// GetToutiao fetches trending from Toutiao
func (s *TrendingService) GetToutiao() ([]TrendingItem, error) {
	if v, ok := s.cache.Get("trending:toutiao"); ok {
		return v.([]TrendingItem), nil
	}

	req, _ := http.NewRequest("GET", "https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc", nil)
	req.Header.Set("User-Agent", "Mozilla/5.0")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("toutiao fetch failed: %w", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)

	var result struct {
		Data []struct {
			Title string `json:"Title"`
			URL   string `json:"Url"`
			Label string `json:"Label"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &result); err != nil {
		return nil, fmt.Errorf("toutiao parse failed: %w", err)
	}

	var items []TrendingItem
	for _, d := range result.Data {
		if d.Title == "" {
			continue
		}
		items = append(items, TrendingItem{
			Title: d.Title,
			URL:   d.URL,
			Hot:   d.Label,
		})
	}

	s.cache.Set("trending:toutiao", items, trendingCacheTTL)
	return items, nil
}

// GetGoogle fetches Google Trends daily trending searches for US
func (s *TrendingService) GetGoogle() ([]TrendingItem, error) {
	if v, ok := s.cache.Get("trending:google"); ok {
		return v.([]TrendingItem), nil
	}

	req, _ := http.NewRequest("GET", "https://trends.google.com/trending/rss?geo=US", nil)
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("google trends fetch failed: %w", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)

	// Parse RSS: <item><title>...</title><ht:approx_traffic>...</ht:approx_traffic></item>
	titleRe := regexp.MustCompile(`<item>[\s\S]*?<title>([^<]+)</title>[\s\S]*?</item>`)
	trafficRe := regexp.MustCompile(`<ht:approx_traffic>([^<]+)</ht:approx_traffic>`)
	itemRe := regexp.MustCompile(`(?s)<item>(.*?)</item>`)
	itemMatches := itemRe.FindAllSubmatch(body, -1)

	var items []TrendingItem
	for _, m := range itemMatches {
		itemContent := string(m[1])
		titleMatch := titleRe.FindStringSubmatch("<item>" + itemContent + "</item>")
		if titleMatch == nil || titleMatch[1] == "" {
			continue
		}
		title := titleMatch[1]
		hot := ""
		if trafficMatch := trafficRe.FindStringSubmatch(itemContent); trafficMatch != nil {
			hot = trafficMatch[1]
		}
		items = append(items, TrendingItem{
			Title: title,
			URL:   fmt.Sprintf("https://www.google.com/search?q=%s", title),
			Hot:   hot,
		})
	}

	if len(items) > 0 {
		s.cache.Set("trending:google", items, trendingCacheTTL)
	}
	return items, nil
}

// GetWeibo fetches trending from Weibo (via mobile API with retry)
func (s *TrendingService) GetWeibo() ([]TrendingItem, error) {
	if v, ok := s.cache.Get("trending:weibo"); ok {
		return v.([]TrendingItem), nil
	}

	// Try the Weibo search page and parse from embedded JSON
	req, _ := http.NewRequest("GET", "https://weibo.com/ajax/side/hotSearch", nil)
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36")
	req.Header.Set("Referer", "https://weibo.com/")
	req.Header.Set("X-Requested-With", "XMLHttpRequest")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("weibo fetch failed: %w", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)

	var result struct {
		Data struct {
			Realtime []struct {
				Word     string `json:"word"`
				RawHot   int    `json:"raw_hot"`
				LabelName string `json:"label_name"`
			} `json:"realtime"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &result); err != nil {
		// If weibo API fails, return empty (not an error)
		return nil, nil
	}

	var items []TrendingItem
	for _, d := range result.Data.Realtime {
		if d.Word == "" {
			continue
		}
		hot := ""
		if d.RawHot > 10000 {
			hot = fmt.Sprintf("%dw", d.RawHot/10000)
		} else if d.RawHot > 0 {
			hot = fmt.Sprintf("%d", d.RawHot)
		}
		items = append(items, TrendingItem{
			Title: d.Word,
			URL:   fmt.Sprintf("https://s.weibo.com/weibo?q=%s", d.Word),
			Hot:   hot,
		})
	}

	if len(items) > 0 {
		s.cache.Set("trending:weibo", items, trendingCacheTTL)
	}
	return items, nil
}

// GetXTrends fetches X/Twitter trending via trends24.in (no API key, via proxy)
func (s *TrendingService) GetXTrends() ([]TrendingItem, error) {
	if v, ok := s.cache.Get("trending:x"); ok {
		return v.([]TrendingItem), nil
	}

	req, _ := http.NewRequest("GET", "https://trends24.in/united-states/", nil)
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")

	// This needs proxy — uses HTTP_PROXY env var automatically
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("trends24 fetch failed: %w", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)

	re := regexp.MustCompile(`trend-name><a[^>]+>([^<]+)</a>`)
	matches := re.FindAllSubmatch(body, -1)

	seen := make(map[string]bool)
	var items []TrendingItem
	for _, m := range matches {
		title := string(m[1])
		if title == "" || seen[title] {
			continue
		}
		seen[title] = true
		items = append(items, TrendingItem{
			Title: title,
			URL:   fmt.Sprintf("https://x.com/search?q=%s", title),
		})
	}

	if len(items) > 0 {
		s.cache.Set("trending:x", items, trendingCacheTTL)
	}
	return items, nil
}
