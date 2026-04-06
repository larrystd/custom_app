import { useState, useEffect } from 'react'
import { fetchCryptoMarkets, CryptoData } from '../api/client'

function formatNumber(n: number): string {
  if (n >= 1e12) return (n / 1e12).toFixed(2) + 'T'
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B'
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M'
  if (n >= 1e3) return (n / 1e3).toFixed(2) + 'K'
  return n.toFixed(2)
}

function formatPrice(price: number): string {
  if (price >= 1000) return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (price >= 1) return price.toFixed(4)
  return price.toFixed(6)
}

export default function Crypto() {
  const [coins, setCoins] = useState<CryptoData[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setLoading(true)
    fetchCryptoMarkets('usd')
      .then(r => { setCoins(r.coins); setLoading(false) })
      .catch(e => { setError(e instanceof Error ? e.message : 'Failed to load crypto data'); setLoading(false) })
  }, [])

  const cardStyle: React.CSSProperties = {
    background: '#fff',
    borderRadius: 16,
    padding: '20px 24px',
    boxShadow: '0 2px 12px rgba(0,0,0,0.08)',
  }

  return (
    <div style={cardStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#333' }}>
          🪙 加密货币
        </h2>
        <span style={{ fontSize: 12, color: '#aaa' }}>vs USD</span>
      </div>

      {loading && (
        <div style={{ textAlign: 'center', color: '#aaa', padding: 20 }}>加载中...</div>
      )}
      {error && (
        <div style={{ color: '#f44336', fontSize: 13, padding: '8px 0' }}>错误: {error}</div>
      )}
      {!loading && coins.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #f0f0f0' }}>
                <th style={{ textAlign: 'left', padding: '6px 8px', color: '#999', fontWeight: 500, fontSize: 12 }}>币种</th>
                <th style={{ textAlign: 'right', padding: '6px 8px', color: '#999', fontWeight: 500, fontSize: 12 }}>价格 (USD)</th>
                <th style={{ textAlign: 'right', padding: '6px 8px', color: '#999', fontWeight: 500, fontSize: 12 }}>24h</th>
                <th style={{ textAlign: 'right', padding: '6px 8px', color: '#999', fontWeight: 500, fontSize: 12 }}>市值</th>
                <th style={{ textAlign: 'right', padding: '6px 8px', color: '#999', fontWeight: 500, fontSize: 12 }}>24h成交量</th>
              </tr>
            </thead>
            <tbody>
              {coins.map(coin => {
                const isUp = coin.price_change_percentage_24h >= 0
                const changeColor = isUp ? '#22c55e' : '#ef4444'
                return (
                  <tr key={coin.id} style={{ borderBottom: '1px solid #f8f9fa' }}>
                    <td style={{ padding: '10px 8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <img src={coin.image} alt={coin.name} style={{ width: 24, height: 24, borderRadius: '50%' }} />
                        <div>
                          <div style={{ fontWeight: 600, color: '#333' }}>{coin.symbol.toUpperCase()}</div>
                          <div style={{ fontSize: 11, color: '#999' }}>{coin.name}</div>
                        </div>
                      </div>
                    </td>
                    <td style={{ textAlign: 'right', padding: '10px 8px', fontWeight: 600, color: '#333' }}>
                      ${formatPrice(coin.current_price)}
                    </td>
                    <td style={{ textAlign: 'right', padding: '10px 8px', color: changeColor, fontWeight: 600 }}>
                      {isUp ? '+' : ''}{coin.price_change_percentage_24h.toFixed(2)}%
                    </td>
                    <td style={{ textAlign: 'right', padding: '10px 8px', color: '#555' }}>
                      ${formatNumber(coin.market_cap)}
                    </td>
                    <td style={{ textAlign: 'right', padding: '10px 8px', color: '#555' }}>
                      ${formatNumber(coin.total_volume)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
