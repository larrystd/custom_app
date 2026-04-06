import { useState, useRef, useEffect } from 'react'
import ReactMarkdown, { Components } from 'react-markdown'
import { ChatMessage } from '../api/client'

interface Props {
  pendingMessage?: string | null
  pendingModel?: string
  onMessageConsumed?: () => void
}

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''

const MODELS = [
  { id: 'qwen3.5-flash',  label: 'Qwen3.5 Flash ⚡' },
  { id: 'qwen3.5-plus',   label: 'Qwen3.5 Plus' },
  { id: 'qwen3.6-plus',   label: 'Qwen3.6 Plus' },
  { id: 'qwen3-max',      label: 'Qwen3 Max' },
  { id: 'qwen-turbo',     label: 'Qwen Turbo' },
]

async function streamChat(
  messages: ChatMessage[],
  model: string,
  onDelta: (text: string) => void,
  onDone: () => void,
  onError: (msg: string) => void,
  signal: AbortSignal,
) {
  const resp = await fetch(`${BASE_URL}/api/ai/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, model }),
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
        // SSE data: may have optional space after colon (Axum adds one, Gin doesn't)
        // Empty data: line = \n character — must NOT be skipped
        const raw = line.slice(5).replace(/^ /, '')
        if (raw === '') {
          onDelta('\n')
          continue
        }
        const data = raw.trim()
        try {
          const parsed = JSON.parse(data)
          if (typeof parsed === 'string') onDelta(parsed)
          else if (parsed.model) { onDone(); return }
          else if (parsed.error) { onError(parsed.error); return }
        } catch {
          if (data) onDelta(data)
        }
      }
    }
  }
  onDone()
}

export default function AIChat({ pendingMessage, pendingModel, onMessageConsumed }: Props) {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [streamingText, setStreamingText] = useState('')
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [model, setModel] = useState('qwen3.5-plus')
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (open && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages, streamingText, open])

  const doStream = (newMessages: ChatMessage[], overrideModel?: string) => {
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl

    setLoading(true)
    setError(null)
    setStreamingText('')

    streamChat(
      newMessages,
      overrideModel ?? model,
      (delta) => setStreamingText(prev => prev + delta),
      () => {
        setStreamingText(prev => {
          if (prev) setMessages(msgs => [...msgs, { role: 'assistant', content: prev }])
          return ''
        })
        setLoading(false)
      },
      (msg) => { setError(msg); setLoading(false); setStreamingText('') },
      ctrl.signal,
    )
  }

  // Auto-send when pendingMessage is injected
  useEffect(() => {
    if (!pendingMessage) return
    setOpen(true)
    if (pendingModel) setModel(pendingModel)
    const userMsg: ChatMessage = { role: 'user', content: pendingMessage }
    const next = [...messages, userMsg]
    setMessages(next)
    onMessageConsumed?.()
    doStream(next, pendingModel)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingMessage])

  const sendMessage = () => {
    const text = input.trim()
    if (!text || loading) return
    const userMsg: ChatMessage = { role: 'user', content: text }
    const next = [...messages, userMsg]
    setMessages(next)
    setInput('')
    doStream(next)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage() }
  }

  const clearChat = () => {
    abortRef.current?.abort()
    setMessages([])
    setStreamingText('')
    setError(null)
    setLoading(false)
  }

  const bubbleStyle = (role: 'user' | 'assistant'): React.CSSProperties => ({
    maxWidth: '88%', padding: '9px 13px',
    borderRadius: role === 'user' ? '18px 18px 4px 18px' : '18px 18px 18px 4px',
    background: role === 'user' ? 'linear-gradient(135deg, #667eea, #764ba2)' : '#f0f0f0',
    color: role === 'user' ? '#fff' : '#333',
    fontSize: 14, lineHeight: 1.6,
    alignSelf: role === 'user' ? 'flex-end' : 'flex-start',
    wordBreak: 'break-word',
  })

  // ReactMarkdown components with inline styles — no CSS class dependency
  const mdComponents: Components = {
    p:          ({ children }) => <p style={{ margin: '0 0 6px' }}>{children}</p>,
    h1:         ({ children }) => <h1 style={{ margin: '8px 0 4px', fontSize: '1.1em', fontWeight: 700 }}>{children}</h1>,
    h2:         ({ children }) => <h2 style={{ margin: '8px 0 4px', fontSize: '1.05em', fontWeight: 700 }}>{children}</h2>,
    h3:         ({ children }) => <h3 style={{ margin: '6px 0 3px', fontSize: '1em', fontWeight: 700 }}>{children}</h3>,
    ul:         ({ children }) => <ul style={{ margin: '4px 0', paddingLeft: 18 }}>{children}</ul>,
    ol:         ({ children }) => <ol style={{ margin: '4px 0', paddingLeft: 18 }}>{children}</ol>,
    li:         ({ children }) => <li style={{ margin: '2px 0' }}>{children}</li>,
    strong:     ({ children }) => <strong style={{ fontWeight: 700 }}>{children}</strong>,
    em:         ({ children }) => <em style={{ fontStyle: 'italic' }}>{children}</em>,
    code:       ({ children, className }) => className
                  ? <code style={{ display: 'block', background: 'rgba(0,0,0,0.08)', padding: '8px 10px', borderRadius: 6, fontFamily: 'monospace', fontSize: 13, overflowX: 'auto', margin: '6px 0' }}>{children}</code>
                  : <code style={{ background: 'rgba(0,0,0,0.08)', padding: '1px 5px', borderRadius: 4, fontFamily: 'monospace', fontSize: '0.9em' }}>{children}</code>,
    pre:        ({ children }) => <pre style={{ margin: '6px 0', background: 'rgba(0,0,0,0.07)', borderRadius: 8, padding: '10px 12px', overflowX: 'auto' }}>{children}</pre>,
    blockquote: ({ children }) => <blockquote style={{ borderLeft: '3px solid rgba(0,0,0,0.2)', margin: '6px 0', paddingLeft: 10, opacity: 0.8 }}>{children}</blockquote>,
    table:      ({ children }) => <table style={{ borderCollapse: 'collapse', width: '100%', margin: '6px 0', fontSize: 13 }}>{children}</table>,
    th:         ({ children }) => <th style={{ border: '1px solid rgba(0,0,0,0.15)', padding: '4px 8px', background: 'rgba(0,0,0,0.06)', fontWeight: 600, textAlign: 'left' }}>{children}</th>,
    td:         ({ children }) => <td style={{ border: '1px solid rgba(0,0,0,0.15)', padding: '4px 8px' }}>{children}</td>,
    a:          ({ children, href }) => <a href={href} target="_blank" rel="noopener noreferrer" style={{ color: '#667eea' }}>{children}</a>,
  }

  return (
    <>
      <button
        style={{
          position: 'fixed', bottom: 28, right: 28,
          width: 56, height: 56, borderRadius: '50%',
          background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
          border: 'none', cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 4px 20px rgba(102,126,234,0.5)',
          zIndex: 1000, fontSize: 24, color: '#fff', transition: 'transform 0.2s',
        }}
        onClick={() => setOpen(o => !o)}
        onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.transform = 'scale(1.1)' }}
        onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.transform = 'scale(1)' }}
      >
        {open ? '✕' : '✦'}
      </button>

      {open && (
        <div style={{
          position: 'fixed', bottom: 96, right: 28,
          width: 360, height: 500, background: '#fff',
          borderRadius: 20, boxShadow: '0 8px 40px rgba(0,0,0,0.18)',
          display: 'flex', flexDirection: 'column', overflow: 'hidden', zIndex: 999,
        }}>
          <div style={{
            background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
            padding: '10px 14px', color: '#fff',
            display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8,
          }}>
            <div style={{ fontWeight: 700, fontSize: 15, whiteSpace: 'nowrap' }}>AI Assistant</div>
            <select
              value={model}
              onChange={e => setModel(e.target.value)}
              disabled={loading}
              style={{
                flex: 1, fontSize: 12, padding: '3px 6px', borderRadius: 6,
                border: 'none', background: 'rgba(255,255,255,0.2)',
                color: '#fff', cursor: 'pointer', outline: 'none',
              }}
            >
              {MODELS.map(m => (
                <option key={m.id} value={m.id} style={{ background: '#764ba2', color: '#fff' }}>
                  {m.label}
                </option>
              ))}
            </select>
            <button
              onClick={clearChat}
              style={{ background: 'rgba(255,255,255,0.2)', border: 'none', borderRadius: 8, color: '#fff', padding: '4px 10px', cursor: 'pointer', fontSize: 12, whiteSpace: 'nowrap' }}
            >
              Clear
            </button>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {messages.length === 0 && !streamingText && (
              <div style={{ textAlign: 'center', color: '#aaa', fontSize: 13, marginTop: 40 }}>
                Ask me anything, or click "AI分析" on a stock!
              </div>
            )}
            {messages.map((msg, idx) => (
              <div key={idx} style={bubbleStyle(msg.role)}>
                {msg.role === 'assistant'
                  ? <ReactMarkdown components={mdComponents}>{msg.content}</ReactMarkdown>
                  : msg.content
                }
              </div>
            ))}
            {/* Streaming bubble — plain text while streaming, avoids partial-markdown glitches */}
            {(loading || streamingText) && (
              <div style={{ ...bubbleStyle('assistant'), whiteSpace: 'pre-wrap' }}>
                {streamingText || ''}{loading && <span style={{ opacity: 0.4 }}>▍</span>}
              </div>
            )}
            {error && <div style={{ color: '#f44336', fontSize: 12, textAlign: 'center' }}>Error: {error}</div>}
            <div ref={messagesEndRef} />
          </div>

          <div style={{ display: 'flex', gap: 8, padding: '10px 14px', borderTop: '1px solid #eee', background: '#fafafa' }}>
            <input
              style={{ flex: 1, padding: '8px 12px', borderRadius: 20, border: '1px solid #ddd', outline: 'none', fontSize: 14 }}
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Type a message..."
              disabled={loading}
            />
            <button
              style={{
                padding: '8px 14px', borderRadius: 20, border: 'none',
                background: loading ? '#ccc' : 'linear-gradient(135deg, #667eea, #764ba2)',
                color: '#fff', cursor: loading ? 'not-allowed' : 'pointer', fontWeight: 600, fontSize: 13,
              }}
              onClick={sendMessage}
              disabled={loading}
            >
              Send
            </button>
          </div>
        </div>
      )}
    </>
  )
}
