// Follows a box through the video so graphics stick to a moving thing (a dragon, a car, a face).
// Template matching on small grey frames, 10 per second, decoded with WebCodecs.
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny'
import { locate, type Box, type Project, type TrackKey } from './project'

const STEP = 0.1
const SW = 256 // analysis width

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

type Gray = { d: Float32Array; w: number; h: number }

export async function trackBox(p: Project, start: number, end: number, box: Box, onProgress?: (v: number) => void): Promise<TrackKey[]> {
  const times: number[] = []
  for (let t = start; t <= end + 1e-6; t += STEP) times.push(+t.toFixed(3))
  const cr = p.crop ?? { x: 0, y: 0, w: 1, h: 1 }
  const small = document.createElement('canvas')
  const sctx = small.getContext('2d', { willReadFrequently: true })!

  // decode, grouped by clip so each sink reads forward only
  const frames: (Gray | null)[] = []
  let i = 0
  while (i < times.length) {
    const loc = locate(p, times[i])
    if (!loc) break
    const group: number[] = []
    const src: number[] = []
    while (i < times.length) {
      const l = locate(p, times[i])
      if (!l || l.index !== loc.index) break
      group.push(times[i])
      src.push(l.source)
      i++
    }
    const m = p.media[loc.clip.mediaId]
    const track = m.kind === 'video' ? await (await input(p, m.id)).getPrimaryVideoTrack() : null
    if (!track) {
      group.forEach(() => frames.push(null))
      continue
    }
    const sink = new CanvasSink(track, { width: 640, poolSize: 1 })
    for await (const wc of sink.canvasesAtTimestamps(src)) {
      if (!wc) {
        frames.push(null)
        continue
      }
      const c = wc.canvas
      const cw = c.width * cr.w
      const ch = c.height * cr.h
      small.width = SW
      small.height = Math.round((SW * ch) / cw)
      sctx.drawImage(c as CanvasImageSource, c.width * cr.x, c.height * cr.y, cw, ch, 0, 0, small.width, small.height)
      const px = sctx.getImageData(0, 0, small.width, small.height).data
      const d = new Float32Array(small.width * small.height)
      for (let k = 0; k < d.length; k++) d[k] = px[k * 4] * 0.299 + px[k * 4 + 1] * 0.587 + px[k * 4 + 2] * 0.114
      frames.push({ d, w: small.width, h: small.height })
      onProgress?.(frames.length / times.length)
    }
  }

  const first = frames.find(Boolean)
  if (!first) return [{ t: start, ...box }]
  const W = first.w
  const H = first.h
  // template in analysis pixels
  let tw = Math.max(6, Math.round(box.w * W))
  let th = Math.max(6, Math.round(box.h * H))
  // big boxes: match on a centred core so the background around the edges matters less, and it stays fast
  const scale = Math.max(1, Math.max(tw, th) / 48)
  const sx = (n: number) => Math.round(n / scale)
  let x = box.x * W
  let y = box.y * H
  let tpl: Float32Array | null = null
  const cut = (g: Gray, x0: number, y0: number) => {
    const out = new Float32Array(sx(tw) * sx(th))
    let mean = 0
    for (let j = 0; j < sx(th); j++)
      for (let k = 0; k < sx(tw); k++) {
        const gx = Math.min(g.w - 1, Math.max(0, Math.round(x0 + k * scale)))
        const gy = Math.min(g.h - 1, Math.max(0, Math.round(y0 + j * scale)))
        const v = g.d[gy * g.w + gx]
        out[j * sx(tw) + k] = v
        mean += v
      }
    mean /= out.length
    for (let n = 0; n < out.length; n++) out[n] -= mean
    return out
  }
  const cost = (a: Float32Array, b: Float32Array) => {
    let s = 0
    for (let n = 0; n < a.length; n++) s += Math.abs(a[n] - b[n])
    return s / a.length
  }

  const keys: TrackKey[] = []
  for (let f = 0; f < times.length; f++) {
    const g = frames[f]
    if (!g) {
      keys.push({ t: times[f], x: x / W, y: y / H, w: tw / W, h: th / H })
      continue
    }
    if (!tpl) tpl = cut(g, x, y)
    else {
      const R = Math.max(6, Math.round(Math.max(tw, th) * 0.5))
      let best = Infinity
      let bx = x
      let by = y
      // coarse then fine
      for (const step of [3, 1]) {
        const cx = bx
        const cy = by
        const r = step === 3 ? R : 3
        for (let dy = -r; dy <= r; dy += step)
          for (let dx = -r; dx <= r; dx += step) {
            const nx = Math.min(W - tw, Math.max(0, cx + dx))
            const ny = Math.min(H - th, Math.max(0, cy + dy))
            const c = cost(tpl, cut(g, nx, ny))
            if (c < best) (best = c), (bx = nx), (by = ny)
          }
      }
      x = bx
      y = by
      // let the template adapt slowly (turning, lighting) without drifting off the thing
      const now = cut(g, x, y)
      for (let n = 0; n < tpl.length; n++) tpl[n] = tpl[n] * 0.88 + now[n] * 0.12
    }
    keys.push({ t: times[f], x: x / W, y: y / H, w: tw / W, h: th / H })
  }
  // light smoothing so boxes glide instead of jittering
  return keys.map((k, n) => {
    const win = keys.slice(Math.max(0, n - 2), n + 3)
    const avg = (f: (q: TrackKey) => number) => win.reduce((s, q) => s + f(q), 0) / win.length
    return { t: k.t, x: avg((q) => q.x), y: avg((q) => q.y), w: k.w, h: k.h }
  })
}
