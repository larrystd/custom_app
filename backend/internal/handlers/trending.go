package handlers

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"custom-app/backend/internal/services"
)

// TrendingHandler handles hot search endpoints
type TrendingHandler struct {
	service *services.TrendingService
}

func NewTrendingHandler(service *services.TrendingService) *TrendingHandler {
	return &TrendingHandler{service: service}
}

// GetTrending GET /api/trending?platform=toutiao|baidu|weibo|all
func (h *TrendingHandler) GetTrending(c *gin.Context) {
	platform := c.DefaultQuery("platform", "all")

	result := gin.H{}

	if platform == "all" || platform == "toutiao" {
		items, err := h.service.GetToutiao()
		if err != nil {
			result["toutiao"] = gin.H{"error": err.Error()}
		} else {
			result["toutiao"] = items
		}
	}

	if platform == "all" || platform == "google" {
		items, err := h.service.GetGoogle()
		if err != nil {
			result["google"] = gin.H{"error": err.Error()}
		} else {
			result["google"] = items
		}
	}

	if platform == "all" || platform == "weibo" {
		items, _ := h.service.GetWeibo()
		result["weibo"] = items
	}

	if platform == "all" || platform == "x" {
		items, _ := h.service.GetXTrends()
		result["x"] = items
	}

	c.JSON(http.StatusOK, result)
}
