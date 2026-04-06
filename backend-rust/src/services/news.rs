use std::collections::HashMap;
use std::time::Duration;

use chrono::{DateTime, Utc};
use quick_xml::de::from_str;
use serde::Deserialize;

use crate::cache::Cache;
use crate::models::{Article, NewsData};

const NEWS_CACHE_TTL: Duration = Duration::from_secs(10 * 60);

/// NewsService fetches news via public RSS feeds (no API key required).
#[derive(Clone)]
pub struct NewsService {
    client: reqwest::Client,
    cache: Cache<NewsData>,
    feeds: HashMap<String, String>,
}

#[derive(Debug, Deserialize)]
struct RssChannel {
    #[serde(rename = "channel")]
    channel: ChannelInner,
}

#[derive(Debug, Deserialize)]
struct ChannelInner {
    #[serde(rename = "item", default)]
    items: Vec<RssItem>,
}

#[derive(Debug, Deserialize)]
struct RssItem {
    #[serde(default)]
    title: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    link: String,
    #[serde(rename = "pubDate", default)]
    pub_date: String,
    #[serde(default)]
    source: Option<String>,
    #[serde(default)]
    enclosure: Option<RssEnclosure>,
    #[serde(rename = "content", default)]
    media_content: Option<RssMediaContent>,
}

#[derive(Debug, Deserialize)]
struct RssEnclosure {
    #[serde(rename = "@url", default)]
    url: String,
}

#[derive(Debug, Deserialize)]
struct RssMediaContent {
    #[serde(rename = "@url", default)]
    url: String,
}

impl NewsService {
    pub fn new(client: reqwest::Client) -> Self {
        let mut feeds = HashMap::new();
        feeds.insert("general".into(), "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114".into());
        feeds.insert("business".into(), "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10001147".into());
        feeds.insert("technology".into(), "https://techcrunch.com/feed/".into());
        feeds.insert("world".into(), "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100727362".into());
        feeds.insert("entertainment".into(), "https://variety.com/feed/".into());
        feeds.insert("zh-general".into(), "https://www.ithome.com/rss/".into());
        feeds.insert("zh-tech".into(), "https://36kr.com/feed".into());
        feeds.insert("zh-economy".into(), "https://www.chinanews.com.cn/rss/finance.xml".into());
        feeds.insert("zh-politics".into(), "https://www.chinanews.com.cn/rss/china.xml".into());

        Self {
            client,
            cache: Cache::new(),
            feeds,
        }
    }

    async fn fetch_rss(&self, feed_url: &str) -> Result<Vec<RssItem>, String> {
        let resp = self
            .client
            .get(feed_url)
            .header("User-Agent", "Mozilla/5.0")
            .send()
            .await
            .map_err(|e| format!("RSS fetch failed: {}", e))?;

        let body = resp
            .text()
            .await
            .map_err(|e| format!("RSS read failed: {}", e))?;

        let feed: RssChannel =
            from_str(&body).map_err(|e| format!("RSS parse failed: {}", e))?;

        Ok(feed.channel.items)
    }

    /// Fetch top headlines from a category RSS feed.
    pub async fn get_top_headlines(
        &self,
        category: &str,
        _country: &str,
        page_size: usize,
    ) -> Result<NewsData, String> {
        let page_size = if page_size == 0 || page_size > 50 {
            10
        } else {
            page_size
        };

        let cache_key = format!("headlines:{}:{}", category, page_size);
        if let Some(cached) = self.cache.get(&cache_key) {
            return Ok(cached);
        }

        let cat = category.to_lowercase();
        let feed_url = self
            .feeds
            .get(&cat)
            .unwrap_or_else(|| self.feeds.get("general").unwrap());

        let source_name = match cat.as_str() {
            "zh-general" => "IT之家",
            "zh-tech" => "36氪",
            "zh-economy" => "中新网财经",
            "zh-politics" => "中新网国内",
            "technology" => "TechCrunch",
            "entertainment" => "Variety",
            _ if cat.starts_with("zh-") => "中文媒体",
            _ => "CNBC",
        };

        let items = self.fetch_rss(feed_url).await?;
        let data = Self::items_to_news_data(&items, page_size, source_name);
        self.cache.set(cache_key, data.clone(), NEWS_CACHE_TTL);
        Ok(data)
    }

    /// Search across RSS feeds by keyword.
    pub async fn search_news(
        &self,
        query: &str,
        page_size: usize,
    ) -> Result<NewsData, String> {
        let page_size = if page_size == 0 || page_size > 50 {
            10
        } else {
            page_size
        };

        let cache_key = format!("search:{}:{}", query, page_size);
        if let Some(cached) = self.cache.get(&cache_key) {
            return Ok(cached);
        }

        let search_url = format!(
            "https://feeds.bbci.co.uk/news/rss.xml?q={}",
            urlencoding::encode(query)
        );

        let mut items = match self.fetch_rss(&search_url).await {
            Ok(items) if !items.is_empty() => items,
            _ => {
                let general_url = self.feeds.get("general").unwrap();
                let all_items = self.fetch_rss(general_url).await?;
                let lower = query.to_lowercase();
                all_items
                    .into_iter()
                    .filter(|item| {
                        item.title.to_lowercase().contains(&lower)
                            || item.description.to_lowercase().contains(&lower)
                    })
                    .collect()
            }
        };

        // items is already filtered or full search results
        let _ = &mut items; // just to use it mutably if needed
        let data = Self::items_to_news_data(&items, page_size, "BBC News");
        self.cache.set(cache_key, data.clone(), NEWS_CACHE_TTL);
        Ok(data)
    }

    fn items_to_news_data(items: &[RssItem], limit: usize, default_source: &str) -> NewsData {
        let date_formats = [
            "%a, %d %b %Y %H:%M:%S %z",  // RFC1123Z / RFC822Z
            "%a, %d %b %Y %H:%M:%S %Z",  // RFC1123
        ];

        let mut articles = Vec::with_capacity(limit);
        for item in items.iter().take(limit) {
            if item.title.is_empty() {
                continue;
            }

            let pub_time = date_formats
                .iter()
                .find_map(|fmt| DateTime::parse_from_str(&item.pub_date, fmt).ok())
                .map(|dt| dt.with_timezone(&Utc))
                .unwrap_or_else(Utc::now);

            let source = item
                .source
                .as_deref()
                .filter(|s| !s.is_empty())
                .unwrap_or(default_source)
                .to_string();

            let image_url = item
                .enclosure
                .as_ref()
                .map(|e| e.url.clone())
                .filter(|u| !u.is_empty())
                .or_else(|| {
                    item.media_content
                        .as_ref()
                        .map(|m| m.url.clone())
                        .filter(|u| !u.is_empty())
                })
                .unwrap_or_default();

            articles.push(Article {
                title: item.title.clone(),
                description: item.description.clone(),
                url: item.link.clone(),
                image_url,
                source,
                published_at: pub_time,
            });
        }

        NewsData {
            total_results: articles.len(),
            articles,
        }
    }
}
