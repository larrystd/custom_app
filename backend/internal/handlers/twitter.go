package handlers

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"custom-app/backend/internal/services"
)

const (
	followingFile = "data/x_following.json"
	timelineFile  = "data/x_timeline_cache.json"
	xOwnerUsername = "ilarrykong"
)

// CachedTimeline is the structure persisted to disk
type CachedTimeline struct {
	UpdatedAt string                       `json:"updated_at"`
	Users     map[string]CachedUserTweets  `json:"users"`
}

type CachedUserTweets struct {
	Name   string           `json:"name"`
	Avatar string           `json:"avatar"`
	Tweets []services.Tweet `json:"tweets"`
}

// FollowingUser stores user info
type FollowingUser struct {
	Username string `json:"username"`
	Name     string `json:"name"`
	Avatar   string `json:"avatar"`
}

// TwitterHandler handles X/Twitter endpoints
type TwitterHandler struct {
	service *services.TwitterService
	aiSvc   *services.AIService
}

func NewTwitterHandler(service *services.TwitterService, aiSvc *services.AIService) *TwitterHandler {
	return &TwitterHandler{service: service, aiSvc: aiSvc}
}

func (h *TwitterHandler) backgroundSync() {
	// Check if we already have data; if not, sync after 30s delay
	if users := loadFollowingUsers(); len(users) == 0 {
		time.Sleep(30 * time.Second)
		h.doSync()
	}
	ticker := time.NewTicker(1 * time.Hour)
	for range ticker.C {
		h.doSync()
	}
}

// StartBackgroundFetchTweets starts background tweet fetching every 30 minutes
func (h *TwitterHandler) StartBackgroundFetchTweets() {
	go func() {
		h.fetchAllTweets()
		ticker := time.NewTicker(30 * time.Minute)
		for range ticker.C {
			h.fetchAllTweets()
		}
	}()
}

func (h *TwitterHandler) fetchAllTweets() {
	users := loadFollowingUsers()
	if len(users) == 0 {
		log.Println("[Twitter] No following users, skipping tweet fetch")
		return
	}

	log.Printf("[Twitter] Fetching tweets for %d users...", len(users))
	result := CachedTimeline{
		UpdatedAt: time.Now().UTC().Format(time.RFC3339),
		Users:     make(map[string]CachedUserTweets),
	}

	for _, u := range users {
		tweets, err := h.service.GetUserTweets(u.Username, 40)
		if err != nil {
			log.Printf("[Twitter] Failed to fetch tweets for @%s: %v", u.Username, err)
			continue
		}
		if len(tweets) > 0 {
			result.Users[u.Username] = CachedUserTweets{
				Name:   u.Name,
				Avatar: u.Avatar,
				Tweets: tweets,
			}
		}
		// Small delay to avoid rate limiting
		time.Sleep(2 * time.Second)
	}

	os.MkdirAll("data", 0755)
	data, _ := json.MarshalIndent(result, "", "  ")
	os.WriteFile(timelineFile, data, 0644)
	log.Printf("[Twitter] Cached tweets for %d users", len(result.Users))
}

// GetTimeline GET /api/twitter/timeline?period=week — return cached tweets
func (h *TwitterHandler) GetTimeline(c *gin.Context) {
	data, err := os.ReadFile(timelineFile)
	if err != nil {
		c.JSON(http.StatusOK, gin.H{"updated_at": "", "users": []any{}})
		return
	}

	var cached CachedTimeline
	if err := json.Unmarshal(data, &cached); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "cache corrupted"})
		return
	}

	period := c.DefaultQuery("period", "week")
	after := periodToTime(period)

	type userEntry struct {
		Username string           `json:"username"`
		Name     string           `json:"name"`
		Avatar   string           `json:"avatar"`
		Count    int              `json:"count"`
		Tweets   []services.Tweet `json:"tweets"`
	}

	var entries []userEntry
	for username, ut := range cached.Users {
		var filtered []services.Tweet
		for _, t := range ut.Tweets {
			if t.CreatedAt.After(after) {
				filtered = append(filtered, t)
			}
		}
		if len(filtered) > 0 {
			entries = append(entries, userEntry{
				Username: username,
				Name:     ut.Name,
				Avatar:   ut.Avatar,
				Count:    len(filtered),
				Tweets:   filtered,
			})
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"updated_at": cached.UpdatedAt,
		"users":      entries,
	})
}

func (h *TwitterHandler) doSync() {
	log.Println("[Twitter] Syncing following list...")
	users, err := h.service.GetFollowing(xOwnerUsername)
	if err != nil {
		log.Printf("[Twitter] Sync failed: %v", err)
		return
	}

	var followList []FollowingUser
	for _, u := range users {
		followList = append(followList, FollowingUser{
			Username: u["username"],
			Name:     u["name"],
			Avatar:   u["avatar"],
		})
	}

	os.MkdirAll("data", 0755)
	data, _ := json.MarshalIndent(followList, "", "  ")
	os.WriteFile(followingFile, data, 0644)
	log.Printf("[Twitter] Synced %d users", len(followList))
}

func loadFollowingUsers() []FollowingUser {
	data, err := os.ReadFile(followingFile)
	if err != nil {
		return nil
	}

	// Detect format: string array vs object array
	// If first non-whitespace char after [ is ", it's a string array
	trimmed := strings.TrimSpace(string(data))
	// Check if it starts with ["  (string array) — handle whitespace/newlines after [
	inner := strings.TrimSpace(strings.TrimPrefix(trimmed, "["))
	if len(trimmed) > 2 && trimmed[0] == '[' && len(inner) > 0 && inner[0] == '"' {
		var usernames []string
		if err := json.Unmarshal(data, &usernames); err == nil {
			var users []FollowingUser
			for _, u := range usernames {
				if u != "" {
					users = append(users, FollowingUser{Username: u, Name: u})
				}
			}
			return users
		}
	}

	// New format: object array
	var users []FollowingUser
	if err := json.Unmarshal(data, &users); err == nil {
		return users
	}

	return nil
}

// GetFollowing GET /api/twitter/following — return full user list
func (h *TwitterHandler) GetFollowing(c *gin.Context) {
	users := loadFollowingUsers()
	c.JSON(http.StatusOK, gin.H{"users": users, "count": len(users)})
}

// SyncFollowing POST /api/twitter/sync — manual trigger sync
func (h *TwitterHandler) SyncFollowing(c *gin.Context) {
	h.doSync()
	users := loadFollowingUsers()
	c.JSON(http.StatusOK, gin.H{"users": users, "count": len(users)})
}

// GetUserTweets GET /api/twitter/user-tweets?username=xxx&period=day|3day|week|month
func (h *TwitterHandler) GetUserTweets(c *gin.Context) {
	username := strings.TrimSpace(c.Query("username"))
	if username == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "username required"})
		return
	}

	after := periodToTime(c.DefaultQuery("period", "week"))

	tweets, err := h.service.GetUserTweetsAfter(username, after)
	if err != nil {
		if strings.Contains(err.Error(), "429") {
			c.JSON(http.StatusOK, gin.H{"tweets": []any{}, "total": 0, "rate_limited": true})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"tweets": tweets, "total": len(tweets)})
}

func periodToTime(period string) time.Time {
	now := time.Now().UTC()
	switch period {
	case "day":
		return now.Add(-24 * time.Hour)
	case "3day":
		return now.Add(-3 * 24 * time.Hour)
	case "week":
		return now.Add(-7 * 24 * time.Hour)
	case "month":
		return now.Add(-30 * 24 * time.Hour)
	default:
		return now.Add(-7 * 24 * time.Hour)
	}
}

// SummarizeTweets POST /api/twitter/summarize — AI summarize tweets by day
func (h *TwitterHandler) SummarizeTweets(c *gin.Context) {
	var req struct {
		Username string `json:"username" binding:"required"`
		Model    string `json:"model"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "username required"})
		return
	}

	tweets, err := h.service.GetUserTweets(req.Username, 20)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	if len(tweets) == 0 {
		c.JSON(http.StatusOK, gin.H{"error": "no tweets found"})
		return
	}

	var sb strings.Builder
	sb.WriteString(fmt.Sprintf("请对以下 @%s 的推文按天进行总结分析。\n\n", req.Username))
	sb.WriteString("要求：\n")
	sb.WriteString("1. 按日期分组（## YYYY-MM-DD）\n")
	sb.WriteString("2. 每天的推文用bullet list总结要点\n")
	sb.WriteString("3. 最后给出整体观察（这个人近期关注什么话题、态度如何）\n\n")
	sb.WriteString("---\n\n推文列表：\n\n")

	for _, t := range tweets {
		date := t.CreatedAt.Format("2006-01-02 15:04")
		sb.WriteString(fmt.Sprintf("[%s] %s\n\n", date, t.Text))
	}

	messages := []services.Message{
		{Role: "user", Content: sb.String()},
	}

	c.Header("Content-Type", "text/event-stream")
	c.Header("Cache-Control", "no-cache")
	c.Header("Connection", "keep-alive")
	c.Header("X-Accel-Buffering", "no")

	model := req.Model
	c.Stream(func(w io.Writer) bool {
		err := h.aiSvc.StreamChat(messages, model, func(text string) {
			c.SSEvent("delta", text)
			c.Writer.Flush()
		})
		if err != nil {
			c.SSEvent("error", err.Error())
		} else {
			c.SSEvent("done", fmt.Sprintf(`{"model":"%s"}`, model))
		}
		c.Writer.Flush()
		return false
	})
}
