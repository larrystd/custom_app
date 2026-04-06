package router

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"custom-app/backend/internal/handlers"
	"custom-app/backend/internal/services"
)

const authCookieName = "dashboard_auth"
const authSecret = "dashboard-hmac-secret-2026"

func generateToken(password string) string {
	mac := hmac.New(sha256.New, []byte(authSecret))
	mac.Write([]byte(password))
	return hex.EncodeToString(mac.Sum(nil))
}

// SetupRouter creates and configures the Gin engine with all routes
func SetupRouter() *gin.Engine {
	r := gin.Default()

	// ── CORS middleware ────────────────────────────────────────────────────────
	r.Use(func(c *gin.Context) {
		origin := c.Request.Header.Get("Origin")
		allowedOrigins := map[string]bool{
			"http://localhost:3000":  true,
			"http://localhost:5173":  true, // Vite default dev port
			"https://47.98.54.75":   true,
		}

		if allowedOrigins[origin] {
			c.Writer.Header().Set("Access-Control-Allow-Origin", origin)
		}
		c.Writer.Header().Set("Access-Control-Allow-Credentials", "true")
		c.Writer.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		c.Writer.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With")

		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	})

	// ── Health check (no auth) ────────────────────────────────────────────────
	r.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"status": "ok",
			"time":   time.Now().UTC().Format(time.RFC3339),
		})
	})

	// ── Auth ──────────────────────────────────────────────────────────────────
	authPassword := os.Getenv("AUTH_PASSWORD")
	if authPassword == "" {
		authPassword = "kongrui"
	}
	expectedToken := generateToken(authPassword)

	// Login endpoint (no auth required)
	r.POST("/api/login", func(c *gin.Context) {
		var req struct {
			Password string `json:"password"`
		}
		if err := c.ShouldBindJSON(&req); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "password required"})
			return
		}
		if generateToken(req.Password) != expectedToken {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "wrong password"})
			return
		}
		// Set cookie valid for 30 days
		c.SetCookie(authCookieName, expectedToken, 30*24*3600, "/", "", false, true)
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	// Check auth status
	r.GET("/api/auth/check", func(c *gin.Context) {
		token, err := c.Cookie(authCookieName)
		if err != nil || token != expectedToken {
			c.JSON(http.StatusUnauthorized, gin.H{"authenticated": false})
			return
		}
		c.JSON(http.StatusOK, gin.H{"authenticated": true})
	})

	// Auth middleware — protect everything except health, login, and static files
	r.Use(func(c *gin.Context) {
		path := c.Request.URL.Path
		// Skip auth for login, health, static assets
		if path == "/api/login" || path == "/api/auth/check" || path == "/health" {
			c.Next()
			return
		}
		// Skip auth for static files (JS, CSS, icons, etc.)
		if strings.HasPrefix(path, "/assets/") || path == "/favicon.ico" ||
			path == "/manifest.json" || path == "/sw.js" ||
			path == "/icon-192.png" || path == "/icon-512.png" {
			c.Next()
			return
		}

		token, err := c.Cookie(authCookieName)
		if err != nil || token != expectedToken {
			// For API requests return 401, for pages return login page
			if strings.HasPrefix(path, "/api/") {
				c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
			} else {
				// Serve the SPA (it will show login UI)
				c.Next()
			}
			return
		}
		c.Next()
	})

	// ── Initialise services ───────────────────────────────────────────────────
	weatherSvc := services.NewWeatherService()
	stocksSvc := services.NewStocksService()
	newsSvc := services.NewNewsService()
	aiSvc := services.NewAIService()
	twitterSvc := services.NewTwitterService()
	trendingSvc := services.NewTrendingService()
	currencySvc := services.NewCurrencyService()
	cryptoSvc := services.NewCryptoService()

	// ── Initialise handlers ───────────────────────────────────────────────────
	weatherH := handlers.NewWeatherHandler(weatherSvc)
	stocksH := handlers.NewStocksHandler(stocksSvc)
	newsH := handlers.NewNewsHandler(newsSvc)
	aiH := handlers.NewAIHandler(aiSvc)
	currencyH := handlers.NewCurrencyHandler(currencySvc)
	cryptoH := handlers.NewCryptoHandler(cryptoSvc)
	commoditiesH := handlers.NewCommoditiesHandler(stocksSvc)
	briefH := handlers.NewBriefHandler(weatherSvc, stocksSvc, newsSvc, aiSvc)

	// ── API routes ────────────────────────────────────────────────────────────
	api := r.Group("/api")
	{
		// Weather
		// GET /api/weather?city=London
		api.GET("/weather", weatherH.GetWeather)

		// Stocks
		// GET /api/stocks/quote?symbol=AAPL
		api.GET("/stocks/quote", stocksH.GetQuote)
		// GET /api/stocks/quotes?symbols=AAPL,GOOGL,MSFT
		api.GET("/stocks/quotes", stocksH.GetMultipleQuotes)

		// News
		// GET /api/news/headlines?category=technology&country=us&page_size=10
		api.GET("/news/headlines", newsH.GetTopHeadlines)
		// GET /api/news/search?q=bitcoin&page_size=10
		api.GET("/news/search", newsH.SearchNews)

		// AI Chat
		// POST /api/ai/chat  Body: {"messages":[{"role":"user","content":"Hi"}]}
		api.POST("/ai/chat", aiH.Chat)

		// News AI Analysis
		// POST /api/news/analyze  Body: {"url":"...", "title":"...", "model":"..."}
		api.POST("/news/analyze", aiH.AnalyzeNews)

		// Currency exchange rates
		// GET /api/currency/rates?base=USD
		api.GET("/currency/rates", currencyH.GetRates)

		// Crypto markets
		// GET /api/crypto/markets?currency=usd
		api.GET("/crypto/markets", cryptoH.GetMarkets)

		// Commodities
		// GET /api/commodities
		api.GET("/commodities", commoditiesH.GetCommodities)

		// AI Daily Brief (SSE streaming)
		// POST /api/ai/brief  Body: {"city":"Beijing"}
		api.POST("/ai/brief", briefH.GenerateBrief)

		// Trending / Hot Search
		trendingH := handlers.NewTrendingHandler(trendingSvc)
		api.GET("/trending", trendingH.GetTrending)

		// X / Twitter
		twitterH := handlers.NewTwitterHandler(twitterSvc, aiSvc)
		twitterH.StartBackgroundFetchTweets()
		api.GET("/twitter/following", twitterH.GetFollowing)
		api.GET("/twitter/timeline", twitterH.GetTimeline)
		api.POST("/twitter/sync", twitterH.SyncFollowing)
		api.GET("/twitter/user-tweets", twitterH.GetUserTweets)
		api.POST("/twitter/summarize", twitterH.SummarizeTweets)

		// Todos — simple JSON file persistence
		api.GET("/todos", func(c *gin.Context) {
			data, err := os.ReadFile("data/todos.json")
			if err != nil {
				c.JSON(http.StatusOK, []any{})
				return
			}
			c.Data(http.StatusOK, "application/json", data)
		})
		api.PUT("/todos", func(c *gin.Context) {
			body, _ := io.ReadAll(c.Request.Body)
			os.MkdirAll("data", 0755)
			os.WriteFile("data/todos.json", body, 0644)
			c.JSON(http.StatusOK, gin.H{"ok": true})
		})

		// Layout config — component order & collapsed state
		api.GET("/settings/layout", func(c *gin.Context) {
			data, err := os.ReadFile("data/layout.json")
			if err != nil {
				c.JSON(http.StatusOK, gin.H{})
				return
			}
			c.Data(http.StatusOK, "application/json", data)
		})
		api.PUT("/settings/layout", func(c *gin.Context) {
			body, _ := io.ReadAll(c.Request.Body)
			os.MkdirAll("data", 0755)
			os.WriteFile("data/layout.json", body, 0644)
			c.JSON(http.StatusOK, gin.H{"ok": true})
		})

		// Notes / Sync
		notesH := handlers.NewNotesHandler()
		api.GET("/notes", notesH.ListNotes)
		api.GET("/notes/:name", notesH.GetNote)
		api.GET("/notes-raw/:name", notesH.RawNote)
		api.POST("/notes", notesH.SaveNote)
		api.DELETE("/notes/:name", notesH.DeleteNote)
		api.POST("/notes/upload", notesH.UploadNote)
	}

	// ── Serve frontend static files ──────────────────────────────────────────
	// Falls back to index.html for SPA routing
	if _, err := os.Stat("dist"); err == nil {
		r.Static("/assets", "dist/assets")
		r.StaticFile("/favicon.ico", "dist/favicon.ico")
		r.StaticFile("/manifest.json", "dist/manifest.json")
		r.StaticFile("/sw.js", "dist/sw.js")
		r.StaticFile("/icon-192.png", "dist/icon-192.png")
		r.StaticFile("/icon-512.png", "dist/icon-512.png")
		r.NoRoute(func(c *gin.Context) {
			// Let /api 404s stay as JSON errors
			if len(c.Request.URL.Path) >= 4 && c.Request.URL.Path[:4] == "/api" {
				c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
				return
			}
			c.File("dist/index.html")
		})
	}

	return r
}
