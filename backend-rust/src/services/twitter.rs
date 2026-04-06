use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;

use crate::cache::Cache;

const TWITTER_CACHE_TTL: Duration = Duration::from_secs(5 * 60);

/// Twitter web app's public bearer token (embedded in twitter.com JS).
const TWITTER_WEB_BEARER: &str = "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";

const GRAPHQL_FEATURES: &str = r#"{"rweb_tipjar_consumption_enabled":true,"responsive_web_graphql_exclude_directive_enabled":true,"verified_phone_label_enabled":false,"creator_subscriptions_tweet_preview_api_enabled":true,"responsive_web_graphql_timeline_navigation_enabled":true,"responsive_web_graphql_skip_user_profile_image_extensions_enabled":false,"communities_web_enable_tweet_community_results_fetch":true,"c9s_tweet_anatomy_moderator_badge_enabled":true,"articles_preview_enabled":true,"responsive_web_edit_tweet_api_enabled":true,"graphql_is_translatable_rweb_tweet_is_translatable_enabled":true,"view_counts_everywhere_api_enabled":true,"longform_notetweets_consumption_enabled":true,"responsive_web_twitter_article_tweet_consumption_enabled":true,"tweet_awards_web_tipping_enabled":false,"creator_subscriptions_quote_tweet_preview_enabled":false,"freedom_of_speech_not_reach_fetch_enabled":true,"standardized_nudges_misinfo":true,"tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled":true,"rweb_video_timestamps_enabled":true,"longform_notetweets_rich_text_read_enabled":true,"longform_notetweets_inline_media_enabled":true,"responsive_web_enhance_cards_enabled":false}"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Tweet {
    pub id: String,
    pub text: String,
    pub created_at: DateTime<Utc>,
    pub author_id: String,
    pub author_name: String,
    pub author_username: String,
    pub author_avatar: String,
}

struct GuestTokenState {
    token: String,
    expires_at: std::time::Instant,
}

/// TwitterService fetches tweets via X GraphQL guest API.
#[derive(Clone)]
pub struct TwitterService {
    client: reqwest::Client,
    cache: Cache<Vec<Tweet>>,
    user_cache: Cache<(String, String, String)>,
    guest_state: Arc<Mutex<Option<GuestTokenState>>>,
}

impl TwitterService {
    pub fn new(client: reqwest::Client) -> Self {
        Self {
            client,
            cache: Cache::new(),
            user_cache: Cache::new(),
            guest_state: Arc::new(Mutex::new(None)),
        }
    }

    async fn get_guest_token(&self) -> Result<String, String> {
        let mut state = self.guest_state.lock().await;
        if let Some(ref gs) = *state {
            if std::time::Instant::now() < gs.expires_at {
                return Ok(gs.token.clone());
            }
        }

        let resp = self
            .client
            .post("https://api.twitter.com/1.1/guest/activate.json")
            .header("Authorization", format!("Bearer {}", TWITTER_WEB_BEARER))
            .send()
            .await
            .map_err(|e| format!("guest token request failed: {}", e))?;

        let body: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("failed to parse guest token response: {}", e))?;

        let token = body
            .get("guest_token")
            .and_then(|t| t.as_str())
            .ok_or_else(|| format!("failed to get guest token: {}", body))?
            .to_string();

        if token.is_empty() {
            return Err(format!("empty guest token: {}", body));
        }

        *state = Some(GuestTokenState {
            token: token.clone(),
            expires_at: std::time::Instant::now() + Duration::from_secs(30 * 60),
        });

        Ok(token)
    }

    fn invalidate_guest_token(&self) {
        let guest_state = self.guest_state.clone();
        tokio::spawn(async move {
            let mut state = guest_state.lock().await;
            *state = None;
        });
    }

    async fn graphql_request(
        &self,
        endpoint: &str,
        params: &[(&str, &str)],
    ) -> Result<serde_json::Value, String> {
        let gt = self.get_guest_token().await?;

        let resp = self
            .client
            .get(endpoint)
            .query(params)
            .header("Authorization", format!("Bearer {}", TWITTER_WEB_BEARER))
            .header("x-guest-token", &gt)
            .header("User-Agent", "Mozilla/5.0")
            .send()
            .await
            .map_err(|e| format!("GraphQL request failed: {}", e))?;

        let status = resp.status().as_u16();
        if status != 200 {
            if status == 401 || status == 403 {
                self.invalidate_guest_token();
            }
            let body = resp.text().await.unwrap_or_default();
            let truncated = if body.len() > 200 {
                &body[..200]
            } else {
                &body
            };
            return Err(format!("GraphQL error {}: {}", status, truncated));
        }

        resp.json::<serde_json::Value>()
            .await
            .map_err(|e| format!("failed to parse GraphQL response: {}", e))
    }

    /// Look up a user ID by username. Returns (id, name, avatar).
    pub async fn get_user_id(
        &self,
        username: &str,
    ) -> Result<(String, String, String), String> {
        let cache_key = format!("x:user:{}", username);
        if let Some(cached) = self.user_cache.get(&cache_key) {
            return Ok(cached);
        }

        let vars = format!(
            r#"{{"screen_name":"{}","withSafetyModeUserFields":true}}"#,
            username
        );
        let features = r#"{"hidden_profile_subscriptions_enabled":true,"responsive_web_graphql_exclude_directive_enabled":true,"verified_phone_label_enabled":false,"responsive_web_graphql_skip_user_profile_image_extensions_enabled":false,"responsive_web_graphql_timeline_navigation_enabled":true}"#;

        let body = self
            .graphql_request(
                "https://twitter.com/i/api/graphql/xc8f1g7BYqr6VTzTbvNlGw/UserByScreenName",
                &[("variables", &vars), ("features", features)],
            )
            .await?;

        let id = navigate_json(&body, &["data", "user", "result", "rest_id"])
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let name =
            navigate_json(&body, &["data", "user", "result", "legacy", "name"])
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
        let avatar = navigate_json(
            &body,
            &["data", "user", "result", "legacy", "profile_image_url_https"],
        )
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

        if id.is_empty() {
            return Err(format!("user not found: {}", username));
        }

        self.user_cache.set(
            cache_key,
            (id.clone(), name.clone(), avatar.clone()),
            Duration::from_secs(24 * 3600),
        );

        Ok((id, name, avatar))
    }

    /// Fetch tweets for a user, filtered after a given time.
    pub async fn get_user_tweets_after(
        &self,
        username: &str,
        after: DateTime<Utc>,
    ) -> Result<Vec<Tweet>, String> {
        let tweets = self.get_user_tweets(username, 40).await?;
        Ok(tweets.into_iter().filter(|t| t.created_at > after).collect())
    }

    /// Fetch tweets for a user via GraphQL guest API.
    pub async fn get_user_tweets(
        &self,
        username: &str,
        count: usize,
    ) -> Result<Vec<Tweet>, String> {
        let count = if count == 0 || count > 40 { 20 } else { count };

        let cache_key = format!("x:tweets:{}:{}", username, count);
        if let Some(cached) = self.cache.get(&cache_key) {
            return Ok(cached);
        }

        let (user_id, name, avatar) = self.get_user_id(username).await?;

        let vars = format!(
            r#"{{"userId":"{}","count":{},"includePromotedContent":false,"withQuickPromoteEligibilityTweetFields":false,"withVoice":false,"withV2Timeline":true}}"#,
            user_id, count
        );

        let body = self
            .graphql_request(
                "https://twitter.com/i/api/graphql/Y9WM4Id6UcGFE8Z-hbnixw/UserTweets",
                &[("variables", &vars), ("features", GRAPHQL_FEATURES)],
            )
            .await?;

        let mut tweets = Vec::new();

        // Navigate: data.user.result.timeline_v2.timeline.instructions[].entries[]
        if let Some(instructions) = navigate_json(
            &body,
            &[
                "data",
                "user",
                "result",
                "timeline_v2",
                "timeline",
                "instructions",
            ],
        )
        .and_then(|v| v.as_array())
        {
            for inst in instructions {
                if let Some(entries) = inst.get("entries").and_then(|e| e.as_array()) {
                    for entry in entries {
                        let tweet_result = navigate_json(
                            entry,
                            &["content", "itemContent", "tweet_results", "result"],
                        );
                        if let Some(tweet_map) = tweet_result {
                            let legacy = match tweet_map.get("legacy") {
                                Some(l) => l,
                                None => continue,
                            };
                            let full_text = legacy
                                .get("full_text")
                                .and_then(|v| v.as_str())
                                .unwrap_or("");
                            if full_text.is_empty() {
                                continue;
                            }
                            let created_str = legacy
                                .get("created_at")
                                .and_then(|v| v.as_str())
                                .unwrap_or("");
                            let tweet_id = legacy
                                .get("id_str")
                                .and_then(|v| v.as_str())
                                .unwrap_or("")
                                .to_string();

                            // Parse Ruby date format: "Mon Jan 02 15:04:05 +0000 2006"
                            let created = chrono::DateTime::parse_from_str(
                                created_str,
                                "%a %b %d %H:%M:%S %z %Y",
                            )
                            .map(|dt| dt.with_timezone(&Utc))
                            .unwrap_or_else(|_| Utc::now());

                            // Filter tweets with year < 2025
                            if created.format("%Y").to_string().parse::<i32>().unwrap_or(0) < 2025
                            {
                                continue;
                            }

                            tweets.push(Tweet {
                                id: tweet_id,
                                text: full_text.to_string(),
                                created_at: created,
                                author_id: user_id.clone(),
                                author_name: name.clone(),
                                author_username: username.to_string(),
                                author_avatar: avatar.clone(),
                            });
                        }
                    }
                }
            }
        }

        self.cache.set(cache_key, tweets.clone(), TWITTER_CACHE_TTL);
        Ok(tweets)
    }

    /// Get following list using paid X API.
    pub async fn get_following(
        &self,
        username: &str,
    ) -> Result<Vec<HashMap<String, String>>, String> {
        let bearer_token =
            std::env::var("X_BEARER_TOKEN").map_err(|_| "X_BEARER_TOKEN not set".to_string())?;

        // Look up user ID
        let url = format!("https://api.x.com/2/users/by/username/{}", username);
        let resp = self
            .client
            .get(&url)
            .header("Authorization", format!("Bearer {}", bearer_token))
            .send()
            .await
            .map_err(|e| format!("user lookup failed: {}", e))?;

        let body: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("failed to parse user lookup: {}", e))?;

        let user_id = body
            .get("data")
            .and_then(|d| d.get("id"))
            .and_then(|id| id.as_str())
            .ok_or_else(|| format!("user lookup failed: {}", body))?
            .to_string();

        let mut all_users = Vec::new();
        let mut next_token: Option<String> = None;

        loop {
            let mut f_url = format!(
                "https://api.x.com/2/users/{}/following?max_results=100&user.fields=name,username,profile_image_url",
                user_id
            );
            if let Some(ref token) = next_token {
                f_url.push_str(&format!("&pagination_token={}", token));
            }

            let resp = self
                .client
                .get(&f_url)
                .header("Authorization", format!("Bearer {}", bearer_token))
                .send()
                .await;

            let resp = match resp {
                Ok(r) => r,
                Err(_) => break,
            };

            let raw: serde_json::Value = match resp.json().await {
                Ok(v) => v,
                Err(_) => break,
            };

            if let Some(data) = raw.get("data").and_then(|d| d.as_array()) {
                for u in data {
                    let mut user = HashMap::new();
                    user.insert(
                        "id".to_string(),
                        u.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                    );
                    user.insert(
                        "name".to_string(),
                        u.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                    );
                    user.insert(
                        "username".to_string(),
                        u.get("username")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string(),
                    );
                    user.insert(
                        "avatar".to_string(),
                        u.get("profile_image_url")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string(),
                    );
                    all_users.push(user);
                }
            }

            next_token = raw
                .get("meta")
                .and_then(|m| m.get("next_token"))
                .and_then(|t| t.as_str())
                .map(|s| s.to_string());

            if next_token.is_none() {
                break;
            }
        }

        Ok(all_users)
    }
}

/// Navigate nested JSON by a sequence of keys.
fn navigate_json<'a>(data: &'a serde_json::Value, keys: &[&str]) -> Option<&'a serde_json::Value> {
    let mut current = data;
    for key in keys {
        current = current.get(*key)?;
    }
    Some(current)
}
