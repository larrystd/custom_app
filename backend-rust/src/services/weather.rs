use std::time::Duration;

use serde::Deserialize;

use crate::cache::Cache;
use crate::models::{DailyForecast, WeatherData};

const WEATHER_CACHE_TTL: Duration = Duration::from_secs(5 * 60);

/// WeatherService fetches weather via Open-Meteo (no API key required).
#[derive(Clone)]
pub struct WeatherService {
    client: reqwest::Client,
    cache: Cache<WeatherData>,
}

#[derive(Deserialize)]
struct GeoResult {
    name: String,
    country: String,
    latitude: f64,
    longitude: f64,
}

#[derive(Deserialize)]
struct GeoResponse {
    #[serde(default)]
    results: Vec<GeoResult>,
}

#[derive(Deserialize)]
struct CurrentWeather {
    temperature_2m: f64,
    apparent_temperature: f64,
    relative_humidity_2m: i32,
    wind_speed_10m: f64,
    weather_code: i32,
}

#[derive(Deserialize)]
struct DailyWeather {
    time: Vec<String>,
    temperature_2m_max: Vec<f64>,
    temperature_2m_min: Vec<f64>,
    weather_code: Vec<i32>,
}

#[derive(Deserialize)]
struct ForecastResponse {
    current: CurrentWeather,
    daily: DailyWeather,
}

impl WeatherService {
    pub fn new(client: reqwest::Client) -> Self {
        Self {
            client,
            cache: Cache::new(),
        }
    }

    async fn geocode_city(&self, city: &str) -> Result<(f64, f64, String, String), String> {
        let url = format!(
            "https://geocoding-api.open-meteo.com/v1/search?name={}&count=1&language=en&format=json",
            urlencoding::encode(city)
        );
        let resp = self
            .client
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("geocoding request failed: {}", e))?;

        let geo: GeoResponse = resp
            .json()
            .await
            .map_err(|e| format!("failed to parse geocoding response: {}", e))?;

        let r = geo
            .results
            .into_iter()
            .next()
            .ok_or_else(|| format!("city not found: {}", city))?;

        Ok((r.latitude, r.longitude, r.name, r.country))
    }

    /// Fetch current weather + 7-day forecast for a city.
    pub async fn get_weather(&self, city: &str) -> Result<WeatherData, String> {
        let key = city.trim().to_lowercase();
        if let Some(cached) = self.cache.get(&key) {
            return Ok(cached);
        }

        let (lat, lon, resolved_city, country) = self.geocode_city(city).await?;

        let url = format!(
            "https://api.open-meteo.com/v1/forecast?latitude={}&longitude={}\
             &current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code\
             &daily=temperature_2m_max,temperature_2m_min,weather_code\
             &timezone=auto&forecast_days=7&wind_speed_unit=ms",
            lat, lon
        );

        let resp = self
            .client
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("weather request failed: {}", e))?;

        let raw: ForecastResponse = resp
            .json()
            .await
            .map_err(|e| format!("failed to parse weather response: {}", e))?;

        let mut forecast = Vec::with_capacity(raw.daily.time.len());
        for (i, date) in raw.daily.time.iter().enumerate() {
            let label = chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d")
                .map(|d| d.format("%a %-m/%-d").to_string())
                .unwrap_or_else(|_| date.clone());

            let code = raw.daily.weather_code.get(i).copied().unwrap_or(0);
            let max_t = raw.daily.temperature_2m_max.get(i).copied().unwrap_or(0.0);
            let min_t = raw.daily.temperature_2m_min.get(i).copied().unwrap_or(0.0);

            forecast.push(DailyForecast {
                date: label,
                temp_max: max_t,
                temp_min: min_t,
                icon: weather_code_to_icon(code),
                desc: weather_code_to_description(code),
            });
        }

        let data = WeatherData {
            city: resolved_city,
            country,
            temperature: raw.current.temperature_2m,
            feels_like: raw.current.apparent_temperature,
            humidity: raw.current.relative_humidity_2m,
            wind_speed: raw.current.wind_speed_10m,
            description: weather_code_to_description(raw.current.weather_code),
            icon: weather_code_to_icon(raw.current.weather_code),
            forecast,
        };

        self.cache.set(key, data.clone(), WEATHER_CACHE_TTL);
        Ok(data)
    }
}

fn weather_code_to_description(code: i32) -> String {
    match code {
        0 => "Clear sky",
        1..=3 => "Partly cloudy",
        4..=9 => "Foggy",
        10..=29 => "Rain",
        30..=39 => "Snow",
        40..=59 => "Drizzle",
        60..=69 => "Rain",
        70..=79 => "Snow",
        80..=84 => "Rain showers",
        85..=99 => "Thunderstorm",
        _ => "Unknown",
    }
    .to_string()
}

fn weather_code_to_icon(code: i32) -> String {
    match code {
        0 => "\u{2600}\u{fe0f}",
        1..=3 => "\u{26c5}",
        4..=9 => "\u{1f32b}\u{fe0f}",
        10..=39 => "\u{1f327}\u{fe0f}",
        40..=69 => "\u{1f328}\u{fe0f}",
        70..=84 => "\u{1f326}\u{fe0f}",
        85..=99 => "\u{26c8}\u{fe0f}",
        _ => "\u{1f321}\u{fe0f}",
    }
    .to_string()
}
