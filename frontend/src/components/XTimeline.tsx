import { useState, useEffect, useRef } from 'react'
import ReactMarkdown from 'react-markdown'
import { getXTimeline, XTimelineUser, XTweet } from '../api/client'

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''

const PERIODS = [
  { key: 'day', label: '今天' },
  { key: '3day', label: '3天' },
  { key: 'week', label: '一周' },
  { key: 'month', label: '一月' },
]

const MODELS = [
  { id: 'qwen3.5-flash', label: 'Flash ⚡' },
  { id: 'qwen3.5-plus', label: '3.5 Plus' },
  { id: 'qwen3-max', label: 'Max' },
]

type View = 'people' | 'tweets'

export default function XTimeline() {
  const [view, setView] = useState<View>('people')
  const [timelineUsers, setTimelineUsers] = useState<XTimelineUser[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [period, setPeriod] = useState('week')
  const [searchQuery, setSearchQuery] = useState('')
  const [updatedAt, setUpdatedAt] = useState('')

  const [selectedUser, setSelectedUser] = useState<XTimelineUser | null>(null)
  const [tweets, setTweets] = useState<XTweet[]>([])
  const [page, setPage] = useState(1)
  const PAGE_SIZE = 10

  const [aiModel, setAiModel] = useState('qwen3.5-plus')

  // Per-user summary state (keyed by username)
  const [summaryMap, setSummaryMap] = useState<Record<string, string>>({})
  const [summaryLoadingMap, setSummaryLoadingMap] = useState<Record<string, boolean>>({})
  const [summaryExpandedSet, setSummaryExpandedSet] = useState<Set<string>>(new Set())
  const abortMap = useRef<Record<string, AbortController>>({})

  const loadTimeline = (p: string) => {
    setLoading(true)
    getXTimeline(p)
      .then(r => {
        setTimelineUsers(r.users ?? [])
        setUpdatedAt(r.updated_at ?? '')
      })
      .catch(() => setTimelineUsers([]))
      .finally(() => setLoading(false))
  }

  useEffect(() => { loadTimeline(period) }, [period])

  const openUser = (user: XTimelineUser) => {
    setSelectedUser(user)
    setTweets(user.tweets ?? [])
    setView('tweets')
    setPage(1)
    setError(null)
  }

  const handlePeriodChange = (p: string) => {
    setPeriod(p)
    // Clear summaries when period changes since tweets change
    setSummaryMap({})
    setSummaryExpandedSet(new Set())
    if (view === 'tweets') {
      setView('people')
      setSelectedUser(null)
    }
  }

  const handleSummarize = async (username: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation()

    if (summaryExpandedSet.has(username)) {
      abortMap.current[username]?.abort()
      setSummaryExpandedSet(prev => { const next = new Set(prev); next.delete(username); return next })
      setSummaryLoadingMap(prev => ({ ...prev, [username]: false }))
      return
    }

    setSummaryExpandedSet(prev => new Set(prev).add(username))
    if (summaryMap[username]) return

    setSummaryLoadingMap(prev => ({ ...prev, [username]: true }))
    setSummaryMap(prev => ({ ...prev, [username]: '' }))

    try {
      const controller = new AbortController()
      abortMap.current[username] = controller
      const resp = await fetch(`${BASE_URL}/api/twitter/summarize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, model: aiModel }),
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
            if (raw === '') { setSummaryMap(prev => ({ ...prev, [username]: (prev[username] || '') + '\n' })); continue }
            const trimmed = raw.trim()
            if (trimmed.startsWith('{') && trimmed.includes('"model"')) continue
            setSummaryMap(prev => ({ ...prev, [username]: (prev[username] || '') + raw }))
          }
        }
      }
    } catch (e: unknown) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      setSummaryMap(prev => ({ ...prev, [username]: '总结失败' }))
    } finally {
      setSummaryLoadingMap(prev => ({ ...prev, [username]: false }))
    }
  }

  const filteredUsers = searchQuery.trim()
    ? timelineUsers.filter(u => u.username.toLowerCase().includes(searchQuery.toLowerCase()) || u.name.toLowerCase().includes(searchQuery.toLowerCase()))
    : timelineUsers

  const totalPages = Math.ceil(tweets.length / PAGE_SIZE)
  const pagedTweets = tweets.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const formatTime = (t: string) => {
    try {
      const d = new Date(t)
      return d.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    } catch { return '' }
  }

  const formatUpdatedAt = (t: string) => {
    if (!t) return ''
    try {
      const d = new Date(t)
      return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    } catch { return '' }
  }

  const tabStyle = (active: boolean): React.CSSProperties => ({
    padding: '3px 10px', borderRadius: 14, border: 'none', cursor: 'pointer',
    fontSize: 11, fontWeight: 600,
    background: active ? '#1d9bf0' : '#f0f0f0',
    color: active ? '#fff' : '#666',
  })

  return (
    <div style={{ background: '#fff', borderRadius: 16, padding: '20px 24px', boxShadow: '0 2px 12px rgba(0,0,0,0.08)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#333' }}>𝕏 Timeline</h2>
          <select value={aiModel} onChange={e => setAiModel(e.target.value)}
            style={{ padding: '3px 6px', borderRadius: 6, border: '1px solid #ddd', fontSize: 11, color: '#555', background: '#fff', cursor: 'pointer' }}>
            {MODELS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
          {view === 'tweets' && (
            <button onClick={() => { setView('people'); setSelectedUser(null) }}
              style={{ fontSize: 12, padding: '2px 8px', borderRadius: 6, border: '1px solid #ddd', background: '#fff', color: '#666', cursor: 'pointer' }}>
              ← 返回
            </button>
          )}
        </div>
        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          {updatedAt && <span style={{ fontSize: 10, color: '#bbb', marginRight: 4 }}>{formatUpdatedAt(updatedAt)}</span>}
          {PERIODS.map(p => (
            <button key={p.key} style={tabStyle(period === p.key)} onClick={() => handlePeriodChange(p.key)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div style={{ color: '#f44336', fontSize: 13, marginBottom: 8 }}>错误: {error}</div>}

      {/* People list */}
      {view === 'people' && (
        <>
          {loading && <div style={{ color: '#aaa', fontSize: 13, padding: 12 }}>加载中...</div>}
          {!loading && timelineUsers.length === 0 && (
            <div style={{ textAlign: 'center', color: '#bbb', padding: 24, fontSize: 14 }}>暂无缓存数据</div>
          )}
          {!loading && timelineUsers.length > 0 && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <input value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="搜索用户..."
                  style={{ flex: 1, padding: '6px 12px', borderRadius: 8, border: '1px solid #eee', fontSize: 13, outline: 'none', boxSizing: 'border-box' }} />
                <span style={{ fontSize: 11, color: '#aaa' }}>{timelineUsers.length}人有推文</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 500, overflowY: 'auto' }}>
                {filteredUsers.map(u => (
                  <div key={u.username}>
                    <div style={{ background: '#f8f9fa', borderRadius: 10, padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div onClick={() => openUser(u)} style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, cursor: 'pointer', minWidth: 0 }}>
                        {u.avatar && <img src={u.avatar} alt="" style={{ width: 36, height: 36, borderRadius: '50%', flexShrink: 0 }}
                          onError={e => { (e.target as HTMLImageElement).style.display = 'none' }} />}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 13, color: '#333' }}>{u.name}</div>
                          <div style={{ fontSize: 11, color: '#999' }}>@{u.username}</div>
                        </div>
                      </div>
                      <div style={{ background: '#1d9bf0', color: '#fff', borderRadius: 12, padding: '2px 8px', fontSize: 12, fontWeight: 700, flexShrink: 0 }}>
                        {u.count}
                      </div>
                      <button onClick={(e) => handleSummarize(u.username, e)}
                        style={{
                          padding: '3px 10px', borderRadius: 8, border: 'none', cursor: 'pointer',
                          fontSize: 11, fontWeight: 600, flexShrink: 0,
                          background: summaryExpandedSet.has(u.username) ? '#f44336' : 'linear-gradient(135deg, #667eea, #764ba2)',
                          color: '#fff', whiteSpace: 'nowrap',
                        }}>
                        {summaryLoadingMap[u.username] ? '停止' : summaryExpandedSet.has(u.username) ? '收起' : 'AI'}
                      </button>
                    </div>
                    {summaryExpandedSet.has(u.username) && summaryMap[u.username] && (
                      <div style={{
                        padding: '10px 14px', margin: '4px 0', borderRadius: 8,
                        fontSize: 13, lineHeight: 1.7, color: '#333',
                        maxHeight: 400, overflowY: 'auto', background: '#fafbff', border: '1px solid #e8ecf4',
                      }} className="news-analysis-md">
                        <ReactMarkdown>{summaryMap[u.username]}</ReactMarkdown>
                        {summaryLoadingMap[u.username] && <span style={{ opacity: 0.4 }}> ▌</span>}
                      </div>
                    )}
                    {summaryExpandedSet.has(u.username) && summaryLoadingMap[u.username] && !summaryMap[u.username] && (
                      <div style={{ padding: '10px 14px', fontSize: 13, color: '#888' }}>正在分析推文...</div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {/* User tweets */}
      {view === 'tweets' && selectedUser && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, background: '#f8f9fa', borderRadius: 10, padding: '10px 14px' }}>
            {selectedUser.avatar && <img src={selectedUser.avatar} alt="" style={{ width: 40, height: 40, borderRadius: '50%' }} />}
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700, fontSize: 15, color: '#333' }}>{selectedUser.name}</div>
              <div style={{ fontSize: 12, color: '#999' }}>@{selectedUser.username} · {tweets.length}条推文</div>
            </div>
            {tweets.length > 0 && (
              <button onClick={() => handleSummarize(selectedUser.username)}
                style={{
                  padding: '5px 14px', borderRadius: 8, border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: 13,
                  background: summaryExpandedSet.has(selectedUser.username) ? '#f44336' : 'linear-gradient(135deg, #667eea, #764ba2)', color: '#fff',
                }}>
                {summaryLoadingMap[selectedUser.username] ? '停止' : summaryExpandedSet.has(selectedUser.username) ? '收起' : 'AI 总结'}
              </button>
            )}
          </div>

          {summaryExpandedSet.has(selectedUser.username) && summaryMap[selectedUser.username] && (
            <div style={{ background: '#fafbff', borderRadius: 10, padding: '14px 16px', marginBottom: 12, fontSize: 14, lineHeight: 1.7, color: '#333', border: '1px solid #e8ecf4' }} className="news-analysis-md">
              <ReactMarkdown>{summaryMap[selectedUser.username]}</ReactMarkdown>
              {summaryLoadingMap[selectedUser.username] && <span style={{ opacity: 0.4 }}> ▌</span>}
            </div>
          )}
          {summaryExpandedSet.has(selectedUser.username) && summaryLoadingMap[selectedUser.username] && !summaryMap[selectedUser.username] && (
            <div style={{ padding: '10px 14px', fontSize: 13, color: '#888', marginBottom: 12 }}>正在分析推文...</div>
          )}

          {pagedTweets.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {pagedTweets.map(tweet => (
                <div key={tweet.id} style={{ background: '#f8f9fa', borderRadius: 10, padding: '10px 14px' }}>
                  <div style={{ fontSize: 11, color: '#bbb', marginBottom: 4 }}>{formatTime(tweet.created_at)}</div>
                  <div style={{ fontSize: 14, lineHeight: 1.6, color: '#333', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{tweet.text}</div>
                </div>
              ))}
            </div>
          )}

          {tweets.length === 0 && !error && (
            <div style={{ textAlign: 'center', color: '#bbb', padding: 20, fontSize: 14 }}>该时间范围内没有推文</div>
          )}

          {totalPages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, marginTop: 14 }}>
              <button disabled={page <= 1} onClick={() => setPage(p => p - 1)}
                style={{ padding: '5px 12px', borderRadius: 6, border: '1px solid #ddd', background: page <= 1 ? '#f5f5f5' : '#fff', color: page <= 1 ? '#ccc' : '#333', cursor: page <= 1 ? 'default' : 'pointer', fontSize: 13 }}>上一页</button>
              <span style={{ fontSize: 12, color: '#888' }}>{page}/{totalPages}</span>
              <button disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}
                style={{ padding: '5px 12px', borderRadius: 6, border: '1px solid #ddd', background: page >= totalPages ? '#f5f5f5' : '#fff', color: page >= totalPages ? '#ccc' : '#333', cursor: page >= totalPages ? 'default' : 'pointer', fontSize: 13 }}>下一页</button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
