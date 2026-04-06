package handlers

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"custom-app/backend/internal/services"
)

// CryptoHandler handles cryptocurrency market endpoints
type CryptoHandler struct {
	service *services.CryptoService
}

func NewCryptoHandler(service *services.CryptoService) *CryptoHandler {
	return &CryptoHandler{service: service}
}

// GetMarkets godoc
// GET /api/crypto/markets?currency=usd
func (h *CryptoHandler) GetMarkets(c *gin.Context) {
	currency := strings.TrimSpace(c.Query("currency"))
	if currency == "" {
		currency = "usd"
	}

	data, err := h.service.GetMarkets(currency)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"coins": data})
}
