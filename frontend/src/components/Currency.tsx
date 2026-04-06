import { useState, useEffect, useCallback } from 'react'
import { fetchCurrencyRates, CurrencyData } from '../api/client'

const CURRENCIES = ['USD', 'CNY', 'EUR', 'HKD', 'JPY', 'GBP']
const CURRENCY_NAMES: Record<string, string> = {
  USD: '美元',
  CNY: '人民币',
  EUR: '欧元',
  HKD: '港币',
  JPY: '日元',
  GBP: '英镑',
}
const CURRENCY_FLAGS: Record<string, string> = {
  USD: '🇺🇸',
  CNY: '🇨🇳',
  EUR: '🇪🇺',
  HKD: '🇭🇰',
  JPY: '🇯🇵',
  GBP: '🇬🇧',
}

export default function Currency() {
  const [data, setData] = useState<CurrencyData | null>(null)
  const [base, setBase] = useState('USD')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (b: string) => {
    setLoading(true)
    setError(null)
    try {
      const result = await fetchCurrencyRates(b)
      setData(result)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load currency data')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load(base) }, [base, load])

  const cardStyle: React.CSSProperties = {
    background: '#fff',
    borderRadius: 16,
    padding: '20px 24px',
    boxShadow: '0 2px 12px rgba(0,0,0,0.08)',
  }

  const targetCurrencies = CURRENCIES.filter(c => c !== base)

  return (
    <div style={cardStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#333' }}>
          💱 汇率
        </h2>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {CURRENCIES.map(c => (
            <button
              key={c}
              onClick={() => setBase(c)}
              style={{
                padding: '4px 10px', borderRadius: 20, border: 'none',
                background: base === c ? 'linear-gradient(135deg, #667eea, #764ba2)' : '#f0f0f0',
                color: base === c ? '#fff' : '#555',
                cursor: 'pointer', fontSize: 12, fontWeight: base === c ? 700 : 400,
                transition: 'all 0.2s',
              }}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      {loading && (
        <div style={{ textAlign: 'center', color: '#aaa', padding: 20 }}>加载中...</div>
      )}
      {error && (
        <div style={{ color: '#f44336', fontSize: 13, padding: '8px 0' }}>错误: {error}</div>
      )}
      {!loading && data && (
        <>
          <div style={{ fontSize: 12, color: '#999', marginBottom: 12 }}>
            基准货币: {CURRENCY_FLAGS[base]} {base} ({CURRENCY_NAMES[base]}) · 更新日期: {data.date}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 10 }}>
            {targetCurrencies.map(currency => {
              const rate = data.rates[currency]
              if (rate == null) return null
              return (
                <div
                  key={currency}
                  style={{
                    background: '#f8f9fa',
                    borderRadius: 10,
                    padding: '12px 14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div style={{ fontSize: 13, color: '#666', fontWeight: 500 }}>
                    {CURRENCY_FLAGS[currency]} {currency}
                  </div>
                  <div style={{ fontSize: 11, color: '#999' }}>{CURRENCY_NAMES[currency]}</div>
                  <div style={{ fontSize: 20, fontWeight: 700, color: '#333' }}>
                    {rate >= 100 ? rate.toFixed(2) : rate >= 1 ? rate.toFixed(4) : rate.toFixed(6)}
                  </div>
                  <div style={{ fontSize: 11, color: '#888' }}>
                    1 {base} = {rate >= 100 ? rate.toFixed(2) : rate >= 1 ? rate.toFixed(4) : rate.toFixed(6)} {currency}
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
