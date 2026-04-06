use std::collections::HashMap;
use std::time::Duration;

use crate::cache::Cache;
use crate::models::StockData;

const STOCK_CACHE_TTL: Duration = Duration::from_secs(60);

fn decode_gbk(data: &[u8]) -> String {
    let (decoded, _, _) = encoding_rs::GBK.decode(data);
    decoded.into_owned()
}

/// Convert user symbols to Tencent API format.
fn symbol_to_tencent(symbol: &str) -> String {
    let s = symbol.trim();
    let upper = s.to_uppercase();
    // A-share: 600519.SS -> sh600519, 000001.SZ -> sz000001
    if upper.ends_with(".SS") {
        return format!("sh{}", upper.trim_end_matches(".SS"));
    }
    if upper.ends_with(".SZ") {
        return format!("sz{}", upper.trim_end_matches(".SZ"));
    }
    // HK: 0700.HK -> hk00700, 9988.HK -> hk09988
    if upper.ends_with(".HK") {
        let mut code = upper.trim_end_matches(".HK").to_string();
        while code.len() < 5 {
            code.insert(0, '0');
        }
        return format!("hk{}", code);
    }
    // US stocks: AAPL -> usAAPL
    format!("us{}", upper)
}

fn commodity_names() -> HashMap<&'static str, &'static str> {
    HashMap::from([
        ("hf_GC", "黄金"),
        ("hf_CL", "原油"),
        ("hf_SI", "白银"),
        ("hf_NG", "天然气"),
    ])
}

fn commodity_symbol_map() -> HashMap<&'static str, &'static str> {
    HashMap::from([
        ("hf_GC", "GC=F"),
        ("hf_CL", "CL=F"),
        ("hf_SI", "SI=F"),
        ("hf_NG", "NG=F"),
    ])
}

fn index_names() -> HashMap<&'static str, &'static str> {
    HashMap::from([
        ("s_sh000001", "上证指数"),
        ("s_sz399001", "深证成指"),
        ("s_sz399006", "创业板指"),
        ("s_hkHSI", "恒生指数"),
        ("s_hkHSCEI", "国企指数"),
        ("usDJI", "道琼斯"),
        ("usINX", "标普500"),
        ("usIXIC", "纳斯达克"),
    ])
}

fn parse_tencent_commodity(line: &str) -> Result<StockData, String> {
    // Format: v_hf_GC="4689.93,-2.56,4701.70,4702.60,4825.90,4580.40,04:59:58,4813.10,..."
    let idx = line.find("=\"").ok_or("invalid format")?;
    let key = line[..idx].trim_start_matches("v_");
    let data = line[idx..]
        .trim_start_matches("=\"")
        .trim_end_matches("\";");
    let fields: Vec<&str> = data.split(',').collect();
    if fields.len() < 8 {
        return Err("insufficient fields".into());
    }

    let price: f64 = fields[0].parse().unwrap_or(0.0);
    let change_pct: f64 = fields[1].parse().unwrap_or(0.0);
    let prev_close: f64 = fields[7].parse().unwrap_or(0.0);
    let high: f64 = fields[4].parse().unwrap_or(0.0);
    let low: f64 = fields[5].parse().unwrap_or(0.0);

    let change = price - prev_close;

    let cnames = commodity_names();
    let csyms = commodity_symbol_map();

    let symbol = csyms.get(key).copied().unwrap_or(key).to_string();
    let name = cnames.get(key).copied().unwrap_or(key).to_string();

    Ok(StockData {
        symbol,
        name,
        price,
        change,
        change_percent: change_pct,
        open: 0.0,
        high,
        low,
        volume: 0,
        market_cap: 0.0,
        currency: "USD".into(),
        exchange: "COMEX".into(),
    })
}

fn parse_tencent_index(line: &str) -> Result<StockData, String> {
    // s_ format: v_s_sh000001="1~上证指数~000001~3880.10~-39.19~-1.00~..."
    let idx = line.find("=\"").ok_or("invalid format")?;
    let key = line[..idx].trim_start_matches("v_");
    let data = line[idx..]
        .trim_start_matches("=\"")
        .trim_end_matches("\";");
    let fields: Vec<&str> = data.split('~').collect();
    if fields.len() < 6 {
        return Err("insufficient fields".into());
    }

    let mut name = fields[1].to_string();
    let price: f64 = fields[3].parse().unwrap_or(0.0);
    let change: f64 = fields[4].parse().unwrap_or(0.0);
    let change_pct: f64 = fields[5].parse().unwrap_or(0.0);

    let (exchange, currency) = if key.contains("sh") || key.contains("sz") {
        ("CN", "CNY")
    } else if key.contains("hk") {
        ("HK", "HKD")
    } else {
        ("US", "USD")
    };

    let inames = index_names();
    if let Some(mapped) = inames.get(key) {
        name = mapped.to_string();
    }

    let symbol = fields[2].to_string();

    Ok(StockData {
        symbol,
        name,
        price,
        change,
        change_percent: change_pct,
        open: 0.0,
        high: 0.0,
        low: 0.0,
        volume: 0,
        market_cap: 0.0,
        exchange: exchange.into(),
        currency: currency.into(),
    })
}

fn parse_tencent_quote(line: &str) -> Result<StockData, String> {
    // Format: v_usAAPL="200~Apple Inc.~AAPL.OQ~255.92~..."
    let idx = line.find("=\"").ok_or("invalid format")?;
    let data = line[idx..]
        .trim_start_matches("=\"")
        .trim_end_matches("\";");
    let fields: Vec<&str> = data.split('~').collect();
    if fields.len() < 50 {
        return Err(format!("insufficient fields: {}", fields.len()));
    }

    let price: f64 = fields[3].parse().unwrap_or(0.0);
    let prev_close: f64 = fields[4].parse().unwrap_or(0.0);
    let open: f64 = fields[5].parse().unwrap_or(0.0);
    let volume: i64 = fields[6].parse().unwrap_or(0);
    let high: f64 = fields[33].parse().unwrap_or(0.0);
    let low: f64 = fields[34].parse().unwrap_or(0.0);
    let mut market_cap: f64 = fields[45].parse().unwrap_or(0.0);

    let raw_symbol = fields[2]; // e.g. AAPL.OQ, 600519, 00700
    let market = fields[0]; // 1=SH, 51=SZ, 100=HK, 200=US

    let (symbol, exchange, currency) = match market {
        "1" => {
            market_cap *= 1e8; // 亿 -> 元
            (format!("{}.SS", raw_symbol), "SSE".to_string(), "CNY".to_string())
        }
        "51" => {
            market_cap *= 1e8;
            (format!("{}.SZ", raw_symbol), "SZSE".to_string(), "CNY".to_string())
        }
        "100" => {
            market_cap *= 1e8;
            let trimmed = raw_symbol.trim_start_matches('0');
            let sym = if trimmed.len() < 4 {
                format!("{}.HK", raw_symbol)
            } else {
                format!("{}.HK", trimmed)
            };
            (sym, "HKEX".to_string(), "HKD".to_string())
        }
        "200" => {
            // 万 -> USD... Tencent uses 亿 for US too
            market_cap *= 1e4;
            market_cap *= 1e4;
            let parts: Vec<&str> = raw_symbol.split('.').collect();
            let sym = parts[0].to_string();
            let exch = if parts.len() > 1 && parts[1] == "N" {
                "NYSE"
            } else {
                "NASDAQ"
            };
            (sym, exch.to_string(), "USD".to_string())
        }
        _ => (raw_symbol.to_string(), String::new(), "USD".to_string()),
    };

    let change = price - prev_close;
    let change_pct = if prev_close != 0.0 {
        (change / prev_close) * 100.0
    } else {
        0.0
    };

    let name = fields[1].to_string();

    Ok(StockData {
        symbol,
        name,
        price,
        change,
        change_percent: change_pct,
        open,
        high,
        low,
        volume,
        market_cap,
        exchange,
        currency,
    })
}

/// StocksService fetches stock data via Tencent Finance API.
#[derive(Clone)]
pub struct StocksService {
    client: reqwest::Client,
    cache: Cache<Vec<StockData>>,
    single_cache: Cache<StockData>,
}

impl StocksService {
    pub fn new(client: reqwest::Client) -> Self {
        Self {
            client,
            cache: Cache::new(),
            single_cache: Cache::new(),
        }
    }

    /// Fetch a single stock quote.
    pub async fn get_quote(&self, symbol: &str) -> Result<StockData, String> {
        let symbol = symbol.trim();
        let cache_key = format!("stock:{}", symbol.to_uppercase());

        if let Some(cached) = self.single_cache.get(&cache_key) {
            return Ok(cached);
        }

        let tc_symbol = symbol_to_tencent(symbol);
        let req_url = format!("https://qt.gtimg.cn/q={}", tc_symbol);

        let resp = self
            .client
            .get(&req_url)
            .header("User-Agent", "Mozilla/5.0")
            .send()
            .await
            .map_err(|e| format!("failed to call Tencent Finance: {}", e))?;

        let body = resp
            .bytes()
            .await
            .map_err(|e| format!("failed to read response: {}", e))?;

        let line = decode_gbk(&body).trim().to_string();
        if line.is_empty() || line.contains("pv_none") {
            return Err(format!("no data found for symbol: {}", symbol));
        }

        let data = parse_tencent_quote(&line)
            .map_err(|e| format!("failed to parse quote for {}: {}", symbol, e))?;

        self.single_cache.set(&cache_key, data.clone(), STOCK_CACHE_TTL);
        Ok(data)
    }

    /// Fetch multiple stock quotes in a batch request.
    pub async fn get_multiple_quotes(&self, symbols: &[String]) -> Result<Vec<StockData>, String> {
        let raw_tencent_prefixes = ["hf_", "s_", "usDJI", "usINX", "usIXIC"];

        let tc_symbols: Vec<String> = symbols
            .iter()
            .map(|sym| {
                let is_raw = raw_tencent_prefixes
                    .iter()
                    .any(|prefix| sym.starts_with(prefix) || sym == *prefix);
                if is_raw {
                    sym.clone()
                } else {
                    symbol_to_tencent(sym)
                }
            })
            .collect();

        let cache_key = format!("stocks:{}", tc_symbols.join(","));
        if let Some(cached) = self.cache.get(&cache_key) {
            return Ok(cached);
        }

        let req_url = format!("https://qt.gtimg.cn/q={}", tc_symbols.join(","));

        let resp = self
            .client
            .get(&req_url)
            .header("User-Agent", "Mozilla/5.0")
            .send()
            .await
            .map_err(|e| format!("failed to call Tencent Finance: {}", e))?;

        let body = resp
            .bytes()
            .await
            .map_err(|e| format!("failed to read response: {}", e))?;

        let decoded = decode_gbk(&body);
        let lines: Vec<&str> = decoded.trim().split('\n').collect();

        let inames = index_names();
        let mut results: Vec<StockData> = Vec::new();

        for raw_line in lines {
            let line = raw_line.trim();
            if line.is_empty() || line.contains("pv_none") {
                continue;
            }

            let data = if line.contains("v_s_") {
                parse_tencent_index(line)
            } else if (line.ends_with("~ZS~~~\";")
                || line.contains("~ZS~"))
                && (line.contains("v_usDJI")
                    || line.contains("v_usINX")
                    || line.contains("v_usIXIC"))
            {
                // US indices use full quote format but are indices
                match parse_tencent_quote(line) {
                    Ok(mut d) => {
                        let key = if line.contains("v_usDJI") {
                            "usDJI"
                        } else if line.contains("v_usINX") {
                            "usINX"
                        } else if line.contains("v_usIXIC") {
                            "usIXIC"
                        } else {
                            ""
                        };
                        if let Some(n) = inames.get(key) {
                            d.name = n.to_string();
                        }
                        Ok(d)
                    }
                    Err(e) => Err(e),
                }
            } else if line.contains("v_hf_") {
                parse_tencent_commodity(line)
            } else {
                parse_tencent_quote(line)
            };

            if let Ok(d) = data {
                results.push(d);
            }
        }

        if results.is_empty() {
            return Err("no valid quotes returned".into());
        }

        self.cache.set(&cache_key, results.clone(), STOCK_CACHE_TTL);
        Ok(results)
    }
}
