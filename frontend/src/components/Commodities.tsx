import { useState, useEffect } from 'react'
import { fetchCommodities, StockData } from '../api/client'

const COMMODITY_NAMES: Record<string, string> = {
  'GC=F': '黄金',
  'CL=F': '原油',
  'SI=F': '白银',
  'NG=F': '天然气',
  'ZC=F': '玉米',
}

const COMMODITY_ICONS: Record<string, string> = {
  'GC=F': '🥇',
  'CL=F': '🛢️',
  'SI=F': '🥈',
  'NG=F': '🔥',
  'ZC=F': '🌽',
}

const COMMODITY_UNITS: Record<string, string> = {
  'GC=F': '美元/盎司',
  'CL=F': '美元/桶',
  'SI=F': '美元/盎司',
  'NG=F': '美元/MMBtu',
  'ZC=F': '美分/蒲式耳',
}

export default function Commodities() {
  const [items, setItems] = useState<StockData[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setLoading(true)
    fetchCommodities()
      .then(r => { setItems(r.commodities); setLoading(false) })
      .catch(e => { setError(e instanceof Error ? e.message : 'Failed to load commodities'); setLoading(false) })
  }, [])

  const cardStyle: React.CSSProperties = {
    background: '#fff',
    borderRadius: 16,
    padding: '20px 24px',
    boxShadow: '0 2px 12px rgba(0,0,0,0.08)',
  }

  return (
    <div style={cardStyle}>
      <div style={{ marginBottom: 16 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#333' }}>
          🏭 大宗商品
        </h2>
      </div>

      {loading && (
        <div style={{ textAlign: 'center', color: '#aaa', padding: 20 }}>加载中...</div>
      )}
      {error && (
        <div style={{ color: '#f44336', fontSize: 13, padding: '8px 0' }}>错误: {error}</div>
      )}
      {!loading && items.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 12 }}>
          {items.map(item => {
            const isUp = item.change_percent >= 0
            const changeColor = isUp ? '#22c55e' : '#ef4444'
            const changeBg = isUp ? 'rgba(34,197,94,0.08)' : 'rgba(239,68,68,0.08)'
            const name = COMMODITY_NAMES[item.symbol] ?? item.name
            const icon = COMMODITY_ICONS[item.symbol] ?? '📦'
            const unit = COMMODITY_UNITS[item.symbol] ?? ''
            return (
              <div
                key={item.symbol}
                style={{
                  background: '#f8f9fa',
                  borderRadius: 12,
                  padding: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 20 }}>{icon}</span>
                  <div>
                    <div style={{ fontWeight: 700, color: '#333', fontSize: 15 }}>{name}</div>
                    <div style={{ fontSize: 10, color: '#aaa' }}>{item.symbol}</div>
                  </div>
                </div>
                <div style={{ fontSize: 22, fontWeight: 800, color: '#222' }}>
                  {item.price >= 100 ? item.price.toFixed(2) : item.price.toFixed(4)}
                </div>
                <div
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 4,
                    background: changeBg, borderRadius: 6, padding: '2px 8px',
                    alignSelf: 'flex-start',
                  }}
                >
                  <span style={{ color: changeColor, fontWeight: 700, fontSize: 13 }}>
                    {isUp ? '▲' : '▼'} {Math.abs(item.change_percent).toFixed(2)}%
                  </span>
                </div>
                <div style={{ fontSize: 11, color: '#aaa' }}>{unit}</div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
