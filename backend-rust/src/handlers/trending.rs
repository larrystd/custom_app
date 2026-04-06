use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::Json;
use serde::Deserialize;
use std::sync::Arc;

use crate::router::AppState;

#[derive(Deserialize)]
pub struct TrendingQuery {
    pub platform: Option<String>,
}

/// GET /api/trending?platform=toutiao|baidu|weibo|all
pub async fn get_trending(
    State(state): State<Arc<AppState>>,
    Query(params): Query<TrendingQuery>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let platform = params.platform.as_deref().unwrap_or("all");
    let mut result = serde_json::Map::new();

    if platform == "all" || platform == "toutiao" {
        match state.trending.get_toutiao().await {
            Ok(items) => {
                result.insert("toutiao".into(), serde_json::to_value(items).unwrap());
            }
            Err(e) => {
                result.insert(
                    "toutiao".into(),
                    serde_json::json!({ "error": e }),
                );
            }
        }
    }

    if platform == "all" || platform == "baidu" {
        match state.trending.get_baidu().await {
            Ok(items) => {
                result.insert("baidu".into(), serde_json::to_value(items).unwrap());
            }
            Err(e) => {
                result.insert(
                    "baidu".into(),
                    serde_json::json!({ "error": e }),
                );
            }
        }
    }

    if platform == "all" || platform == "google" {
        match state.trending.get_google().await {
            Ok(items) => {
                result.insert("google".into(), serde_json::to_value(items).unwrap());
            }
            Err(e) => {
                result.insert(
                    "google".into(),
                    serde_json::json!({ "error": e }),
                );
            }
        }
    }

    if platform == "all" || platform == "weibo" {
        let items = state.trending.get_weibo().await.unwrap_or_default();
        result.insert("weibo".into(), serde_json::to_value(items).unwrap());
    }

    if platform == "all" || platform == "x" {
        let items = state.trending.get_x_trends().await.unwrap_or_default();
        result.insert("x".into(), serde_json::to_value(items).unwrap());
    }

    Ok(Json(serde_json::Value::Object(result)))
}
