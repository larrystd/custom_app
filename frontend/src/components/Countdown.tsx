import { useState, useEffect } from 'react'

function daysBetween(a: Date, b: Date): number {
  return Math.ceil((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24))
}

function getNextOccurrence(month: number, day: number): Date {
  const now = new Date()
  const thisYear = new Date(now.getFullYear(), month - 1, day)
  if (thisYear.getTime() > now.getTime()) return thisYear
  return new Date(now.getFullYear() + 1, month - 1, day)
}

export default function Countdown() {
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000)
    return () => clearInterval(t)
  }, [])

  // Anniversary: 2022.8.11
  const annivStart = new Date(2022, 7, 11)
  const totalDays = daysBetween(annivStart, now)
  const nextAnniv = getNextOccurrence(8, 11)
  const daysToAnniv = daysBetween(now, nextAnniv)
  const nextAnnivYear = nextAnniv.getFullYear() - 2022

  // Birthday: 5.15
  const nextBday = getNextOccurrence(5, 15)
  const daysToBday = daysBetween(now, nextBday)
  const bdayIsToday = daysToBday === 0

  const numStyle: React.CSSProperties = { fontSize: 36, fontWeight: 800, lineHeight: 1.1 }
  const labelStyle: React.CSSProperties = { fontSize: 11, color: '#999', marginTop: 2 }
  const subNumStyle: React.CSSProperties = { fontSize: 22, fontWeight: 800, lineHeight: 1.1 }

  return (
    <div style={{ background: 'var(--card)', borderRadius: 16, padding: '20px 24px', boxShadow: '0 2px 12px var(--shadow)' }}>
      <h2 style={{ margin: '0 0 14px', fontSize: 18, fontWeight: 700 }}>纪念日</h2>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>

        {/* Left: Birthday */}
        <div style={{ background: bdayIsToday ? 'linear-gradient(135deg, #fff3cd, #ffe69c)' : 'linear-gradient(135deg, #f0f7ff, #e8f0fe)', borderRadius: 14, padding: '16px', textAlign: 'center', border: bdayIsToday ? '2px solid #ffc107' : 'none' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#333', marginBottom: 10 }}>🎂 宣宝生日</div>
          {bdayIsToday ? (
            <div style={{ ...numStyle, color: '#f59e0b' }}>今天!</div>
          ) : (
            <>
              <div style={{ ...numStyle, color: '#1e90ff' }}>{daysToBday}</div>
              <div style={labelStyle}>天后</div>
            </>
          )}
          <div style={{ fontSize: 11, color: '#aaa', marginTop: 8 }}>{nextBday.getFullYear()}.5.15</div>
        </div>

        {/* Right: Anniversary */}
        <div style={{ background: 'linear-gradient(135deg, #fff5f5, #ffe8f0)', borderRadius: 14, padding: '16px', textAlign: 'center' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#333', marginBottom: 10 }}>💕 在一起</div>
          <div style={{ ...numStyle, color: '#e74c3c' }}>{totalDays}</div>
          <div style={labelStyle}>天</div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 16, marginTop: 10 }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ ...subNumStyle, color: '#e74c3c' }}>{nextAnnivYear}</div>
              <div style={labelStyle}>周年</div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ ...subNumStyle, color: '#e74c3c' }}>{daysToAnniv}</div>
              <div style={labelStyle}>天后</div>
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#aaa', marginTop: 8 }}>2022.8.11</div>
        </div>

      </div>
    </div>
  )
}
