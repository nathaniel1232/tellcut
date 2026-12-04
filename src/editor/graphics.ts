// Motion graphics tied to the frame (scanner HUD, highlights, counters), the glitch effect and synthesized sounds.
import type { Box, Graphic, Project, Sound, SoundKind } from './project'
import { FONT } from './render'

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const easeOut = (x: number) => 1 - Math.pow(1 - clamp(x), 3)
const easeOutBack = (x: number) => 1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2)

/** Box at time t: tracked keyframes if any (linear between them), else the static box. */
export function boxAt(g: { box: Box; keys?: { t: number; x: number; y: number; w: number; h: number }[] }, t: number): Box {
  const k = g.keys
  if (!k?.length) return g.box
  if (t <= k[0].t) return k[0]
  if (t >= k[k.length - 1].t) return k[k.length - 1]
  let i = 1
  while (k[i].t < t) i++
  const a = k[i - 1]
  const b = k[i]
  const f = (t - a.t) / (b.t - a.t || 1)
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, w: a.w + (b.w - a.w) * f, h: a.h + (b.h - a.h) * f }
}

type Rect = [number, number, number, number] // where the frame is drawn on the canvas

/** Graphics that sit on things in the frame. Called inside the zoom transform so they follow zooms. */
export function drawFrameGraphics(ctx: CanvasRenderingContext2D, p: Project, t: number, rect: Rect) {
  for (const g of p.graphics) {
    if (t < g.start || t >= g.end) continue
    if (g.kind === 'scanner') drawScanner(ctx, g, t, rect)
    else if (g.kind === 'highlight') drawHighlight(ctx, g, t, rect)
  }
}

/** Graphics in screen space (counters fly to a corner of the output, not of the frame). */
export function drawScreenGraphics(ctx: CanvasRenderingContext2D, p: Project, t: number, rect: Rect) {
  for (const g of p.graphics) if (g.kind === 'counter' && t >= g.start && t < g.end) drawCounter(ctx, g, t, rect)
}

function toCanvas(b: Box, [dx, dy, dw, dh]: Rect) {
  return { x: dx + b.x * dw, y: dy + b.y * dh, w: b.w * dw, h: b.h * dh }
}

function drawScanner(ctx: CanvasRenderingContext2D, g: Extract<Graphic, { kind: 'scanner' }>, t: number, rect: Rect) {
  const b = toCanvas(boxAt(g, t), rect)
  const W = ctx.canvas.width
  const u = Math.min(ctx.canvas.width, ctx.canvas.height)
  const into = easeOut((t - g.start) / 0.35)
  const glitchT = g.glitchOut ? clamp((t - (g.end - 0.6)) / 0.6) : 0
  // lock-on: brackets close in from 40% bigger
  const grow = 1 + 0.4 * (1 - into)
  const cx = b.x + b.w / 2
  const cy = b.y + b.h / 2
  const w = b.w * grow
  const h = b.h * grow
  const x = cx - w / 2
  const y = cy - h / 2
  const L = Math.max(u * 0.018, Math.min(w, h) * 0.22)
  const lw = Math.max(2, u * 0.0035)
  const draw = (ox: number, color: string, alpha: number) => {
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.strokeStyle = color
    ctx.lineWidth = lw
    ctx.lineCap = 'square'
    ctx.beginPath()
    for (const [px, py, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]] as const) {
      ctx.moveTo(px + ox + sx * L, py)
      ctx.lineTo(px + ox, py)
      ctx.lineTo(px + ox, py + sy * L)
    }
    ctx.stroke()
    // centre tick
    ctx.beginPath()
    ctx.moveTo(cx + ox - L * 0.25, cy)
    ctx.lineTo(cx + ox + L * 0.25, cy)
    ctx.moveTo(cx + ox, cy - L * 0.25)
    ctx.lineTo(cx + ox, cy + L * 0.25)
    ctx.globalAlpha = alpha * 0.6
    ctx.stroke()
    // label tag
    const size = Math.round(u * 0.024)
    ctx.font = `700 ${size}px ${FONT}`
    ctx.textBaseline = 'middle'
    const text = g.label.toUpperCase()
    const shown = text.slice(0, Math.ceil(text.length * clamp((t - g.start - 0.15) / 0.35)))
    const tw = ctx.measureText(text).width + size * 0.9
    const ty = y - size * 1.5 < 0 ? y + h + size * 0.35 : y - size * 1.5
    ctx.globalAlpha = alpha
    ctx.fillStyle = color
    ctx.fillRect(x + ox, ty, tw, size * 1.2)
    ctx.fillStyle = '#05140a'
    ctx.fillText(shown, x + ox + size * 0.45, ty + size * 0.62)
    ctx.restore()
  }
  if (glitchT > 0) {
    // RGB split that grows, with flicker, then gone
    const off = W * 0.012 * glitchT * (1 + Math.sin(t * 90))
    const flick = Math.sin(t * 70) > -0.2 ? 1 : 0.15
    const a = (1 - glitchT * 0.85) * flick
    draw(-off, '#ff2a55', a * 0.9)
    draw(off, '#22e5ff', a * 0.9)
    draw(0, g.color, a)
  } else draw(0, g.color, Math.min(1, into * 2))
}

function drawHighlight(ctx: CanvasRenderingContext2D, g: Extract<Graphic, { kind: 'highlight' }>, t: number, rect: Rect) {
  const b = toCanvas(boxAt(g, t), rect)
  const local = t - g.start
  const dur = g.end - g.start
  let a: number
  if (g.mode === 'flash') a = Math.max(0, 1 - local / Math.max(0.2, dur)) // hit, then fade
  else if (g.mode === 'pulse') a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(local * Math.PI * 4 - Math.PI / 2))
  else a = Math.min(1, local / 0.2, (g.end - t) / 0.2)
  a *= Math.min(1, local / 0.08, (g.end - t) / 0.08)
  if (a <= 0) return
  ctx.save()
  const path = () => {
    ctx.beginPath()
    if (g.shape === 'ellipse') ctx.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2)
    else ctx.roundRect(b.x, b.y, b.w, b.h, Math.min(b.w, b.h) * 0.08)
  }
  ctx.globalAlpha = a * 0.45
  ctx.globalCompositeOperation = 'screen'
  ctx.fillStyle = g.color
  path()
  ctx.fill()
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = a
  ctx.shadowColor = g.color
  ctx.shadowBlur = Math.min(ctx.canvas.width, ctx.canvas.height) * 0.03
  ctx.strokeStyle = g.color
  ctx.lineWidth = Math.max(2, Math.min(ctx.canvas.width, ctx.canvas.height) * 0.004)
  path()
  ctx.stroke()
  ctx.restore()
}

const FLY = 0.65

function drawCounter(ctx: CanvasRenderingContext2D, g: Extract<Graphic, { kind: 'counter' }>, t: number, [dx, dy, dw, dh]: Rect) {
  const W = ctx.canvas.width
  const H = ctx.canvas.height
  const u = Math.min(W, H)
  const size = Math.round(u * 0.06)
  const m = u * 0.05
  // the tally in the corner
  const tx = g.corner.endsWith('left') ? m + size * 1.6 : W - m - size * 1.6
  const ty = g.corner.startsWith('top') ? m + size * 0.8 : H - m - size * 0.8
  const arrived = g.events.filter((e) => e + FLY <= t)
  const count = g.startAt + arrived.length
  const lastArrive = arrived.length ? arrived[arrived.length - 1] + FLY : -9
  const bump = 1 + 0.35 * Math.max(0, 1 - (t - lastArrive) / 0.25)
  const appear = easeOut((t - g.start) / 0.3)
  ctx.save()
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  ctx.globalAlpha = Math.min(appear, clamp((g.end - t) / 0.25))
  ctx.translate(tx, ty)
  ctx.scale(bump, bump)
  ctx.font = `${size}px ${FONT}`
  ctx.fillText(g.icon, -size * 0.75, 0)
  ctx.font = `900 ${Math.round(size * 0.78)}px ${FONT}`
  ctx.lineWidth = size * 0.16
  ctx.strokeStyle = 'rgba(0,0,0,0.85)'
  ctx.lineJoin = 'round'
  ctx.strokeText(`x${count}`, size * 0.55, size * 0.04)
  ctx.fillStyle = '#fff'
  ctx.fillText(`x${count}`, size * 0.55, size * 0.04)
  ctx.restore()
  // popups flying from the spot to the tally
  const fx = dx + g.from.x * dw
  const fy = dy + g.from.y * dh
  for (const e of g.events) {
    const k = (t - e) / FLY
    if (k < 0 || k > 1) continue
    const pop = k < 0.25 ? easeOutBack(k / 0.25) : 1
    const f = easeOut(clamp((k - 0.25) / 0.75))
    // curved path: up first, then across
    const x = fx + (tx - fx) * f
    const y = fy - u * 0.06 * Math.sin(Math.PI * Math.min(1, f * 1.2)) + (ty - fy) * f * f
    const s = pop * (1 - 0.45 * f)
    ctx.save()
    ctx.globalAlpha = 1 - Math.max(0, f - 0.85) / 0.15
    ctx.translate(x, y)
    ctx.scale(s, s)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `900 ${Math.round(size * 0.8)}px ${FONT}`
    ctx.lineWidth = size * 0.16
    ctx.strokeStyle = 'rgba(0,0,0,0.85)'
    ctx.lineJoin = 'round'
    ctx.strokeText(g.text, -size * 0.35, 0)
    ctx.fillStyle = '#7CFF6B'
    ctx.fillText(g.text, -size * 0.35, 0)
    ctx.font = `${Math.round(size * 0.8)}px ${FONT}`
    ctx.fillText(g.icon, size * 0.75, 0)
    ctx.restore()
  }
}

/** Full-frame glitch: offset slices and an RGB split, re-drawn from the canvas itself. */
let scratch: HTMLCanvasElement | null = null
export function drawGlitch(ctx: CanvasRenderingContext2D, t: number, strength = 1) {
  const W = ctx.canvas.width
  const H = ctx.canvas.height
  scratch ??= document.createElement('canvas')
  if (scratch.width !== W || scratch.height !== H) (scratch.width = W), (scratch.height = H)
  const s = scratch.getContext('2d')!
  s.drawImage(ctx.canvas, 0, 0)
  const seed = Math.floor(t * 24)
  const rnd = (i: number) => {
    const v = Math.sin((seed * 13.7 + i) * 91.3) * 43758.5453
    return v - Math.floor(v)
  }
  ctx.save()
  // RGB split
  ctx.globalCompositeOperation = 'screen'
  ctx.globalAlpha = 0.55 * strength
  const off = W * 0.008 * strength * (0.5 + rnd(1))
  ctx.filter = 'sepia(1) saturate(8) hue-rotate(-50deg)'
  ctx.drawImage(scratch, -off, 0)
  ctx.filter = 'sepia(1) saturate(8) hue-rotate(150deg)'
  ctx.drawImage(scratch, off, 0)
  ctx.filter = 'none'
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = 1
  // torn slices
  const n = 3 + Math.floor(rnd(2) * 5)
  for (let i = 0; i < n; i++) {
    const y = rnd(10 + i) * H
    const h = H * (0.01 + rnd(20 + i) * 0.06)
    const dx = (rnd(30 + i) - 0.5) * W * 0.08 * strength
    ctx.drawImage(scratch, 0, y, W, h, dx, y, W, h)
  }
  ctx.restore()
}

/** Synthesized sound effects. pitch in semitones; `at` in the context's time. */
export function playSound(ctx: BaseAudioContext, out: AudioNode, kind: SoundKind, pitch = 0, volume = 1, at?: number) {
  const now = at ?? ctx.currentTime
  const k = Math.pow(2, pitch / 12)
  const g = ctx.createGain()
  g.connect(out)
  const env = (peak: number, attack: number, decay: number) => {
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(peak * volume, now + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay)
  }
  const osc = (type: OscillatorType, f0: number, f1: number | null, dur: number, gain = 1) => {
    const o = ctx.createOscillator()
    const og = ctx.createGain()
    og.gain.value = gain
    o.type = type
    o.frequency.setValueAtTime(f0 * k, now)
    if (f1) o.frequency.exponentialRampToValueAtTime(f1 * k, now + dur)
    o.connect(og).connect(g)
    o.start(now)
    o.stop(now + dur + 0.05)
  }
  const noise = (dur: number, type: BiquadFilterType, f0: number, f1: number, q = 1) => {
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    const src = ctx.createBufferSource()
    src.buffer = buf
    const f = ctx.createBiquadFilter()
    f.type = type
    f.Q.value = q
    f.frequency.setValueAtTime(f0 * k, now)
    f.frequency.exponentialRampToValueAtTime(f1 * k, now + dur * 0.8)
    src.connect(f).connect(g)
    src.start(now)
  }
  switch (kind) {
    case 'ding':
      env(0.28, 0.005, 0.9)
      osc('sine', 1046.5, null, 0.95)
      osc('sine', 2093, null, 0.5, 0.25)
      osc('triangle', 3140, null, 0.2, 0.08)
      break
    case 'coin':
      env(0.18, 0.004, 0.32)
      osc('square', 988, null, 0.08, 0.6)
      {
        const o = ctx.createOscillator()
        o.type = 'square'
        o.frequency.setValueAtTime(1319 * k, now + 0.08)
        const og = ctx.createGain()
        og.gain.setValueAtTime(0, now)
        og.gain.setValueAtTime(0.6, now + 0.08)
        o.connect(og).connect(g)
        o.start(now)
        o.stop(now + 0.4)
      }
      break
    case 'pop':
      env(0.22, 0.008, 0.12)
      osc('sine', 520, 980, 0.12)
      break
    case 'click':
      env(0.25, 0.002, 0.04)
      osc('square', 2200, 1200, 0.04, 0.4)
      break
    case 'thump':
      env(0.5, 0.003, 0.2)
      noise(0.2, 'lowpass', 240, 120)
      osc('sine', 120, 50, 0.2, 0.8)
      break
    case 'boom':
      env(0.7, 0.005, 1.1)
      osc('sine', 90, 30, 1.1)
      noise(0.6, 'lowpass', 600, 80)
      break
    case 'whoosh':
      env(0.16, 0.19, 0.19)
      noise(0.38, 'bandpass', 300, 2600, 1.2)
      break
    case 'swoosh-up':
      env(0.16, 0.25, 0.2)
      noise(0.45, 'bandpass', 400, 5000, 2)
      osc('sine', 300, 1400, 0.45, 0.15)
      break
    case 'riser':
      g.gain.setValueAtTime(0.0001, now)
      g.gain.exponentialRampToValueAtTime(0.2 * volume, now + 1.1)
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.25)
      noise(1.25, 'bandpass', 200, 6000, 3)
      osc('sawtooth', 110, 880, 1.2, 0.08)
      break
    case 'glitch': {
      env(0.2, 0.003, 0.35)
      for (let i = 0; i < 6; i++) {
        const o = ctx.createOscillator()
        const og = ctx.createGain()
        o.type = 'square'
        o.frequency.value = (200 + Math.random() * 1800) * k
        og.gain.setValueAtTime(0, now)
        og.gain.setValueAtTime(0.5, now + i * 0.05)
        og.gain.setValueAtTime(0, now + i * 0.05 + 0.03)
        o.connect(og).connect(g)
        o.start(now)
        o.stop(now + 0.4)
      }
      break
    }
  }
}

export function soundLabel(s: Sound) {
  return s.pitch ? `${s.kind} ${s.pitch > 0 ? '+' : ''}${s.pitch}` : s.kind
}
