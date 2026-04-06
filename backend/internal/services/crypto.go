package services

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"custom-app/backend/internal/cache"
)

const cryptoCacheTTL = 1 * time.Minute

// CryptoData holds data for a single cryptocurrency
type CryptoData struct {
	ID                string  `json:"id"`
	Symbol            string  `json:"symbol"`
	Name              string  `json:"name"`
	Image             string  `json:"image"`
	CurrentPrice      float64 `json:"current_price"`
	MarketCap         float64 `json:"market_cap"`
	PriceChange24h    float64 `json:"price_change_24h"`
	PriceChangePct24h float64 `json:"price_change_percentage_24h"`
	Volume24h         float64 `json:"total_volume"`
	High24h           float64 `json:"high_24h"`
	Low24h            float64 `json:"low_24h"`
}

// Gate.io ticker response
type gateTickerResp struct {
	CurrencyPair    string `json:"currency_pair"`
	Last            string `json:"last"`
	ChangePercentage string `json:"change_percentage"`
	High24h         string `json:"high_24h"`
	Low24h          string `json:"low_24h"`
	BaseVolume      string `json:"base_volume"`
	QuoteVolume     string `json:"quote_volume"`
}

var cryptoPairs = []struct {
	pair   string
	id     string
	symbol string
	name   string
}{
	{"BTC_USDT", "bitcoin", "btc", "Bitcoin"},
	{"ETH_USDT", "ethereum", "eth", "Ethereum"},
	{"BNB_USDT", "binancecoin", "bnb", "BNB"},
	{"SOL_USDT", "solana", "sol", "Solana"},
	{"XRP_USDT", "ripple", "xrp", "XRP"},
}

// CryptoService fetches cryptocurrency data via Gate.io API (accessible from China)
type CryptoService struct {
	httpClient *http.Client
	cache      *cache.Cache
}

func NewCryptoService() *CryptoService {
	return &CryptoService{
		httpClient: &http.Client{Timeout: 10 * time.Second},
		cache:      cache.New(),
	}
}

// getDailyClose fetches yesterday's daily close price from Gate.io candlestick API
func (s *CryptoService) getDailyClose(pair string) float64 {
	cacheKey := "crypto:dailyclose:" + pair
	if v, ok := s.cache.Get(cacheKey); ok {
		return v.(float64)
	}

	reqURL := fmt.Sprintf("https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=%s&interval=1d&limit=2", pair)
	req, _ := http.NewRequest("GET", reqURL, nil)
	req.Header.Set("User-Agent", "Mozilla/5.0")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return 0
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)

	// Response: [[timestamp, volume, close, high, low, open, quote_volume], ...]
	var candles [][]json.RawMessage
	if err := json.Unmarshal(body, &candles); err != nil || len(candles) < 2 {
		return 0
	}

	// candles[0] is today (incomplete), candles[1] is yesterday — but Gate.io returns newest first
	// Actually Gate.io returns oldest first, so candles[0] is yesterday, candles[1] is today
	yesterdayCandle := candles[0]
	if len(yesterdayCandle) < 3 {
		return 0
	}
	var closeStr string
	json.Unmarshal(yesterdayCandle[2], &closeStr)
	price := parseFloat(closeStr)

	if price > 0 {
		s.cache.Set(cacheKey, price, 30*time.Minute)
	}
	return price
}

// GetMarkets fetches market data for major cryptocurrencies
func (s *CryptoService) GetMarkets(currency string) ([]*CryptoData, error) {
	currency = strings.ToLower(strings.TrimSpace(currency))
	if currency == "" {
		currency = "usd"
	}

	cacheKey := "crypto:markets:" + currency
	if v, ok := s.cache.Get(cacheKey); ok {
		return v.([]*CryptoData), nil
	}

	reqURL := "https://api.gateio.ws/api/v4/spot/tickers"
	req, _ := http.NewRequest("GET", reqURL, nil)
	req.Header.Set("User-Agent", "Mozilla/5.0")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("failed to call Gate.io API: %w", err)
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)

	var tickers []gateTickerResp
	if err := json.Unmarshal(body, &tickers); err != nil {
		return nil, fmt.Errorf("failed to parse Gate.io response: %w", err)
	}

	// Build lookup map
	tickerMap := make(map[string]gateTickerResp)
	for _, t := range tickers {
		tickerMap[t.CurrencyPair] = t
	}

	var results []*CryptoData
	for _, cp := range cryptoPairs {
		t, ok := tickerMap[cp.pair]
		if !ok {
			continue
		}
		price := parseFloat(t.Last)
		high := parseFloat(t.High24h)
		low := parseFloat(t.Low24h)
		vol := parseFloat(t.QuoteVolume)

		// Calculate daily change from yesterday's close (00:00 UTC)
		yesterdayClose := s.getDailyClose(cp.pair)
		var changePct, change float64
		if yesterdayClose > 0 {
			change = price - yesterdayClose
			changePct = (change / yesterdayClose) * 100
		}

		results = append(results, &CryptoData{
			ID:                cp.id,
			Symbol:            cp.symbol,
			Name:              cp.name,
			CurrentPrice:      price,
			PriceChangePct24h: changePct,
			PriceChange24h:    change,
			High24h:           high,
			Low24h:            low,
			Volume24h:         vol,
			MarketCap:         0,
		})
	}

	if len(results) == 0 {
		return nil, fmt.Errorf("no crypto data returned")
	}

	s.cache.Set(cacheKey, results, cryptoCacheTTL)
	return results, nil
}

func parseFloat(s string) float64 {
	var f float64
	fmt.Sscanf(s, "%f", &f)
	return f
}
