package models

// DailyForecast holds one day's forecast
type DailyForecast struct {
	Date    string  `json:"date"`
	TempMax float64 `json:"temp_max"`
	TempMin float64 `json:"temp_min"`
	Icon    string  `json:"icon"`
	Desc    string  `json:"desc"`
}

// WeatherData holds the processed weather information returned to the client
type WeatherData struct {
	City        string          `json:"city"`
	Country     string          `json:"country"`
	Temperature float64         `json:"temperature"` // Celsius
	FeelsLike   float64         `json:"feels_like"`  // Celsius
	Humidity    int             `json:"humidity"`    // percent
	Description string          `json:"description"`
	Icon        string          `json:"icon"`       // emoji
	WindSpeed   float64         `json:"wind_speed"` // m/s
	Forecast    []DailyForecast `json:"forecast"`
}
