import { useState, useEffect } from 'react'
import { fetchCurrencyRates, fetchCryptoMarkets, fetchCommodities, CurrencyData, CryptoData, StockData } from '../api/client'

const TARGET_CURRENCIES = ['CNY', 'EUR', 'HKD', 'JPY', 'GBP']
const CURRENCY_NAMES: Record<string, string> = { CNY: '人民币', EUR: '欧元', HKD: '港币', JPY: '日元', GBP: '英镑' }
const CURRENCY_FLAGS: Record<string, string> = { CNY: '🇨🇳', EUR: '🇪🇺', HKD: '🇭🇰', JPY: '🇯🇵', GBP: '🇬🇧' }

const COMMODITY_NAMES: Record<string, string> = { 'GC=F': '黄金', 'CL=F': '原油', 'SI=F': '白银', 'NG=F': '天然气', 'ZC=F': '玉米' }
const COMMODITY_ICONS: Record<string, string> = { 'GC=F': '🥇', 'CL=F': '🛢️', 'SI=F': '🥈', 'NG=F': '🔥', 'ZC=F': '🌽' }
const COMMODITY_UNITS: Record<string, string> = { 'GC=F': '$/盎司', 'CL=F': '$/桶', 'SI=F': '$/盎司', 'NG=F': '$/MMBtu', 'ZC=F': '¢/蒲式耳' }

const sectionHeader: React.CSSProperties = {
  fontSize: 13, fontWeight: 700, color: '#555', marginBottom: 8,
}

export default function Markets() {
  // Currency
  const [currencyData, setCurrencyData] = useState<CurrencyData | null>(null)
  const [currencyLoading, setCurrencyLoading] = useState(false)
  const [currencyError, setCurrencyError] = useState<string | null>(null)

  // Crypto
  const [coins, setCoins] = useState<CryptoData[]>([])
  const [cryptoLoading, setCryptoLoading] = useState(false)
  const [cryptoError, setCryptoError] = useState<string | null>(null)

  // Commodities
  const [commodities, setCommodities] = useState<StockData[]>([])
  const [comLoading, setComLoading] = useState(false)
  const [comError, setComError] = useState<string | null>(null)

  // Load all three on mount
  useEffect(() => {
    setCurrencyLoading(true)
    fetchCurrencyRates('USD')
      .then(r => setCurrencyData(r))
      .catch(e => setCurrencyError(e instanceof Error ? e.message : 'Failed'))
      .finally(() => setCurrencyLoading(false))

    setCryptoLoading(true)
    fetchCryptoMarkets('usd')
      .then(r => setCoins(r.coins))
      .catch(e => setCryptoError(e instanceof Error ? e.message : 'Failed'))
      .finally(() => setCryptoLoading(false))

    setComLoading(true)
    fetchCommodities()
      .then(r => setCommodities(r.commodities))
      .catch(e => setComError(e instanceof Error ? e.message : 'Failed'))
      .finally(() => setComLoading(false))
  }, [])

  return (
    <div style={{ background: '#fff', borderRadius: 16, padding: '20px 24px', boxShadow: '0 2px 12px rgba(0,0,0,0.08)', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#333' }}>Markets</h2>

      {/* Currency — USD base */}
      <div>
        <div style={sectionHeader}>💱 汇率 (1 USD)</div>
        {currencyLoading && <div style={{ color: '#aaa', fontSize: 12 }}>加载中...</div>}
        {currencyError && <div style={{ color: '#f44336', fontSize: 12 }}>错误: {currencyError}</div>}
        {!currencyLoading && currencyData && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8 }}>
            {TARGET_CURRENCIES.map(c => {
              const rate = currencyData.rates[c]
              if (rate == null) return null
              const change = currencyData.changes?.[c]
              const hasChange = change != null && change !== 0
              const isUp = (change ?? 0) >= 0
              const changeColor = isUp ? '#22c55e' : '#ef4444'
              return (
                <div key={c} style={{ background: '#f8f9fa', borderRadius: 8, padding: '8px 10px' }}>
                  <div style={{ fontSize: 13 }}>{CURRENCY_FLAGS[c]} <span style={{ fontSize: 12, fontWeight: 700 }}>{CURRENCY_NAMES[c]}</span></div>
                  <div style={{ fontSize: 16, fontWeight: 800, color: '#222', margin: '4px 0 2px' }}>
                    {rate >= 100 ? rate.toFixed(2) : rate >= 1 ? rate.toFixed(4) : rate.toFixed(6)}
                  </div>
                  {hasChange && <div style={{ fontSize: 11, fontWeight: 700, color: changeColor }}>{isUp ? '▲' : '▼'} {Math.abs(change!).toFixed(3)}%</div>}
                  <div style={{ fontSize: 9, color: '#aaa' }}>{c}</div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Crypto */}
      <div>
        <div style={sectionHeader}>🪙 加密货币</div>
        {cryptoLoading && <div style={{ color: '#aaa', fontSize: 12 }}>加载中...</div>}
        {cryptoError && <div style={{ color: '#f44336', fontSize: 12 }}>错误: {cryptoError}</div>}
        {!cryptoLoading && coins.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8 }}>
            {coins.map(coin => {
              const isUp = coin.price_change_percentage_24h >= 0
              const color = isUp ? '#22c55e' : '#ef4444'
              return (
                <div key={coin.id} style={{ background: '#f8f9fa', borderRadius: 8, padding: '8px 10px' }}>
                  <div style={{ fontSize: 13 }}><span style={{ fontSize: 12, fontWeight: 700 }}>{coin.symbol.toUpperCase()}</span></div>
                  <div style={{ fontSize: 16, fontWeight: 800, color: '#222', margin: '4px 0 2px' }}>
                    ${coin.current_price >= 1000 ? coin.current_price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : coin.current_price.toFixed(4)}
                  </div>
                  <div style={{ fontSize: 11, fontWeight: 700, color }}>{isUp ? '▲' : '▼'} {Math.abs(coin.price_change_percentage_24h).toFixed(2)}%</div>
                  <div style={{ fontSize: 9, color: '#aaa' }}>{coin.name}</div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Commodities */}
      <div>
        <div style={sectionHeader}>🏭 大宗商品</div>
        {comLoading && <div style={{ color: '#aaa', fontSize: 12 }}>加载中...</div>}
        {comError && <div style={{ color: '#f44336', fontSize: 12 }}>错误: {comError}</div>}
        {!comLoading && commodities.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8 }}>
            {commodities.map(item => {
              const isUp = item.change_percent >= 0
              const color = isUp ? '#22c55e' : '#ef4444'
              const name = COMMODITY_NAMES[item.symbol] ?? item.name
              const icon = COMMODITY_ICONS[item.symbol] ?? '📦'
              const unit = COMMODITY_UNITS[item.symbol] ?? ''
              return (
                <div key={item.symbol} style={{ background: '#f8f9fa', borderRadius: 8, padding: '8px 10px' }}>
                  <div style={{ fontSize: 13 }}>{icon} <span style={{ fontSize: 12, fontWeight: 700 }}>{name}</span></div>
                  <div style={{ fontSize: 16, fontWeight: 800, color: '#222', margin: '4px 0 2px' }}>
                    {item.price >= 100 ? item.price.toFixed(2) : item.price.toFixed(4)}
                  </div>
                  <div style={{ fontSize: 11, fontWeight: 700, color }}>{isUp ? '▲' : '▼'} {Math.abs(item.change_percent).toFixed(2)}%</div>
                  <div style={{ fontSize: 9, color: '#aaa' }}>{unit}</div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
