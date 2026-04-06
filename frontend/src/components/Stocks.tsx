import { useState, useEffect } from 'react'
import { fetchMultipleQuotes, StockData } from '../api/client'

const INDEX_SYMBOLS = ['s_sh000001', 's_sz399001', 's_sz399006', 's_hkHSI', 'usDJI', 'usINX', 'usIXIC']
const DEFAULT_SYMBOLS = ['AAPL', 'NVDA', 'MSFT', '600519.SS', '0700.HK', '9988.HK']

const MODELS = [
  { id: 'qwen3.5-flash',  label: 'Flash ⚡' },
  { id: 'qwen3.5-plus',   label: '3.5 Plus' },
  { id: 'qwen3.6-plus',   label: '3.6 Plus' },
  { id: 'qwen3-max',      label: 'Max' },
  { id: 'qwen-turbo',     label: 'Turbo' },
]

interface Props {
  onAnalyze?: (stock: StockData, model: string) => void
}

export default function Stocks({ onAnalyze }: Props) {
  const [indices, setIndices] = useState<StockData[]>([])
  const [stocks, setStocks] = useState<StockData[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [inputValue, setInputValue] = useState(DEFAULT_SYMBOLS.join(', '))
  const [symbols, setSymbols] = useState<string[]>(DEFAULT_SYMBOLS)
  const [aiModel, setAiModel] = useState('qwen3.5-plus')

  // Load indices
  useEffect(() => {
    fetchMultipleQuotes(INDEX_SYMBOLS)
      .then(r => setIndices(r.stocks ?? []))
      .catch(() => {})
  }, [])

  // Load stocks
  useEffect(() => {
    setLoading(true)
    setError(null)
    fetchMultipleQuotes(symbols)
      .then(r => { setStocks(r.stocks ?? []); setLoading(false) })
      .catch(err => { setError(err instanceof Error ? err.message : 'Failed'); setLoading(false) })
  }, [symbols])

  const handleSearch = () => {
    const parsed = inputValue.split(',').map(s => s.trim().toUpperCase()).filter(Boolean)
    if (parsed.length > 0) setSymbols(parsed)
  }

  const formatPrice = (price: number, currency: string): string => {
    const sym = currency === 'CNY' ? '¥' : currency === 'HKD' ? 'HK$' : '$'
    return `${sym}${price.toFixed(2)}`
  }

  const formatMarketCap = (n: number, currency: string): string => {
    const sym = currency === 'CNY' ? '¥' : currency === 'HKD' ? 'HK$' : '$'
    if (n >= 1e12) return `${sym}${(n / 1e12).toFixed(2)}T`
    if (n >= 1e9) return `${sym}${(n / 1e9).toFixed(2)}B`
    if (n >= 1e8) return `${sym}${(n / 1e8).toFixed(2)}亿`
    return n > 0 ? `${sym}${n.toFixed(0)}` : ''
  }

  return (
    <div style={{
      background: '#1a1a2e', borderRadius: 16, padding: 20,
      color: '#e0e0e0', display: 'flex', flexDirection: 'column', gap: 12,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#fff' }}>Stocks</h2>
        <select
          value={aiModel}
          onChange={e => setAiModel(e.target.value)}
          style={{
            padding: '3px 6px', borderRadius: 6, border: '1px solid #333',
            fontSize: 11, color: '#ccc', background: '#16213e', cursor: 'pointer',
          }}
        >
          {MODELS.map(m => (
            <option key={m.id} value={m.id}>{m.label}</option>
          ))}
        </select>
      </div>

      {/* Indices — compact grid */}
      {indices.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(100px, 1fr))', gap: 6 }}>
          {indices.map(idx => {
            const up = idx.change_percent >= 0
            const color = up ? '#4caf50' : '#f44336'
            return (
              <div key={idx.symbol} style={{
                background: '#16213e', borderRadius: 8, padding: '8px 10px',
                display: 'flex', flexDirection: 'column', gap: 2,
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ fontSize: 11, color: '#999', fontWeight: 600 }}>{idx.name}</div>
                  {onAnalyze && (
                    <button
                      onClick={() => onAnalyze(idx, aiModel)}
                      style={{
                        fontSize: 8, padding: '1px 4px', borderRadius: 4,
                        border: '1px solid #667eea', background: 'transparent',
                        color: '#667eea', cursor: 'pointer', whiteSpace: 'nowrap',
                      }}
                    >
                      AI分析
                    </button>
                  )}
                </div>
                <div style={{ fontSize: 15, fontWeight: 700, color: '#fff' }}>{idx.price.toFixed(2)}</div>
                <div style={{ fontSize: 11, fontWeight: 600, color }}>
                  {up ? '+' : ''}{idx.change_percent.toFixed(2)}%
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Search bar */}
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          style={{
            flex: 1, padding: '6px 12px', borderRadius: 8,
            border: '1px solid #333', background: '#16213e',
            color: '#e0e0e0', outline: 'none', fontSize: 13,
          }}
          value={inputValue}
          onChange={e => setInputValue(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleSearch()}
          placeholder="AAPL, 600519.SS, 0700.HK..."
        />
        <button
          style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: '#0f3460', color: '#fff', cursor: 'pointer', fontWeight: 600 }}
          onClick={handleSearch}
        >
          Refresh
        </button>
      </div>

      {loading && <p style={{ margin: 0, opacity: 0.6 }}>Loading...</p>}
      {error && <p style={{ margin: 0, color: '#ff6b6b' }}>Error: {error}</p>}

      {/* Stocks — two columns */}
      {!loading && stocks.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {stocks.map(stock => {
            const positive = stock.change_percent >= 0
            const changeColor = positive ? '#4caf50' : '#f44336'
            const prefix = positive ? '+' : ''
            const mcap = formatMarketCap(stock.market_cap, stock.currency)

            return (
              <div
                key={stock.symbol}
                style={{
                  background: '#16213e', borderRadius: 10, padding: '10px 12px',
                  display: 'flex', flexDirection: 'column', gap: 4,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13, color: '#fff' }}>{stock.symbol}</div>
                    <div style={{ fontSize: 11, color: '#888' }}>{stock.name}</div>
                  </div>
                  {onAnalyze && (
                    <button
                      onClick={() => onAnalyze(stock, aiModel)}
                      style={{
                        fontSize: 9, padding: '2px 6px', borderRadius: 5,
                        border: '1px solid #667eea', background: 'transparent',
                        color: '#667eea', cursor: 'pointer', whiteSpace: 'nowrap',
                      }}
                    >
                      AI分析
                    </button>
                  )}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <div style={{ fontWeight: 700, fontSize: 16, color: '#fff' }}>
                    {formatPrice(stock.price, stock.currency)}
                  </div>
                  <div style={{ fontSize: 12, color: changeColor, fontWeight: 600 }}>
                    {prefix}{stock.change_percent.toFixed(2)}%
                  </div>
                </div>
                {mcap && <div style={{ fontSize: 10, color: '#666' }}>MCap: {mcap}</div>}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
