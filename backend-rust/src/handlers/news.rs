use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::Json;
use serde::Deserialize;
use std::sync::Arc;

use crate::router::AppState;

#[derive(Deserialize)]
pub struct HeadlinesQuery {
    pub category: Option<String>,
    pub country: Option<String>,
    pub page_size: Option<usize>,
}

#[derive(Deserialize)]
pub struct SearchQuery {
    pub q: Option<String>,
    pub page_size: Option<usize>,
}

/// GET /api/news/headlines?category=technology&country=us&page_size=10
pub async fn get_top_headlines(
    State(state): State<Arc<AppState>>,
    Query(params): Query<HeadlinesQuery>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let category = params.category.as_deref().unwrap_or("");
    let country = params.country.as_deref().unwrap_or("");
    let page_size = params.page_size.unwrap_or(10);

    match state.news.get_top_headlines(category, country, page_size).await {
        Ok(data) => Ok(Json(serde_json::to_value(data).unwrap())),
        Err(e) => Err((
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e })),
        )),
    }
}

/// GET /api/news/search?q=bitcoin&page_size=10
pub async fn search_news(
    State(state): State<Arc<AppState>>,
    Query(params): Query<SearchQuery>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let query = match &params.q {
        Some(q) if !q.is_empty() => q.as_str(),
        _ => {
            return Err((
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({ "error": "query parameter 'q' is required" })),
            ));
        }
    };

    let page_size = params.page_size.unwrap_or(10);

    match state.news.search_news(query, page_size).await {
        Ok(data) => Ok(Json(serde_json::to_value(data).unwrap())),
        Err(e) => Err((
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e })),
        )),
    }
}
