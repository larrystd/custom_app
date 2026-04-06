use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::Json;
use serde::Deserialize;
use std::sync::Arc;

use crate::router::AppState;

#[derive(Deserialize)]
pub struct CurrencyQuery {
    pub base: Option<String>,
}

/// GET /api/currency/rates?base=USD
pub async fn get_rates(
    State(state): State<Arc<AppState>>,
    Query(params): Query<CurrencyQuery>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let base = params.base.unwrap_or_else(|| "USD".to_string());

    match state.currency.get_rates(&base).await {
        Ok(data) => Ok(Json(serde_json::to_value(data).unwrap())),
        Err(e) => Err((
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({"error": e})),
        )),
    }
}
