package services

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"sync"
	"time"

	"custom-app/backend/internal/cache"
)

const (
	twitterCacheTTL = 5 * time.Minute
	// Twitter web app's public bearer token (embedded in twitter.com JS)
	twitterWebBearer = "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA"

	graphqlFeatures = `{"rweb_tipjar_consumption_enabled":true,"responsive_web_graphql_exclude_directive_enabled":true,"verified_phone_label_enabled":false,"creator_subscriptions_tweet_preview_api_enabled":true,"responsive_web_graphql_timeline_navigation_enabled":true,"responsive_web_graphql_skip_user_profile_image_extensions_enabled":false,"communities_web_enable_tweet_community_results_fetch":true,"c9s_tweet_anatomy_moderator_badge_enabled":true,"articles_preview_enabled":true,"responsive_web_edit_tweet_api_enabled":true,"graphql_is_translatable_rweb_tweet_is_translatable_enabled":true,"view_counts_everywhere_api_enabled":true,"longform_notetweets_consumption_enabled":true,"responsive_web_twitter_article_tweet_consumption_enabled":true,"tweet_awards_web_tipping_enabled":false,"creator_subscriptions_quote_tweet_preview_enabled":false,"freedom_of_speech_not_reach_fetch_enabled":true,"standardized_nudges_misinfo":true,"tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled":true,"rweb_video_timestamps_enabled":true,"longform_notetweets_rich_text_read_enabled":true,"longform_notetweets_inline_media_enabled":true,"responsive_web_enhance_cards_enabled":false}`
)

// Tweet represents a single tweet
type Tweet struct {
	ID             string    `json:"id"`
	Text           string    `json:"text"`
	CreatedAt      time.Time `json:"created_at"`
	AuthorID       string    `json:"author_id"`
	AuthorName     string    `json:"author_name"`
	AuthorUsername string    `json:"author_username"`
	AuthorAvatar   string    `json:"author_avatar"`
}

// TwitterService fetches tweets via X GraphQL guest API (free, no API key)
type TwitterService struct {
	httpClient *http.Client
	cache      *cache.Cache
	guestToken string
	guestMu    sync.Mutex
	guestExp   time.Time
}

func NewTwitterService() *TwitterService {
	return &TwitterService{
		httpClient: &http.Client{Timeout: 15 * time.Second},
		cache:      cache.New(),
	}
}

func (s *TwitterService) getGuestToken() (string, error) {
	s.guestMu.Lock()
	defer s.guestMu.Unlock()

	if s.guestToken != "" && time.Now().Before(s.guestExp) {
		return s.guestToken, nil
	}

	req, _ := http.NewRequest("POST", "https://api.twitter.com/1.1/guest/activate.json", nil)
	req.Header.Set("Authorization", "Bearer "+twitterWebBearer)

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("guest token request failed: %w", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)

	var result struct {
		GuestToken string `json:"guest_token"`
	}
	if err := json.Unmarshal(body, &result); err != nil || result.GuestToken == "" {
		return "", fmt.Errorf("failed to get guest token: %s", string(body))
	}

	s.guestToken = result.GuestToken
	s.guestExp = time.Now().Add(30 * time.Minute)
	return s.guestToken, nil
}

func (s *TwitterService) graphqlRequest(endpoint string, params url.Values) ([]byte, error) {
	gt, err := s.getGuestToken()
	if err != nil {
		return nil, err
	}

	reqURL := endpoint + "?" + params.Encode()
	req, _ := http.NewRequest("GET", reqURL, nil)
	req.Header.Set("Authorization", "Bearer "+twitterWebBearer)
	req.Header.Set("x-guest-token", gt)
	req.Header.Set("User-Agent", "Mozilla/5.0")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)

	if resp.StatusCode != 200 {
		// Invalidate guest token on auth errors
		if resp.StatusCode == 401 || resp.StatusCode == 403 {
			s.guestMu.Lock()
			s.guestToken = ""
			s.guestMu.Unlock()
		}
		return nil, fmt.Errorf("GraphQL error %d: %s", resp.StatusCode, string(body[:min(200, len(body))]))
	}
	return body, nil
}

// GetUserID looks up a user ID by username via GraphQL
func (s *TwitterService) GetUserID(username string) (string, string, string, error) {
	cacheKey := "x:user:" + username
	if v, ok := s.cache.Get(cacheKey); ok {
		info := v.([3]string)
		return info[0], info[1], info[2], nil
	}

	vars := fmt.Sprintf(`{"screen_name":"%s","withSafetyModeUserFields":true}`, username)
	features := `{"hidden_profile_subscriptions_enabled":true,"responsive_web_graphql_exclude_directive_enabled":true,"verified_phone_label_enabled":false,"responsive_web_graphql_skip_user_profile_image_extensions_enabled":false,"responsive_web_graphql_timeline_navigation_enabled":true}`

	params := url.Values{}
	params.Set("variables", vars)
	params.Set("features", features)

	body, err := s.graphqlRequest("https://twitter.com/i/api/graphql/xc8f1g7BYqr6VTzTbvNlGw/UserByScreenName", params)
	if err != nil {
		return "", "", "", err
	}

	var result struct {
		Data struct {
			User struct {
				Result struct {
					RestID string `json:"rest_id"`
					Legacy struct {
						Name            string `json:"name"`
						ProfileImageURL string `json:"profile_image_url_https"`
					} `json:"legacy"`
				} `json:"result"`
			} `json:"user"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &result); err != nil {
		return "", "", "", err
	}

	id := result.Data.User.Result.RestID
	name := result.Data.User.Result.Legacy.Name
	avatar := result.Data.User.Result.Legacy.ProfileImageURL
	if id == "" {
		return "", "", "", fmt.Errorf("user not found: %s", username)
	}

	s.cache.Set(cacheKey, [3]string{id, name, avatar}, 24*time.Hour)
	return id, name, avatar, nil
}

// GetUserTweetsAfter fetches tweets for a user, filtered after a given time
func (s *TwitterService) GetUserTweetsAfter(username string, after time.Time) ([]Tweet, error) {
	tweets, err := s.GetUserTweets(username, 40)
	if err != nil {
		return nil, err
	}
	var filtered []Tweet
	for _, t := range tweets {
		if t.CreatedAt.After(after) {
			filtered = append(filtered, t)
		}
	}
	return filtered, nil
}

// GetUserTweets fetches tweets for a user via GraphQL guest API
func (s *TwitterService) GetUserTweets(username string, count int) ([]Tweet, error) {
	if count <= 0 || count > 40 {
		count = 20
	}

	cacheKey := fmt.Sprintf("x:tweets:%s:%d", username, count)
	if v, ok := s.cache.Get(cacheKey); ok {
		return v.([]Tweet), nil
	}

	userID, name, avatar, err := s.GetUserID(username)
	if err != nil {
		return nil, err
	}

	vars := fmt.Sprintf(`{"userId":"%s","count":%d,"includePromotedContent":false,"withQuickPromoteEligibilityTweetFields":false,"withVoice":false,"withV2Timeline":true}`, userID, count)

	params := url.Values{}
	params.Set("variables", vars)
	params.Set("features", graphqlFeatures)

	body, err := s.graphqlRequest("https://twitter.com/i/api/graphql/Y9WM4Id6UcGFE8Z-hbnixw/UserTweets", params)
	if err != nil {
		return nil, err
	}

	var raw map[string]interface{}
	if err := json.Unmarshal(body, &raw); err != nil {
		return nil, err
	}

	var tweets []Tweet
	// Navigate: data.user.result.timeline_v2.timeline.instructions[].entries[]
	instructions := navigateJSON(raw, "data", "user", "result", "timeline_v2", "timeline", "instructions")
	if instArr, ok := instructions.([]interface{}); ok {
		for _, inst := range instArr {
			instMap, _ := inst.(map[string]interface{})
			entries, _ := instMap["entries"].([]interface{})
			for _, entry := range entries {
				entryMap, _ := entry.(map[string]interface{})
				tweetResult := navigateJSON(entryMap, "content", "itemContent", "tweet_results", "result")
				if tweetMap, ok := tweetResult.(map[string]interface{}); ok {
					legacy, _ := tweetMap["legacy"].(map[string]interface{})
					if legacy == nil {
						continue
					}
					fullText, _ := legacy["full_text"].(string)
					createdStr, _ := legacy["created_at"].(string)
					tweetID, _ := legacy["id_str"].(string)
					if fullText == "" {
						continue
					}

					created, _ := time.Parse(time.RubyDate, createdStr)
					if created.Year() < 2025 {
						continue
					}
					tweets = append(tweets, Tweet{
						ID:             tweetID,
						Text:           fullText,
						CreatedAt:      created,
						AuthorID:       userID,
						AuthorName:     name,
						AuthorUsername: username,
						AuthorAvatar:   avatar,
					})
				}
			}
		}
	}

	s.cache.Set(cacheKey, tweets, twitterCacheTTL)
	return tweets, nil
}

// GetFollowing reads following list from X API (uses paid API, only called manually)
func (s *TwitterService) GetFollowing(username string) ([]map[string]string, error) {
	bearerToken := os.Getenv("X_BEARER_TOKEN")
	if bearerToken == "" {
		return nil, fmt.Errorf("X_BEARER_TOKEN not set")
	}

	// Use paid API for following list
	reqURL := fmt.Sprintf("https://api.x.com/2/users/by/username/%s", username)
	req, _ := http.NewRequest("GET", reqURL, nil)
	req.Header.Set("Authorization", "Bearer "+bearerToken)
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)

	var userResult struct {
		Data struct{ ID string `json:"id"` } `json:"data"`
	}
	json.Unmarshal(body, &userResult)
	if userResult.Data.ID == "" {
		return nil, fmt.Errorf("user lookup failed: %s", string(body))
	}

	var allUsers []map[string]string
	nextToken := ""
	for {
		fURL := fmt.Sprintf("https://api.x.com/2/users/%s/following?max_results=100&user.fields=name,username,profile_image_url", userResult.Data.ID)
		if nextToken != "" {
			fURL += "&pagination_token=" + nextToken
		}
		req, _ := http.NewRequest("GET", fURL, nil)
		req.Header.Set("Authorization", "Bearer "+bearerToken)
		resp, err := s.httpClient.Do(req)
		if err != nil {
			break
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()

		var result struct {
			Data []struct {
				ID, Name, Username, ProfileImageURL string `json:"id"`
			} `json:"data"`
			Meta struct{ NextToken string `json:"next_token"` } `json:"meta"`
		}
		// Custom unmarshal since fields have same json tag issue
		var raw struct {
			Data []map[string]string `json:"data"`
			Meta struct{ NextToken string `json:"next_token"` } `json:"meta"`
		}
		json.Unmarshal(body, &raw)
		for _, u := range raw.Data {
			allUsers = append(allUsers, map[string]string{
				"id":       u["id"],
				"name":     u["name"],
				"username": u["username"],
				"avatar":   u["profile_image_url"],
			})
		}
		if raw.Meta.NextToken == "" {
			break
		}
		nextToken = raw.Meta.NextToken
		_ = result
	}
	return allUsers, nil
}

func navigateJSON(data interface{}, keys ...string) interface{} {
	current := data
	for _, key := range keys {
		m, ok := current.(map[string]interface{})
		if !ok {
			return nil
		}
		current = m[key]
	}
	return current
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
