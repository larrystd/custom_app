package handlers

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"custom-app/backend/internal/services"
)

// commoditySymbols — Tencent futures codes
var commoditySymbols = []string{"hf_GC", "hf_CL", "hf_SI", "hf_NG"}

// CommoditiesHandler handles commodities endpoints using the StocksService
type CommoditiesHandler struct {
	service *services.StocksService
}

func NewCommoditiesHandler(service *services.StocksService) *CommoditiesHandler {
	return &CommoditiesHandler{service: service}
}

// GetCommodities godoc
// GET /api/commodities
func (h *CommoditiesHandler) GetCommodities(c *gin.Context) {
	data, err := h.service.GetMultipleQuotes(commoditySymbols)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"commodities": data})
}
