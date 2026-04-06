use std::sync::Arc;

use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderValue, Request, StatusCode};
use axum::response::{IntoResponse, Json, Response};

use crate::router::AppState;
use crate::utils::auth::{generate_token, AUTH_COOKIE_NAME};

/// POST /api/login  Body: {"password":"..."}
pub async fn login(
    State(state): State<Arc<AppState>>,
    Json(req): Json<serde_json::Value>,
) -> Response {
    let password = req.get("password").and_then(|v| v.as_str()).unwrap_or("");

    if password.is_empty() {
        return (StatusCode::BAD_REQUEST, Json(serde_json::json!({"error": "password required"}))).into_response();
    }

    if generate_token(password) != state.expected_token {
        return (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"error": "wrong password"}))).into_response();
    }

    let cookie = format!(
        "{}={}; Max-Age={}; Path=/; HttpOnly",
        AUTH_COOKIE_NAME, state.expected_token, 30 * 24 * 3600
    );

    let mut resp = Json(serde_json::json!({"ok": true})).into_response();
    resp.headers_mut().insert("Set-Cookie", HeaderValue::from_str(&cookie).unwrap());
    resp
}

/// GET /api/auth/check
pub async fn check(
    State(state): State<Arc<AppState>>,
    req: Request<Body>,
) -> Response {
    let token = crate::router::get_cookie_value(&req, AUTH_COOKIE_NAME);
    if token.as_deref() == Some(&state.expected_token) {
        Json(serde_json::json!({"authenticated": true})).into_response()
    } else {
        (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"authenticated": false}))).into_response()
    }
}

/// GET /api/todos
pub async fn get_todos() -> Response {
    match std::fs::read("data/todos.json") {
        Ok(data) => (StatusCode::OK, [(axum::http::header::CONTENT_TYPE, "application/json")], data).into_response(),
        Err(_) => Json(serde_json::json!([])).into_response(),
    }
}

/// PUT /api/todos
pub async fn put_todos(body: axum::body::Bytes) -> Json<serde_json::Value> {
    let _ = std::fs::create_dir_all("data");
    let _ = std::fs::write("data/todos.json", &body);
    Json(serde_json::json!({"ok": true}))
}

/// GET /api/settings/layout
pub async fn get_layout() -> Response {
    match std::fs::read("data/layout.json") {
        Ok(data) => (StatusCode::OK, [(axum::http::header::CONTENT_TYPE, "application/json")], data).into_response(),
        Err(_) => Json(serde_json::json!({})).into_response(),
    }
}

/// PUT /api/settings/layout
pub async fn put_layout(body: axum::body::Bytes) -> Json<serde_json::Value> {
    let _ = std::fs::create_dir_all("data");
    let _ = std::fs::write("data/layout.json", &body);
    Json(serde_json::json!({"ok": true}))
}
