package services

import (
	"encoding/xml"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"custom-app/backend/internal/cache"
	"custom-app/backend/internal/models"
)

const newsCacheTTL = 10 * time.Minute

// NewsService fetches news via public RSS feeds (no API key required)
type NewsService struct {
	httpClient *http.Client
	cache      *cache.Cache
}

func NewNewsService() *NewsService {
	return &NewsService{
		httpClient: &http.Client{Timeout: 10 * time.Second},
		cache:      cache.New(),
	}
}

var rssFeeds = map[string]string{
	// English feeds (CNBC / TechCrunch — accessible from China)
	"general":       "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114",
	"business":      "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10001147",
	"technology":    "https://techcrunch.com/feed/",
	"world":         "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100727362",
	"entertainment": "https://variety.com/feed/",
	// Chinese feeds (中国新闻网 RSS)
	"zh-general":  "https://www.ithome.com/rss/",
	"zh-tech":     "https://36kr.com/feed",
	"zh-economy":  "https://www.chinanews.com.cn/rss/finance.xml",
	"zh-politics": "https://www.chinanews.com.cn/rss/china.xml",
}

type rssChannel struct {
	Items []rssItem `xml:"channel>item"`
}

type rssItem struct {
	Title       string `xml:"title"`
	Description string `xml:"description"`
	Link        string `xml:"link"`
	PubDate     string `xml:"pubDate"`
	Source      string `xml:"source"`
	Enclosure   struct {
		URL string `xml:"url,attr"`
	} `xml:"enclosure"`
	MediaContent struct {
		URL string `xml:"url,attr"`
	} `xml:"content"`
}

func (s *NewsService) fetchRSS(feedURL string) ([]rssItem, error) {
	req, _ := http.NewRequest("GET", feedURL, nil)
	req.Header.Set("User-Agent", "Mozilla/5.0")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("RSS fetch failed: %w", err)
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)

	var feed rssChannel
	if err := xml.Unmarshal(body, &feed); err != nil {
		return nil, fmt.Errorf("RSS parse failed: %w", err)
	}
	return feed.Items, nil
}

// GetTopHeadlines fetches top headlines from a category RSS feed
func (s *NewsService) GetTopHeadlines(category, _ string, pageSize int) (*models.NewsData, error) {
	if pageSize <= 0 || pageSize > 50 {
		pageSize = 10
	}

	cacheKey := fmt.Sprintf("headlines:%s:%d", category, pageSize)
	if v, ok := s.cache.Get(cacheKey); ok {
		return v.(*models.NewsData), nil
	}

	feedURL, ok := rssFeeds[strings.ToLower(category)]
	if !ok {
		feedURL = rssFeeds["general"]
	}

	sourceName := "BBC News"
	switch category {
	case "zh-general":
		sourceName = "IT之家"
	case "zh-tech":
		sourceName = "36氪"
	case "zh-economy":
		sourceName = "中新网财经"
	case "zh-politics":
		sourceName = "中新网国内"
	case "technology":
		sourceName = "TechCrunch"
	case "entertainment":
		sourceName = "Variety"
	default:
		if strings.HasPrefix(category, "zh-") {
			sourceName = "中文媒体"
		} else {
			sourceName = "CNBC"
		}
	}

	items, err := s.fetchRSS(feedURL)
	if err != nil {
		return nil, err
	}

	data := s.itemsToNewsData(items, pageSize, sourceName)
	s.cache.Set(cacheKey, data, newsCacheTTL)
	return data, nil
}

// SearchNews searches across RSS feeds by keyword
func (s *NewsService) SearchNews(query string, pageSize int) (*models.NewsData, error) {
	if pageSize <= 0 || pageSize > 50 {
		pageSize = 10
	}

	cacheKey := fmt.Sprintf("search:%s:%d", query, pageSize)
	if v, ok := s.cache.Get(cacheKey); ok {
		return v.(*models.NewsData), nil
	}

	// Try BBC search RSS, fallback to general + filter
	searchURL := fmt.Sprintf("https://feeds.bbci.co.uk/news/rss.xml?q=%s", url.QueryEscape(query))
	items, err := s.fetchRSS(searchURL)
	if err != nil || len(items) == 0 {
		items, err = s.fetchRSS(rssFeeds["general"])
		if err != nil {
			return nil, err
		}
		lower := strings.ToLower(query)
		filtered := make([]rssItem, 0)
		for _, item := range items {
			if strings.Contains(strings.ToLower(item.Title), lower) ||
				strings.Contains(strings.ToLower(item.Description), lower) {
				filtered = append(filtered, item)
			}
		}
		items = filtered
	}

	data := s.itemsToNewsData(items, pageSize, "BBC News")
	s.cache.Set(cacheKey, data, newsCacheTTL)
	return data, nil
}

func (s *NewsService) itemsToNewsData(items []rssItem, limit int, defaultSource string) *models.NewsData {
	articles := make([]models.Article, 0, limit)
	for i, item := range items {
		if i >= limit {
			break
		}
		if item.Title == "" {
			continue
		}

		pubTime := time.Now()
		formats := []string{time.RFC1123Z, time.RFC1123, time.RFC822Z, time.RFC822}
		for _, f := range formats {
			if t, err := time.Parse(f, item.PubDate); err == nil {
				pubTime = t
				break
			}
		}

		source := item.Source
		if source == "" {
			source = defaultSource
		}

		imageURL := item.Enclosure.URL
		if imageURL == "" {
			imageURL = item.MediaContent.URL
		}

		articles = append(articles, models.Article{
			Title:       item.Title,
			Description: item.Description,
			URL:         item.Link,
			ImageURL:    imageURL,
			Source:      source,
			PublishedAt: pubTime,
		})
	}

	return &models.NewsData{
		TotalResults: len(articles),
		Articles:     articles,
	}
}
