import { useState, useEffect, useRef } from 'react'
import ReactMarkdown from 'react-markdown'
import { fetchTrending, TrendingItem } from '../api/client'

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''

const PLATFORMS = [
  { key: 'google', label: 'Google', icon: '🔍' },
  { key: 'toutiao', label: '头条', icon: '📰' },
  { key: 'weibo', label: '微博', icon: '💬' },
  { key: 'x', label: '𝕏', icon: '' },
]

const MODELS = [
  { id: 'qwen3.5-flash', label: 'Flash ⚡' },
  { id: 'qwen3.5-plus', label: '3.5 Plus' },
  { id: 'qwen3-max', label: 'Max' },
]

export default function Trending() {
  const [data, setData] = useState<Record<string, TrendingItem[]>>({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activePlatform, setActivePlatform] = useState('google')
  const [aiModel, setAiModel] = useState('qwen3.5-plus')

  // AI analysis state keyed by item title
  const [analysisMap, setAnalysisMap] = useState<Record<string, string>>({})
  const [loadingMap, setLoadingMap] = useState<Record<string, boolean>>({})
  const [expandedSet, setExpandedSet] = useState<Set<string>>(new Set())
  const abortMap = useRef<Record<string, AbortController>>({})

  useEffect(() => {
    setLoading(true)
    setError(null)
    fetchTrending('all')
      .then(r => setData(r))
      .catch(e => setError(e instanceof Error ? e.message : 'Failed'))
      .finally(() => setLoading(false))
  }, [])

  const analyzeItem = async (item: TrendingItem) => {
    const key = item.title
    if (expandedSet.has(key)) {
      abortMap.current[key]?.abort()
      setExpandedSet(prev => { const next = new Set(prev); next.delete(key); return next })
      setLoadingMap(prev => ({ ...prev, [key]: false }))
      return
    }

    setExpandedSet(prev => new Set(prev).add(key))
    if (analysisMap[key]) return

    setLoadingMap(prev => ({ ...prev, [key]: true }))
    setAnalysisMap(prev => ({ ...prev, [key]: '' }))

    try {
      const controller = new AbortController()
      abortMap.current[key] = controller
      const resp = await fetch(`${BASE_URL}/api/news/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: item.url || '', title: item.title, model: aiModel }),
        signal: controller.signal,
        credentials: 'include',
      })
      const reader = resp.body?.getReader()
      if (!reader) return
      const decoder = new TextDecoder()
      let buf = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })
        const lines = buf.split('\n')
        buf = lines.pop() || ''
        for (const line of lines) {
          if (line.startsWith('event:done') || line.startsWith('event: done')) break
          if (line.startsWith('event:')) continue
          if (line.startsWith('data:')) {
            const raw = line.slice(5).replace(/^ /, '')
            if (raw === '') { setAnalysisMap(prev => ({ ...prev, [key]: (prev[key] || '') + '\n' })); continue }
            const trimmed = raw.trim()
            if (trimmed.startsWith('{') && trimmed.includes('"model"')) continue
            setAnalysisMap(prev => ({ ...prev, [key]: (prev[key] || '') + raw }))
          }
        }
      }
    } catch (e: unknown) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      setAnalysisMap(prev => ({ ...prev, [key]: '分析失败' }))
    } finally {
      setLoadingMap(prev => ({ ...prev, [key]: false }))
    }
  }

  const items = data[activePlatform] ?? []
  const validItems = Array.isArray(items) ? items : []

  const tabStyle = (active: boolean): React.CSSProperties => ({
    padding: '4px 12px', borderRadius: 20, border: 'none', cursor: 'pointer',
    fontSize: 12, fontWeight: 600,
    background: active ? '#ff6b35' : '#f0f0f0',
    color: active ? '#fff' : '#555',
  })

  return (
    <div style={{
      background: '#fff', borderRadius: 16, padding: '20px 24px',
      boxShadow: '0 2px 12px rgba(0,0,0,0.08)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#333' }}>🔥 热搜</h2>
          <select value={aiModel} onChange={e => setAiModel(e.target.value)}
            style={{ padding: '3px 6px', borderRadius: 6, border: '1px solid #ddd', fontSize: 11, color: '#555', background: '#fff', cursor: 'pointer' }}>
            {MODELS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          {PLATFORMS.map(p => (
            <button key={p.key} style={tabStyle(activePlatform === p.key)} onClick={() => setActivePlatform(p.key)}>
              {p.icon} {p.label}
            </button>
          ))}
        </div>
      </div>

      {loading && <div style={{ color: '#aaa', fontSize: 13, padding: 12 }}>加载中...</div>}
      {error && <div style={{ color: '#f44336', fontSize: 13 }}>错误: {error}</div>}

      {!loading && validItems.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
          {validItems.slice(0, 10).map((item, idx) => {
            const key = item.title
            return (
              <div key={idx}>
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 10,
                  padding: '8px 10px', borderRadius: 8,
                  background: idx % 2 === 0 ? '#fafafa' : '#fff',
                }}>
                  <span style={{
                    width: 22, height: 22, borderRadius: 6,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 12, fontWeight: 700, flexShrink: 0,
                    background: idx < 3 ? '#ff6b35' : '#eee',
                    color: idx < 3 ? '#fff' : '#999',
                  }}>
                    {idx + 1}
                  </span>
                  <a href={item.url || '#'} target="_blank" rel="noopener noreferrer"
                    style={{ flex: 1, fontSize: 14, lineHeight: 1.4, textDecoration: 'none', color: '#333' }}>
                    {item.title}
                  </a>
                  {item.hot && (
                    <span style={{ fontSize: 11, color: '#ff6b35', flexShrink: 0 }}>{item.hot}</span>
                  )}
                  <button onClick={() => analyzeItem(item)}
                    style={{
                      padding: '2px 8px', borderRadius: 6, border: 'none', cursor: 'pointer',
                      fontSize: 11, fontWeight: 600, flexShrink: 0,
                      background: expandedSet.has(key) ? '#f44336' : 'linear-gradient(135deg, #667eea, #764ba2)',
                      color: '#fff', whiteSpace: 'nowrap',
                    }}>
                    {loadingMap[key] ? '停止' : expandedSet.has(key) ? '收起' : 'AI'}
                  </button>
                </div>
                {expandedSet.has(key) && analysisMap[key] && (
                  <div style={{
                    padding: '10px 14px', margin: '0 10px 4px', borderRadius: 8,
                    fontSize: 13, lineHeight: 1.7, color: '#333',
                    maxHeight: 400, overflowY: 'auto', background: '#fafbff', border: '1px solid #e8ecf4',
                  }} className="news-analysis-md">
                    <ReactMarkdown>{analysisMap[key]}</ReactMarkdown>
                    {loadingMap[key] && <span style={{ opacity: 0.4 }}> ▌</span>}
                  </div>
                )}
                {expandedSet.has(key) && loadingMap[key] && !analysisMap[key] && (
                  <div style={{ padding: '10px 14px', margin: '0 10px', fontSize: 13, color: '#888' }}>
                    正在分析...
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {!loading && validItems.length === 0 && !error && (
        <div style={{ textAlign: 'center', color: '#bbb', padding: 20, fontSize: 14 }}>
          {activePlatform === 'weibo' ? '微博热搜暂不可用' : '暂无数据'}
        </div>
      )}
    </div>
  )
}
