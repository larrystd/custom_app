package handlers

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"custom-app/backend/internal/services"
)

// WeatherHandler handles weather-related HTTP endpoints
type WeatherHandler struct {
	service *services.WeatherService
}

// NewWeatherHandler creates a new WeatherHandler
func NewWeatherHandler(service *services.WeatherService) *WeatherHandler {
	return &WeatherHandler{service: service}
}

// GetWeather godoc
// GET /api/weather?city=London
func (h *WeatherHandler) GetWeather(c *gin.Context) {
	city := strings.TrimSpace(c.Query("city"))
	if city == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "query parameter 'city' is required"})
		return
	}

	data, err := h.service.GetWeather(city)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, data)
}
