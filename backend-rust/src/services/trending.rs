use std::collections::HashSet;
use std::time::Duration;

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::cache::Cache;

const TRENDING_CACHE_TTL: Duration = Duration::from_secs(5 * 60);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrendingItem {
    pub title: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub url: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub hot: String,
}

/// TrendingService fetches hot search data from various platforms.
#[derive(Clone)]
pub struct TrendingService {
    client: reqwest::Client,
    cache: Cache<Vec<TrendingItem>>,
}

impl TrendingService {
    pub fn new(client: reqwest::Client) -> Self {
        Self {
            client,
            cache: Cache::new(),
        }
    }

    /// Fetch trending from Toutiao.
    pub async fn get_toutiao(&self) -> Result<Vec<TrendingItem>, String> {
        if let Some(cached) = self.cache.get("trending:toutiao") {
            return Ok(cached);
        }

        let resp = self
            .client
            .get("https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc")
            .header("User-Agent", "Mozilla/5.0")
            .send()
            .await
            .map_err(|e| format!("toutiao fetch failed: {}", e))?;

        let body = resp
            .text()
            .await
            .map_err(|e| format!("toutiao read failed: {}", e))?;

        #[derive(Deserialize)]
        struct ToutiaoEntry {
            #[serde(rename = "Title")]
            title: String,
            #[serde(rename = "Url", default)]
            url: String,
            #[serde(rename = "Label", default)]
            label: String,
        }
        #[derive(Deserialize)]
        struct ToutiaoResp {
            data: Vec<ToutiaoEntry>,
        }

        let result: ToutiaoResp =
            serde_json::from_str(&body).map_err(|e| format!("toutiao parse failed: {}", e))?;

        let items: Vec<TrendingItem> = result
            .data
            .into_iter()
            .filter(|d| !d.title.is_empty())
            .map(|d| TrendingItem {
                title: d.title,
                url: d.url,
                hot: d.label,
            })
            .collect();

        self.cache
            .set("trending:toutiao", items.clone(), TRENDING_CACHE_TTL);
        Ok(items)
    }

    /// Fetch trending from Baidu.
    pub async fn get_baidu(&self) -> Result<Vec<TrendingItem>, String> {
        if let Some(cached) = self.cache.get("trending:baidu") {
            return Ok(cached);
        }

        let resp = self
            .client
            .get("https://top.baidu.com/board?tab=realtime")
            .header(
                "User-Agent",
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
            )
            .send()
            .await
            .map_err(|e| format!("baidu fetch failed: {}", e))?;

        let body = resp
            .text()
            .await
            .map_err(|e| format!("baidu read failed: {}", e))?;

        let re = Regex::new(r#""word":"([^"]+)""#).unwrap();
        let mut seen = HashSet::new();
        let mut items = Vec::new();

        for caps in re.captures_iter(&body) {
            let title = caps[1].to_string();
            if title.is_empty() || seen.contains(&title) {
                continue;
            }
            seen.insert(title.clone());
            items.push(TrendingItem {
                url: format!("https://www.baidu.com/s?wd={}", &title),
                title,
                hot: String::new(),
            });
        }

        self.cache
            .set("trending:baidu", items.clone(), TRENDING_CACHE_TTL);
        Ok(items)
    }

    /// Fetch trending from Weibo.
    pub async fn get_weibo(&self) -> Result<Vec<TrendingItem>, String> {
        if let Some(cached) = self.cache.get("trending:weibo") {
            return Ok(cached);
        }

        let resp = self
            .client
            .get("https://weibo.com/ajax/side/hotSearch")
            .header(
                "User-Agent",
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
            )
            .header("Referer", "https://weibo.com/")
            .header("X-Requested-With", "XMLHttpRequest")
            .send()
            .await
            .map_err(|e| format!("weibo fetch failed: {}", e))?;

        let body = resp
            .text()
            .await
            .map_err(|e| format!("weibo read failed: {}", e))?;

        #[derive(Deserialize)]
        struct WeiboRealtimeEntry {
            #[serde(default)]
            word: String,
            #[serde(default)]
            raw_hot: i64,
            #[serde(default)]
            label_name: String,
        }
        #[derive(Deserialize)]
        struct WeiboData {
            #[serde(default)]
            realtime: Vec<WeiboRealtimeEntry>,
        }
        #[derive(Deserialize)]
        struct WeiboResp {
            data: WeiboData,
        }

        let result: WeiboResp = match serde_json::from_str(&body) {
            Ok(r) => r,
            Err(_) => return Ok(Vec::new()),
        };

        let items: Vec<TrendingItem> = result
            .data
            .realtime
            .into_iter()
            .filter(|d| !d.word.is_empty())
            .map(|d| {
                let hot = if d.raw_hot > 10000 {
                    format!("{}w", d.raw_hot / 10000)
                } else if d.raw_hot > 0 {
                    format!("{}", d.raw_hot)
                } else {
                    String::new()
                };
                TrendingItem {
                    url: format!("https://s.weibo.com/weibo?q={}", &d.word),
                    title: d.word,
                    hot,
                }
            })
            .collect();

        if !items.is_empty() {
            self.cache
                .set("trending:weibo", items.clone(), TRENDING_CACHE_TTL);
        }
        Ok(items)
    }

    /// Fetch Google Trends daily trending searches for US.
    pub async fn get_google(&self) -> Result<Vec<TrendingItem>, String> {
        if let Some(cached) = self.cache.get("trending:google") {
            return Ok(cached);
        }

        let resp = self
            .client
            .get("https://trends.google.com/trending/rss?geo=US")
            .header(
                "User-Agent",
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
            )
            .send()
            .await
            .map_err(|e| format!("google trends fetch failed: {}", e))?;

        let body = resp
            .text()
            .await
            .map_err(|e| format!("google trends read failed: {}", e))?;

        // Parse RSS: <item>...<title>...</title>...<ht:approx_traffic>...</ht:approx_traffic>...</item>
        let item_re = Regex::new(r"(?s)<item>(.*?)</item>").unwrap();
        let title_re = Regex::new(r"<title>([^<]+)</title>").unwrap();
        let traffic_re = Regex::new(r"<ht:approx_traffic>([^<]+)</ht:approx_traffic>").unwrap();

        let mut items = Vec::new();
        for m in item_re.captures_iter(&body) {
            let item_content = &m[1];
            let title = match title_re.captures(item_content) {
                Some(t) if !t[1].is_empty() => t[1].to_string(),
                _ => continue,
            };
            let hot = traffic_re
                .captures(item_content)
                .map(|t| t[1].to_string())
                .unwrap_or_default();

            items.push(TrendingItem {
                url: format!("https://www.google.com/search?q={}", &title),
                title,
                hot,
            });
        }

        if !items.is_empty() {
            self.cache
                .set("trending:google", items.clone(), TRENDING_CACHE_TTL);
        }
        Ok(items)
    }

    /// Fetch X/Twitter trends via trends24.in.
    pub async fn get_x_trends(&self) -> Result<Vec<TrendingItem>, String> {
        if let Some(cached) = self.cache.get("trending:x") {
            return Ok(cached);
        }

        // This needs proxy — uses HTTP_PROXY env var automatically via reqwest
        let resp = self
            .client
            .get("https://trends24.in/united-states/")
            .header(
                "User-Agent",
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
            )
            .send()
            .await
            .map_err(|e| format!("trends24 fetch failed: {}", e))?;

        let body = resp
            .text()
            .await
            .map_err(|e| format!("trends24 read failed: {}", e))?;

        let re = Regex::new(r#"trend-name><a[^>]+>([^<]+)</a>"#).unwrap();
        let mut seen = HashSet::new();
        let mut items = Vec::new();

        for caps in re.captures_iter(&body) {
            let title = caps[1].to_string();
            if title.is_empty() || seen.contains(&title) {
                continue;
            }
            seen.insert(title.clone());
            items.push(TrendingItem {
                url: format!("https://x.com/search?q={}", &title),
                title,
                hot: String::new(),
            });
        }

        if !items.is_empty() {
            self.cache
                .set("trending:x", items.clone(), TRENDING_CACHE_TTL);
        }
        Ok(items)
    }
}
