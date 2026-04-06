import { useState, useEffect, useRef, useCallback } from 'react'

const W = 360, H = 200
const GROUND = 160
const GRAVITY = 0.6
const JUMP_FORCE = -11
const PIPE_W = 30
const SPEED_INIT = 3
const LEVEL_SCORES = [10, 25, 45, 70, 100] // Score needed per level

interface Pipe { x: number; h: number; scored: boolean }
interface Player { y: number; vy: number; jumping: boolean }
interface Coin { x: number; y: number; collected: boolean }

// Simple chiptune notes (frequency, duration)
const MELODY = [
  [659,150],[659,150],[0,150],[659,150],[0,150],[523,150],[659,150],[0,150],
  [784,150],[0,450],[392,150],[0,450],
  [523,150],[0,150],[392,150],[0,150],[330,150],[0,150],
  [440,150],[0,150],[494,150],[0,150],[466,150],[440,150],[0,150],
  [392,200],[659,200],[784,200],[0,150],[880,150],[0,150],[698,150],[784,150],
  [0,150],[659,150],[0,150],[523,150],[587,150],[494,150],[0,300],
]

export default function MarioGame() {
  const [started, setStarted] = useState(false)
  if (!started) {
    return (
      <div style={{ background: '#fff', borderRadius: 16, padding: '20px 24px', boxShadow: '0 2px 12px rgba(0,0,0,0.08)', textAlign: 'center' }}>
        <button onClick={() => setStarted(true)}
          style={{ padding: '12px 28px', borderRadius: 12, border: 'none', cursor: 'pointer', fontSize: 15, fontWeight: 700, background: 'linear-gradient(135deg, #4ecdc4, #2980b9)', color: '#fff' }}>
          启动超级玛丽
        </button>
      </div>
    )
  }
  return <Game onClose={() => setStarted(false)} />
}

function Game({ onClose }: { onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [, setScore] = useState(0)
  const [level, setLevel] = useState(1)
  const [best, setBest] = useState(() => {
    try { return parseInt(localStorage.getItem('mario_best') || '0') } catch { return 0 }
  })
  const [gameOver, setGameOver] = useState(false)
  const [victory, setVictory] = useState(false)
  const [musicOn, setMusicOn] = useState(true)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const melodyRef = useRef<{ stop: () => void } | null>(null)

  const stateRef = useRef({
    player: { y: GROUND - 24, vy: 0, jumping: false } as Player,
    pipes: [] as Pipe[],
    coins: [] as Coin[],
    frame: 0,
    score: 0,
    level: 1,
    speed: SPEED_INIT,
    running: true,
    gameOver: false,
    victory: false,
    levelTransition: 0,
  })
  const rafRef = useRef(0)

  // Music player
  const startMusic = useCallback(() => {
    if (!musicOn) return
    try {
      if (!audioCtxRef.current) audioCtxRef.current = new AudioContext()
      const ctx = audioCtxRef.current
      let cancelled = false
      let timeoutId: ReturnType<typeof setTimeout>

      const playLoop = () => {
        if (cancelled) return
        let delay = 0
        for (const [freq, dur] of MELODY) {
          if (cancelled) return
          const t = ctx.currentTime + delay / 1000
          if (freq > 0) {
            const osc = ctx.createOscillator()
            const gain = ctx.createGain()
            osc.connect(gain)
            gain.connect(ctx.destination)
            osc.type = 'square'
            osc.frequency.value = freq
            gain.gain.value = 0.08
            gain.gain.setValueAtTime(0.08, t)
            gain.gain.exponentialRampToValueAtTime(0.001, t + dur / 1000)
            osc.start(t)
            osc.stop(t + dur / 1000)
          }
          delay += dur
        }
        timeoutId = setTimeout(playLoop, delay)
      }
      playLoop()
      melodyRef.current = { stop: () => { cancelled = true; clearTimeout(timeoutId) } }
    } catch {}
  }, [musicOn])

  const stopMusic = useCallback(() => {
    melodyRef.current?.stop()
    melodyRef.current = null
  }, [])

  useEffect(() => {
    if (musicOn && !gameOver && !victory) startMusic()
    else stopMusic()
    return stopMusic
  }, [musicOn, gameOver, victory, startMusic, stopMusic])

  const playSound = useCallback((freq: number, dur: number) => {
    try {
      if (!audioCtxRef.current) audioCtxRef.current = new AudioContext()
      const ctx = audioCtxRef.current
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.connect(gain); gain.connect(ctx.destination)
      osc.type = 'square'; osc.frequency.value = freq; gain.gain.value = 0.15
      osc.start(); osc.stop(ctx.currentTime + dur / 1000)
    } catch {}
  }, [])

  const jump = useCallback(() => {
    const s = stateRef.current
    if (s.gameOver || s.victory) {
      // Restart
      s.player = { y: GROUND - 24, vy: 0, jumping: false }
      s.pipes = []; s.coins = []; s.frame = 0; s.score = 0; s.level = 1
      s.speed = SPEED_INIT; s.gameOver = false; s.victory = false; s.running = true; s.levelTransition = 0
      setGameOver(false); setVictory(false); setScore(0); setLevel(1)
      return
    }
    if (s.levelTransition > 0) return
    if (!s.player.jumping) {
      s.player.vy = JUMP_FORCE
      s.player.jumping = true
      playSound(440, 80)
    }
  }, [playSound])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')!

    const loop = () => {
      const s = stateRef.current

      // Level transition pause
      if (s.levelTransition > 0) {
        s.levelTransition--
        if (s.levelTransition === 0) {
          s.pipes = []; s.coins = []
        }
        // Draw transition screen
        ctx.fillStyle = '#1a1a2e'
        ctx.fillRect(0, 0, W, H)
        ctx.fillStyle = '#fff'
        ctx.font = 'bold 22px sans-serif'
        ctx.textAlign = 'center'
        ctx.fillText(`LEVEL ${s.level}`, W / 2, H / 2 - 5)
        ctx.font = '13px sans-serif'
        ctx.fillText(`目标: ${LEVEL_SCORES[Math.min(s.level - 1, LEVEL_SCORES.length - 1)]} 分`, W / 2, H / 2 + 20)
        ctx.textAlign = 'left'
        rafRef.current = requestAnimationFrame(loop)
        return
      }

      if (!s.gameOver && !s.victory) {
        // Player physics
        s.player.vy += GRAVITY
        s.player.y += s.player.vy
        if (s.player.y >= GROUND - 24) {
          s.player.y = GROUND - 24; s.player.vy = 0; s.player.jumping = false
        }

        s.frame++
        // Spawn pipes
        const spawnRate = Math.max(50, 110 - s.level * 10)
        if (s.frame % spawnRate === 0) {
          const h = 20 + Math.random() * (40 + s.level * 5)
          s.pipes.push({ x: W, h, scored: false })
          // Sometimes spawn a coin
          if (Math.random() > 0.5) {
            s.coins.push({ x: W + 15, y: GROUND - h - 30 - Math.random() * 40, collected: false })
          }
        }

        // Move pipes & coins
        s.pipes = s.pipes.filter(p => p.x > -PIPE_W)
        s.coins = s.coins.filter(c => c.x > -20 && !c.collected)
        for (const p of s.pipes) {
          p.x -= s.speed
          if (!p.scored && p.x + PIPE_W < 30) {
            p.scored = true
            s.score++
            setScore(s.score)
            playSound(880, 50)
          }
          // Collision
          const px = 30, py = s.player.y, pw = 20, ph = 24
          if (px + pw > p.x && px < p.x + PIPE_W && py + ph > GROUND - p.h) {
            s.gameOver = true; s.running = false; setGameOver(true)
            playSound(200, 400)
            if (s.score > best) { setBest(s.score); localStorage.setItem('mario_best', String(s.score)) }
          }
        }
        for (const c of s.coins) {
          c.x -= s.speed
          if (!c.collected && Math.abs(c.x - 35) < 18 && Math.abs(c.y - s.player.y) < 24) {
            c.collected = true; s.score += 2; setScore(s.score); playSound(1200, 80)
          }
        }

        // Level check
        const target = LEVEL_SCORES[Math.min(s.level - 1, LEVEL_SCORES.length - 1)]
        if (s.score >= target) {
          if (s.level >= LEVEL_SCORES.length) {
            s.victory = true; s.running = false; setVictory(true)
            if (s.score > best) { setBest(s.score); localStorage.setItem('mario_best', String(s.score)) }
          } else {
            s.level++; s.speed += 0.5; s.levelTransition = 90
            setLevel(s.level)
          }
        }
      }

      // --- DRAW ---
      // Sky gradient
      const skyGrad = ctx.createLinearGradient(0, 0, 0, GROUND)
      skyGrad.addColorStop(0, '#4A90D9'); skyGrad.addColorStop(1, '#87CEEB')
      ctx.fillStyle = skyGrad; ctx.fillRect(0, 0, W, GROUND)
      // Ground
      ctx.fillStyle = '#8B4513'; ctx.fillRect(0, GROUND, W, H - GROUND)
      ctx.fillStyle = '#228B22'; ctx.fillRect(0, GROUND, W, 4)
      // Ground pattern
      ctx.fillStyle = '#6B3410'
      for (let i = 0; i < W; i += 20) { ctx.fillRect(i + ((s.frame * 2) % 20), GROUND + 8, 10, 3) }

      // Clouds
      ctx.fillStyle = 'rgba(255,255,255,0.8)'
      for (let i = 0; i < 3; i++) {
        const cx = ((s.frame * 0.3 + i * 140) % (W + 80)) - 40
        ctx.beginPath()
        ctx.arc(cx, 28 + i * 18, 16, 0, Math.PI * 2)
        ctx.arc(cx + 20, 22 + i * 18, 22, 0, Math.PI * 2)
        ctx.arc(cx + 40, 28 + i * 18, 16, 0, Math.PI * 2)
        ctx.fill()
      }

      // Pipes
      for (const p of s.pipes) {
        const pipeTop = GROUND - p.h
        // Pipe body
        ctx.fillStyle = '#2ECC71'; ctx.fillRect(p.x + 2, pipeTop + 8, PIPE_W - 4, p.h - 8)
        // Pipe highlight
        ctx.fillStyle = '#58D68D'; ctx.fillRect(p.x + 4, pipeTop + 8, 6, p.h - 8)
        // Pipe cap
        ctx.fillStyle = '#27AE60'; ctx.fillRect(p.x - 3, pipeTop, PIPE_W + 6, 10)
        ctx.fillStyle = '#58D68D'; ctx.fillRect(p.x - 1, pipeTop + 1, 8, 8)
      }

      // Coins
      ctx.fillStyle = '#F1C40F'
      for (const c of s.coins) {
        if (c.collected) continue
        ctx.beginPath(); ctx.arc(c.x, c.y, 7, 0, Math.PI * 2); ctx.fill()
        ctx.fillStyle = '#F39C12'
        ctx.beginPath(); ctx.arc(c.x - 1, c.y - 1, 4, 0, Math.PI * 2); ctx.fill()
        ctx.fillStyle = '#F1C40F'
      }

      // Player
      const py = s.player.y
      const bobble = s.player.jumping ? 0 : Math.sin(s.frame * 0.3) * 1
      // Body
      ctx.fillStyle = '#E74C3C'; ctx.fillRect(32, py + 8 + bobble, 16, 12)
      // Head
      ctx.fillStyle = '#FDBCB4'; ctx.fillRect(34, py + bobble, 12, 10)
      // Hat
      ctx.fillStyle = '#C0392B'; ctx.fillRect(32, py - 2 + bobble, 16, 5)
      ctx.fillRect(30, py + 2 + bobble, 4, 3)
      // Eye
      ctx.fillStyle = '#000'; ctx.fillRect(40, py + 3 + bobble, 2, 2)
      // Mustache
      ctx.fillStyle = '#5D2E0C'; ctx.fillRect(38, py + 7 + bobble, 6, 2)
      // Legs (animated)
      ctx.fillStyle = '#2980B9'
      if (s.player.jumping) {
        ctx.fillRect(33, py + 20, 6, 4); ctx.fillRect(41, py + 18, 6, 4)
      } else {
        const legOff = Math.sin(s.frame * 0.4) * 2
        ctx.fillRect(34, py + 20 + legOff, 5, 4); ctx.fillRect(41, py + 20 - legOff, 5, 4)
      }

      // HUD
      ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(0, 0, W, 26)
      ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif'
      ctx.fillText(`LEVEL ${s.level}`, 10, 17)
      ctx.fillText(`SCORE ${s.score}`, 100, 17)
      ctx.fillText(`BEST ${best}`, W - 80, 17)
      // Level progress bar
      const target = LEVEL_SCORES[Math.min(s.level - 1, LEVEL_SCORES.length - 1)]
      const prog = Math.min(s.score / target, 1)
      ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.fillRect(180, 8, 80, 10)
      ctx.fillStyle = '#F1C40F'; ctx.fillRect(180, 8, 80 * prog, 10)

      // Game over
      if (s.gameOver) {
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(0, 0, W, H)
        ctx.fillStyle = '#fff'; ctx.font = 'bold 26px sans-serif'; ctx.textAlign = 'center'
        ctx.fillText('GAME OVER', W / 2, H / 2 - 15)
        ctx.font = '13px sans-serif'
        ctx.fillText(`得分 ${s.score} · 第 ${s.level} 关`, W / 2, H / 2 + 10)
        ctx.fillText('点击重新开始', W / 2, H / 2 + 35)
        ctx.textAlign = 'left'
      }

      // Victory
      if (s.victory) {
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(0, 0, W, H)
        ctx.fillStyle = '#F1C40F'; ctx.font = 'bold 28px sans-serif'; ctx.textAlign = 'center'
        ctx.fillText('YOU WIN!', W / 2, H / 2 - 20)
        ctx.fillStyle = '#fff'; ctx.font = '14px sans-serif'
        ctx.fillText(`全部 ${LEVEL_SCORES.length} 关通关!  得分 ${s.score}`, W / 2, H / 2 + 10)
        ctx.fillText('点击再来一次', W / 2, H / 2 + 35)
        ctx.textAlign = 'left'
      }

      rafRef.current = requestAnimationFrame(loop)
    }
    rafRef.current = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(rafRef.current)
  }, [best, playSound])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp') { e.preventDefault(); jump() }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [jump])

  return (
    <div style={{ background: '#fff', borderRadius: 16, padding: '20px 24px', boxShadow: '0 2px 12px rgba(0,0,0,0.08)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#333' }}>Super Mario</h2>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button onClick={() => setMusicOn(!musicOn)}
            style={{ padding: '2px 8px', borderRadius: 6, border: '1px solid #ddd', background: '#fff', cursor: 'pointer', fontSize: 12, color: musicOn ? '#333' : '#ccc' }}>
            {musicOn ? '♪ ON' : '♪ OFF'}
          </button>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 16, color: '#ccc', padding: '0 4px' }}>✕</button>
        </div>
      </div>
      <canvas ref={canvasRef} width={W} height={H}
        onClick={jump} onTouchStart={(e) => { e.preventDefault(); jump() }}
        style={{ width: '100%', height: 'auto', borderRadius: 10, cursor: 'pointer', display: 'block', background: '#87CEEB' }} />
      <div style={{ textAlign: 'center', marginTop: 8, fontSize: 12, color: '#aaa' }}>
        {victory ? '点击再来一次' : gameOver ? '点击重新开始' : '点击/空格跳跃 · 吃金币+2分'}
        {' · '}Level {level}/{LEVEL_SCORES.length}
      </div>
    </div>
  )
}
