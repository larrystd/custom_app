use std::sync::Arc;

use axum::extract::State;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;

use crate::router::AppState;
use crate::services::Message;
use crate::utils::sse::stream_to_sse;

#[derive(Deserialize)]
pub struct BriefRequest {
    #[serde(default)]
    pub city: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
}

/// POST /api/ai/brief
pub async fn generate_brief(
    State(state): State<Arc<AppState>>,
    Json(req): Json<BriefRequest>,
) -> Response {
    let city = req.city.as_deref().unwrap_or("Shanghai");
    let model = req.model.clone();

    let date_str = chrono::Local::now().format("%Y年%m月%d日").to_string();
    let mut sb = format!("今天是 {}，请根据以下实时数据生成一份简洁的中文早报：\n\n", date_str);

    // Weather
    if let Ok(weather) = state.weather.get_weather(city).await {
        sb.push_str(&format!("## 天气（{}, {}）\n", weather.city, weather.country));
        sb.push_str(&format!(
            "当前温度: {:.1}°C，体感 {:.1}°C，湿度 {}%，风速 {:.1} m/s\n",
            weather.temperature, weather.feels_like, weather.humidity, weather.wind_speed
        ));
        sb.push_str(&format!("天气状况: {} {}\n\n", weather.icon, weather.description));
    }

    // Stocks
    let stock_symbols: Vec<String> = ["SPY", "QQQ", "000001.SS", "399001.SZ"]
        .iter().map(|s| s.to_string()).collect();
    if let Ok(stocks) = state.stocks.get_multiple_quotes(&stock_symbols).await {
        if !stocks.is_empty() {
            sb.push_str("## 主要股市行情\n");
            for s in &stocks {
                let sign = if s.change < 0.0 { "" } else { "+" };
                sb.push_str(&format!(
                    "- {} ({}): {:.2} {}{:.2} ({:.2}%)\n",
                    s.name, s.symbol, s.price, sign, s.change, s.change_percent
                ));
            }
            sb.push('\n');
        }
    }

    // News
    if let Ok(news) = state.news.get_top_headlines("general", "us", 8).await {
        if !news.articles.is_empty() {
            sb.push_str("## 今日要闻\n");
            for (i, article) in news.articles.iter().take(8).enumerate() {
                sb.push_str(&format!("{}. {}\n", i + 1, article.title));
            }
            sb.push('\n');
        }
    }

    sb.push_str("---\n请基于以上信息，生成一份简洁、有见地的中文早报，包含天气提示、市场简析和重要新闻摘要，约300字。");

    let messages = vec![Message { role: "user".to_string(), content: sb }];
    let stream = state.ai.stream_chat(messages, model);
    stream_to_sse(stream, r#"{"done":true}"#.to_string())
}
