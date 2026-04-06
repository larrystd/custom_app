package services

import (
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"golang.org/x/text/encoding/simplifiedchinese"
	"golang.org/x/text/transform"

	"custom-app/backend/internal/cache"
	"custom-app/backend/internal/models"
)

func decodeGBK(data []byte) string {
	reader := transform.NewReader(strings.NewReader(string(data)), simplifiedchinese.GBK.NewDecoder())
	decoded, err := io.ReadAll(reader)
	if err != nil {
		return string(data)
	}
	return string(decoded)
}

const stockCacheTTL = 1 * time.Minute

// StocksService fetches stock data via Tencent Finance API (accessible from China, no key required)
type StocksService struct {
	httpClient *http.Client
	cache      *cache.Cache
}

func NewStocksService() *StocksService {
	return &StocksService{
		httpClient: &http.Client{Timeout: 10 * time.Second},
		cache:      cache.New(),
	}
}

var commodityNames = map[string]string{
	"hf_GC": "黄金",
	"hf_CL": "原油",
	"hf_SI": "白银",
	"hf_NG": "天然气",
}

var commoditySymbolMap = map[string]string{
	"hf_GC": "GC=F",
	"hf_CL": "CL=F",
	"hf_SI": "SI=F",
	"hf_NG": "NG=F",
}

func parseTencentCommodity(line string) (*models.StockData, error) {
	// Format: v_hf_GC="4689.93,-2.56,4701.70,4702.60,4825.90,4580.40,04:59:58,4813.10,4783.00,..."
	idx := strings.Index(line, "=\"")
	if idx < 0 {
		return nil, fmt.Errorf("invalid format")
	}
	// Extract key like "hf_GC"
	key := strings.TrimPrefix(line[:idx], "v_")
	data := strings.TrimSuffix(strings.TrimPrefix(line[idx:], "=\""), "\";")
	fields := strings.Split(data, ",")
	if len(fields) < 8 {
		return nil, fmt.Errorf("insufficient fields")
	}

	price, _ := strconv.ParseFloat(fields[0], 64)
	changePct, _ := strconv.ParseFloat(fields[1], 64)
	prevClose, _ := strconv.ParseFloat(fields[7], 64)
	high, _ := strconv.ParseFloat(fields[4], 64)
	low, _ := strconv.ParseFloat(fields[5], 64)

	change := price - prevClose
	symbol := commoditySymbolMap[key]
	if symbol == "" {
		symbol = key
	}
	name := commodityNames[key]
	if name == "" {
		name = key
	}

	return &models.StockData{
		Symbol:        symbol,
		Name:          name,
		Price:         price,
		Change:        change,
		ChangePercent: changePct,
		High:          high,
		Low:           low,
		Currency:      "USD",
		Exchange:      "COMEX",
	}, nil
}

// Index name mapping for display
var indexNames = map[string]string{
	"s_sh000001": "上证指数",
	"s_sz399001": "深证成指",
	"s_sz399006": "创业板指",
	"s_hkHSI":    "恒生指数",
	"s_hkHSCEI":  "国企指数",
	"usDJI":      "道琼斯",
	"usINX":      "标普500",
	"usIXIC":     "纳斯达克",
}

func parseTencentIndex(line string) (*models.StockData, error) {
	// s_ format: v_s_sh000001="1~上证指数~000001~3880.10~-39.19~-1.00~492699082~71383033~~637549.29~ZS~"
	idx := strings.Index(line, "=\"")
	if idx < 0 {
		return nil, fmt.Errorf("invalid format")
	}
	key := strings.TrimPrefix(line[:idx], "v_")
	data := strings.TrimSuffix(strings.TrimPrefix(line[idx:], "=\""), "\";")
	fields := strings.Split(data, "~")
	if len(fields) < 6 {
		return nil, fmt.Errorf("insufficient fields")
	}

	name := fields[1]
	price, _ := strconv.ParseFloat(fields[3], 64)
	change, _ := strconv.ParseFloat(fields[4], 64)
	changePct, _ := strconv.ParseFloat(fields[5], 64)

	// Determine exchange/currency from key
	var exchange, currency string
	if strings.Contains(key, "sh") || strings.Contains(key, "sz") {
		exchange = "CN"
		currency = "CNY"
	} else if strings.Contains(key, "hk") {
		exchange = "HK"
		currency = "HKD"
	} else {
		exchange = "US"
		currency = "USD"
	}

	// Use mapped name if available
	if mapped, ok := indexNames[key]; ok {
		name = mapped
	}

	symbol := fields[2]

	return &models.StockData{
		Symbol:        symbol,
		Name:          name,
		Price:         price,
		Change:        change,
		ChangePercent: changePct,
		Exchange:      exchange,
		Currency:      currency,
	}, nil
}

// symbolToTencent converts user symbols to Tencent API format
func symbolToTencent(symbol string) string {
	s := strings.TrimSpace(symbol)
	upper := strings.ToUpper(s)
	// A-share: 600519.SS -> sh600519, 000001.SZ -> sz000001
	if strings.HasSuffix(upper, ".SS") {
		return "sh" + strings.TrimSuffix(upper, ".SS")
	}
	if strings.HasSuffix(upper, ".SZ") {
		return "sz" + strings.TrimSuffix(upper, ".SZ")
	}
	// HK: 0700.HK -> hk00700, 9988.HK -> hk09988
	if strings.HasSuffix(upper, ".HK") {
		code := strings.TrimSuffix(upper, ".HK")
		for len(code) < 5 {
			code = "0" + code
		}
		return "hk" + code
	}
	// US stocks: AAPL -> usAAPL
	return "us" + upper
}

func parseTencentQuote(line string) (*models.StockData, error) {
	// Format: v_usAAPL="200~Apple Inc.~AAPL.OQ~255.92~..."
	idx := strings.Index(line, "=\"")
	if idx < 0 {
		return nil, fmt.Errorf("invalid format")
	}
	data := strings.TrimSuffix(strings.TrimPrefix(line[idx:], "=\""), "\";")
	fields := strings.Split(data, "~")
	if len(fields) < 50 {
		return nil, fmt.Errorf("insufficient fields: %d", len(fields))
	}

	price, _ := strconv.ParseFloat(fields[3], 64)
	prevClose, _ := strconv.ParseFloat(fields[4], 64)
	open, _ := strconv.ParseFloat(fields[5], 64)
	volume, _ := strconv.ParseInt(fields[6], 10, 64)
	high, _ := strconv.ParseFloat(fields[33], 64)
	low, _ := strconv.ParseFloat(fields[34], 64)
	marketCapStr := fields[45]
	marketCap, _ := strconv.ParseFloat(marketCapStr, 64)

	// Determine original symbol and currency
	rawSymbol := fields[2] // e.g. AAPL.OQ, 600519, 00700
	market := fields[0]    // 1=SH, 51=SZ, 100=HK, 200=US

	var symbol, exchange, currency string
	switch market {
	case "1", "51":
		if market == "1" {
			symbol = rawSymbol + ".SS"
			exchange = "SSE"
		} else {
			symbol = rawSymbol + ".SZ"
			exchange = "SZSE"
		}
		currency = "CNY"
		marketCap = marketCap * 1e8 // 亿 -> 元
	case "100":
		symbol = strings.TrimLeft(rawSymbol, "0") + ".HK"
		if len(strings.TrimSuffix(symbol, ".HK")) < 4 {
			symbol = rawSymbol + ".HK"
		}
		exchange = "HKEX"
		currency = "HKD"
		marketCap = marketCap * 1e8
	case "200":
		parts := strings.Split(rawSymbol, ".")
		symbol = parts[0]
		exchange = "NASDAQ"
		if len(parts) > 1 && parts[1] == "N" {
			exchange = "NYSE"
		}
		currency = "USD"
		marketCap = marketCap * 1e4 // 万 -> USD... actually Tencent uses 亿 for US too
		marketCap = marketCap * 1e4
	default:
		symbol = rawSymbol
		currency = "USD"
	}

	change := price - prevClose
	changePct := 0.0
	if prevClose != 0 {
		changePct = (change / prevClose) * 100
	}

	name := fields[1]

	return &models.StockData{
		Symbol:        symbol,
		Name:          name,
		Price:         price,
		Change:        change,
		ChangePercent: changePct,
		Open:          open,
		High:          high,
		Low:           low,
		Volume:        volume,
		MarketCap:     marketCap,
		Exchange:      exchange,
		Currency:      currency,
	}, nil
}

func (s *StocksService) GetQuote(symbol string) (*models.StockData, error) {
	symbol = strings.TrimSpace(symbol)
	cacheKey := "stock:" + strings.ToUpper(symbol)

	if v, ok := s.cache.Get(cacheKey); ok {
		return v.(*models.StockData), nil
	}

	tcSymbol := symbolToTencent(symbol)
	reqURL := fmt.Sprintf("https://qt.gtimg.cn/q=%s", tcSymbol)
	req, _ := http.NewRequest("GET", reqURL, nil)
	req.Header.Set("User-Agent", "Mozilla/5.0")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("failed to call Tencent Finance: %w", err)
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)
	line := strings.TrimSpace(decodeGBK(body))
	if line == "" || strings.Contains(line, "pv_none") {
		return nil, fmt.Errorf("no data found for symbol: %s", symbol)
	}

	data, err := parseTencentQuote(line)
	if err != nil {
		return nil, fmt.Errorf("failed to parse quote for %s: %w", symbol, err)
	}

	s.cache.Set(cacheKey, data, stockCacheTTL)
	return data, nil
}

func (s *StocksService) GetMultipleQuotes(symbols []string) ([]*models.StockData, error) {
	// Build batch request — some may already be Tencent format (hf_, s_ prefix or raw US index codes)
	rawTencentPrefixes := []string{"hf_", "s_", "usDJI", "usINX", "usIXIC"}
	tcSymbols := make([]string, len(symbols))
	for i, sym := range symbols {
		isRaw := false
		for _, prefix := range rawTencentPrefixes {
			if strings.HasPrefix(sym, prefix) || sym == prefix {
				isRaw = true
				break
			}
		}
		if isRaw {
			tcSymbols[i] = sym
		} else {
			tcSymbols[i] = symbolToTencent(sym)
		}
	}

	cacheKey := "stocks:" + strings.Join(tcSymbols, ",")
	if v, ok := s.cache.Get(cacheKey); ok {
		return v.([]*models.StockData), nil
	}

	reqURL := fmt.Sprintf("https://qt.gtimg.cn/q=%s", strings.Join(tcSymbols, ","))
	req, _ := http.NewRequest("GET", reqURL, nil)
	req.Header.Set("User-Agent", "Mozilla/5.0")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("failed to call Tencent Finance: %w", err)
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)
	lines := strings.Split(strings.TrimSpace(decodeGBK(body)), "\n")

	var results []*models.StockData
	for _, line := range lines {
		line = strings.TrimSpace(line)
		if line == "" || strings.Contains(line, "pv_none") {
			continue
		}
		var data *models.StockData
		var err error
		if strings.Contains(line, "v_s_") {
			data, err = parseTencentIndex(line)
		} else if strings.HasSuffix(line, "~ZS~~~\";") || strings.Contains(line, "~ZS~") && (strings.Contains(line, "v_usDJI") || strings.Contains(line, "v_usINX") || strings.Contains(line, "v_usIXIC")) {
			// US indices use full quote format but are indices
			data, err = parseTencentQuote(line)
			if err == nil {
				// Override with clean names
				key := ""
				if strings.Contains(line, "v_usDJI") { key = "usDJI" }
				if strings.Contains(line, "v_usINX") { key = "usINX" }
				if strings.Contains(line, "v_usIXIC") { key = "usIXIC" }
				if n, ok := indexNames[key]; ok { data.Name = n }
			}
		} else if strings.Contains(line, "v_hf_") {
			data, err = parseTencentCommodity(line)
		} else {
			data, err = parseTencentQuote(line)
		}
		if err != nil {
			continue
		}
		results = append(results, data)
	}

	if len(results) == 0 {
		return nil, fmt.Errorf("no valid quotes returned")
	}

	s.cache.Set(cacheKey, results, stockCacheTTL)
	return results, nil
}
