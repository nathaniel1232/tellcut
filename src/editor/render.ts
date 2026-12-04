// Drawing of overlays (text styles, picture in picture, effects) and the small sound effects.
import type { Effect, Overlay, Pip, Project, TextItem, ZoomMove } from './project'
import { fontCss } from './fonts'

/** Where each text was drawn last (canvas pixels), for clicking and dragging it in the preview. */
export const textBoxes = new Map<string, [number, number, number, number]>()

export const FONT = `-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", "Segoe UI", Roboto, sans-serif`

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const easeOutBack = (x: number) => 1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2)
const bounce = (x: number) => {
  const n = 7.5625
  const d = 2.75
  if (x < 1 / d) return n * x * x
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375
  return n * (x -= 2.625 / d) * x + 0.984375
}
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)

const ACCENTS = {
  white: { bg: '#ffffff', fg: '#0b0b0c' },
  yellow: { bg: '#FFD233', fg: '#0b0b0c' },
  green: { bg: '#22c55e', fg: '#ffffff' },
  red: { bg: '#ef4444', fg: '#ffffff' },
  dark: { bg: 'rgba(14,14,16,0.92)', fg: '#ffffff' },
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  const lines: string[] = []
  for (const para of text.split('\n')) {
    let cur = ''
    for (const word of para.split(' ')) {
      const next = cur ? `${cur} ${word}` : word
      if (ctx.measureText(next).width > maxW && cur) {
        lines.push(cur)
        cur = word
      } else cur = next
    }
    lines.push(cur)
  }
  return lines
}

/** Where a box of size w×h goes for a position name. */
function place(pos: TextItem['position'], w: number, h: number, W: number, H: number, style: TextItem['style']) {
  const m = Math.min(W, H) * 0.045
  const lowY = H - h - H * (style === 'bold' || style === 'outline' || style === 'clean' ? 0.1 : 0.26)
  switch (pos) {
    case 'top':
      return [(W - w) / 2, H * 0.09]
    case 'bottom':
      return [(W - w) / 2, lowY]
    case 'top-left':
      return [m, m * 1.3]
    case 'top-right':
      // leave room for the corner badge
      return [W - w - m, m * 1.3 + (style === 'badge' ? 0 : Math.min(W, H) * 0.075)]
    case 'bottom-left':
      return [m, lowY]
    case 'bottom-right':
      return [W - w - m, lowY]
    default:
      return [(W - w) / 2, (H - h) / 2]
  }
}

/** anchor: for text behind an object, its box on the canvas (it rises from the middle and stays tucked in, the object covering its lower part). */
export function drawOverlay(ctx: CanvasRenderingContext2D, x: TextItem, W: number, H: number, t: number, anchor?: { x: number; y: number; w: number; h: number }) {
  if (x.style === 'fullcard') return drawFullcard(ctx, x, W, H, t)
  const u = Math.min(W, H)
  const into = clamp((t - x.start) / 0.24)
  const anim = x.anim ?? 'pop'
  const outAnim = x.out ?? 'fade'
  const outDur = outAnim === 'fade' ? 0.16 : 0.3
  const out = clamp((x.end - t) / outDur)
  const pop = x.style === 'badge' || anim !== 'pop' ? 1 : into < 1 ? Math.max(0.01, easeOutBack(into)) : 1
  const slide = anim === 'slide-up' || anim === 'slide-down' ? 1 - Math.pow(1 - clamp((t - x.start) / 0.5), 3) : 1
  const ease = 1 - Math.pow(1 - clamp((t - x.start) / 0.4), 3) // generic entry
  const leave = outAnim === 'fade' ? 1 : Math.pow(out, 2) // generic exit (1 = fully in)
  const chars = [...x.text].length
  let typed = anim === 'typewriter' ? Math.floor(chars * clamp((t - x.start) / Math.min(1.4, chars * 0.05))) : Infinity
  const style = x.style
  const big = style === 'bold' || style === 'outline' || style === 'clean' || style === 'box' || style === 'sticker' || style === 'stamp'
  const size = Math.round(u * x.size * (big ? 1.4 : 0.85))
  const accent = ACCENTS[x.accent ?? (style === 'pill' ? 'white' : style === 'card' || style === 'badge' ? 'dark' : 'white')]
  const weight = style === 'clean' ? 600 : style === 'pill' || style === 'badge' ? 650 : style === 'card' ? 750 : 850
  const upper = style === 'bold' || style === 'sticker' || style === 'stamp' || style === 'outline'
  ctx.save()
  const fadeOut = outAnim === 'fade' ? out : outAnim === 'none' ? 1 : Math.min(1, out * 2)
  ctx.globalAlpha =
    anim === 'slide-up' || anim === 'slide-down' || anim === 'typewriter' || anim === 'none' || anim === 'bounce' ? fadeOut
    : anim === 'fade' ? Math.min(clamp((t - x.start) / 0.4), fadeOut)
    : anim === 'pop' ? Math.min(into * 3, fadeOut)
    : Math.min(ease, fadeOut)
  const fnt = (sz: number, w = weight) => fontCss(x.font, sz, x.font && x.font !== 'system' ? undefined : w)
  ctx.font = fnt(size)
  ctx.textBaseline = 'middle'
  const maxW = W * (style === 'card' || style === 'pill' ? 0.42 : 0.84)
  const lines = wrap(ctx, upper ? x.text.toUpperCase() : x.text, maxW)
  const lh = size * (style === 'card' ? 1.25 : 1.15)
  const widths = lines.map((l) => ctx.measureText(l).width)
  const tw = Math.max(...widths)
  const labelSize = Math.round(size * 0.55)
  const hasLabel = !!x.label && (style === 'card' || style === 'pill')
  const pad = {
    bold: [0, 0], clean: [0, 0], outline: [0, 0], box: [0.35, 0.2], sticker: [0.5, 0.28], pill: [0.85, 0.42],
    card: [0.9, 0.7], stamp: [0.45, 0.22], badge: [0.8, 0.45], fullcard: [0, 0],
  }[style]
  let labelW = 0
  if (hasLabel) {
    ctx.font = `600 ${labelSize}px ${FONT}`
    labelW = ctx.measureText(x.label!).width
    ctx.font = fnt(size)
  }
  const bw = Math.max(tw, labelW) + size * pad[0] * 2
  const bh = lines.length * lh + size * pad[1] * 2 + (hasLabel ? labelSize * 1.6 : 0)
  const pos = x.position
  let [bx, by] = place(pos, bw, bh, W, H, style)
  if (x.at) {
    bx = Math.min(W - bw, Math.max(0, x.at.x * W - bw / 2))
    by = Math.min(H - bh, Math.max(0, x.at.y * H - bh / 2))
  }
  let rise = 0
  if (anchor) {
    // final spot: bottom of the text a little inside the top of the object; starts hidden at its centre
    bx = Math.min(W - bw, Math.max(0, anchor.x + anchor.w / 2 - bw / 2))
    by = Math.max(0, anchor.y + anchor.h * 0.42 - bh)
    rise = anchor.y + anchor.h / 2 - (by + bh / 2)
  }
  if (anchor) {
    // rises out of a line at its own bottom edge (so it never shows over the object's body) and sinks back into it at the end;
    // the cut-out object drawn on top hides the part behind it
    const inK = 1 - Math.pow(1 - clamp((t - x.start) / 0.55), 3)
    const outK = Math.pow(clamp((x.end - t) / 0.4), 0.5)
    const k = Math.min(inK, outK)
    ctx.globalAlpha = 1
    if (k < 1) {
      ctx.beginPath()
      ctx.rect(0, 0, W, by + bh)
      ctx.clip()
      ctx.translate(0, (1 - k) * bh * 1.1)
    }
  }
  void rise
  const cx = bx + bw / 2
  const cy = by + bh / 2
  if (anchor) {
    /* placed above */
  } else if (slide < 1 && anim === 'slide-down') {
    // drops out of a line at the top of its own box
    ctx.beginPath()
    ctx.rect(0, by - bh * 0.04, W, H)
    ctx.clip()
    ctx.translate(0, -(1 - slide) * bh * 1.15)
  } else if (slide < 1) {
    // rises out of a line at the bottom of its own box
    ctx.beginPath()
    ctx.rect(0, 0, W, by + bh * 1.04)
    ctx.clip()
    ctx.translate(0, (1 - slide) * bh * 1.15)
  }
  if (!anchor) {
    if (anim === 'slide-left') ctx.translate((1 - ease) * W * 0.25, 0)
    if (anim === 'slide-right') ctx.translate(-(1 - ease) * W * 0.25, 0)
    if (anim === 'bounce') ctx.translate(0, -(1 - bounce(clamp((t - x.start) / 0.7))) * H * 0.35)
    if (anim === 'blur' && ease < 1) ctx.filter = `blur(${((1 - ease) * size * 0.35).toFixed(1)}px)`
    // leaving
    if (outAnim === 'slide-up') ctx.translate(0, -(1 - leave) * H * 0.12)
    if (outAnim === 'slide-down') ctx.translate(0, (1 - leave) * H * 0.12)
    if (outAnim === 'slide-left') ctx.translate(-(1 - leave) * W * 0.25, 0)
    if (outAnim === 'slide-right') ctx.translate((1 - leave) * W * 0.25, 0)
    if (outAnim === 'blur' && leave < 1) ctx.filter = `blur(${((1 - leave) * size * 0.35).toFixed(1)}px)`
  }
  textBoxes.set(x.id, [bx, by, bw, bh])
  // pop and tilt around the box centre
  ctx.translate(cx, cy)
  ctx.rotate(style === 'sticker' ? -0.07 : style === 'stamp' ? 0.12 : 0)
  ctx.scale(pop, pop)
  if (!anchor && anim === 'zoom') {
    const z = 1 + (1 - ease) * 0.8
    ctx.scale(z, z)
  }
  if (!anchor && (outAnim === 'zoom' || outAnim === 'pop')) {
    const z = outAnim === 'zoom' ? 1 + (1 - leave) * 0.6 : Math.max(0.01, leave)
    ctx.scale(z, z)
  }
  ctx.translate(-cx, -cy)

  const r = { sticker: size * 0.18, pill: bh / 2, card: size * 0.55, stamp: size * 0.12, badge: bh / 2, box: size * 0.18 }[style as string] ?? 0
  if (style === 'sticker') {
    ctx.fillStyle = '#0b0b0c'
    rr(ctx, bx + size * 0.08, by + size * 0.1, bw, bh, r)
    ctx.fill()
    ctx.fillStyle = x.bg ?? '#FFD233'
    rr(ctx, bx, by, bw, bh, r)
    ctx.fill()
    ctx.lineWidth = size * 0.07
    ctx.strokeStyle = '#0b0b0c'
    ctx.stroke()
  } else if (style === 'pill' || style === 'card' || style === 'badge' || style === 'box') {
    ctx.shadowColor = 'rgba(0,0,0,0.35)'
    ctx.shadowBlur = size * 0.6
    ctx.shadowOffsetY = size * 0.12
    ctx.fillStyle = x.bg ?? (style === 'box' ? '#fff' : style === 'badge' ? 'rgba(0,0,0,0.72)' : accent.bg)
    rr(ctx, bx, by, bw, bh, r)
    ctx.fill()
    ctx.shadowColor = 'transparent'
  } else if (style === 'stamp') {
    ctx.fillStyle = 'rgba(255,255,255,0.92)'
    rr(ctx, bx, by, bw, bh, r)
    ctx.fill()
    ctx.lineWidth = size * 0.12
    ctx.strokeStyle = '#e11d2a'
    ctx.stroke()
  }

  let ty = by + size * pad[1] + lh / 2
  if (hasLabel) {
    ctx.font = `600 ${labelSize}px ${FONT}`
    ctx.fillStyle = style === 'card' ? 'rgba(255,255,255,0.6)' : accent.fg
    ctx.textAlign = 'left'
    ctx.fillText(x.label!, bx + size * pad[0], by + size * pad[1] + labelSize * 0.6)
    ty += labelSize * 1.6
    ctx.font = fnt(size)
  }
  const left = style === 'card' || pos.endsWith('left')
  lines.forEach((full, i) => {
    const ln = typed >= full.length ? full : full.slice(0, Math.max(0, typed))
    typed -= full.length + 1
    if (!ln) return
    const lx = left ? bx + size * pad[0] : pos.endsWith('right') ? bx + bw - size * pad[0] - widths[i] : cx - widths[i] / 2
    const y = ty + i * lh
    ctx.textAlign = 'left'
    if (x.shadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.55)'
      ctx.shadowBlur = size * 0.35
      ctx.shadowOffsetY = size * 0.06
    }
    const stroke = x.outline && x.outline !== 'none' ? x.outline : null
    if ((style === 'bold' || style === 'outline') && x.outline !== 'none') {
      ctx.lineJoin = 'round'
      ctx.lineWidth = size * (style === 'outline' ? 0.2 : 0.14)
      ctx.strokeStyle = stroke ?? '#000'
      ctx.strokeText(ln, lx, y)
      if (x.shadow) ctx.shadowColor = 'transparent'
      ctx.fillStyle = x.color ?? '#fff'
    } else if (style === 'bold' || style === 'outline') {
      ctx.fillStyle = x.color ?? '#fff'
    } else if (style === 'clean') {
      ctx.shadowColor = 'rgba(0,0,0,0.6)'
      ctx.shadowBlur = size * 0.3
      ctx.fillStyle = '#fff'
    } else if (style === 'badge') {
      // text after a · is drawn in yellow: "DAY 8 · ROAD TO $1M"
      const [a, b] = ln.split(/·(.*)/s)
      ctx.fillStyle = '#fff'
      ctx.fillText(a + (b != null ? '·' : ''), lx, y)
      if (b != null) {
        ctx.fillStyle = '#FFD233'
        ctx.fillText(b, lx + ctx.measureText(a + '·').width, y)
      }
      return
    } else if (style === 'stamp') ctx.fillStyle = '#e11d2a'
    else if (style === 'sticker' || style === 'box') ctx.fillStyle = '#0b0b0c'
    else ctx.fillStyle = accent.fg
    if (x.color && style !== 'bold' && style !== 'outline') ctx.fillStyle = x.color
    if (stroke && style !== 'bold' && style !== 'outline') {
      ctx.lineJoin = 'round'
      ctx.lineWidth = size * 0.12
      ctx.strokeStyle = stroke
      ctx.strokeText(ln, lx, y)
    }
    ctx.fillText(ln, lx, y)
  })
  ctx.restore()
}

function drawFullcard(ctx: CanvasRenderingContext2D, x: TextItem, W: number, H: number, t: number) {
  const into = clamp((t - x.start) / 0.35)
  const out = clamp((x.end - t) / 0.3)
  const k = Math.min(into, out)
  const u = Math.min(W, H)
  ctx.save()
  // blur what is already on the canvas behind the card
  ctx.globalAlpha = k
  ctx.filter = `blur(${Math.round(u / 28)}px) brightness(0.42)`
  ctx.drawImage(ctx.canvas, 0, 0)
  ctx.filter = 'none'
  const size = Math.round(u * x.size * 1.05)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = fontCss(x.font, size, x.font && x.font !== 'system' ? undefined : 800)
  const lines = wrap(ctx, x.text, W * 0.8)
  const lh = size * 1.3
  const labelH = x.label ? size * 1.6 : 0
  let y = H / 2 - (lines.length * lh + labelH) / 2 + lh / 2
  if (x.label) {
    const ls = Math.round(size * 0.5)
    ctx.font = `800 ${ls}px ${FONT}`
    const lw = ctx.measureText(x.label.toUpperCase()).width + ls * 1.6
    ctx.fillStyle = '#FFD233'
    rr(ctx, W / 2 - lw / 2, y - ls * 0.95, lw, ls * 1.9, ls)
    ctx.fill()
    ctx.fillStyle = '#0b0b0c'
    ctx.fillText(x.label.toUpperCase(), W / 2, y)
    y += labelH
    ctx.font = fontCss(x.font, size, x.font && x.font !== 'system' ? undefined : 800)
  }
  lines.forEach((ln, i) => {
    // lines appear one after another
    const li = clamp((t - x.start - 0.25 - i * 0.55) / 0.3)
    if (li <= 0) return
    ctx.globalAlpha = k * li
    ctx.fillStyle = /✓|✅/.test(ln) ? '#4ade80' : '#ffffff'
    ctx.fillText(ln, W / 2, y + i * lh + (1 - li) * size * 0.3)
  })
  ctx.restore()
}

export function activeZoom(p: Project, t: number): { z: ZoomMove; k: number } | null {
  for (const z of p.zooms) {
    if (t >= z.start && t < z.end) {
      const ramp = Math.min(0.45, (z.end - z.start) / 3)
      return { z, k: easeInOut(clamp(Math.min((t - z.start) / ramp, (z.end - t) / ramp))) }
    }
  }
  return null
}

/** Transform so the zoom focus slides toward the centre while scaling, never showing edges. */
export function applyZoom(ctx: CanvasRenderingContext2D, zm: { z: ZoomMove; k: number }, rect: [number, number, number, number], W: number, H: number) {
  const [dx, dy, dw, dh] = rect
  const s = 1 + (zm.z.scale - 1) * zm.k
  const cx = dx + zm.z.x * dw
  const cy = dy + zm.z.y * dh
  let px = cx + (W / 2 - cx) * zm.k
  let py = cy + (H / 2 - cy) * zm.k
  const l = px + (dx - cx) * s
  const r = px + (dx + dw - cx) * s
  const tp = py + (dy - cy) * s
  const b = py + (dy + dh - cy) * s
  if (dw * s >= W) {
    if (l > 0) px -= l
    if (r < W) px += W - r
  }
  if (dh * s >= H) {
    if (tp > 0) py -= tp
    if (b < H) py += H - b
  }
  ctx.translate(px, py)
  ctx.scale(s, s)
  ctx.translate(-cx, -cy)
}

export function drawPip(ctx: CanvasRenderingContext2D, v: CanvasImageSource, fullW: number, fullH: number, pip: Pip, W: number, H: number, t: number, crop: { x: number; y: number; w: number; h: number }) {
  // pip coordinates are relative to the (cropped) frame the assistant saw
  const vw = fullW * crop.w
  const vh = fullH * crop.h
  const ox = fullW * crop.x
  const oy = fullH * crop.y
  const k = clamp(Math.min((t - pip.start) / 0.3, (pip.end - t) / 0.25))
  if (k <= 0) return
  const sw = pip.w * vw
  const sh = pip.h * vh
  const w = (H > W ? 0.4 : 0.24) * W
  const h = (w * sh) / sw
  const m = Math.min(W, H) * 0.035
  const x = pip.corner.endsWith('left') ? m : W - w - m
  const y = pip.corner.startsWith('top') ? m : H - h - m - H * 0.18
  ctx.save()
  ctx.globalAlpha = k
  const sc = 0.85 + 0.15 * easeOutBack(k)
  ctx.translate(x + w / 2, y + h / 2)
  ctx.scale(sc, sc)
  ctx.translate(-(x + w / 2), -(y + h / 2))
  ctx.shadowColor = 'rgba(0,0,0,0.5)'
  ctx.shadowBlur = m
  ctx.fillStyle = '#000'
  rr(ctx, x, y, w, h, m * 0.6)
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.save()
  rr(ctx, x, y, w, h, m * 0.6)
  ctx.clip()
  ctx.drawImage(v, ox + pip.x * vw, oy + pip.y * vh, sw, sh, x, y, w, h)
  ctx.restore()
  ctx.lineWidth = Math.max(2, m * 0.12)
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'
  rr(ctx, x, y, w, h, m * 0.6)
  ctx.stroke()
  ctx.restore()
}

const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453
  return s - Math.floor(s)
}

export function drawEffectsOver(ctx: CanvasRenderingContext2D, effects: Effect[], W: number, H: number, t: number) {
  for (const e of effects) {
    if (t < e.start || t >= e.end) continue
    const k = clamp(Math.min((t - e.start) / 0.3, (e.end - t) / 0.3))
    if (e.kind === 'snow') {
      ctx.save()
      ctx.fillStyle = '#fff'
      for (let i = 0; i < 160; i++) {
        const sp = 0.08 + hash(i + 3) * 0.14
        const y = ((hash(i) + (t - e.start) * sp) % 1) * H
        const x = (hash(i + 7) * W + Math.sin(t * 1.3 + i) * W * 0.01) % W
        const r = (0.6 + hash(i + 11) * 1.8) * (W / 1000)
        ctx.globalAlpha = k * (0.5 + hash(i + 5) * 0.5)
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    } else if (e.kind === 'flash') {
      const f = clamp(1 - (t - e.start) / 0.35)
      if (f > 0) {
        ctx.fillStyle = `rgba(255,255,255,${f * 0.85})`
        ctx.fillRect(0, 0, W, H)
      }
    }
  }
}

export const effectOn = (p: Project, kind: Effect['kind'], t: number) => p.effects.some((e) => e.kind === kind && t >= e.start && t < e.end)

/** Tiny synthesized sounds, mixed into the same output the export records. */
export function playSfx(ctx: BaseAudioContext, out: AudioNode, kind: 'pop' | 'whoosh' | 'thump', at?: number) {
  const now = at ?? ctx.currentTime
  if (kind === 'pop') {
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = 'sine'
    o.frequency.setValueAtTime(520, now)
    o.frequency.exponentialRampToValueAtTime(980, now + 0.06)
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(0.22, now + 0.008)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12)
    o.connect(g).connect(out)
    o.start(now)
    o.stop(now + 0.14)
    return
  }
  const dur = kind === 'whoosh' ? 0.38 : 0.18
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  const src = ctx.createBufferSource()
  src.buffer = buf
  const f = ctx.createBiquadFilter()
  const g = ctx.createGain()
  if (kind === 'whoosh') {
    f.type = 'bandpass'
    f.Q.value = 1.2
    f.frequency.setValueAtTime(300, now)
    f.frequency.exponentialRampToValueAtTime(2600, now + dur * 0.7)
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(0.16, now + dur * 0.5)
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur)
  } else {
    f.type = 'lowpass'
    f.frequency.value = 240
    g.gain.setValueAtTime(0.5, now)
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur)
  }
  src.connect(f).connect(g).connect(out)
  src.start(now)
}

export const sfxFor = (style: TextItem['style']): 'pop' | 'whoosh' | 'thump' | null =>
  style === 'stamp' ? 'thump' : style === 'fullcard' ? 'whoosh' : style === 'badge' || style === 'bold' || style === 'clean' || style === 'outline' ? null : 'pop'

const images = new Map<string, HTMLImageElement>()
/** The image for an overlay's file (null until loaded; calls ready when it is). */
export function imageFor(p: Project, id: string, ready: () => void): HTMLImageElement | null {
  let img = images.get(id)
  if (!img) {
    img = new Image()
    img.onload = ready
    img.src = p.media[id]?.url ?? ''
    images.set(id, img)
  }
  return img.complete && img.naturalWidth ? img : null
}
export async function loadImages(p: Project) {
  await Promise.all(
    p.overlays.map(
      (o) =>
        new Promise<void>((r) => {
          const img = imageFor(p, o.mediaId, () => r())
          if (img) r()
          else setTimeout(r, 4000)
        }),
    ),
  )
}

export function drawOverlayImage(ctx: CanvasRenderingContext2D, o: Overlay, img: HTMLImageElement, W: number, H: number, t: number) {
  const into = clamp((t - o.start) / 0.3)
  const out = clamp((o.end - t) / 0.25)
  const anim = o.anim ?? 'pop'
  const w = o.w * W
  const h = (w * img.naturalHeight) / img.naturalWidth
  const x = o.x * W - w / 2
  const y = o.y * H - h / 2
  textBoxes.set(o.id, [x, y, w, h])
  ctx.save()
  ctx.globalAlpha = o.opacity * (anim === 'none' ? 1 : Math.min(anim === 'pop' ? into * 3 : into, out))
  const s = anim === 'pop' ? Math.max(0.01, into < 1 ? easeOutBack(into) : 1) : anim === 'zoom' ? 1 + (1 - into) * 0.6 : 1
  ctx.translate(x + w / 2, y + h / 2 + (anim === 'slide-up' ? (1 - into) * H * 0.08 : 0))
  ctx.scale(s, s)
  ctx.translate(-(x + w / 2), -(y + h / 2))
  if (o.round) {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, Math.min(w, h) * 0.12)
    ctx.clip()
  }
  ctx.drawImage(img, x, y, w, h)
  ctx.restore()
}

/** A thin bar showing how far into the video you are (popular on shorts). */
export function drawProgress(ctx: CanvasRenderingContext2D, p: Project, t: number, T: number, W: number, H: number) {
  if (!p.progress || !T) return
  const h = Math.max(4, Math.round(Math.min(W, H) * 0.012))
  const y = p.progress.position === 'top' ? 0 : H - h
  ctx.save()
  ctx.fillStyle = 'rgba(255,255,255,0.22)'
  ctx.fillRect(0, y, W, h)
  ctx.fillStyle = p.progress.color
  ctx.fillRect(0, y, (W * Math.min(t, T)) / T, h)
  ctx.restore()
}
