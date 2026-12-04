// Cut a moving object out of the video (MediaPipe interactive segmenter, in the browser) so text can sit behind it.
// Masks live here, not in the project: they are derived data, rebuilt when an item's time changes.
import { FilesetResolver, InteractiveSegmenter, type BrushMode } from '@mediapipe/tasks-vision'

// the enum is declared in the types but not exported by the bundle
const LASSO = 3 as BrushMode
const POSITIVE = 1 as BrushMode
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny'
import { boxAt } from './graphics'
import { locate, type Box, type Project, type TextItem } from './project'

// ~1 s per frame on the GPU whatever the size, so cut out 5 a second and slide the nearest mask along with the tracked box in between
const FPS = 5
const MASK_W = 640

let seg: Promise<InteractiveSegmenter> | null = null
function segmenter() {
  seg ??= (async () => {
    const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm')
    try {
      return await InteractiveSegmenter.createFromOptions(vision, { baseOptions: { modelAssetPath: '/models/interactive_segmentation.task', delegate: 'GPU' } })
    } catch {
      return await InteractiveSegmenter.createFromOptions(vision, { baseOptions: { modelAssetPath: '/models/interactive_segmentation.task', delegate: 'CPU' } })
    }
  })()
  seg.catch(() => (seg = null))
  return seg
}

type MaskFrame = { t: number; c: HTMLCanvasElement; box: Box }
const cache = new Map<string, MaskFrame[]>()
const building = new Map<string, Promise<void>>()
export const maskKey = (x: TextItem) => `${x.id}:${x.start.toFixed(3)}:${x.end.toFixed(3)}:${x.behind?.box.x.toFixed(3)}`

/** The object mask nearest to time t, and how far (frame fractions) to move it to where the object is now. Null while it is being made. */
export type MaskPart = { c: HTMLCanvasElement; dx: number; dy: number; w: number }
/** The two masks around time t, each moved to where the object is now, with blend weights. Null while they are being made. */
export function maskAt(x: TextItem, t: number): MaskPart[] | null {
  const list = cache.get(maskKey(x))
  if (!list?.length || !x.behind) return null
  const now = boxAt(x.behind, t)
  const pos = Math.min(list.length - 1, Math.max(0, (t - list[0].t) * FPS))
  const i = Math.floor(pos)
  const j = Math.min(list.length - 1, i + 1)
  const k = pos - i
  const part = (f: MaskFrame, w: number) => ({ c: f.c, w, dx: now.x + now.w / 2 - (f.box.x + f.box.w / 2), dy: now.y + now.h / 2 - (f.box.y + f.box.h / 2) })
  return i === j || k < 0.02 ? [part(list[i], 1)] : [part(list[i], 1 - k), part(list[j], k)]
}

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

const failed = new Set<string>()
/** Called while drawing: start making a missing mask once (deduped), and say when it is ready. */
export function requestMasks(p: Project, x: TextItem, ready: () => void) {
  const key = maskKey(x)
  if (cache.has(key) || building.has(key) || failed.has(key)) return
  buildMasks(p, x).then(ready, (e) => {
    failed.add(key)
    console.warn('[cutout]', e)
  })
}

/** Make the masks for every text that goes behind something and has none yet. */
export async function ensureMasks(p: Project, onProgress?: (v: number) => void) {
  for (const x of p.texts) if (x.behind && !cache.has(maskKey(x))) await buildMasks(p, x, onProgress)
}

export function buildMasks(p: Project, x: TextItem, onProgress?: (v: number) => void): Promise<void> {
  const key = maskKey(x)
  const running = building.get(key)
  if (running) return running
  const job = run(p, x, onProgress).then((frames) => {
    cache.set(key, frames)
    // forget masks of items that changed
    for (const k of cache.keys()) if (k.startsWith(x.id + ':') && k !== key) cache.delete(k)
  })
  building.set(key, job)
  job.finally(() => building.delete(key))
  return job
}

async function run(p: Project, x: TextItem, onProgress?: (v: number) => void): Promise<MaskFrame[]> {
  const behind = x.behind!
  const s = await segmenter()
  const cr = p.crop ?? { x: 0, y: 0, w: 1, h: 1 }
  const times: number[] = []
  for (let t = x.start; t <= x.end + 1e-6; t += 1 / FPS) times.push(t)
  const img = document.createElement('canvas')
  const ictx = img.getContext('2d')!
  const out: MaskFrame[] = []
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
    if (!track) continue
    const sink = new CanvasSink(track, { width: 640, poolSize: 1 })
    let k = 0
    for await (const wc of sink.canvasesAtTimestamps(src)) {
      const t = group[k++]
      const c = wc?.canvas
      if (!c) continue
      const cw = c.width * cr.w
      const ch = c.height * cr.h
      img.width = 640
      img.height = Math.round((640 * ch) / cw)
      ictx.drawImage(c as CanvasImageSource, c.width * cr.x, c.height * cr.y, cw, ch, 0, 0, img.width, img.height)
      const b = boxAt(behind, t)
      s.setImage(img)
      const cx = b.x + b.w / 2
      const cy = b.y + b.h / 2
      const mask = s.segment([
        // the box as a lasso around the object, plus a positive tap on its centre
        { brushMode: LASSO, point: [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }, { x: b.x, y: b.y }], isCompleted: true },
        { brushMode: POSITIVE, point: [{ x: cx, y: cy }], isCompleted: true },
      ])
      const data = mask.getAsFloat32Array()
      const mw = mask.width
      const mh = mask.height
      mask.close()
      // to a small alpha canvas; nothing outside the (slightly grown) box, so background never leaks through
      const W = MASK_W
      const H = Math.round((MASK_W * mh) / mw)
      const full = new ImageData(mw, mh)
      // keep the object near its box: full strength inside the box grown by 20%, fading out by 60% (no hard straight edges)
      const ex = (xx: number, a: number, w: number) => Math.max(a - xx, xx - (a + w), 0) / w
      for (let yy = 0; yy < mh; yy++)
        for (let xx = 0; xx < mw; xx++) {
          const n = yy * mw + xx
          const out = Math.max(ex(xx / mw, b.x, b.w), ex(yy / mh, b.y, b.h))
          const keep = out <= 0.2 ? 1 : Math.max(0, 1 - (out - 0.2) / 0.4)
          if (keep <= 0) continue
          full.data[n * 4 + 3] = Math.round(Math.min(1, Math.max(0, (data[n] - 0.4) / 0.2)) * keep * 255)
        }
      const tmp = document.createElement('canvas')
      tmp.width = mw
      tmp.height = mh
      tmp.getContext('2d')!.putImageData(full, 0, 0)
      const small = document.createElement('canvas')
      small.width = W
      small.height = H
      const sctx = small.getContext('2d')!
      sctx.filter = 'blur(1.4px)' // soft edge
      sctx.drawImage(tmp, 0, 0, W, H)
      out.push({ t, c: small, box: b })
      onProgress?.(out.length / times.length)
    }
  }
  return out
}
