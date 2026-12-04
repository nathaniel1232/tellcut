// Loading files: metadata, filmstrip thumbnails, 16 kHz mono audio (waveform, silence and speech all use it).
import { uid, type Media } from './project'

export const SR = 16000

type Assets = { thumbs: ImageBitmap[]; thumbEvery: number; audio: Float32Array | null; peaks: Float32Array | null }
const assets = new Map<string, Assets>()
const listeners = new Set<() => void>()
export const onAssets = (fn: () => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
const emit = () => listeners.forEach((f) => f())
export const getAssets = (id: string) => assets.get(id)

export async function loadFile(file: File | Blob, name = (file as File).name ?? 'clip'): Promise<Media> {
  const url = URL.createObjectURL(file)
  if (file.type.startsWith('image/')) {
    const img = new Image()
    img.src = url
    await img.decode().catch(() => {
      throw new Error(`Could not read ${name}`)
    })
    const media: Media = { id: uid('media'), name, url, kind: 'image', duration: 0, width: img.naturalWidth, height: img.naturalHeight }
    const bmp = await createImageBitmap(img).catch(() => null)
    assets.set(media.id, { thumbs: bmp ? [bmp] : [], thumbEvery: 1, audio: new Float32Array(0), peaks: null })
    return media
  }
  const isAudio = file.type.startsWith('audio/')
  const el = document.createElement(isAudio ? 'audio' : 'video') as HTMLVideoElement
  el.preload = 'metadata'
  el.muted = true
  el.src = url
  await new Promise<void>((res, rej) => {
    el.onloadedmetadata = () => res()
    el.onerror = () => rej(new Error(`Could not read ${name}`))
  })
  let duration = el.duration
  if (!isFinite(duration)) {
    // some recordings (webm) report Infinity until you seek to the end
    el.currentTime = 1e9
    await new Promise((r) => (el.ontimeupdate = r))
    duration = el.duration
  }
  const media: Media = {
    id: uid('media'),
    name,
    url,
    kind: isAudio ? 'audio' : 'video',
    duration,
    width: el.videoWidth || 0,
    height: el.videoHeight || 0,
  }
  assets.set(media.id, { thumbs: [], thumbEvery: 1, audio: null, peaks: null })
  // background work; the editor is usable right away
  decodeAudio(media.id, file).catch(() => {})
  if (!isAudio) makeThumbs(media).catch(() => {})
  return media
}

async function decodeAudio(id: string, file: Blob) {
  const buf = await file.arrayBuffer()
  const ctx = new OfflineAudioContext(1, SR, SR)
  let decoded: AudioBuffer
  try {
    decoded = await ctx.decodeAudioData(buf)
  } catch {
    const a = assets.get(id)!
    a.audio = new Float32Array(0)
    emit()
    return
  }
  // mix down to mono
  const len = decoded.length
  const mono = new Float32Array(len)
  for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
    const d = decoded.getChannelData(ch)
    for (let i = 0; i < len; i++) mono[i] += d[i] / decoded.numberOfChannels
  }
  // peaks: one value per 10 ms
  const step = SR / 100
  const peaks = new Float32Array(Math.ceil(len / step))
  for (let p = 0; p < peaks.length; p++) {
    let m = 0
    const end = Math.min(len, (p + 1) * step)
    for (let i = p * step; i < end; i++) m = Math.max(m, Math.abs(mono[i]))
    peaks[p] = m
  }
  const a = assets.get(id)!
  a.audio = mono
  a.peaks = peaks
  emit()
}

async function makeThumbs(media: Media) {
  const v = document.createElement('video')
  v.muted = true
  v.preload = 'auto'
  v.src = media.url
  await new Promise((r) => (v.onloadeddata = r))
  const count = Math.min(60, Math.max(4, Math.ceil(media.duration / 1.5)))
  const every = media.duration / count
  const h = 72
  const w = Math.round((h * (media.width || 16)) / (media.height || 9))
  const a = assets.get(media.id)!
  a.thumbEvery = every
  for (let i = 0; i < count; i++) {
    v.currentTime = Math.min(media.duration - 0.05, i * every + every / 2)
    await new Promise((r) => (v.onseeked = r))
    a.thumbs.push(await createImageBitmap(v, { resizeWidth: w, resizeHeight: h }))
    if (i % 6 === 5) emit()
  }
  emit()
  v.removeAttribute('src')
  v.load()
}

export async function waitForAudio(id: string, timeout = 60000): Promise<Float32Array | null> {
  const t0 = performance.now()
  while (performance.now() - t0 < timeout) {
    const a = assets.get(id)
    if (a?.audio) return a.audio.length ? a.audio : null
    await new Promise((r) => setTimeout(r, 100))
  }
  return null
}

export type SilenceLevel = 'gentle' | 'normal' | 'tight'

/** Find quiet stretches in source time. Threshold adapts to the recording's own noise floor. */
export async function findSilences(id: string, level: SilenceLevel = 'normal'): Promise<[number, number][]> {
  const audio = await waitForAudio(id)
  if (!audio) return []
  const win = SR / 50 // 20 ms
  const n = Math.floor(audio.length / win)
  const db = new Float32Array(n)
  for (let w = 0; w < n; w++) {
    let sum = 0
    for (let i = w * win; i < (w + 1) * win; i++) sum += audio[i] * audio[i]
    db[w] = 10 * Math.log10(sum / win + 1e-10)
  }
  const sorted = Array.from(db).sort((a, b) => a - b)
  const p = (q: number) => sorted[Math.floor(q * (sorted.length - 1))]
  const floor = p(0.1)
  const speech = p(0.9)
  // no clear voice (silent screen recording, b-roll, music-free footage): nothing to cut
  if (speech < -50 || speech - floor < 8) return []
  const ratio = { gentle: 0.22, normal: 0.3, tight: 0.38 }[level]
  const threshold = Math.max(floor + (speech - floor) * ratio, -65)
  const minLen = { gentle: 0.9, normal: 0.55, tight: 0.35 }[level]
  const pad = { gentle: 0.2, normal: 0.14, tight: 0.08 }[level]

  const out: [number, number][] = []
  let start = -1
  for (let w = 0; w <= n; w++) {
    const quiet = w < n && db[w] < threshold
    if (quiet && start < 0) start = w
    if (!quiet && start >= 0) {
      const a = (start * win) / SR
      const b = (w * win) / SR
      if (b - a >= minLen) {
        const atStart = start === 0
        const atEnd = w === n
        out.push([atStart ? 0 : a + pad, atEnd ? b : b - pad])
      }
      start = -1
    }
  }
  return out.filter(([a, b]) => b - a > 0.05)
}
