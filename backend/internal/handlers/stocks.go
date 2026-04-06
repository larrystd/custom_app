package handlers

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"custom-app/backend/internal/services"
)

// StocksHandler handles stock-related HTTP endpoints
type StocksHandler struct {
	service *services.StocksService
}

// NewStocksHandler creates a new StocksHandler
func NewStocksHandler(service *services.StocksService) *StocksHandler {
	return &StocksHandler{service: service}
}

// GetQuote godoc
// GET /api/stocks/quote?symbol=AAPL
func (h *StocksHandler) GetQuote(c *gin.Context) {
	symbol := strings.TrimSpace(c.Query("symbol"))
	if symbol == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "query parameter 'symbol' is required"})
		return
	}

	data, err := h.service.GetQuote(symbol)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, data)
}

// GetMultipleQuotes godoc
// GET /api/stocks/quotes?symbols=AAPL,GOOGL,MSFT
func (h *StocksHandler) GetMultipleQuotes(c *gin.Context) {
	raw := strings.TrimSpace(c.Query("symbols"))
	if raw == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "query parameter 'symbols' is required (comma-separated)"})
		return
	}

	symbols := strings.Split(raw, ",")
	for i, s := range symbols {
		symbols[i] = strings.TrimSpace(s)
	}

	data, err := h.service.GetMultipleQuotes(symbols)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"stocks": data})
}
