// Transitions between clips. The incoming clip plays; the outgoing clip is held on its last frame
// (decoded once and cached) and the two are mixed for the length of the transition.
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny'
import { clipLen, type Clip, type Project, type TransitionKind } from './project'

const inputs = new Map<string, Input>()
async function input(p: Project, id: string) {
  let i = inputs.get(id)
  if (!i) {
    const blob = await (await fetch(p.media[id].url)).blob()
    i = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) })
    inputs.set(id, i)
  }
  return i
}

const tails = new Map<string, HTMLCanvasElement>()
const pending = new Map<string, Promise<void>>()
const tailKey = (c: Clip) => `${c.mediaId}:${c.out.toFixed(3)}`

async function grabTail(p: Project, c: Clip) {
  const key = tailKey(c)
  if (tails.has(key)) return
  const run = pending.get(key)
  if (run) return run
  const job = (async () => {
    const m = p.media[c.mediaId]
    if (m.kind !== 'video') return
    const track = await (await input(p, m.id)).getPrimaryVideoTrack()
    if (!track) return
    const sink = new CanvasSink(track, { width: Math.min(1920, m.width || 1920), poolSize: 1 })
    const wc = await sink.getCanvas(Math.max(c.in, c.out - 1 / 30))
    if (!wc) return
    const cv = document.createElement('canvas')
    cv.width = wc.canvas.width
    cv.height = wc.canvas.height
    cv.getContext('2d')!.drawImage(wc.canvas as CanvasImageSource, 0, 0)
    tails.set(key, cv)
  })()
  pending.set(key, job)
  job.finally(() => pending.delete(key))
  return job
}

export type ActiveTransition = { kind: TransitionKind; k: number; from: Clip; tail: HTMLCanvasElement | null; dur: number }

/** The transition playing at time t, if any (k goes 0 → 1). Starts fetching the held frame when missing. */
export function transitionAt(p: Project, t: number, ready: () => void): ActiveTransition | null {
  let s = 0
  for (let i = 0; i < p.clips.length; i++) {
    const c = p.clips[i]
    const tr = c.transition
    if (i > 0 && tr && t >= s && t < s + tr.dur) {
      const from = p.clips[i - 1]
      const tail = tails.get(tailKey(from)) ?? null
      if (!tail) grabTail(p, from).then(ready, () => {})
      return { kind: tr.kind, k: (t - s) / tr.dur, from, tail, dur: tr.dur }
    }
    s += clipLen(c)
    if (s > t) break
  }
  return null
}

/** Fetch every held frame the edit needs (before export). */
export async function ensureTransitionFrames(p: Project) {
  await Promise.all(p.clips.map((c, i) => (i > 0 && c.transition ? grabTail(p, p.clips[i - 1]) : null)))
}

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3)

/** Draw the mix of a (outgoing, already a full frame) and b (incoming) onto ctx. */
export function compose(ctx: CanvasRenderingContext2D, a: CanvasImageSource, b: CanvasImageSource, kind: TransitionKind, k: number, W: number, H: number) {
  const e = ease(k)
  ctx.save()
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, W, H)
  const draw = (src: CanvasImageSource, alpha = 1) => {
    ctx.globalAlpha = alpha
    ctx.drawImage(src, 0, 0, W, H)
    ctx.globalAlpha = 1
  }
  const at = (src: CanvasImageSource, x: number, y: number, s = 1, rot = 0, alpha = 1) => {
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.translate(W / 2 + x, H / 2 + y)
    ctx.rotate(rot)
    ctx.scale(s, s)
    ctx.drawImage(src, -W / 2, -H / 2, W, H)
    ctx.restore()
  }
  switch (kind) {
    case 'fade':
      draw(b)
      draw(a, 1 - e)
      break
    case 'black':
    case 'white': {
      draw(k < 0.5 ? a : b)
      ctx.fillStyle = kind === 'black' ? '#000' : '#fff'
      ctx.globalAlpha = 1 - Math.abs(k - 0.5) * 2
      ctx.fillRect(0, 0, W, H)
      break
    }
    case 'flash': {
      draw(k < 0.25 ? a : b)
      ctx.fillStyle = '#fff'
      ctx.globalAlpha = k < 0.25 ? k / 0.25 : Math.max(0, 1 - (k - 0.25) / 0.75)
      ctx.fillRect(0, 0, W, H)
      break
    }
    case 'slide-left':
      draw(a)
      at(b, (1 - easeOut(k)) * W, 0)
      break
    case 'slide-right':
      draw(a)
      at(b, -(1 - easeOut(k)) * W, 0)
      break
    case 'slide-up':
      draw(a)
      at(b, 0, (1 - easeOut(k)) * H)
      break
    case 'slide-down':
      draw(a)
      at(b, 0, -(1 - easeOut(k)) * H)
      break
    case 'push-left':
      at(a, -e * W, 0)
      at(b, (1 - e) * W, 0)
      break
    case 'push-right':
      at(a, e * W, 0)
      at(b, -(1 - e) * W, 0)
      break
    case 'whip': {
      // fast push with motion blur in the middle
      const blur = Math.sin(k * Math.PI) * W * 0.03
      ctx.filter = `blur(${blur.toFixed(1)}px)`
      at(a, -e * W, 0)
      at(b, (1 - e) * W, 0)
      ctx.filter = 'none'
      break
    }
    case 'zoom-in':
      if (k < 0.5) at(a, 0, 0, 1 + e * 1.4, 0, 1)
      else at(b, 0, 0, 1 + (1 - e) * 1.4 * 0.6, 0, 1)
      ctx.fillStyle = '#fff'
      ctx.globalAlpha = (1 - Math.abs(k - 0.5) * 2) * 0.5
      ctx.fillRect(0, 0, W, H)
      break
    case 'zoom-out':
      draw(b)
      at(a, 0, 0, 1 - e * 0.6, 0, 1 - e)
      break
    case 'wipe':
      draw(a)
      ctx.beginPath()
      ctx.rect(0, 0, e * W, H)
      ctx.clip()
      draw(b)
      break
    case 'circle': {
      draw(a)
      ctx.beginPath()
      ctx.arc(W / 2, H / 2, e * Math.hypot(W, H) * 0.55, 0, Math.PI * 2)
      ctx.clip()
      draw(b)
      break
    }
    case 'blur': {
      const bl = Math.sin(k * Math.PI) * W * 0.02
      ctx.filter = `blur(${bl.toFixed(1)}px)`
      draw(b)
      draw(a, 1 - e)
      ctx.filter = 'none'
      break
    }
    case 'spin': {
      if (k < 0.5) at(a, 0, 0, 1 + e * 0.6, e * Math.PI * 0.5)
      else at(b, 0, 0, 1 + (1 - e) * 0.6, -(1 - e) * Math.PI * 0.5)
      break
    }
    case 'glitch': {
      const src = k < 0.5 ? a : b
      draw(src)
      const n = 10
      for (let i = 0; i < n; i++) {
        const y = ((Math.sin((i + 1) * 91.7 + k * 40) + 1) / 2) * H
        const h = H * (0.02 + ((Math.sin(i * 13.1 + k * 17) + 1) / 2) * 0.06)
        const dx = Math.sin(i * 7.3 + k * 50) * W * 0.06 * Math.sin(k * Math.PI)
        ctx.drawImage(i % 2 ? a : b, 0, y, W, h, dx, y, W, h)
      }
      ctx.globalCompositeOperation = 'screen'
      ctx.globalAlpha = 0.35 * Math.sin(k * Math.PI)
      ctx.drawImage(src, W * 0.012, 0, W, H)
      ctx.globalCompositeOperation = 'source-over'
      break
    }
  }
  ctx.restore()
}

/** Default sound for a transition (played when sound effects are on). */
export const transitionSound = (kind: TransitionKind): 'whoosh' | null =>
  kind === 'whip' || kind.startsWith('push') || kind.startsWith('slide') || kind === 'zoom-in' || kind === 'spin' || kind === 'glitch' ? 'whoosh' : null
