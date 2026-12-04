// Still frames for the assistant (so it can read what's on screen) and black-bar detection.
import { locate, totalDuration, type Crop, type Media, type Project } from './project'

const scratch = new Map<string, HTMLVideoElement>()
async function grabber(media: Media) {
  let v = scratch.get(media.id)
  if (!v) {
    v = document.createElement('video')
    v.muted = true
    v.preload = 'auto'
    v.src = media.url
    scratch.set(media.id, v)
    if (v.readyState < 2) await new Promise((r) => v!.addEventListener('loadeddata', r, { once: true }))
  }
  return v
}
async function seek(v: HTMLVideoElement, t: number) {
  if (Math.abs(v.currentTime - t) < 0.01) return
  v.currentTime = t
  await new Promise((r) => v.addEventListener('seeked', r, { once: true }))
}

export type Frame = { t: number; data: string; label?: string; w?: number; h?: number } // base64 jpeg without prefix

/** Evenly spaced frames of the edit as it is now (crop applied), timeline times attached. */
export async function grabFrames(p: Project, max = 32, width = 512): Promise<Frame[]> {
  const T = totalDuration(p)
  if (!T) return []
  const n = Math.min(max, Math.max(4, Math.round(T / 3)))
  return grabAt(p, Array.from({ length: n }, (_, i) => ((i + 0.5) / n) * T), width)
}

/** Frames between two timeline times (the assistant asks for these to look closer). */
export async function grabRange(p: Project, start: number, end: number, count = 16, width = 512): Promise<Frame[]> {
  const T = totalDuration(p)
  const a = Math.max(0, Math.min(start, T))
  const b = Math.max(a, Math.min(end, T - 0.01))
  const n = Math.max(1, Math.min(32, Math.round(count)))
  return grabAt(p, Array.from({ length: n }, (_, i) => (n === 1 ? a : a + ((b - a) * i) / (n - 1))), width)
}

async function grabAt(p: Project, times: number[], width: number): Promise<Frame[]> {
  const cv = document.createElement('canvas')
  const ctx = cv.getContext('2d')!
  const out: Frame[] = []
  for (const t of times) {
    const loc = locate(p, t)
    if (!loc) continue
    const m = p.media[loc.clip.mediaId]
    if (m.kind !== 'video') continue
    const v = await grabber(m)
    await seek(v, loc.source)
    const cr = p.crop ?? { x: 0, y: 0, w: 1, h: 1 }
    const sw = v.videoWidth * cr.w
    const sh = v.videoHeight * cr.h
    cv.width = width
    cv.height = Math.round((width * sh) / sw)
    ctx.drawImage(v, cr.x * v.videoWidth, cr.y * v.videoHeight, sw, sh, 0, 0, cv.width, cv.height)
    out.push({ t: +t.toFixed(2), data: cv.toDataURL('image/jpeg', 0.72).split(',')[1], w: cv.width, h: cv.height })
  }
  return out
}

/** Find black bars around the picture (screen recordings often have them). */
export async function detectBars(media: Media): Promise<Crop | null> {
  const v = await grabber(media)
  const W = 320
  const H = Math.round((W * v.videoHeight) / v.videoWidth)
  const cv = document.createElement('canvas')
  cv.width = W
  cv.height = H
  const ctx = cv.getContext('2d', { willReadFrequently: true })!
  const colMax = new Float32Array(W)
  const rowMax = new Float32Array(H)
  for (const f of [0.2, 0.5, 0.8]) {
    await seek(v, media.duration * f)
    ctx.drawImage(v, 0, 0, W, H)
    const d = ctx.getImageData(0, 0, W, H).data
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4
        const l = (d[i] + d[i + 1] + d[i + 2]) / 3
        if (l > colMax[x]) colMax[x] = l
        if (l > rowMax[y]) rowMax[y] = l
      }
  }
  const lit = (v: number) => v > 24
  const x0 = colMax.findIndex(lit)
  const x1 = W - 1 - [...colMax].reverse().findIndex(lit)
  const y0 = rowMax.findIndex(lit)
  const y1 = H - 1 - [...rowMax].reverse().findIndex(lit)
  if (x0 < 0 || y0 < 0) return null
  const box = { x: x0 / W, y: y0 / H, w: (x1 - x0 + 1) / W, h: (y1 - y0 + 1) / H }
  if (box.w > 0.97 && box.h > 0.97) return null
  // keep the original aspect so the frame isn't stretched: centre crop to 16:9-ish if needed
  return box
}
