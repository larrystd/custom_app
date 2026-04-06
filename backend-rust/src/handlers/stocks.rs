use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::Json;
use serde::Deserialize;
use std::sync::Arc;

use crate::router::AppState;

#[derive(Deserialize)]
pub struct QuoteQuery {
    pub symbol: Option<String>,
}

#[derive(Deserialize)]
pub struct MultiQuoteQuery {
    pub symbols: Option<String>,
}

/// GET /api/stocks/quote?symbol=AAPL
pub async fn get_quote(
    State(state): State<Arc<AppState>>,
    Query(params): Query<QuoteQuery>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let symbol = params
        .symbol
        .as_deref()
        .map(|s| s.trim())
        .unwrap_or("");

    if symbol.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({"error": "query parameter 'symbol' is required"})),
        ));
    }

    match state.stocks.get_quote(symbol).await {
        Ok(data) => Ok(Json(serde_json::to_value(data).unwrap())),
        Err(e) => Err((
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({"error": e})),
        )),
    }
}

/// GET /api/stocks/quotes?symbols=AAPL,GOOGL,MSFT
pub async fn get_multiple_quotes(
    State(state): State<Arc<AppState>>,
    Query(params): Query<MultiQuoteQuery>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let raw = params
        .symbols
        .as_deref()
        .map(|s| s.trim())
        .unwrap_or("");

    if raw.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({"error": "query parameter 'symbols' is required (comma-separated)"})),
        ));
    }

    let symbols: Vec<String> = raw.split(',').map(|s| s.trim().to_string()).collect();

    match state.stocks.get_multiple_quotes(&symbols).await {
        Ok(data) => Ok(Json(serde_json::json!({"stocks": data}))),
        Err(e) => Err((
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({"error": e})),
        )),
    }
}
