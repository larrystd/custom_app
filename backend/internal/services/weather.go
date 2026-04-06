package services

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"custom-app/backend/internal/cache"
	"custom-app/backend/internal/models"
)

const weatherCacheTTL = 5 * time.Minute

// WeatherService fetches weather via Open-Meteo (no API key required)
type WeatherService struct {
	httpClient *http.Client
	cache      *cache.Cache
}

func NewWeatherService() *WeatherService {
	return &WeatherService{
		httpClient: &http.Client{Timeout: 10 * time.Second},
		cache:      cache.New(),
	}
}

func (s *WeatherService) geocodeCity(city string) (float64, float64, string, string, error) {
	reqURL := fmt.Sprintf(
		"https://geocoding-api.open-meteo.com/v1/search?name=%s&count=1&language=en&format=json",
		url.QueryEscape(city),
	)
	resp, err := s.httpClient.Get(reqURL)
	if err != nil {
		return 0, 0, "", "", fmt.Errorf("geocoding request failed: %w", err)
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)

	var result struct {
		Results []struct {
			Name      string  `json:"name"`
			Country   string  `json:"country"`
			Latitude  float64 `json:"latitude"`
			Longitude float64 `json:"longitude"`
		} `json:"results"`
	}
	if err := json.Unmarshal(body, &result); err != nil || len(result.Results) == 0 {
		return 0, 0, "", "", fmt.Errorf("city not found: %s", city)
	}

	r := result.Results[0]
	return r.Latitude, r.Longitude, r.Name, r.Country, nil
}

// GetWeather fetches current weather + 7-day forecast for a city
func (s *WeatherService) GetWeather(city string) (*models.WeatherData, error) {
	key := strings.ToLower(strings.TrimSpace(city))
	if v, ok := s.cache.Get(key); ok {
		return v.(*models.WeatherData), nil
	}

	lat, lon, resolvedCity, country, err := s.geocodeCity(city)
	if err != nil {
		return nil, err
	}

	reqURL := fmt.Sprintf(
		"https://api.open-meteo.com/v1/forecast?latitude=%f&longitude=%f"+
			"&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code"+
			"&daily=temperature_2m_max,temperature_2m_min,weather_code"+
			"&timezone=auto&forecast_days=7&wind_speed_unit=ms",
		lat, lon,
	)

	resp, err := s.httpClient.Get(reqURL)
	if err != nil {
		return nil, fmt.Errorf("weather request failed: %w", err)
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)

	var raw struct {
		Current struct {
			Temperature  float64 `json:"temperature_2m"`
			ApparentTemp float64 `json:"apparent_temperature"`
			Humidity     int     `json:"relative_humidity_2m"`
			WindSpeed    float64 `json:"wind_speed_10m"`
			WeatherCode  int     `json:"weather_code"`
		} `json:"current"`
		Daily struct {
			Time        []string  `json:"time"`
			TempMax     []float64 `json:"temperature_2m_max"`
			TempMin     []float64 `json:"temperature_2m_min"`
			WeatherCode []int     `json:"weather_code"`
		} `json:"daily"`
	}
	if err := json.Unmarshal(body, &raw); err != nil {
		return nil, fmt.Errorf("failed to parse weather response: %w", err)
	}

	forecast := make([]models.DailyForecast, 0, len(raw.Daily.Time))
	for i, date := range raw.Daily.Time {
		label := date
		if t, err := time.Parse("2006-01-02", date); err == nil {
			label = t.Format("Mon 1/2")
		}
		code := 0
		if i < len(raw.Daily.WeatherCode) {
			code = raw.Daily.WeatherCode[i]
		}
		maxT, minT := 0.0, 0.0
		if i < len(raw.Daily.TempMax) {
			maxT = raw.Daily.TempMax[i]
		}
		if i < len(raw.Daily.TempMin) {
			minT = raw.Daily.TempMin[i]
		}
		forecast = append(forecast, models.DailyForecast{
			Date:    label,
			TempMax: maxT,
			TempMin: minT,
			Icon:    weatherCodeToIcon(code),
			Desc:    weatherCodeToDescription(code),
		})
	}

	data := &models.WeatherData{
		City:        resolvedCity,
		Country:     country,
		Temperature: raw.Current.Temperature,
		FeelsLike:   raw.Current.ApparentTemp,
		Humidity:    raw.Current.Humidity,
		WindSpeed:   raw.Current.WindSpeed,
		Description: weatherCodeToDescription(raw.Current.WeatherCode),
		Icon:        weatherCodeToIcon(raw.Current.WeatherCode),
		Forecast:    forecast,
	}

	s.cache.Set(key, data, weatherCacheTTL)
	return data, nil
}

func weatherCodeToDescription(code int) string {
	switch {
	case code == 0:
		return "Clear sky"
	case code <= 3:
		return "Partly cloudy"
	case code <= 9:
		return "Foggy"
	case code <= 29:
		return "Rain"
	case code <= 39:
		return "Snow"
	case code <= 59:
		return "Drizzle"
	case code <= 69:
		return "Rain"
	case code <= 79:
		return "Snow"
	case code <= 84:
		return "Rain showers"
	case code <= 99:
		return "Thunderstorm"
	default:
		return "Unknown"
	}
}

func weatherCodeToIcon(code int) string {
	switch {
	case code == 0:
		return "☀️"
	case code <= 3:
		return "⛅"
	case code <= 9:
		return "🌫️"
	case code <= 39:
		return "🌧️"
	case code <= 69:
		return "🌨️"
	case code <= 84:
		return "🌦️"
	case code <= 99:
		return "⛈️"
	default:
		return "🌡️"
	}
}
