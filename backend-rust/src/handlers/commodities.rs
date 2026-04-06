use axum::extract::State;
use axum::http::StatusCode;
use axum::response::Json;
use std::sync::Arc;

use crate::router::AppState;

/// Hardcoded Tencent futures codes for commodities.
const COMMODITY_SYMBOLS: &[&str] = &["hf_GC", "hf_CL", "hf_SI", "hf_NG"];

/// GET /api/commodities
pub async fn get_commodities(
    State(state): State<Arc<AppState>>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let symbols: Vec<String> = COMMODITY_SYMBOLS.iter().map(|s| s.to_string()).collect();

    match state.stocks.get_multiple_quotes(&symbols).await {
        Ok(data) => Ok(Json(serde_json::json!({"commodities": data}))),
        Err(e) => Err((
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({"error": e})),
        )),
    }
}
