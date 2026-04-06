package handlers

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"custom-app/backend/internal/services"
)

// CurrencyHandler handles currency exchange rate endpoints
type CurrencyHandler struct {
	service *services.CurrencyService
}

func NewCurrencyHandler(service *services.CurrencyService) *CurrencyHandler {
	return &CurrencyHandler{service: service}
}

// GetRates godoc
// GET /api/currency/rates?base=USD
func (h *CurrencyHandler) GetRates(c *gin.Context) {
	base := strings.TrimSpace(c.Query("base"))
	if base == "" {
		base = "USD"
	}

	data, err := h.service.GetRates(base)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, data)
}
