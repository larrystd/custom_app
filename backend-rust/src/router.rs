use std::sync::Arc;

use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderValue, Method, Request, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Json, Response};
use axum::routing::{delete, get, post, put};
use axum::Router;
use tower_http::cors::CorsLayer;
use tower_http::services::{ServeDir, ServeFile};

use crate::handlers;
use crate::services::{
    AIService, CryptoService, CurrencyService, NewsService, StocksService, TrendingService,
    TwitterService, WeatherService,
};
use crate::utils::auth::AUTH_COOKIE_NAME;

#[derive(Clone)]
pub struct AppState {
    pub weather: Arc<WeatherService>,
    pub stocks: Arc<StocksService>,
    pub news: Arc<NewsService>,
    pub ai: Arc<AIService>,
    pub currency: Arc<CurrencyService>,
    pub crypto: Arc<CryptoService>,
    pub trending: Arc<TrendingService>,
    pub twitter: Arc<TwitterService>,
    pub expected_token: String,
}

/// Extract auth token from cookies header.
pub fn get_cookie_value(req: &Request<Body>, name: &str) -> Option<String> {
    let cookie_header = req.headers().get("cookie")?.to_str().ok()?;
    for part in cookie_header.split(';') {
        let part = part.trim();
        if let Some(val) = part.strip_prefix(&format!("{}=", name)) {
            return Some(val.to_string());
        }
    }
    None
}

async fn auth_middleware(
    State(state): State<Arc<AppState>>,
    req: Request<Body>,
    next: Next,
) -> Response {
    let path = req.uri().path().to_string();

    // Skip auth for public routes
    if path == "/api/login" || path == "/api/auth/check" || path == "/health" {
        return next.run(req).await;
    }
    if path.starts_with("/assets/")
        || path == "/favicon.ico"
        || path == "/manifest.json"
        || path == "/sw.js"
        || path == "/icon-192.png"
        || path == "/icon-512.png"
    {
        return next.run(req).await;
    }

    let token = get_cookie_value(&req, AUTH_COOKIE_NAME);
    if token.as_deref() != Some(&state.expected_token) {
        if path.starts_with("/api/") {
            return (StatusCode::UNAUTHORIZED, Json(serde_json::json!({"error": "unauthorized"}))).into_response();
        }
        return next.run(req).await;
    }

    next.run(req).await
}

pub fn build_router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin([
            "http://localhost:3000".parse::<HeaderValue>().unwrap(),
            "http://localhost:5173".parse::<HeaderValue>().unwrap(),
            "https://47.98.54.75".parse::<HeaderValue>().unwrap(),
        ])
        .allow_methods([Method::GET, Method::POST, Method::PUT, Method::DELETE, Method::OPTIONS])
        .allow_headers([
            axum::http::header::CONTENT_TYPE,
            axum::http::header::AUTHORIZATION,
            "X-Requested-With".parse().unwrap(),
        ])
        .allow_credentials(true);

    let api = Router::new()
        // Auth
        .route("/login", post(handlers::auth::login))
        .route("/auth/check", get(handlers::auth::check))
        // Weather
        .route("/weather", get(handlers::weather::get_weather))
        // Stocks
        .route("/stocks/quote", get(handlers::stocks::get_quote))
        .route("/stocks/quotes", get(handlers::stocks::get_multiple_quotes))
        // News
        .route("/news/headlines", get(handlers::news::get_top_headlines))
        .route("/news/search", get(handlers::news::search_news))
        // AI
        .route("/ai/chat", post(handlers::ai::chat))
        .route("/news/analyze", post(handlers::ai::analyze_news))
        .route("/ai/brief", post(handlers::brief::generate_brief))
        // Currency & Crypto
        .route("/currency/rates", get(handlers::currency::get_rates))
        .route("/crypto/markets", get(handlers::crypto::get_markets))
        .route("/commodities", get(handlers::commodities::get_commodities))
        // Trending
        .route("/trending", get(handlers::trending::get_trending))
        // Twitter
        .route("/twitter/following", get(handlers::twitter::get_following))
        .route("/twitter/timeline", get(handlers::twitter::get_timeline))
        .route("/twitter/sync", post(handlers::twitter::sync_following))
        .route("/twitter/user-tweets", get(handlers::twitter::get_user_tweets))
        .route("/twitter/summarize", post(handlers::twitter::summarize_tweets))
        // Persistence
        .route("/todos", get(handlers::auth::get_todos))
        .route("/todos", put(handlers::auth::put_todos))
        .route("/settings/layout", get(handlers::auth::get_layout))
        .route("/settings/layout", put(handlers::auth::put_layout))
        // Notes
        .route("/notes", get(handlers::notes::list_notes))
        .route("/notes", post(handlers::notes::save_note))
        .route("/notes/upload", post(handlers::notes::upload_note))
        .route("/notes/{name}", get(handlers::notes::get_note))
        .route("/notes/{name}", delete(handlers::notes::delete_note))
        .route("/notes-raw/{name}", get(handlers::notes::raw_note));

    let health = Router::new().route(
        "/health",
        get(|| async {
            Json(serde_json::json!({"status": "ok", "time": chrono::Utc::now().to_rfc3339()}))
        }),
    );

    let spa_fallback = ServeDir::new("dist").fallback(ServeFile::new("dist/index.html"));
    let shared_state = Arc::new(state);

    Router::new()
        .nest("/api", api)
        .merge(health)
        .fallback_service(spa_fallback)
        .layer(middleware::from_fn_with_state(shared_state.clone(), auth_middleware))
        .layer(cors)
        .with_state(shared_state)
}
