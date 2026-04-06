mod cache;
mod handlers;
mod models;
mod router;
mod services;
mod utils;

use std::net::SocketAddr;
use std::sync::Arc;

use router::AppState;
use services::{
    AIService, CryptoService, CurrencyService, NewsService, StocksService, TrendingService,
    TwitterService, WeatherService,
};

#[tokio::main]
async fn main() {
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let _ = dotenvy::dotenv();
    tracing_subscriber::fmt::init();

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .expect("failed to build reqwest client");

    let auth_password = std::env::var("AUTH_PASSWORD").unwrap_or_else(|_| "kongrui".to_string());
    let expected_token = utils::auth::generate_token(&auth_password);

    let state = AppState {
        weather: Arc::new(WeatherService::new(client.clone())),
        stocks: Arc::new(StocksService::new(client.clone())),
        news: Arc::new(NewsService::new(client.clone())),
        ai: Arc::new(AIService::new(client.clone())),
        currency: Arc::new(CurrencyService::new(client.clone())),
        crypto: Arc::new(CryptoService::new(client.clone())),
        trending: Arc::new(TrendingService::new(client.clone())),
        twitter: Arc::new(TwitterService::new(client)),
        expected_token,
    };

    handlers::twitter::start_background_fetch_tweets(Arc::new(state.clone()));

    let app = router::build_router(state);

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(8080);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));

    let tls_cert = std::env::var("TLS_CERT").ok();
    let tls_key = std::env::var("TLS_KEY").ok();

    match (tls_cert, tls_key) {
        (Some(cert), Some(key)) => {
            tracing::info!("Starting HTTPS server on {}", addr);
            let config = axum_server::tls_rustls::RustlsConfig::from_pem_file(&cert, &key)
                .await
                .expect("failed to load TLS cert/key");
            axum_server::bind_rustls(addr, config)
                .serve(app.into_make_service())
                .await
                .expect("HTTPS server failed");
        }
        _ => {
            tracing::info!("Starting HTTP server on {}", addr);
            let listener = tokio::net::TcpListener::bind(addr).await.expect("failed to bind");
            axum::serve(listener, app.into_make_service()).await.expect("HTTP server failed");
        }
    }
}
