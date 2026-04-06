import { useState, useEffect, useRef, useCallback } from 'react'

type Mode = 'work' | 'break'

const PRESETS = [
  { work: 25, break: 5, label: '25/5' },
  { work: 45, break: 10, label: '45/10' },
  { work: 60, break: 15, label: '60/15' },
]

export default function Pomodoro() {
  const [started, setStarted] = useState(false)
  if (!started) {
    return (
      <div style={{ background: '#fff', borderRadius: 16, padding: '20px 24px', boxShadow: '0 2px 12px rgba(0,0,0,0.08)', textAlign: 'center' }}>
        <button onClick={() => setStarted(true)}
          style={{ padding: '12px 28px', borderRadius: 12, border: 'none', cursor: 'pointer', fontSize: 15, fontWeight: 700, background: 'linear-gradient(135deg, #ff6b6b, #ee5a24)', color: '#fff' }}>
          启动番茄钟
        </button>
      </div>
    )
  }
  return <PomodoroTimer onClose={() => setStarted(false)} />
}

function PomodoroTimer({ onClose }: { onClose: () => void }) {
  const [preset, setPreset] = useState(0)
  const [mode, setMode] = useState<Mode>('work')
  const [seconds, setSeconds] = useState(PRESETS[0].work * 60)
  const [running, setRunning] = useState(false)
  const [rounds, setRounds] = useState(0)
  const [flashing, setFlashing] = useState(false)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const audioCtx = useRef<AudioContext | null>(null)

  const totalSeconds = mode === 'work' ? PRESETS[preset].work * 60 : PRESETS[preset].break * 60

  // Request notification permission on mount
  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission()
    }
  }, [])

  const sendNotification = useCallback((title: string, body: string) => {
    // Browser notification
    if ('Notification' in window && Notification.permission === 'granted') {
      try { new Notification(title, { body, icon: '/icon-192.png' }) } catch {}
    }
    // Visual flash
    setFlashing(true)
    setTimeout(() => setFlashing(false), 3000)
  }, [])

  const playAlarm = useCallback(() => {
    try {
      if (!audioCtx.current) audioCtx.current = new AudioContext()
      const ctx = audioCtx.current
      // Play a noticeable alarm pattern: 3 beeps
      const notes = [800, 1000, 1200, 0, 800, 1000, 1200]
      let t = ctx.currentTime
      for (const freq of notes) {
        if (freq === 0) { t += 0.2; continue }
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.connect(gain); gain.connect(ctx.destination)
        osc.type = 'square'
        osc.frequency.value = freq
        gain.gain.setValueAtTime(0.2, t)
        gain.gain.exponentialRampToValueAtTime(0.01, t + 0.25)
        osc.start(t)
        osc.stop(t + 0.25)
        t += 0.3
      }
    } catch {}
  }, [])

  useEffect(() => {
    if (running) {
      intervalRef.current = setInterval(() => {
        setSeconds(prev => {
          if (prev <= 1) {
            playAlarm()
            if (mode === 'work') {
              sendNotification('番茄钟', `专注 ${PRESETS[preset].work} 分钟完成! 休息一下吧`)
              setMode('break')
              setRounds(r => r + 1)
              return PRESETS[preset].break * 60
            } else {
              sendNotification('番茄钟', '休息结束! 开始新一轮专注')
              setMode('work')
              return PRESETS[preset].work * 60
            }
          }
          return prev - 1
        })
      }, 1000)
    }
    return () => { if (intervalRef.current) clearInterval(intervalRef.current) }
  }, [running, mode, preset, playAlarm, sendNotification])

  // Update page title with timer
  useEffect(() => {
    if (running) {
      const mins = Math.floor(seconds / 60)
      const secs = seconds % 60
      document.title = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')} - ${mode === 'work' ? '专注' : '休息'}`
    }
    return () => { document.title = 'Personal Dashboard' }
  }, [seconds, running, mode])

  const reset = () => {
    setRunning(false); setMode('work'); setSeconds(PRESETS[preset].work * 60)
  }

  const switchPreset = (idx: number) => {
    setPreset(idx); setRunning(false); setMode('work'); setSeconds(PRESETS[idx].work * 60)
  }

  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  const progress = 1 - seconds / totalSeconds
  const circumference = 2 * Math.PI * 54
  const isWork = mode === 'work'
  const color = isWork ? '#ff6b6b' : '#4ecdc4'

  return (
    <div style={{
      background: flashing ? (isWork ? '#fff5f5' : '#f0fffe') : '#fff',
      borderRadius: 16, padding: '20px 24px', boxShadow: '0 2px 12px rgba(0,0,0,0.08)',
      transition: 'background 0.3s',
      border: flashing ? `2px solid ${color}` : '2px solid transparent',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#333' }}>番茄钟</h2>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          {PRESETS.map((p, i) => (
            <button key={i} onClick={() => switchPreset(i)}
              style={{ padding: '3px 10px', borderRadius: 14, border: 'none', cursor: 'pointer', fontSize: 11, fontWeight: 600, background: preset === i ? '#ff6b6b' : '#f0f0f0', color: preset === i ? '#fff' : '#666' }}>
              {p.label}
            </button>
          ))}
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 16, color: '#ccc', padding: '0 4px' }}>✕</button>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
        <div style={{ position: 'relative', width: 130, height: 130 }}>
          <svg width="130" height="130" style={{ transform: 'rotate(-90deg)' }}>
            <circle cx="65" cy="65" r="54" fill="none" stroke="#f0f0f0" strokeWidth="8" />
            <circle cx="65" cy="65" r="54" fill="none"
              stroke={color} strokeWidth="8"
              strokeDasharray={circumference} strokeDashoffset={circumference * (1 - progress)}
              strokeLinecap="round" style={{ transition: 'stroke-dashoffset 1s linear' }} />
          </svg>
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ fontSize: 28, fontWeight: 800, color: '#333', fontVariantNumeric: 'tabular-nums' }}>
              {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
            </div>
            <div style={{ fontSize: 11, color, fontWeight: 600 }}>
              {isWork ? '专注中' : '休息中'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <button onClick={() => setRunning(!running)}
            style={{ padding: '8px 24px', borderRadius: 20, border: 'none', cursor: 'pointer', fontSize: 14, fontWeight: 700, background: running ? '#f0f0f0' : 'linear-gradient(135deg, #ff6b6b, #ee5a24)', color: running ? '#666' : '#fff' }}>
            {running ? '暂停' : '开始'}
          </button>
          <button onClick={reset}
            style={{ padding: '8px 16px', borderRadius: 20, border: '1px solid #ddd', background: '#fff', cursor: 'pointer', fontSize: 14, color: '#666' }}>
            重置
          </button>
        </div>

        <div style={{ fontSize: 12, color: '#aaa' }}>已完成 {rounds} 个番茄</div>
      </div>
    </div>
  )
}
