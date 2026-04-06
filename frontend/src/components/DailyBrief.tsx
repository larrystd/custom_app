import { useState, useRef } from 'react'
import ReactMarkdown, { Components } from 'react-markdown'

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''

const MODELS = [
  { id: 'qwen3.5-flash',  label: 'Flash ⚡' },
  { id: 'qwen3.5-plus',   label: '3.5 Plus' },
  { id: 'qwen3.6-plus',   label: '3.6 Plus' },
  { id: 'qwen3-max',      label: 'Max' },
  { id: 'qwen-turbo',     label: 'Turbo' },
]

async function streamBrief(
  city: string,
  model: string,
  onDelta: (text: string) => void,
  onDone: () => void,
  onError: (msg: string) => void,
  signal: AbortSignal,
) {
  const resp = await fetch(`${BASE_URL}/api/ai/brief`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ city, model }),
    signal,
    credentials: 'include',
  })

  if (!resp.ok || !resp.body) {
    onError(`HTTP ${resp.status}`)
    return
  }

  const reader = resp.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop() ?? ''

    for (const line of lines) {
      if (line.startsWith('event:done') || line.startsWith('event: done')) { onDone(); return }
      if (line.startsWith('event:')) continue
      if (line.startsWith('data:')) {
        const raw = line.slice(5).replace(/^ /, '')
        if (raw === '') {
          onDelta('\n')
          continue
        }
        const data = raw.trim()
        try {
          const parsed = JSON.parse(data)
          if (typeof parsed === 'string') onDelta(parsed)
          else if (parsed.done) { onDone(); return }
          else if (parsed.error) { onError(parsed.error); return }
        } catch {
          if (data) onDelta(data)
        }
      }
    }
  }
  onDone()
}

const mdComponents: Components = {
  p:    ({ children }) => <p style={{ margin: '0 0 8px', lineHeight: 1.7 }}>{children}</p>,
  h1:   ({ children }) => <h1 style={{ margin: '12px 0 6px', fontSize: '1.2em', fontWeight: 700, color: '#333' }}>{children}</h1>,
  h2:   ({ children }) => <h2 style={{ margin: '12px 0 5px', fontSize: '1.1em', fontWeight: 700, color: '#444', borderBottom: '1px solid #f0f0f0', paddingBottom: 4 }}>{children}</h2>,
  h3:   ({ children }) => <h3 style={{ margin: '8px 0 4px', fontSize: '1em', fontWeight: 700, color: '#555' }}>{children}</h3>,
  ul:   ({ children }) => <ul style={{ margin: '4px 0', paddingLeft: 20 }}>{children}</ul>,
  ol:   ({ children }) => <ol style={{ margin: '4px 0', paddingLeft: 20 }}>{children}</ol>,
  li:   ({ children }) => <li style={{ margin: '3px 0', lineHeight: 1.6 }}>{children}</li>,
  strong: ({ children }) => <strong style={{ fontWeight: 700 }}>{children}</strong>,
  em:   ({ children }) => <em style={{ fontStyle: 'italic' }}>{children}</em>,
  hr:   () => <hr style={{ border: 'none', borderTop: '1px solid #eee', margin: '12px 0' }} />,
  code: ({ children, className }) => className
    ? <code style={{ display: 'block', background: '#f5f5f5', padding: '8px 10px', borderRadius: 6, fontFamily: 'monospace', fontSize: 13, overflowX: 'auto', margin: '6px 0' }}>{children}</code>
    : <code style={{ background: '#f5f5f5', padding: '1px 5px', borderRadius: 4, fontFamily: 'monospace', fontSize: '0.9em' }}>{children}</code>,
  blockquote: ({ children }) => <blockquote style={{ borderLeft: '3px solid #e0e0e0', margin: '8px 0', paddingLeft: 12, color: '#666' }}>{children}</blockquote>,
}

export default function DailyBrief() {
  const [content, setContent] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [city, setCity] = useState('Shanghai')
  const [model, setModel] = useState('qwen3.5-plus')
  const abortRef = useRef<AbortController | null>(null)

  const generate = () => {
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl

    setContent('')
    setStreaming(true)
    setDone(false)
    setError(null)

    streamBrief(
      city,
      model,
      (delta) => setContent(prev => prev + delta),
      () => { setStreaming(false); setDone(true) },
      (msg) => { setError(msg); setStreaming(false) },
      ctrl.signal,
    )
  }

  const stop = () => {
    abortRef.current?.abort()
    setStreaming(false)
  }

  const cardStyle: React.CSSProperties = {
    background: '#fff',
    borderRadius: 16,
    padding: '20px 24px',
    boxShadow: '0 2px 12px rgba(0,0,0,0.08)',
  }

  return (
    <div style={cardStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#333' }}>
          📰 AI 早报
        </h2>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            value={model}
            onChange={e => setModel(e.target.value)}
            disabled={streaming}
            style={{
              padding: '5px 6px', borderRadius: 8, border: '1px solid #e0e0e0',
              fontSize: 11, color: '#555', background: '#fff', cursor: 'pointer',
            }}
          >
            {MODELS.map(m => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </select>
          <input
            value={city}
            onChange={e => setCity(e.target.value)}
            placeholder="城市"
            style={{
              padding: '6px 12px', borderRadius: 20, border: '1px solid #e0e0e0',
              fontSize: 13, outline: 'none', width: 90,
            }}
            disabled={streaming}
          />
          {streaming ? (
            <button
              onClick={stop}
              style={{
                padding: '7px 16px', borderRadius: 20, border: 'none',
                background: '#f44336', color: '#fff', cursor: 'pointer',
                fontWeight: 600, fontSize: 13,
              }}
            >
              停止
            </button>
          ) : (
            <button
              onClick={generate}
              style={{
                padding: '7px 16px', borderRadius: 20, border: 'none',
                background: 'linear-gradient(135deg, #667eea, #764ba2)',
                color: '#fff', cursor: 'pointer', fontWeight: 600, fontSize: 13,
              }}
            >
              生成早报
            </button>
          )}
        </div>
      </div>

      {!content && !streaming && !error && (
        <div style={{ textAlign: 'center', color: '#bbb', padding: '24px 0', fontSize: 14 }}>
          点击"生成早报"，AI 将基于实时天气、股市和新闻为您生成今日早报
        </div>
      )}

      {error && (
        <div style={{ color: '#f44336', fontSize: 13, padding: '8px 0' }}>错误: {error}</div>
      )}

      {content && (
        <div style={{
          background: '#fafafa', borderRadius: 10, padding: '16px 18px',
          color: '#333', fontSize: 14, lineHeight: 1.7,
        }}>
          {done ? (
            <ReactMarkdown components={mdComponents}>{content}</ReactMarkdown>
          ) : (
            <div style={{ whiteSpace: 'pre-wrap' }}>
              {content}
              {streaming && <span style={{ opacity: 0.4 }}>▍</span>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
