use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Json, Response};
use chrono::Utc;
use serde::{Deserialize, Serialize};

use crate::router::AppState;
use crate::services::twitter::Tweet;
use crate::services::Message;
use crate::utils::sse::stream_to_sse;

const FOLLOWING_FILE: &str = "data/x_following.json";
const TIMELINE_FILE: &str = "data/x_timeline_cache.json";
const X_OWNER_USERNAME: &str = "ilarrykong";

#[derive(Debug, Clone, serde::Serialize, Deserialize)]
pub struct FollowingUser {
    pub username: String,
    pub name: String,
    #[serde(default)]
    pub avatar: String,
}

/// Cached timeline persisted to disk
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CachedTimeline {
    pub updated_at: String,
    pub users: std::collections::HashMap<String, CachedUserTweets>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CachedUserTweets {
    pub name: String,
    pub avatar: String,
    pub tweets: Vec<Tweet>,
}

#[derive(Deserialize)]
pub struct TimelineQuery {
    pub period: Option<String>,
}

#[derive(Deserialize)]
pub struct UserTweetsQuery {
    pub username: Option<String>,
    pub period: Option<String>,
}

#[derive(Deserialize)]
pub struct SummarizeRequest {
    pub username: String,
    #[serde(default)]
    pub model: Option<String>,
}

fn load_following_users() -> Vec<FollowingUser> {
    let data = match std::fs::read_to_string(FOLLOWING_FILE) {
        Ok(d) => d,
        Err(_) => return Vec::new(),
    };

    let trimmed = data.trim();
    // Detect format: string array vs object array
    // If content after '[' starts with '"', it's a string array
    let inner = trimmed.trim_start_matches('[').trim();
    if trimmed.starts_with('[') && inner.starts_with('"') {
        // Old format: string array
        if let Ok(usernames) = serde_json::from_str::<Vec<String>>(trimmed) {
            return usernames
                .into_iter()
                .filter(|u| !u.is_empty())
                .map(|u| FollowingUser {
                    name: u.clone(),
                    username: u,
                    avatar: String::new(),
                })
                .collect();
        }
    }

    // New format: object array
    serde_json::from_str::<Vec<FollowingUser>>(trimmed).unwrap_or_default()
}

/// GET /api/twitter/following
pub async fn get_following(
    State(_state): State<Arc<AppState>>,
) -> Json<serde_json::Value> {
    let users = load_following_users();
    let count = users.len();
    Json(serde_json::json!({"users": users, "count": count}))
}

/// GET /api/twitter/timeline?period=week
pub async fn get_timeline(
    State(_state): State<Arc<AppState>>,
    Query(params): Query<TimelineQuery>,
) -> Json<serde_json::Value> {
    let data = match std::fs::read_to_string(TIMELINE_FILE) {
        Ok(d) => d,
        Err(_) => {
            return Json(serde_json::json!({"updated_at": "", "users": []}));
        }
    };

    let cached: CachedTimeline = match serde_json::from_str(&data) {
        Ok(c) => c,
        Err(_) => {
            return Json(serde_json::json!({"error": "cache corrupted"}));
        }
    };

    let period = params.period.as_deref().unwrap_or("week");
    let after = period_to_time(period);

    #[derive(Serialize)]
    struct UserEntry {
        username: String,
        name: String,
        avatar: String,
        count: usize,
        tweets: Vec<Tweet>,
    }

    let mut entries: Vec<UserEntry> = Vec::new();
    for (username, ut) in &cached.users {
        let filtered: Vec<Tweet> = ut
            .tweets
            .iter()
            .filter(|t| t.created_at > after)
            .cloned()
            .collect();
        if !filtered.is_empty() {
            entries.push(UserEntry {
                username: username.clone(),
                name: ut.name.clone(),
                avatar: ut.avatar.clone(),
                count: filtered.len(),
                tweets: filtered,
            });
        }
    }

    Json(serde_json::json!({
        "updated_at": cached.updated_at,
        "users": entries,
    }))
}

/// Start background tweet fetching every 30 minutes.
pub fn start_background_fetch_tweets(state: Arc<AppState>) {
    tokio::spawn(async move {
        // Initial fetch
        fetch_all_tweets(&state).await;
        // Then every 30 minutes
        let mut interval = tokio::time::interval(Duration::from_secs(30 * 60));
        interval.tick().await; // skip the first immediate tick (already fetched)
        loop {
            interval.tick().await;
            fetch_all_tweets(&state).await;
        }
    });
}

async fn fetch_all_tweets(state: &AppState) {
    let users = load_following_users();
    if users.is_empty() {
        tracing::info!("[Twitter] No following users, skipping tweet fetch");
        return;
    }

    tracing::info!("[Twitter] Fetching tweets for {} users...", users.len());
    let mut result = CachedTimeline {
        updated_at: Utc::now().to_rfc3339(),
        users: std::collections::HashMap::new(),
    };

    for u in &users {
        match state.twitter.get_user_tweets(&u.username, 40).await {
            Ok(tweets) => {
                if !tweets.is_empty() {
                    result.users.insert(
                        u.username.clone(),
                        CachedUserTweets {
                            name: u.name.clone(),
                            avatar: u.avatar.clone(),
                            tweets,
                        },
                    );
                }
            }
            Err(e) => {
                tracing::warn!("[Twitter] Failed to fetch tweets for @{}: {}", u.username, e);
            }
        }
        // Small delay to avoid rate limiting
        tokio::time::sleep(Duration::from_secs(2)).await;
    }

    let _ = std::fs::create_dir_all("data");
    if let Ok(data) = serde_json::to_string_pretty(&result) {
        let _ = std::fs::write(TIMELINE_FILE, data);
    }
    tracing::info!("[Twitter] Cached tweets for {} users", result.users.len());
}

/// POST /api/twitter/sync
pub async fn sync_following(
    State(state): State<Arc<AppState>>,
) -> Json<serde_json::Value> {
    tracing::info!("[Twitter] Syncing following list...");

    match state.twitter.get_following(X_OWNER_USERNAME).await {
        Ok(users) => {
            let follow_list: Vec<FollowingUser> = users
                .iter()
                .map(|u| FollowingUser {
                    username: u.get("username").cloned().unwrap_or_default(),
                    name: u.get("name").cloned().unwrap_or_default(),
                    avatar: u.get("avatar").cloned().unwrap_or_default(),
                })
                .collect();

            // Ensure data directory exists
            let _ = std::fs::create_dir_all("data");
            if let Ok(data) = serde_json::to_string_pretty(&follow_list) {
                let _ = std::fs::write(FOLLOWING_FILE, data);
            }
            tracing::info!("[Twitter] Synced {} users", follow_list.len());

            let count = follow_list.len();
            Json(serde_json::json!({"users": follow_list, "count": count}))
        }
        Err(e) => {
            tracing::error!("[Twitter] Sync failed: {}", e);
            let users = load_following_users();
            let count = users.len();
            Json(serde_json::json!({"users": users, "count": count, "error": e}))
        }
    }
}

/// GET /api/twitter/user-tweets?username=xxx&period=day|3day|week|month
pub async fn get_user_tweets(
    State(state): State<Arc<AppState>>,
    Query(params): Query<UserTweetsQuery>,
) -> Response {
    let username = match params.username.as_deref() {
        Some(u) if !u.trim().is_empty() => u.trim().to_string(),
        _ => {
            return (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({"error": "username required"})),
            )
                .into_response()
        }
    };

    let period = params.period.as_deref().unwrap_or("week");
    let after = period_to_time(period);

    match state.twitter.get_user_tweets_after(&username, after).await {
        Ok(tweets) => {
            let total = tweets.len();
            Json(serde_json::json!({"tweets": tweets, "total": total})).into_response()
        }
        Err(e) => {
            if e.contains("429") {
                Json(serde_json::json!({"tweets": [], "total": 0, "rate_limited": true}))
                    .into_response()
            } else {
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(serde_json::json!({"error": e})),
                )
                    .into_response()
            }
        }
    }
}

fn period_to_time(period: &str) -> chrono::DateTime<Utc> {
    let now = Utc::now();
    match period {
        "day" => now - chrono::Duration::hours(24),
        "3day" => now - chrono::Duration::hours(3 * 24),
        "week" => now - chrono::Duration::hours(7 * 24),
        "month" => now - chrono::Duration::hours(30 * 24),
        _ => now - chrono::Duration::hours(7 * 24),
    }
}

/// POST /api/twitter/summarize
pub async fn summarize_tweets(
    State(state): State<Arc<AppState>>,
    Json(req): Json<SummarizeRequest>,
) -> Response {
    let username = req.username.clone();
    let model = req.model.clone();

    // Fetch tweets
    let tweets = match state.twitter.get_user_tweets(&username, 20).await {
        Ok(t) => t,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({"error": e})),
            )
                .into_response()
        }
    };

    if tweets.is_empty() {
        return Json(serde_json::json!({"error": "no tweets found"})).into_response();
    }

    let mut sb = format!(
        "请对以下 @{} 的推文按天进行总结分析。\n\n",
        username
    );
    sb.push_str("要求：\n");
    sb.push_str("1. 按日期分组（## YYYY-MM-DD）\n");
    sb.push_str("2. 每天的推文用bullet list总结要点\n");
    sb.push_str("3. 最后给出整体观察（这个人近期关注什么话题、态度如何）\n\n");
    sb.push_str("---\n\n推文列表：\n\n");

    for t in &tweets {
        let date = t.created_at.format("%Y-%m-%d %H:%M");
        sb.push_str(&format!("[{}] {}\n\n", date, t.text));
    }

    let messages = vec![Message {
        role: "user".to_string(),
        content: sb,
    }];

    let done = format!(r#"{{"model":"{}"}}"#, model.as_deref().unwrap_or(""));
    let stream = state.ai.stream_chat(messages, model);
    stream_to_sse(stream, done)
}
