import { useState, useEffect, useCallback } from 'react'
import { fetchWeather, WeatherData } from '../api/client'

export default function Weather() {
  const [city, setCity] = useState('Shanghai')
  const [inputValue, setInputValue] = useState('Shanghai')
  const [data, setData] = useState<WeatherData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadWeather = useCallback(async (targetCity: string) => {
    if (!targetCity.trim()) return
    setLoading(true)
    setError(null)
    try {
      const result = await fetchWeather(targetCity)
      setData(result)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load weather')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { loadWeather(city) }, [city, loadWeather])

  const handleSearch = () => {
    if (inputValue.trim()) setCity(inputValue.trim())
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') handleSearch()
  }

  return (
    <div style={{
      background: 'linear-gradient(135deg, #1e90ff 0%, #00c6fb 100%)',
      borderRadius: 16, padding: 24, color: '#fff', minHeight: 280,
      display: 'flex', flexDirection: 'column', gap: 12,
    }}>
      <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Weather</h2>

      <div style={{ display: 'flex', gap: 8 }}>
        <input
          style={{ flex: 1, padding: '6px 12px', borderRadius: 8, border: 'none', outline: 'none', fontSize: 14 }}
          value={inputValue}
          onChange={e => setInputValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Enter city name..."
        />
        <button
          style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: 'rgba(255,255,255,0.25)', color: '#fff', cursor: 'pointer', fontWeight: 600 }}
          onClick={handleSearch}
        >
          Search
        </button>
      </div>

      {loading && <p style={{ margin: 0, opacity: 0.8 }}>Loading...</p>}
      {error && <p style={{ margin: 0, color: '#ffe0e0' }}>Error: {error}</p>}

      {data && !loading && (
        <>
          {/* Current weather */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 48 }}>{data.icon}</span>
            <div>
              <div style={{ fontSize: 42, fontWeight: 800, lineHeight: 1 }}>
                {Math.round(data.temperature)}°C
              </div>
              <div style={{ fontSize: 14, opacity: 0.85, textTransform: 'capitalize' }}>
                {data.description}
              </div>
            </div>
          </div>

          <div style={{ fontSize: 20, fontWeight: 600 }}>
            {data.city}, {data.country}
          </div>

          <div style={{
            display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8,
            background: 'rgba(255,255,255,0.15)', borderRadius: 10, padding: 12, fontSize: 13,
          }}>
            <span>Feels like</span>
            <span style={{ textAlign: 'right', fontWeight: 600 }}>{Math.round(data.feels_like)}°C</span>
            <span>Humidity</span>
            <span style={{ textAlign: 'right', fontWeight: 600 }}>{data.humidity}%</span>
            <span>Wind</span>
            <span style={{ textAlign: 'right', fontWeight: 600 }}>{data.wind_speed} m/s</span>
          </div>

          {/* 7-day forecast */}
          {data.forecast && data.forecast.length > 0 && (
            <div style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${Math.min(data.forecast.length, 7)}, 1fr)`,
              gap: 4,
              background: 'rgba(255,255,255,0.15)',
              borderRadius: 10,
              padding: '10px 8px',
            }}>
              {data.forecast.slice(0, 7).map((day, i) => (
                <div key={i} style={{ textAlign: 'center', fontSize: 11 }}>
                  <div style={{ opacity: 0.8, marginBottom: 2 }}>{day.date}</div>
                  <div style={{ fontSize: 20 }}>{day.icon}</div>
                  <div style={{ fontWeight: 700 }}>{Math.round(day.temp_max)}°</div>
                  <div style={{ opacity: 0.7 }}>{Math.round(day.temp_min)}°</div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
