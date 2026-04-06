use std::sync::Arc;

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Json, Response};
use serde::Deserialize;

use crate::router::AppState;
use crate::services::article;
use crate::services::{ChatRequest, Message};
use crate::utils::sse::stream_to_sse;

#[derive(Deserialize)]
pub struct AnalyzeNewsRequest {
    pub url: Option<String>,
    pub title: Option<String>,
    pub model: Option<String>,
    #[serde(default)]
    pub title_only: bool,
}

/// POST /api/ai/chat
pub async fn chat(
    State(state): State<Arc<AppState>>,
    Json(req): Json<ChatRequest>,
) -> Response {
    if req.messages.is_empty() {
        return (StatusCode::BAD_REQUEST, Json(serde_json::json!({"error": "messages array cannot be empty"}))).into_response();
    }
    if req.messages.last().map(|m| m.role.as_str()) != Some("user") {
        return (StatusCode::BAD_REQUEST, Json(serde_json::json!({"error": "the last message must have role 'user'"}))).into_response();
    }

    let model = req.model.clone();
    let done = format!(r#"{{"model":"{}"}}"#, model.as_deref().unwrap_or(""));
    let stream = state.ai.stream_chat(req.messages, model);
    stream_to_sse(stream, done)
}

/// POST /api/news/analyze
pub async fn analyze_news(
    State(state): State<Arc<AppState>>,
    Json(req): Json<AnalyzeNewsRequest>,
) -> Response {
    let url = req.url.clone().unwrap_or_default();
    let title = req.title.clone().unwrap_or_default();

    if url.is_empty() && title.is_empty() {
        return (StatusCode::BAD_REQUEST, Json(serde_json::json!({"error": "url or title required"}))).into_response();
    }

    let (mut body_text, mut source) = if !req.title_only {
        article::fetch_article_content(&url, &title).await
    } else {
        (String::new(), String::new())
    };

    if source.is_empty() && !title.is_empty() {
        let snippets = article::fetch_google_snippets(&title).await;
        if snippets.len() > 100 {
            body_text = article::truncate(&snippets, 6000);
            source = "google".to_string();
        }
    }
    if source.is_empty() {
        source = "google".to_string();
    }

    let prompt = article::build_analysis_prompt(&title, &body_text, &source);
    let messages = vec![Message { role: "user".to_string(), content: prompt }];

    let model = req.model.clone();
    let done = format!(r#"{{"model":"{}"}}"#, model.as_deref().unwrap_or(""));
    let stream = state.ai.stream_chat(messages, model);
    stream_to_sse(stream, done)
}
