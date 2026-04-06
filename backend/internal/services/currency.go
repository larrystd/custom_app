package services

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	"custom-app/backend/internal/cache"
)

const currencyCacheTTL = 5 * time.Minute

// CurrencyData holds exchange rate data
type CurrencyData struct {
	Base    string             `json:"base"`
	Rates   map[string]float64 `json:"rates"`
	Changes map[string]float64 `json:"changes,omitempty"`
	Date    string             `json:"date"`
}

// currencySnapshot stores daily reference rates
type currencySnapshot struct {
	Date  string             `json:"date"`
	Rates map[string]float64 `json:"rates"`
}

const currencyRefFile = "data/currency_ref.json"

// CurrencyService fetches exchange rates via open.er-api.com (no API key required)
type CurrencyService struct {
	httpClient *http.Client
	cache      *cache.Cache
}

func NewCurrencyService() *CurrencyService {
	return &CurrencyService{
		httpClient: &http.Client{Timeout: 10 * time.Second},
		cache:      cache.New(),
	}
}

func (s *CurrencyService) loadRef() *currencySnapshot {
	data, err := os.ReadFile(currencyRefFile)
	if err != nil {
		return nil
	}
	var snap currencySnapshot
	if err := json.Unmarshal(data, &snap); err != nil {
		return nil
	}
	return &snap
}

func (s *CurrencyService) saveRef(snap *currencySnapshot) {
	os.MkdirAll("data", 0755)
	data, _ := json.Marshal(snap)
	os.WriteFile(currencyRefFile, data, 0644)
}

// GetRates fetches exchange rates for a base currency
func (s *CurrencyService) GetRates(base string) (*CurrencyData, error) {
	base = strings.ToUpper(strings.TrimSpace(base))
	if base == "" {
		base = "USD"
	}

	cacheKey := "currency:" + base
	if v, ok := s.cache.Get(cacheKey); ok {
		return v.(*CurrencyData), nil
	}

	reqURL := fmt.Sprintf("https://open.er-api.com/v6/latest/%s", base)
	req, _ := http.NewRequest("GET", reqURL, nil)
	req.Header.Set("User-Agent", "Mozilla/5.0")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("failed to call exchange rate API: %w", err)
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)

	var raw struct {
		BaseCode string             `json:"base_code"`
		Rates    map[string]float64 `json:"rates"`
	}
	if err := json.Unmarshal(body, &raw); err != nil {
		return nil, fmt.Errorf("failed to parse currency response: %w", err)
	}
	if raw.BaseCode == "" {
		return nil, fmt.Errorf("invalid response: %s", string(body))
	}

	// Filter to only the currencies we care about
	wanted := map[string]bool{"CNY": true, "EUR": true, "HKD": true, "JPY": true, "GBP": true, "USD": true}
	filtered := make(map[string]float64)
	for k, v := range raw.Rates {
		if wanted[k] && k != base {
			filtered[k] = v
		}
	}

	today := time.Now().Format("2006-01-02")

	// Load reference and compute daily changes
	ref := s.loadRef()
	changes := make(map[string]float64)
	if ref != nil && ref.Date != today {
		// Reference is from a previous day — use it to compute changes
		for k, v := range filtered {
			if refRate, ok := ref.Rates[k]; ok && refRate > 0 {
				changes[k] = ((v - refRate) / refRate) * 100
			}
		}
		// Save today's rates as new reference
		s.saveRef(&currencySnapshot{Date: today, Rates: filtered})
	} else if ref == nil {
		// First run — save current rates as reference, no change data
		s.saveRef(&currencySnapshot{Date: today, Rates: filtered})
	} else {
		// Same day — compute change from today's reference (saved at first request)
		for k, v := range filtered {
			if refRate, ok := ref.Rates[k]; ok && refRate > 0 {
				changes[k] = ((v - refRate) / refRate) * 100
			}
		}
	}

	data := &CurrencyData{
		Base:    raw.BaseCode,
		Rates:   filtered,
		Changes: changes,
		Date:    today,
	}

	s.cache.Set(cacheKey, data, currencyCacheTTL)
	return data, nil
}
