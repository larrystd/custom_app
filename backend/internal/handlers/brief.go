package handlers

import (
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"custom-app/backend/internal/services"
)

// BriefHandler handles AI daily brief endpoints
type BriefHandler struct {
	weatherSvc *services.WeatherService
	stocksSvc  *services.StocksService
	newsSvc    *services.NewsService
	aiSvc      *services.AIService
}

func NewBriefHandler(
	weatherSvc *services.WeatherService,
	stocksSvc *services.StocksService,
	newsSvc *services.NewsService,
	aiSvc *services.AIService,
) *BriefHandler {
	return &BriefHandler{
		weatherSvc: weatherSvc,
		stocksSvc:  stocksSvc,
		newsSvc:    newsSvc,
		aiSvc:      aiSvc,
	}
}

// GenerateBrief godoc
// POST /api/ai/brief
func (h *BriefHandler) GenerateBrief(c *gin.Context) {
	var req struct {
		City  string `json:"city"`
		Model string `json:"model"`
	}
	_ = c.ShouldBindJSON(&req)
	if req.City == "" {
		req.City = "Shanghai"
	}

	var sb strings.Builder
	sb.WriteString(fmt.Sprintf("今天是 %s，请根据以下实时数据生成一份简洁的中文早报：\n\n", time.Now().Format("2006年01月02日")))

	// Weather
	weather, err := h.weatherSvc.GetWeather(req.City)
	if err == nil {
		sb.WriteString(fmt.Sprintf("## 天气（%s, %s）\n", weather.City, weather.Country))
		sb.WriteString(fmt.Sprintf("当前温度: %.1f°C，体感 %.1f°C，湿度 %d%%，风速 %.1f m/s\n",
			weather.Temperature, weather.FeelsLike, weather.Humidity, weather.WindSpeed))
		sb.WriteString(fmt.Sprintf("天气状况: %s %s\n\n", weather.Icon, weather.Description))
	}

	// Stocks
	stockSymbols := []string{"SPY", "QQQ", "000001.SS", "399001.SZ"}
	stocks, err := h.stocksSvc.GetMultipleQuotes(stockSymbols)
	if err == nil && len(stocks) > 0 {
		sb.WriteString("## 主要股市行情\n")
		for _, s := range stocks {
			sign := "+"
			if s.Change < 0 {
				sign = ""
			}
			sb.WriteString(fmt.Sprintf("- %s (%s): %.2f %s%.2f (%.2f%%)\n",
				s.Name, s.Symbol, s.Price, sign, s.Change, s.ChangePercent))
		}
		sb.WriteString("\n")
	}

	// News headlines
	news, err := h.newsSvc.GetTopHeadlines("general", "us", 8)
	if err == nil && news != nil && len(news.Articles) > 0 {
		sb.WriteString("## 今日要闻\n")
		for i, article := range news.Articles {
			if i >= 8 {
				break
			}
			sb.WriteString(fmt.Sprintf("%d. %s\n", i+1, article.Title))
		}
		sb.WriteString("\n")
	}

	sb.WriteString("---\n请基于以上信息，生成一份简洁、有见地的中文早报，包含天气提示、市场简析和重要新闻摘要，约300字。")

	messages := []services.Message{
		{Role: "user", Content: sb.String()},
	}

	c.Header("Content-Type", "text/event-stream")
	c.Header("Cache-Control", "no-cache")
	c.Header("Connection", "keep-alive")
	c.Header("X-Accel-Buffering", "no")

	c.Stream(func(w io.Writer) bool {
		err := h.aiSvc.StreamChat(messages, req.Model, func(text string) {
			c.SSEvent("delta", text)
			c.Writer.Flush()
		})
		if err != nil {
			c.SSEvent("error", err.Error())
		} else {
			c.SSEvent("done", `{"done":true}`)
		}
		c.Writer.Flush()
		return false
	})
}
