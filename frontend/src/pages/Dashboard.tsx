import { useState, useRef, useCallback, useEffect } from 'react'
import { useTheme } from '../theme'
import Weather from '../components/Weather'
import Stocks from '../components/Stocks'
import News from '../components/News'
import Markets from '../components/Markets'
import Trending from '../components/Trending'
import XTimeline from '../components/XTimeline'
import DailyBrief from '../components/DailyBrief'
import Notes from '../components/Notes'
import Todo from '../components/Todo'
import Countdown from '../components/Countdown'
import Pomodoro from '../components/Pomodoro'
import MarioGame from '../components/MarioGame'
import AIChat from '../components/AIChat'
import ErrorBoundary from '../components/ErrorBoundary'
import { StockData, getLayout, saveLayout, LayoutItem } from '../api/client'

const COMPONENTS: Record<string, { label: string; render: (key: string, onAnalyze?: (s: StockData, m?: string) => void) => JSX.Element }> = {
  weather:    { label: '天气',      render: (k) => <ErrorBoundary label="Weather"><Weather key={k} /></ErrorBoundary> },
  brief:      { label: '每日简报',  render: () => <ErrorBoundary label="DailyBrief"><DailyBrief /></ErrorBoundary> },
  stocks:     { label: '股票',      render: (k, onAnalyze) => <ErrorBoundary label="Stocks"><Stocks key={k} onAnalyze={onAnalyze!} /></ErrorBoundary> },
  news:       { label: '新闻',      render: (k) => <ErrorBoundary label="News"><News key={k} /></ErrorBoundary> },
  markets:    { label: '市场',      render: (k) => <ErrorBoundary label="Markets"><Markets key={k} /></ErrorBoundary> },
  trending:   { label: '热搜',      render: (k) => <ErrorBoundary label="Trending"><Trending key={k} /></ErrorBoundary> },
  xtimeline:  { label: 'X',        render: (k) => <ErrorBoundary label="XTimeline"><XTimeline key={k} /></ErrorBoundary> },
  notes:      { label: '笔记',      render: () => <ErrorBoundary label="Notes"><Notes /></ErrorBoundary> },
  countdown:  { label: '纪念日',    render: () => <ErrorBoundary label="Countdown"><Countdown /></ErrorBoundary> },
  todo:       { label: '待办',      render: () => <ErrorBoundary label="Todo"><Todo /></ErrorBoundary> },
  pomodoro:   { label: '番茄钟',    render: () => <ErrorBoundary label="Pomodoro"><Pomodoro /></ErrorBoundary> },
  mario:      { label: '超级玛丽',  render: () => <ErrorBoundary label="MarioGame"><MarioGame /></ErrorBoundary> },
}

const DEFAULT_ORDER: LayoutItem[] = Object.keys(COMPONENTS).map(id => ({ id, collapsed: false }))

export default function Dashboard() {
  const [pendingAnalysis, setPendingAnalysis] = useState<string | null>(null)
  const [pendingModel, setPendingModel] = useState<string | undefined>(undefined)
  const [refreshKey, setRefreshKey] = useState(0)
  const [layout, setLayout] = useState<LayoutItem[]>(DEFAULT_ORDER)
  const [showSettings, setShowSettings] = useState(false)
  const { theme, toggle: toggleTheme } = useTheme()

  // Pull-to-refresh state
  const [pullDistance, setPullDistance] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const startY = useRef(0)
  const pulling = useRef(false)
  const THRESHOLD = 80

  // Load layout from backend
  useEffect(() => {
    getLayout()
      .then(cfg => {
        if (cfg?.order?.length) {
          // Merge with defaults: keep all components, use saved order + collapsed state
          const savedMap = new Map(cfg.order.map(i => [i.id, i]))
          const merged: LayoutItem[] = []
          // Add saved items first (in saved order)
          for (const item of cfg.order) {
            if (COMPONENTS[item.id]) merged.push(item)
          }
          // Add any new components not in saved config
          for (const id of Object.keys(COMPONENTS)) {
            if (!savedMap.has(id)) merged.push({ id, collapsed: false })
          }
          setLayout(merged)
        }
      })
      .catch(() => {})
  }, [])

  const persistLayout = (items: LayoutItem[]) => {
    setLayout(items)
    saveLayout({ order: items }).catch(() => {})
  }

  const toggleCollapse = (id: string) => {
    persistLayout(layout.map(i => i.id === id ? { ...i, collapsed: !i.collapsed } : i))
  }

  const moveItem = (id: string, dir: -1 | 1) => {
    const idx = layout.findIndex(i => i.id === id)
    if (idx < 0) return
    const newIdx = idx + dir
    if (newIdx < 0 || newIdx >= layout.length) return
    const next = [...layout]
    ;[next[idx], next[newIdx]] = [next[newIdx], next[idx]]
    persistLayout(next)
  }

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    if (window.scrollY === 0 && !refreshing) {
      startY.current = e.touches[0].clientY
      pulling.current = true
    }
  }, [refreshing])

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    if (!pulling.current) return
    const dy = e.touches[0].clientY - startY.current
    if (dy > 0) setPullDistance(Math.min(dy * 0.5, 120))
    else { pulling.current = false; setPullDistance(0) }
  }, [])

  const handleTouchEnd = useCallback(() => {
    if (!pulling.current) return
    pulling.current = false
    if (pullDistance >= THRESHOLD) {
      setRefreshing(true); setPullDistance(50)
      setRefreshKey(k => k + 1)
      setTimeout(() => { setRefreshing(false); setPullDistance(0) }, 1500)
    } else setPullDistance(0)
  }, [pullDistance])

  const handleAnalyze = (stock: StockData, model?: string) => {
    const currency = stock.currency === 'CNY' ? '¥' : stock.currency === 'HKD' ? 'HK$' : '$'
    const msg =
      `请分析这只股票的近期走势和投资价值。严格用Markdown格式输出，每个标题前必须有空行。\n\n` +
      `股票信息：\n` +
      `- 代码: ${stock.symbol}\n` +
      `- 名称: ${stock.name}\n` +
      `- 价格: ${currency}${stock.price.toFixed(2)}\n` +
      `- 涨跌: ${stock.change_percent >= 0 ? '+' : ''}${stock.change_percent.toFixed(2)}%\n` +
      `- 最高: ${currency}${stock.high.toFixed(2)}\n` +
      `- 最低: ${currency}${stock.low.toFixed(2)}\n` +
      `- 交易所: ${stock.exchange}\n\n` +
      `请按以下结构输出：\n\n## 基本面概况\n\n## 技术面分析\n\n## 风险提示\n\n## 操作建议`
    setPendingAnalysis(msg)
    if (model) setPendingModel(model)
  }

  return (
    <div
      style={{ minHeight: '100vh', background: 'var(--bg)', padding: '0 20px 24px', overscrollBehavior: 'none', transition: 'background 0.3s' }}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* Pull indicator */}
      <div style={{
        height: pullDistance, display: 'flex', alignItems: 'center', justifyContent: 'center',
        transition: pulling.current ? 'none' : 'height 0.3s ease', overflow: 'hidden',
      }}>
        <div style={{
          fontSize: 13, color: '#999',
          transform: `rotate(${refreshing ? 360 : pullDistance >= THRESHOLD ? 180 : 0}deg)`,
          transition: refreshing ? 'transform 0.6s linear' : 'transform 0.2s',
          animation: refreshing ? 'spin 0.8s linear infinite' : 'none',
        }}>
          {refreshing ? '↻' : '↓'}
        </div>
        <span style={{ fontSize: 12, color: '#999', marginLeft: 6 }}>
          {refreshing ? '刷新中...' : pullDistance >= THRESHOLD ? '松开刷新' : '下拉刷新'}
        </span>
      </div>

      <div style={{ textAlign: 'center', marginBottom: 28, paddingTop: pullDistance > 0 ? 0 : 24 }}>
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10 }}>
          <h1 style={{
            margin: '0 0 4px', fontSize: 32, fontWeight: 800,
            background: 'linear-gradient(135deg, #1e90ff, #764ba2)',
            WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
          }}>
            Personal Dashboard
          </h1>
          <button onClick={toggleTheme}
            style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 18, color: 'var(--text4)', padding: 0, lineHeight: 1 }}
            title={theme === 'dark' ? '切换亮色' : '切换暗色'}>
            {theme === 'dark' ? '☀' : '☾'}
          </button>
          <button onClick={() => setShowSettings(!showSettings)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 20, color: 'var(--text4)', padding: 0, lineHeight: 1 }}
            title="设置布局">
            {showSettings ? '✕' : '⚙'}
          </button>
        </div>
        <p style={{ margin: 0, color: 'var(--text3)', fontSize: 14 }}>
          {new Date().toLocaleDateString('zh-CN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
        </p>
      </div>

      {/* Settings panel */}
      {showSettings && (
        <div style={{
          maxWidth: 800, margin: '0 auto 20px', background: 'var(--card)', borderRadius: 16,
          padding: '16px 20px', boxShadow: '0 2px 12px var(--shadow)',
        }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)', marginBottom: 12 }}>布局设置</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {layout.map((item, idx) => (
              <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', background: 'var(--card-inner)', borderRadius: 8 }}>
                <span style={{ flex: 1, fontSize: 14, color: 'var(--text)' }}>{COMPONENTS[item.id]?.label ?? item.id}</span>
                <button onClick={() => toggleCollapse(item.id)}
                  style={{ padding: '2px 8px', borderRadius: 6, border: '1px solid var(--border)', background: item.collapsed ? '#fee' : '#efe', cursor: 'pointer', fontSize: 11, color: item.collapsed ? '#c33' : '#3a3' }}>
                  {item.collapsed ? '已隐藏' : '显示中'}
                </button>
                <button disabled={idx === 0} onClick={() => moveItem(item.id, -1)}
                  style={{ padding: '2px 6px', borderRadius: 4, border: '1px solid var(--border)', background: 'var(--card)', cursor: idx === 0 ? 'default' : 'pointer', color: idx === 0 ? 'var(--text5)' : 'var(--text2)', fontSize: 12 }}>↑</button>
                <button disabled={idx === layout.length - 1} onClick={() => moveItem(item.id, 1)}
                  style={{ padding: '2px 6px', borderRadius: 4, border: '1px solid var(--border)', background: 'var(--card)', cursor: idx === layout.length - 1 ? 'default' : 'pointer', color: idx === layout.length - 1 ? 'var(--text5)' : 'var(--text2)', fontSize: 12 }}>↓</button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 800, margin: '0 auto' }}>
        {layout.filter(i => !i.collapsed && COMPONENTS[i.id]).map(item => {
          const comp = COMPONENTS[item.id]
          const rk = `${item.id}-${refreshKey}`
          return (
            <div key={item.id}>
              {comp.render(rk, item.id === 'stocks' ? handleAnalyze : undefined)}
            </div>
          )
        })}
      </div>

      <AIChat
        pendingMessage={pendingAnalysis}
        pendingModel={pendingModel}
        onMessageConsumed={() => { setPendingAnalysis(null); setPendingModel(undefined) }}
      />
    </div>
  )
}
