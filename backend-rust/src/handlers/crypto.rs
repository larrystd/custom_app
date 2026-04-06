use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::Json;
use serde::Deserialize;
use std::sync::Arc;

use crate::router::AppState;

#[derive(Deserialize)]
pub struct CryptoQuery {
    pub currency: Option<String>,
}

/// GET /api/crypto/markets?currency=usd
pub async fn get_markets(
    State(state): State<Arc<AppState>>,
    Query(params): Query<CryptoQuery>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let currency = params.currency.unwrap_or_else(|| "usd".to_string());

    match state.crypto.get_markets(&currency).await {
        Ok(data) => Ok(Json(serde_json::json!({"coins": data}))),
        Err(e) => Err((
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({"error": e})),
        )),
    }
}
