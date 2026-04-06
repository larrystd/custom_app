use std::collections::HashMap;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::cache::Cache;

const CRYPTO_CACHE_TTL: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CryptoData {
    pub id: String,
    pub symbol: String,
    pub name: String,
    #[serde(default)]
    pub image: String,
    pub current_price: f64,
    pub market_cap: f64,
    pub price_change_24h: f64,
    pub price_change_percentage_24h: f64,
    pub total_volume: f64,
    pub high_24h: f64,
    pub low_24h: f64,
}

#[derive(Deserialize)]
struct GateTickerResp {
    currency_pair: String,
    last: String,
    #[allow(dead_code)]
    change_percentage: String,
    high_24h: String,
    low_24h: String,
    #[allow(dead_code)]
    base_volume: String,
    quote_volume: String,
}

struct CryptoPair {
    pair: &'static str,
    id: &'static str,
    symbol: &'static str,
    name: &'static str,
}

const CRYPTO_PAIRS: &[CryptoPair] = &[
    CryptoPair { pair: "BTC_USDT", id: "bitcoin", symbol: "btc", name: "Bitcoin" },
    CryptoPair { pair: "ETH_USDT", id: "ethereum", symbol: "eth", name: "Ethereum" },
    CryptoPair { pair: "BNB_USDT", id: "binancecoin", symbol: "bnb", name: "BNB" },
    CryptoPair { pair: "SOL_USDT", id: "solana", symbol: "sol", name: "Solana" },
    CryptoPair { pair: "XRP_USDT", id: "ripple", symbol: "xrp", name: "XRP" },
];

/// CryptoService fetches cryptocurrency data via Gate.io API.
#[derive(Clone)]
pub struct CryptoService {
    client: reqwest::Client,
    cache: Cache<Vec<CryptoData>>,
    daily_close_cache: Cache<f64>,
}

impl CryptoService {
    pub fn new(client: reqwest::Client) -> Self {
        Self {
            client,
            cache: Cache::new(),
            daily_close_cache: Cache::new(),
        }
    }

    /// Fetch yesterday's daily close price from Gate.io candlestick API.
    async fn get_daily_close(&self, pair: &str) -> f64 {
        let cache_key = format!("crypto:dailyclose:{}", pair);
        if let Some(cached) = self.daily_close_cache.get(&cache_key) {
            return cached;
        }

        let url = format!(
            "https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair={}&interval=1d&limit=2",
            pair
        );

        let resp = self
            .client
            .get(&url)
            .header("User-Agent", "Mozilla/5.0")
            .send()
            .await;

        let resp = match resp {
            Ok(r) => r,
            Err(_) => return 0.0,
        };

        // Response: [[timestamp, volume, close, high, low, open, quote_volume], ...]
        // Gate.io returns oldest first, so candles[0] is yesterday, candles[1] is today
        let candles: Vec<Vec<serde_json::Value>> = match resp.json().await {
            Ok(c) => c,
            Err(_) => return 0.0,
        };

        if candles.len() < 2 {
            return 0.0;
        }

        let yesterday = &candles[0];
        if yesterday.len() < 3 {
            return 0.0;
        }

        let close_str = yesterday[2].as_str().unwrap_or("0");
        let price = parse_float(close_str);

        if price > 0.0 {
            self.daily_close_cache.set(
                cache_key,
                price,
                Duration::from_secs(30 * 60),
            );
        }

        price
    }

    /// Fetch market data for major cryptocurrencies.
    pub async fn get_markets(&self, currency: &str) -> Result<Vec<CryptoData>, String> {
        let currency = {
            let c = currency.trim().to_lowercase();
            if c.is_empty() { "usd".to_string() } else { c }
        };

        let cache_key = format!("crypto:markets:{}", currency);
        if let Some(cached) = self.cache.get(&cache_key) {
            return Ok(cached);
        }

        let url = "https://api.gateio.ws/api/v4/spot/tickers";
        let resp = self
            .client
            .get(url)
            .header("User-Agent", "Mozilla/5.0")
            .send()
            .await
            .map_err(|e| format!("failed to call Gate.io API: {}", e))?;

        let tickers: Vec<GateTickerResp> = resp
            .json()
            .await
            .map_err(|e| format!("failed to parse Gate.io response: {}", e))?;

        // Build lookup map
        let ticker_map: HashMap<&str, &GateTickerResp> = tickers
            .iter()
            .map(|t| (t.currency_pair.as_str(), t))
            .collect();

        let mut results = Vec::new();
        for cp in CRYPTO_PAIRS {
            if let Some(t) = ticker_map.get(cp.pair) {
                let price = parse_float(&t.last);
                let high = parse_float(&t.high_24h);
                let low = parse_float(&t.low_24h);
                let vol = parse_float(&t.quote_volume);

                // Calculate daily change from yesterday's close (00:00 UTC)
                let yesterday_close = self.get_daily_close(cp.pair).await;
                let (change_pct, change) = if yesterday_close > 0.0 {
                    let c = price - yesterday_close;
                    (c / yesterday_close * 100.0, c)
                } else {
                    (0.0, 0.0)
                };

                results.push(CryptoData {
                    id: cp.id.to_string(),
                    symbol: cp.symbol.to_string(),
                    name: cp.name.to_string(),
                    image: String::new(),
                    current_price: price,
                    price_change_percentage_24h: change_pct,
                    price_change_24h: change,
                    high_24h: high,
                    low_24h: low,
                    total_volume: vol,
                    market_cap: 0.0,
                });
            }
        }

        if results.is_empty() {
            return Err("no crypto data returned".to_string());
        }

        self.cache.set(cache_key, results.clone(), CRYPTO_CACHE_TTL);
        Ok(results)
    }
}

fn parse_float(s: &str) -> f64 {
    s.parse::<f64>().unwrap_or(0.0)
}
