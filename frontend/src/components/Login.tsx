import { useState } from 'react'
import { login } from '../api/client'

export default function Login({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!password.trim()) return
    setLoading(true)
    setError('')
    try {
      const res = await login(password)
      if (res.ok) {
        onSuccess()
      }
    } catch {
      setError('密码错误')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%)',
      padding: 20,
    }}>
      <form onSubmit={handleSubmit} style={{
        background: 'rgba(255,255,255,0.95)', borderRadius: 20, padding: '40px 36px',
        width: '100%', maxWidth: 360, boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
      }}>
        <h1 style={{
          margin: '0 0 8px', fontSize: 28, fontWeight: 800, textAlign: 'center',
          background: 'linear-gradient(135deg, #1e90ff, #764ba2)',
          WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
        }}>
          Dashboard
        </h1>
        <p style={{ margin: '0 0 28px', textAlign: 'center', color: '#999', fontSize: 14 }}>
          请输入密码
        </p>

        <input
          type="password"
          value={password}
          onChange={e => setPassword(e.target.value)}
          placeholder="密码"
          autoFocus
          style={{
            width: '100%', padding: '12px 16px', borderRadius: 12,
            border: error ? '2px solid #ef4444' : '2px solid #e0e0e0',
            outline: 'none', fontSize: 16, boxSizing: 'border-box',
            background: '#f8f9fa', transition: 'border-color 0.2s',
          }}
          onFocus={e => { if (!error) e.target.style.borderColor = '#1e90ff' }}
          onBlur={e => { if (!error) e.target.style.borderColor = '#e0e0e0' }}
        />

        {error && (
          <div style={{ color: '#ef4444', fontSize: 13, marginTop: 8, textAlign: 'center' }}>{error}</div>
        )}

        <button type="submit" disabled={loading}
          style={{
            width: '100%', padding: '12px 0', borderRadius: 12, border: 'none',
            background: loading ? '#ccc' : 'linear-gradient(135deg, #1e90ff, #764ba2)',
            color: '#fff', fontSize: 16, fontWeight: 700, cursor: loading ? 'default' : 'pointer',
            marginTop: 16, transition: 'opacity 0.2s',
          }}>
          {loading ? '验证中...' : '登录'}
        </button>
      </form>
    </div>
  )
}
