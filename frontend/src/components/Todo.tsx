import { useState, useEffect, useRef, useCallback } from 'react'
import { getTodos, saveTodosAPI, TodoItem } from '../api/client'

export default function Todo() {
  const [todos, setTodos] = useState<TodoItem[]>([])
  const [input, setInput] = useState('')
  const [loaded, setLoaded] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Load from backend on mount
  useEffect(() => {
    getTodos()
      .then(data => {
        if (Array.isArray(data) && data.length > 0) {
          setTodos(data)
        } else {
          // Migrate from localStorage if backend is empty
          try {
            const raw = localStorage.getItem('dashboard_todos')
            if (raw) {
              const local = JSON.parse(raw) as TodoItem[]
              if (local.length > 0) {
                setTodos(local)
                saveTodosAPI(local)
                localStorage.removeItem('dashboard_todos')
              }
            }
          } catch {}
        }
      })
      .catch(() => {})
      .finally(() => setLoaded(true))
  }, [])

  // Debounced save to backend
  const syncToBackend = useCallback((items: TodoItem[]) => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      saveTodosAPI(items).catch(() => {})
    }, 500)
  }, [])

  const updateTodos = (updater: (prev: TodoItem[]) => TodoItem[]) => {
    setTodos(prev => {
      const next = updater(prev)
      syncToBackend(next)
      return next
    })
  }

  const addTodo = () => {
    const text = input.trim()
    if (!text) return
    const newItem: TodoItem = {
      id: Date.now().toString(),
      text,
      done: false,
      createdAt: Date.now(),
    }
    updateTodos(prev => [newItem, ...prev])
    setInput('')
    inputRef.current?.focus()
  }

  const toggleTodo = (id: string) => {
    updateTodos(prev => prev.map(t => t.id === id ? { ...t, done: !t.done } : t))
  }

  const deleteTodo = (id: string) => {
    updateTodos(prev => prev.filter(t => t.id !== id))
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); addTodo() }
  }

  const pending = todos.filter(t => !t.done)
  const completed = todos.filter(t => t.done)

  const renderItem = (todo: TodoItem) => (
    <div key={todo.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 4px', borderBottom: '1px solid #f5f5f5' }}>
      <button onClick={() => toggleTodo(todo.id)}
        style={{
          width: 20, height: 20, borderRadius: '50%', flexShrink: 0,
          border: todo.done ? 'none' : '2px solid #d0d0d0',
          background: todo.done ? 'linear-gradient(135deg, #667eea, #764ba2)' : 'transparent',
          cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
        }}>
        {todo.done && <span style={{ color: '#fff', fontSize: 11, lineHeight: 1 }}>✓</span>}
      </button>
      <span style={{ flex: 1, fontSize: 14, color: todo.done ? '#aaa' : '#333', textDecoration: todo.done ? 'line-through' : 'none', wordBreak: 'break-word' }}>
        {todo.text}
      </span>
      <button onClick={() => deleteTodo(todo.id)}
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#ccc', fontSize: 16, padding: '0 4px', lineHeight: 1, flexShrink: 0 }}>
        ×
      </button>
    </div>
  )

  if (!loaded) return null

  return (
    <div style={{ background: '#fff', borderRadius: 16, padding: '20px 24px', boxShadow: '0 2px 12px rgba(0,0,0,0.08)' }}>
      <h2 style={{ margin: '0 0 12px', fontSize: 18, fontWeight: 700, color: '#333' }}>待办事项</h2>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <input ref={inputRef} style={{ flex: 1, padding: '8px 14px', borderRadius: 20, border: '1px solid #e0e0e0', outline: 'none', fontSize: 14, background: '#f8f9fa' }}
          value={input} onChange={e => setInput(e.target.value)} onKeyDown={handleKeyDown} placeholder="添加新任务，按 Enter 确认..." />
        <button onClick={addTodo}
          style={{ padding: '8px 16px', borderRadius: 20, border: 'none', background: 'linear-gradient(135deg, #667eea, #764ba2)', color: '#fff', cursor: 'pointer', fontWeight: 600, fontSize: 13, flexShrink: 0 }}>
          添加
        </button>
      </div>
      {todos.length === 0 && <div style={{ textAlign: 'center', color: '#ccc', padding: '20px 0', fontSize: 14 }}>暂无任务</div>}
      {pending.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: '#999', marginBottom: 6 }}>未完成 ({pending.length})</div>
          {pending.map(renderItem)}
        </div>
      )}
      {completed.length > 0 && (
        <div>
          <div style={{ fontSize: 12, fontWeight: 600, color: '#bbb', marginBottom: 6 }}>已完成 ({completed.length})</div>
          {completed.map(renderItem)}
        </div>
      )}
    </div>
  )
}
