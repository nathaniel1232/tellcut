// The project model and every edit as a pure function: (project, args) => project.
// Clips play back to back. Clip in/out are source seconds; text items use timeline seconds.

export type Media = {
  id: string
  name: string
  url: string
  kind: 'video' | 'audio' | 'image'
  duration: number
  width: number
  height: number
}

export type Clip = {
  id: string
  mediaId: string
  in: number
  out: number
  speed: number
  volume: number
  zoom: number
  /** How this clip comes in from the one before it. */
  transition?: { kind: TransitionKind; dur: number }
  rotate?: 0 | 90 | 180 | 270
  flipH?: boolean
  flipV?: boolean
}
export type TransitionKind =
  | 'fade' | 'black' | 'white' | 'slide-left' | 'slide-right' | 'slide-up' | 'slide-down' | 'push-left' | 'push-right'
  | 'zoom-in' | 'zoom-out' | 'whip' | 'wipe' | 'circle' | 'blur' | 'glitch' | 'spin' | 'flash'
export const TRANSITIONS: { v: TransitionKind; label: string }[] = [
  { v: 'fade', label: 'Crossfade' },
  { v: 'black', label: 'Dip to black' },
  { v: 'white', label: 'Dip to white' },
  { v: 'flash', label: 'Flash' },
  { v: 'whip', label: 'Whip pan' },
  { v: 'zoom-in', label: 'Zoom in' },
  { v: 'zoom-out', label: 'Zoom out' },
  { v: 'push-left', label: 'Push left' },
  { v: 'push-right', label: 'Push right' },
  { v: 'slide-left', label: 'Slide left' },
  { v: 'slide-right', label: 'Slide right' },
  { v: 'slide-up', label: 'Slide up' },
  { v: 'slide-down', label: 'Slide down' },
  { v: 'wipe', label: 'Wipe' },
  { v: 'circle', label: 'Circle' },
  { v: 'blur', label: 'Blur' },
  { v: 'spin', label: 'Spin' },
  { v: 'glitch', label: 'Glitch' },
]

/** A picture (logo, sticker, screenshot) over the video. x, y = centre, w = width, all 0..1 of the canvas. */
export type Overlay = { id: string; mediaId: string; start: number; end: number; x: number; y: number; w: number; opacity: number; anim?: TextAnim; round?: boolean }

export type TextPos = 'top' | 'center' | 'bottom' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
export type TextStyle = 'bold' | 'clean' | 'box' | 'outline' | 'sticker' | 'pill' | 'card' | 'stamp' | 'badge' | 'fullcard'
export const TEXT_POSITIONS: TextPos[] = ['top', 'center', 'bottom', 'top-left', 'top-right', 'bottom-left', 'bottom-right']
export const TEXT_STYLES: TextStyle[] = ['bold', 'clean', 'box', 'outline', 'sticker', 'pill', 'card', 'stamp', 'badge', 'fullcard']
export type Accent = 'white' | 'yellow' | 'green' | 'red' | 'dark'

export type TextItem = {
  id: string
  text: string
  start: number
  end: number
  position: TextPos
  style: TextStyle
  size: number // share of frame height
  label?: string // small line above (card, fullcard)
  accent?: Accent
  anim?: TextAnim
  /** Sits behind this object (cut out of the video), anchored on it. Box at start, keys if tracked. */
  behind?: { box: Box; keys?: TrackKey[] }
  font?: string // id from fonts.ts
  color?: string // text colour
  outline?: string // outline colour, 'none' for no outline
  shadow?: boolean
  bg?: string // background colour for box, pill, card, sticker
  at?: { x: number; y: number } // centre, 0..1 of the canvas; overrides position (set by dragging)
  out?: TextAnim // how it leaves (default: fade)
}
export type TextAnim = 'pop' | 'slide-up' | 'slide-down' | 'slide-left' | 'slide-right' | 'zoom' | 'blur' | 'bounce' | 'typewriter' | 'fade' | 'none'
export const TEXT_ANIMS: TextAnim[] = ['pop', 'fade', 'slide-up', 'slide-down', 'slide-left', 'slide-right', 'zoom', 'blur', 'bounce', 'typewriter', 'none']

export type EffectKind = 'mono' | 'snow' | 'shake' | 'flash' | 'blur' | 'glitch'
export type Effect = { id: string; kind: EffectKind; start: number; end: number }
/** Animated zoom toward a point of the frame (x, y from 0 to 1). */
export type ZoomMove = { id: string; start: number; end: number; scale: number; x: number; y: number }
/** Picture in picture: a region of the source (usually the face cam) shown in a corner. */
export type Pip = { id: string; start: number; end: number; x: number; y: number; w: number; h: number; corner: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' }
export type Crop = { x: number; y: number; w: number; h: number }

/** A box in the (cropped) source frame, 0..1, optionally following keyframes from the object tracker. */
export type Box = { x: number; y: number; w: number; h: number }
export type TrackKey = Box & { t: number }
export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
/** Motion graphics tied to things in the frame. */
export type Graphic =
  | { id: string; kind: 'scanner'; start: number; end: number; box: Box; keys?: TrackKey[]; label: string; color: string; glitchOut: boolean }
  | { id: string; kind: 'highlight'; start: number; end: number; box: Box; keys?: TrackKey[]; color: string; shape: 'rect' | 'ellipse'; mode: 'pulse' | 'flash' | 'glow' }
  | { id: string; kind: 'censor'; start: number; end: number; box: Box; keys?: TrackKey[]; mode: 'blur' | 'pixelate' | 'black' }
  | { id: string; kind: 'counter'; start: number; end: number; events: number[]; text: string; icon: string; corner: Corner; from: { x: number; y: number }; startAt: number }
export type SoundKind = 'ding' | 'pop' | 'whoosh' | 'thump' | 'coin' | 'glitch' | 'riser' | 'boom' | 'click' | 'swoosh-up'
export const SOUND_KINDS: SoundKind[] = ['ding', 'pop', 'whoosh', 'thump', 'coin', 'glitch', 'riser', 'boom', 'click', 'swoosh-up']
/** A placed sound effect; pitch in semitones. */
export type Sound = { id: string; time: number; kind: SoundKind; pitch: number; volume: number }

export type Word = { mediaId: string; text: string; start: number; end: number }

export type CaptionStyle = 'pop' | 'clean' | 'box'
export type Aspect = '16:9' | '9:16' | '1:1' | '4:5'

export type Look = {
  preset: string
  brightness: number // 1 = unchanged
  contrast: number
  saturation: number
  warmth: number // -1..1
  vignette?: number // 0..1
  grain?: number // 0..1
  tint?: number // -1 (green) .. 1 (magenta)
}

export type Project = {
  media: Record<string, Media>
  clips: Clip[]
  texts: TextItem[]
  words: Word[]
  transcribed: Record<string, boolean>
  language: string | null // spoken language chosen by the user; null = detect
  languages: Record<string, string> // detected per media file
  captions: { on: boolean; style: CaptionStyle; position: TextPos; perLine: number; font?: string; color?: string; size?: number }
  aspect: Aspect
  fit: 'fill' | 'fit'
  look: Look
  fadeIn: number
  fadeOut: number
  music: { mediaId: string; volume: number } | null
  effects: Effect[]
  zooms: ZoomMove[]
  pips: Pip[]
  crop: Crop | null
  sfx: boolean
  graphics: Graphic[]
  sounds: Sound[]
  overlays: Overlay[]
  progress: { color: string; position: 'top' | 'bottom' } | null
  audio: { enhance: boolean; duck: boolean }
  background: string // colour behind the video when it does not fill the frame ('blur' = blurred copy)
}

export const LOOKS: Record<string, Omit<Look, 'preset'>> = {
  none: { brightness: 1, contrast: 1, saturation: 1, warmth: 0 },
  vivid: { brightness: 1.03, contrast: 1.12, saturation: 1.35, warmth: 0.05 },
  warm: { brightness: 1.02, contrast: 1.04, saturation: 1.08, warmth: 0.45 },
  cool: { brightness: 1.0, contrast: 1.06, saturation: 0.95, warmth: -0.45 },
  cinematic: { brightness: 0.95, contrast: 1.22, saturation: 0.82, warmth: 0.15 },
  mono: { brightness: 1.02, contrast: 1.2, saturation: 0, warmth: 0 },
  fade: { brightness: 1.08, contrast: 0.85, saturation: 0.8, warmth: 0.12 },
  film: { brightness: 0.98, contrast: 1.12, saturation: 0.9, warmth: 0.25, vignette: 0.35, grain: 0.25 },
  blockbuster: { brightness: 0.97, contrast: 1.25, saturation: 1.05, warmth: -0.15, tint: -0.1, vignette: 0.3 },
  retro: { brightness: 1.05, contrast: 0.9, saturation: 0.75, warmth: 0.5, vignette: 0.45, grain: 0.45 },
  noir: { brightness: 0.95, contrast: 1.45, saturation: 0, warmth: 0, vignette: 0.55, grain: 0.3 },
  pastel: { brightness: 1.1, contrast: 0.88, saturation: 0.85, warmth: 0.05, tint: 0.15 },
  punchy: { brightness: 1.02, contrast: 1.2, saturation: 1.3, warmth: 0.05 },
  moody: { brightness: 0.88, contrast: 1.15, saturation: 0.7, warmth: -0.3, vignette: 0.5 },
  golden: { brightness: 1.04, contrast: 1.06, saturation: 1.15, warmth: 0.7, vignette: 0.2 },
}

export const emptyProject = (): Project => ({
  media: {},
  clips: [],
  texts: [],
  words: [],
  transcribed: {},
  language: null,
  languages: {},
  captions: { on: false, style: 'pop', position: 'bottom', perLine: 3 },
  aspect: '16:9',
  fit: 'fill',
  look: { preset: 'none', ...LOOKS.none },
  fadeIn: 0,
  fadeOut: 0,
  music: null,
  effects: [],
  zooms: [],
  pips: [],
  crop: null,
  sfx: true,
  graphics: [],
  sounds: [],
  overlays: [],
  progress: null,
  audio: { enhance: false, duck: true },
  background: 'blur',
})

let n = 0
export const uid = (p = 'id') => `${p}_${Date.now().toString(36)}${(n++).toString(36)}`

export const clipLen = (c: Clip) => (c.out - c.in) / c.speed
export const totalDuration = (p: Project) => p.clips.reduce((s, c) => s + clipLen(c), 0)

export function clipStarts(p: Project): number[] {
  const out: number[] = []
  let t = 0
  for (const c of p.clips) {
    out.push(t)
    t += clipLen(c)
  }
  return out
}

/** Which clip plays at timeline time t, and the source time inside it. */
export function locate(p: Project, t: number) {
  let s = 0
  for (let i = 0; i < p.clips.length; i++) {
    const c = p.clips[i]
    const len = clipLen(c)
    if (t < s + len || i === p.clips.length - 1) {
      const local = Math.min(Math.max(t - s, 0), len)
      return { index: i, clip: c, start: s, source: c.in + local * c.speed }
    }
    s += len
  }
  return null
}

const EPS = 0.02

/** Split every clip that crosses time t. */
export function splitAt(p: Project, t: number): Project {
  let s = 0
  const clips: Clip[] = []
  for (const c of p.clips) {
    const len = clipLen(c)
    if (t > s + EPS && t < s + len - EPS) {
      const cut = c.in + (t - s) * c.speed
      clips.push({ ...c, out: cut }, { ...c, id: uid('clip'), in: cut, transition: undefined })
    } else clips.push(c)
    s += len
  }
  return { ...p, clips }
}

/** Remove timeline range [a, b]. Later text moves left to stay in sync. */
export function deleteRange(p: Project, a: number, b: number): Project {
  if (b - a < EPS) return p
  let s = 0
  const clips: Clip[] = []
  for (const c of p.clips) {
    const len = clipLen(c)
    const e = s + len
    if (e <= a + EPS || s >= b - EPS) clips.push(c)
    else {
      if (s < a - EPS) clips.push({ ...c, out: c.in + (a - s) * c.speed })
      if (e > b + EPS) clips.push({ ...c, id: s < a - EPS ? uid('clip') : c.id, in: c.in + (b - s) * c.speed, transition: s < a - EPS ? undefined : c.transition })
    }
    s = e
  }
  const d = b - a
  const shift = <T extends { start: number; end: number }>(list: T[]) =>
    list
      .map((x) => {
        const f = (v: number) => (v <= a ? v : v >= b ? v - d : a)
        return { ...x, start: f(x.start), end: f(x.end) }
      })
      .filter((x) => x.end - x.start > 0.1)
  const f = (v: number) => (v <= a ? v : v >= b ? v - d : a)
  const graphics = shift(p.graphics).map((g) => {
    const keys = 'keys' in g && g.keys ? g.keys.filter((k) => k.t <= a || k.t >= b).map((k) => ({ ...k, t: f(k.t) })) : undefined
    if (g.kind === 'counter') return { ...g, events: g.events.filter((e) => e <= a || e >= b).map(f) }
    return keys ? { ...g, keys } : g
  }) as Graphic[]
  const sounds = p.sounds.filter((x) => x.time < a || x.time >= b).map((x) => ({ ...x, time: f(x.time) }))
  const texts = shift(p.texts).map((x) =>
    x.behind?.keys ? { ...x, behind: { ...x.behind, keys: x.behind.keys.filter((k) => k.t <= a || k.t >= b).map((k) => ({ ...k, t: f(k.t) })) } } : x,
  )
  return { ...p, clips, texts, effects: shift(p.effects), zooms: shift(p.zooms), pips: shift(p.pips), graphics, sounds, overlays: shift(p.overlays) }
}

/** Delete several timeline ranges at once (merged, back to front so times stay valid). */
export function deleteRanges(p: Project, ranges: [number, number][]): Project {
  const merged = mergeRanges(ranges)
  let out = p
  for (let i = merged.length - 1; i >= 0; i--) out = deleteRange(out, merged[i][0], merged[i][1])
  return out
}

export function mergeRanges(ranges: [number, number][]): [number, number][] {
  const r = ranges.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])
  const out: [number, number][] = []
  for (const [a, b] of r) {
    const last = out[out.length - 1]
    if (last && a <= last[1] + 0.01) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}

export function keepRange(p: Project, a: number, b: number): Project {
  const T = totalDuration(p)
  const ranges: [number, number][] = []
  if (b < T) ranges.push([Math.max(b, 0), T])
  if (a > 0) ranges.push([0, Math.min(a, T)])
  return deleteRanges(p, ranges)
}

/** Map source ranges of one media file onto the timeline (a source range may appear in several clips). */
export function sourceToTimeline(p: Project, mediaId: string, ranges: [number, number][]): [number, number][] {
  const out: [number, number][] = []
  let s = 0
  for (const c of p.clips) {
    if (c.mediaId === mediaId) {
      for (const [a, b] of ranges) {
        const lo = Math.max(a, c.in)
        const hi = Math.min(b, c.out)
        if (hi - lo > 0.01) out.push([s + (lo - c.in) / c.speed, s + (hi - c.in) / c.speed])
      }
    }
    s += clipLen(c)
  }
  return out
}

/** Apply a change to the clips inside [a, b] (splitting at the edges first). No range = whole video. */
export function updateClipsInRange(
  p: Project,
  fn: (c: Clip) => Clip,
  a?: number,
  b?: number,
): Project {
  if (a == null || b == null) return { ...p, clips: p.clips.map(fn) }
  let q = splitAt(splitAt(p, a), b)
  let s = 0
  const clips = q.clips.map((c) => {
    const len = clipLen(c)
    const mid = s + len / 2
    s += len
    return mid > a && mid < b ? fn(c) : c
  })
  return { ...q, clips }
}

/** Speed for a span (or the whole video), clamped to 0.25x..4x. */
export function setSpeed(p: Project, speed: number, a?: number, b?: number): Project {
  speed = Math.min(Math.max(speed, 0.25), 4)
  const before = a == null || b == null ? p : splitAt(splitAt(p, a), b)
  const after = updateClipsInRange(p, (c) => ({ ...c, speed }), a, b)
  // stretch every timed thing with the clip it sits on
  return before.clips.length === after.clips.length ? mapTimes(after, timeMap(before, after)) : after
}

/** Old timeline time -> new, when the clips line up one to one and only their lengths changed. */
export function timeMap(before: Project, after: Project): (t: number) => number {
  const so = clipStarts(before)
  const sn = clipStarts(after)
  return (t: number) => {
    for (let i = 0; i < before.clips.length; i++) {
      const lo = clipLen(before.clips[i])
      if (t < so[i] + lo || i === before.clips.length - 1) return sn[i] + (Math.min(t - so[i], lo) * clipLen(after.clips[i])) / (lo || 1)
    }
    return t
  }
}

/** Move every timed item (text, zooms, effects, graphics, sounds, pictures) through a time map. */
export function mapTimes(p: Project, f: (t: number) => number): Project {
  const span = <T extends { start: number; end: number }>(x: T): T => ({ ...x, start: f(x.start), end: f(x.end) })
  const keys = <K extends { t: number }>(k?: K[]) => k?.map((x) => ({ ...x, t: f(x.t) }))
  return {
    ...p,
    texts: p.texts.map((x) => (x.behind?.keys ? { ...span(x), behind: { ...x.behind, keys: keys(x.behind.keys) } } : span(x))),
    effects: p.effects.map(span),
    zooms: p.zooms.map(span),
    pips: p.pips.map(span),
    overlays: p.overlays.map(span),
    sounds: p.sounds.map((x) => ({ ...x, time: f(x.time) })),
    graphics: p.graphics.map((g) => (g.kind === 'counter' ? { ...span(g), events: g.events.map(f) } : { ...span(g), keys: keys(g.keys) })) as Graphic[],
  }
}

export type TimelineWord = Word & { i: number; t0: number; t1: number; clipId: string }

/** Words that are still in the edit, with their timeline times, in play order. */
export function timelineWords(p: Project): TimelineWord[] {
  if (!p.words.length) return []
  const byMedia = new Map<string, Word[]>()
  for (const w of p.words) {
    const arr = byMedia.get(w.mediaId) ?? []
    arr.push(w)
    byMedia.set(w.mediaId, arr)
  }
  const out: TimelineWord[] = []
  let s = 0
  for (const c of p.clips) {
    const ws = byMedia.get(c.mediaId) ?? []
    for (const w of ws) {
      const mid = (w.start + w.end) / 2
      if (mid >= c.in && mid < c.out) {
        const t0 = s + (Math.max(w.start, c.in) - c.in) / c.speed
        const t1 = s + (Math.min(w.end, c.out) - c.in) / c.speed
        out.push({ ...w, i: out.length, t0, t1, clipId: c.id })
      }
    }
    s += clipLen(c)
  }
  return out
}

/** Group words into caption lines: N words, broken early at pauses and sentence ends. */
export function captionLines(words: TimelineWord[], perLine: number) {
  const lines: { t0: number; t1: number; words: TimelineWord[] }[] = []
  let cur: TimelineWord[] = []
  const flush = () => {
    if (cur.length) lines.push({ t0: cur[0].t0, t1: cur[cur.length - 1].t1, words: cur })
    cur = []
  }
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    const prev = cur[cur.length - 1]
    if (prev && (w.t0 - prev.t1 > 0.6 || /[.!?]$/.test(prev.text.trim()))) flush()
    cur.push(w)
    if (cur.length >= perLine) flush()
  }
  flush()
  // hold each line until the next starts (short gaps only) so captions don't flicker
  for (let i = 0; i < lines.length - 1; i++) {
    const gap = lines[i + 1].t0 - lines[i].t1
    if (gap > 0 && gap < 0.4) lines[i].t1 = lines[i + 1].t0
  }
  return lines
}

export const FILLERS = new Set(['um', 'umm', 'uh', 'uhh', 'uhm', 'erm', 'er', 'ah', 'ahh', 'hmm', 'hm', 'mm', 'mhm', 'eh', 'ehm', 'ehh', 'øh', 'øhm', 'æh', 'äh', 'öh'])
export const cleanWord = (s: string) => s.toLowerCase().replace(/[^a-zæøåäöü']/g, '')

export function fmt(t: number, withMs = false) {
  if (!isFinite(t)) t = 0
  const m = Math.floor(t / 60)
  const s = Math.floor(t % 60)
  const base = `${m}:${s.toString().padStart(2, '0')}`
  return withMs ? `${base}.${Math.floor((t % 1) * 10)}` : base
}

export const aspectSize = (a: Aspect, long = 1920): [number, number] => {
  switch (a) {
    case '9:16':
      return [Math.round((long * 9) / 16), long]
    case '1:1':
      return [Math.round(long * 0.5625), Math.round(long * 0.5625)]
    case '4:5':
      return [Math.round(long * 0.5625 * 0.8), Math.round(long * 0.5625)]
    default:
      return [long, Math.round((long * 9) / 16)]
  }
}

export const LANGUAGES: [string, string][] = [
  ['en', 'English'], ['no', 'Norwegian'], ['sv', 'Swedish'], ['da', 'Danish'], ['de', 'German'], ['nl', 'Dutch'],
  ['fr', 'French'], ['es', 'Spanish'], ['pt', 'Portuguese'], ['it', 'Italian'], ['pl', 'Polish'], ['fi', 'Finnish'],
  ['tr', 'Turkish'], ['ru', 'Russian'], ['uk', 'Ukrainian'], ['ar', 'Arabic'], ['hi', 'Hindi'], ['ja', 'Japanese'],
  ['ko', 'Korean'], ['zh', 'Chinese'], ['id', 'Indonesian'], ['vi', 'Vietnamese'],
]
export const languageName = (code?: string | null) => LANGUAGES.find(([c]) => c === code)?.[1] ?? (code ? code.toUpperCase() : 'Unknown')
