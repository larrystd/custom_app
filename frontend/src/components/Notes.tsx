import { useState, useEffect, useRef } from 'react'
import { listNotes, getNote, saveNote, deleteNote, NoteFile } from '../api/client'

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''

type View = 'list' | 'edit' | 'view'

export default function Notes() {
  const [view, setView] = useState<View>('list')
  const [files, setFiles] = useState<NoteFile[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Editor state
  const [fileName, setFileName] = useState('')
  const [content, setContent] = useState('')
  const [saving, setSaving] = useState(false)
  const [isNew, setIsNew] = useState(true)
  const [previewImg, setPreviewImg] = useState<string | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return
    setError(null)
    for (let i = 0; i < files.length; i++) {
      const form = new FormData()
      form.append('file', files[i])
      try {
        await fetch(`${BASE_URL}/api/notes/upload`, { method: 'POST', body: form, credentials: 'include' })
      } catch {
        setError(`上传失败: ${files[i].name}`)
      }
    }
    if (fileInputRef.current) fileInputRef.current.value = ''
    loadFiles()
  }

  const isImage = (name: string) => /\.(png|jpe?g|gif|webp|svg|bmp|ico)$/i.test(name)

  const rawUrl = (name: string) => `${BASE_URL}/api/notes-raw/${encodeURIComponent(name)}`

  const handleDownload = async (name: string) => {
    try {
      const resp = await fetch(rawUrl(name))
      const blob = await resp.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = name
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch {
      setError('下载失败')
    }
  }

  const handleDoubleClick = (name: string) => {
    if (isImage(name)) {
      setPreviewImg(rawUrl(name))
    }
  }

  const loadFiles = () => {
    setLoading(true)
    setError(null)
    listNotes()
      .then(r => setFiles(r.files ?? []))
      .catch(e => setError(e instanceof Error ? e.message : 'Failed'))
      .finally(() => setLoading(false))
  }

  useEffect(() => { loadFiles() }, [])

  const openFile = async (name: string, mode: View) => {
    try {
      const data = await getNote(name)
      setFileName(data.name)
      setContent(data.content)
      setIsNew(false)
      setView(mode)
    } catch {
      setError('无法打开文件')
    }
  }

  const handleNew = () => {
    setFileName('')
    setContent('')
    setIsNew(true)
    setView('edit')
  }

  const handleSave = async () => {
    if (!fileName.trim()) { setError('请输入文件名'); return }
    setSaving(true)
    setError(null)
    try {
      await saveNote(fileName.trim(), content)
      setSaving(false)
      setView('list')
      loadFiles()
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败')
      setSaving(false)
    }
  }

  const handleDelete = async (name: string) => {
    try {
      await deleteNote(name)
      loadFiles()
    } catch {
      setError('删除失败')
    }
  }

  const formatSize = (n: number): string => {
    if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB'
    if (n >= 1024) return (n / 1024).toFixed(1) + ' KB'
    return n + ' B'
  }

  const formatTime = (t: string): string => {
    try {
      return new Date(t).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    } catch { return '' }
  }

  const cardStyle: React.CSSProperties = {
    background: '#fff', borderRadius: 16, padding: '20px 24px',
    boxShadow: '0 2px 12px rgba(0,0,0,0.08)',
  }

  const btnStyle = (bg: string): React.CSSProperties => ({
    padding: '6px 14px', borderRadius: 8, border: 'none',
    background: bg, color: '#fff', cursor: 'pointer',
    fontWeight: 600, fontSize: 13,
  })

  // ── List View ──
  if (view === 'list') {
    return (
      <div style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#333' }}>📋 信息同步</h2>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              onChange={handleUpload}
              style={{ display: 'none' }}
            />
            <button onClick={() => fileInputRef.current?.click()} style={btnStyle('#1e90ff')}>
              上传
            </button>
            <button onClick={handleNew} style={btnStyle('linear-gradient(135deg, #667eea, #764ba2)')}>
              + 新建
            </button>
          </div>
        </div>

        {loading && <div style={{ color: '#aaa', fontSize: 13 }}>加载中...</div>}
        {error && <div style={{ color: '#f44336', fontSize: 13, marginBottom: 8 }}>错误: {error}</div>}

        {!loading && files.length === 0 && !error && (
          <div style={{ color: '#bbb', fontSize: 14, textAlign: 'center', padding: 20 }}>
            暂无文件，点击"+ 新建"创建
          </div>
        )}

        {/* Image preview overlay */}
        {previewImg && (
          <div
            onClick={() => setPreviewImg(null)}
            style={{
              position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
              background: 'rgba(0,0,0,0.85)', zIndex: 9999,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <img
              src={previewImg}
              alt="preview"
              style={{ maxWidth: '92vw', maxHeight: '88vh', borderRadius: 8, objectFit: 'contain' }}
              onClick={e => e.stopPropagation()}
            />
            <div style={{
              position: 'absolute', top: 16, right: 20,
              color: '#fff', fontSize: 28, cursor: 'pointer', fontWeight: 300,
            }}>
              ✕
            </div>
          </div>
        )}

        {files.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {files.map(f => (
              <div key={f.name} style={{
                background: '#f8f9fa', borderRadius: 10, padding: '10px 14px',
                display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8,
              }}>
                {isImage(f.name) && (
                  <img
                    src={rawUrl(f.name)}
                    alt=""
                    style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 6, flexShrink: 0, cursor: 'pointer' }}
                    onDoubleClick={() => handleDoubleClick(f.name)}
                  />
                )}
                <div
                  style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}
                  onClick={() => isImage(f.name) ? handleDoubleClick(f.name) : openFile(f.name, 'view')}
                  onDoubleClick={() => handleDoubleClick(f.name)}
                >
                  <div style={{ fontWeight: 600, fontSize: 14, color: '#333' }}>
                    {f.name}
                  </div>
                  <div style={{ fontSize: 11, color: '#999' }}>
                    {formatSize(f.size)} · {formatTime(f.modified_at)}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button
                    onClick={() => handleDownload(f.name)}
                    style={{ fontSize: 11, padding: '3px 8px', borderRadius: 6, border: '1px solid #22c55e', background: 'transparent', color: '#22c55e', cursor: 'pointer' }}
                  >
                    下载
                  </button>
                  <button
                    onClick={() => openFile(f.name, 'edit')}
                    style={{ fontSize: 11, padding: '3px 8px', borderRadius: 6, border: '1px solid #667eea', background: 'transparent', color: '#667eea', cursor: 'pointer' }}
                  >
                    编辑
                  </button>
                  <button
                    onClick={() => handleDelete(f.name)}
                    style={{ fontSize: 11, padding: '3px 8px', borderRadius: 6, border: '1px solid #f44336', background: 'transparent', color: '#f44336', cursor: 'pointer' }}
                  >
                    删除
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    )
  }

  // ── View Mode ──
  if (view === 'view') {
    return (
      <div style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#333' }}>{fileName}</h2>
          <div style={{ display: 'flex', gap: 6 }}>
            <button onClick={() => handleDownload(fileName)} style={btnStyle('#22c55e')}>下载</button>
            <button onClick={() => setView('edit')} style={btnStyle('#667eea')}>编辑</button>
            <button onClick={() => { setView('list'); setError(null) }} style={btnStyle('#999')}>返回</button>
          </div>
        </div>
        <div style={{
          background: '#f8f9fa', borderRadius: 10, padding: '14px 16px',
          fontSize: 14, lineHeight: 1.8, color: '#333',
          whiteSpace: 'pre-wrap', wordBreak: 'break-word',
          maxHeight: 500, overflowY: 'auto',
        }}>
          {content || '(空文件)'}
        </div>
      </div>
    )
  }

  // ── Edit Mode ──
  return (
    <div style={cardStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#333' }}>
          {isNew ? '新建文件' : `编辑: ${fileName}`}
        </h2>
        <div style={{ display: 'flex', gap: 6 }}>
          <button onClick={handleSave} disabled={saving} style={btnStyle(saving ? '#aaa' : '#22c55e')}>
            {saving ? '保存中...' : '保存'}
          </button>
          <button onClick={() => { setView('list'); setError(null) }} style={btnStyle('#999')}>取消</button>
        </div>
      </div>

      {error && <div style={{ color: '#f44336', fontSize: 13, marginBottom: 8 }}>{error}</div>}

      {isNew && (
        <input
          value={fileName}
          onChange={e => setFileName(e.target.value)}
          placeholder="文件名（如: notes.md）"
          style={{
            width: '100%', padding: '8px 12px', borderRadius: 8,
            border: '1px solid #ddd', fontSize: 14, outline: 'none',
            marginBottom: 10, boxSizing: 'border-box',
          }}
        />
      )}

      <textarea
        value={content}
        onChange={e => setContent(e.target.value)}
        placeholder="输入内容..."
        style={{
          width: '100%', minHeight: 300, padding: '12px 14px', borderRadius: 10,
          border: '1px solid #ddd', fontSize: 14, lineHeight: 1.7,
          outline: 'none', resize: 'vertical', fontFamily: 'inherit',
          boxSizing: 'border-box',
        }}
      />
    </div>
  )
}
