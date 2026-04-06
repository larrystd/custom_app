package handlers

import (
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"

	"custom-app/backend/internal/services"
)

// NewsHandler handles news-related HTTP endpoints
type NewsHandler struct {
	service *services.NewsService
}

// NewNewsHandler creates a new NewsHandler
func NewNewsHandler(service *services.NewsService) *NewsHandler {
	return &NewsHandler{service: service}
}

// GetTopHeadlines godoc
// GET /api/news/headlines?category=technology&country=us&page_size=10
func (h *NewsHandler) GetTopHeadlines(c *gin.Context) {
	category := c.Query("category")
	country := c.Query("country")
	pageSizeStr := c.DefaultQuery("page_size", "10")

	pageSize, err := strconv.Atoi(pageSizeStr)
	if err != nil || pageSize <= 0 {
		pageSize = 10
	}

	data, err := h.service.GetTopHeadlines(category, country, pageSize)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, data)
}

// SearchNews godoc
// GET /api/news/search?q=bitcoin&page_size=10
func (h *NewsHandler) SearchNews(c *gin.Context) {
	query := c.Query("q")
	if query == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "query parameter 'q' is required"})
		return
	}

	pageSizeStr := c.DefaultQuery("page_size", "10")
	pageSize, err := strconv.Atoi(pageSizeStr)
	if err != nil || pageSize <= 0 {
		pageSize = 10
	}

	data, err := h.service.SearchNews(query, pageSize)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, data)
}
