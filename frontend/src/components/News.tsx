import { useState, useEffect, useRef } from 'react'
import ReactMarkdown from 'react-markdown'
import { fetchHeadlines, searchNews, Article } from '../api/client'

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''

const MODELS = [
  { id: 'qwen3.5-flash',  label: 'Flash ⚡' },
  { id: 'qwen3.5-plus',   label: '3.5 Plus' },
  { id: 'qwen3.6-plus',   label: '3.6 Plus' },
  { id: 'qwen3-max',      label: 'Max' },
  { id: 'qwen-turbo',     label: 'Turbo' },
]

const EN_CATEGORIES = ['general', 'business', 'technology', 'world', 'entertainment']
const ZH_CATEGORIES = [
  { key: 'zh-general', label: '综合' },
  { key: 'zh-tech', label: '科技' },
  { key: 'zh-economy', label: '经济' },
  { key: 'zh-politics', label: '政治' },
]

export default function News() {
  const [articles, setArticles] = useState<Article[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lang, setLang] = useState<'en' | 'zh'>('en')
  const [category, setCategory] = useState('technology')
  const [searchQuery, setSearchQuery] = useState('')
  const [mode, setMode] = useState<'headlines' | 'search'>('headlines')
  const [aiModel, setAiModel] = useState('qwen3.5-plus')
  const [analysisMap, setAnalysisMap] = useState<Record<string, string>>({})
  const [loadingMap, setLoadingMap] = useState<Record<string, boolean>>({})
  const [expandedSet, setExpandedSet] = useState<Set<string>>(new Set())
  const abortMap = useRef<Record<string, AbortController>>({})

  const analyzeArticle = async (article: Article) => {
    const key = article.url
    if (expandedSet.has(key)) {
      // Toggle off — abort if loading, collapse
      abortMap.current[key]?.abort()
      setExpandedSet(prev => { const next = new Set(prev); next.delete(key); return next })
      setLoadingMap(prev => ({ ...prev, [key]: false }))
      return
    }

    // Expand — if already has result, just show it
    setExpandedSet(prev => new Set(prev).add(key))
    if (analysisMap[key]) return

    // Start streaming
    setLoadingMap(prev => ({ ...prev, [key]: true }))
    setAnalysisMap(prev => ({ ...prev, [key]: '' }))

    try {
      const controller = new AbortController()
      abortMap.current[key] = controller
      const resp = await fetch(`${BASE_URL}/api/news/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: article.url, title: article.title, model: aiModel }),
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
          if (line.startsWith('event:error') || line.startsWith('event: error')) continue
          if (line.startsWith('event:')) continue
          if (line.startsWith('data:')) {
            const raw = line.slice(5).replace(/^ /, '')
            if (raw === '') {
              setAnalysisMap(prev => ({ ...prev, [key]: (prev[key] || '') + '\n' }))
              continue
            }
            const trimmed = raw.trim()
            if (trimmed.startsWith('{') && trimmed.includes('"model"')) continue
            setAnalysisMap(prev => ({ ...prev, [key]: (prev[key] || '') + raw }))
          }
        }
      }
    } catch (e: unknown) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      setAnalysisMap(prev => ({ ...prev, [key]: '分析失败，请重试' }))
    } finally {
      setLoadingMap(prev => ({ ...prev, [key]: false }))
    }
  }

  useEffect(() => {
    const load = async () => {
      setLoading(true)
      setError(null)
      try {
        let result
        if (mode === 'search' && searchQuery.trim()) {
          result = await searchNews(searchQuery.trim(), 8)
        } else {
          result = await fetchHeadlines(category, 'us', 8)
        }
        setArticles(result.articles ?? [])
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to load news')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [category, mode, searchQuery])

  const switchLang = (newLang: 'en' | 'zh') => {
    setLang(newLang)
    setMode('headlines')
    setSearchQuery('')
    setCategory(newLang === 'zh' ? 'zh-general' : 'technology')
  }

  const handleSearch = () => {
    if (searchQuery.trim()) setMode('search')
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') handleSearch()
  }

  const clearSearch = () => {
    setSearchQuery('')
    setMode('headlines')
  }

  const formatDate = (dateStr: string): string => {
    if (!dateStr) return ''
    try {
      return new Date(dateStr).toLocaleDateString(lang === 'zh' ? 'zh-CN' : 'en-US', {
        month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
      })
    } catch { return '' }
  }

  const tabStyle = (active: boolean): React.CSSProperties => ({
    padding: '4px 12px', borderRadius: 20, border: 'none', cursor: 'pointer',
    fontSize: 12, fontWeight: 600,
    background: active ? '#1e90ff' : '#f0f0f0',
    color: active ? '#fff' : '#555',
  })

  const langBtnStyle = (active: boolean): React.CSSProperties => ({
    padding: '3px 10px', borderRadius: 6, border: '1px solid #ddd', cursor: 'pointer',
    fontSize: 12, fontWeight: 600,
    background: active ? '#1e90ff' : '#fff',
    color: active ? '#fff' : '#555',
  })

  return (
    <div style={{
      background: '#fff', borderRadius: 16, padding: 24, color: '#333',
      minHeight: 280, display: 'flex', flexDirection: 'column', gap: 12,
      boxShadow: '0 2px 12px rgba(0,0,0,0.08)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>News</h2>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <select
            value={aiModel}
            onChange={e => setAiModel(e.target.value)}
            style={{
              padding: '3px 6px', borderRadius: 6, border: '1px solid #ddd',
              fontSize: 11, color: '#555', background: '#fff', cursor: 'pointer',
            }}
          >
            {MODELS.map(m => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </select>
          <button style={langBtnStyle(lang === 'en')} onClick={() => switchLang('en')}>EN</button>
          <button style={langBtnStyle(lang === 'zh')} onClick={() => switchLang('zh')}>中文</button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <input
          style={{ flex: 1, padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', outline: 'none', fontSize: 13 }}
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={lang === 'zh' ? '搜索新闻...' : 'Search news...'}
        />
        <button
          style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: '#1e90ff', color: '#fff', cursor: 'pointer', fontWeight: 600, fontSize: 13 }}
          onClick={handleSearch}
        >
          {lang === 'zh' ? '搜索' : 'Search'}
        </button>
        {mode === 'search' && (
          <button
            style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', cursor: 'pointer', fontSize: 13 }}
            onClick={clearSearch}
          >
            ✕
          </button>
        )}
      </div>

      {mode === 'headlines' && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {lang === 'en'
            ? EN_CATEGORIES.map(cat => (
                <button key={cat} style={tabStyle(category === cat)} onClick={() => setCategory(cat)}>
                  {cat.charAt(0).toUpperCase() + cat.slice(1)}
                </button>
              ))
            : ZH_CATEGORIES.map(cat => (
                <button key={cat.key} style={tabStyle(category === cat.key)} onClick={() => setCategory(cat.key)}>
                  {cat.label}
                </button>
              ))
          }
        </div>
      )}

      {loading && <p style={{ margin: 0, opacity: 0.5, fontSize: 14 }}>Loading...</p>}
      {error && <p style={{ margin: 0, color: '#f44336', fontSize: 14 }}>Error: {error}</p>}

      {!loading && articles.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {articles.map((article) => {
            const key = article.url
            return (
            <div key={key} style={{ borderRadius: 10, background: '#f8f9fa', overflow: 'hidden' }}>
              <div style={{ display: 'flex', gap: 10, padding: 10, alignItems: 'flex-start' }}>
                {article.image_url && (
                  <img
                    src={article.image_url}
                    alt=""
                    style={{ width: 72, height: 54, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }}
                    onError={e => { (e.target as HTMLImageElement).style.display = 'none' }}
                  />
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <a
                    href={article.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ textDecoration: 'none', color: 'inherit', fontWeight: 600, fontSize: 13, lineHeight: 1.4, display: 'block', marginBottom: 4 }}
                  >
                    {article.title}
                  </a>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 11, color: '#888' }}>
                      {article.source} · {formatDate(article.published_at)}
                    </span>
                    <button
                      onClick={(e) => { e.stopPropagation(); analyzeArticle(article) }}
                      style={{
                        padding: '2px 8px', borderRadius: 6, border: 'none', cursor: 'pointer',
                        fontSize: 11, fontWeight: 600,
                        background: expandedSet.has(key) ? '#f44336' : 'linear-gradient(135deg, #667eea, #764ba2)',
                        color: '#fff', whiteSpace: 'nowrap',
                      }}
                    >
                      {loadingMap[key] ? '停止' : expandedSet.has(key) ? '收起' : 'AI分析'}
                    </button>
                  </div>
                </div>
              </div>
              {expandedSet.has(key) && analysisMap[key] && (
                <div
                  style={{
                    padding: '10px 14px', borderTop: '1px solid #eee',
                    fontSize: 13, lineHeight: 1.7, color: '#333',
                    maxHeight: 400, overflowY: 'auto',
                    background: '#fafbff',
                  }}
                  className="news-analysis-md"
                >
                  <ReactMarkdown>{analysisMap[key]}</ReactMarkdown>
                  {loadingMap[key] && <span style={{ opacity: 0.4 }}> ▌</span>}
                </div>
              )}
              {expandedSet.has(key) && loadingMap[key] && !analysisMap[key] && (
                <div style={{ padding: '10px 14px', borderTop: '1px solid #eee', fontSize: 13, color: '#888' }}>
                  正在阅读原文并分析...
                </div>
              )}
            </div>
            )
          })}
        </div>
      )}

      {!loading && articles.length === 0 && !error && (
        <p style={{ margin: 0, opacity: 0.5, fontSize: 14 }}>
          {lang === 'zh' ? '暂无文章' : 'No articles found.'}
        </p>
      )}
    </div>
  )
}
