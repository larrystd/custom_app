use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::Json;
use serde::Deserialize;
use std::sync::Arc;

use crate::router::AppState;

#[derive(Deserialize)]
pub struct WeatherQuery {
    pub city: Option<String>,
}

/// GET /api/weather?city=London
pub async fn get_weather(
    State(state): State<Arc<AppState>>,
    Query(params): Query<WeatherQuery>,
) -> Result<Json<serde_json::Value>, (StatusCode, Json<serde_json::Value>)> {
    let city = params.city.unwrap_or_default();
    let city = city.trim();
    if city.is_empty() {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({"error": "query parameter 'city' is required"})),
        ));
    }

    match state.weather.get_weather(city).await {
        Ok(data) => Ok(Json(serde_json::to_value(data).unwrap())),
        Err(e) => Err((
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({"error": e})),
        )),
    }
}
