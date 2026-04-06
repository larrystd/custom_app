use std::collections::HashMap;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::cache::Cache;

const CURRENCY_CACHE_TTL: Duration = Duration::from_secs(5 * 60);
const CURRENCY_REF_FILE: &str = "data/currency_ref.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CurrencyData {
    pub base: String,
    pub rates: HashMap<String, f64>,
    #[serde(default, skip_serializing_if = "HashMap::is_empty")]
    pub changes: HashMap<String, f64>,
    pub date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CurrencySnapshot {
    date: String,
    rates: HashMap<String, f64>,
}

/// CurrencyService fetches exchange rates via open.er-api.com (no API key required).
#[derive(Clone)]
pub struct CurrencyService {
    client: reqwest::Client,
    cache: Cache<CurrencyData>,
}

#[derive(Deserialize)]
struct ErApiResponse {
    base_code: Option<String>,
    rates: Option<HashMap<String, f64>>,
}

const WANTED_CURRENCIES: &[&str] = &["CNY", "EUR", "HKD", "JPY", "GBP", "USD"];

impl CurrencyService {
    pub fn new(client: reqwest::Client) -> Self {
        Self {
            client,
            cache: Cache::new(),
        }
    }

    fn load_ref() -> Option<CurrencySnapshot> {
        let data = std::fs::read_to_string(CURRENCY_REF_FILE).ok()?;
        serde_json::from_str(&data).ok()
    }

    fn save_ref(snap: &CurrencySnapshot) {
        let _ = std::fs::create_dir_all("data");
        if let Ok(data) = serde_json::to_string(snap) {
            let _ = std::fs::write(CURRENCY_REF_FILE, data);
        }
    }

    /// Fetch exchange rates for a base currency.
    pub async fn get_rates(&self, base: &str) -> Result<CurrencyData, String> {
        let base = {
            let b = base.trim().to_uppercase();
            if b.is_empty() { "USD".to_string() } else { b }
        };

        let cache_key = format!("currency:{}", base);
        if let Some(cached) = self.cache.get(&cache_key) {
            return Ok(cached);
        }

        let url = format!("https://open.er-api.com/v6/latest/{}", base);
        let resp = self
            .client
            .get(&url)
            .header("User-Agent", "Mozilla/5.0")
            .send()
            .await
            .map_err(|e| format!("failed to call exchange rate API: {}", e))?;

        let raw: ErApiResponse = resp
            .json()
            .await
            .map_err(|e| format!("failed to parse currency response: {}", e))?;

        let base_code = raw
            .base_code
            .ok_or_else(|| "invalid response: missing base_code".to_string())?;

        let rates = raw.rates.unwrap_or_default();

        let filtered: HashMap<String, f64> = rates
            .into_iter()
            .filter(|(k, _)| WANTED_CURRENCIES.contains(&k.as_str()) && k != &base)
            .collect();

        let today = chrono::Utc::now().format("%Y-%m-%d").to_string();

        // Load reference and compute daily changes
        let reference = Self::load_ref();
        let mut changes = HashMap::new();

        match reference {
            Some(ref snap) if snap.date != today => {
                // Reference is from a previous day — use it to compute changes
                for (k, v) in &filtered {
                    if let Some(&ref_rate) = snap.rates.get(k) {
                        if ref_rate > 0.0 {
                            changes.insert(k.clone(), ((v - ref_rate) / ref_rate) * 100.0);
                        }
                    }
                }
                // Save today's rates as new reference
                Self::save_ref(&CurrencySnapshot {
                    date: today.clone(),
                    rates: filtered.clone(),
                });
            }
            None => {
                // First run — save current rates as reference, no change data
                Self::save_ref(&CurrencySnapshot {
                    date: today.clone(),
                    rates: filtered.clone(),
                });
            }
            Some(ref snap) => {
                // Same day — compute change from today's reference
                for (k, v) in &filtered {
                    if let Some(&ref_rate) = snap.rates.get(k) {
                        if ref_rate > 0.0 {
                            changes.insert(k.clone(), ((v - ref_rate) / ref_rate) * 100.0);
                        }
                    }
                }
            }
        }

        let data = CurrencyData {
            base: base_code,
            rates: filtered,
            changes,
            date: today,
        };

        self.cache.set(cache_key, data.clone(), CURRENCY_CACHE_TTL);
        Ok(data)
    }
}
