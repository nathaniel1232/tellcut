// Edit operations shared by the assistant, the offline command parser and the UI.
import { findSilences, type SilenceLevel } from './media'
import {
  FILLERS,
  LOOKS,
  cleanWord,
  deleteRanges,
  keepRange,
  mergeRanges,
  setSpeed,
  timeMap,
  sourceToTimeline,
  splitAt,
  timelineWords,
  totalDuration,
  uid,
  updateClipsInRange,
  type Aspect,
  type CaptionStyle,
  type Project,
  TEXT_POSITIONS,
  TEXT_STYLES,
  type Accent,
  type EffectKind,
  type Pip,
  type TextPos,
  type TextStyle,
} from './project'
import { detectBars } from './frames'

const STYLE_SIZE: Record<string, number> = { sticker: 0.1, pill: 0.05, card: 0.055, stamp: 0.07, badge: 0.032, fullcard: 0.07 }
const ACCENTS: Accent[] = ['white', 'yellow', 'green', 'red', 'dark']
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
import { ed } from './store'
import { transcribe } from './transcribe'
import { trackBox } from './tracker'
import { SOUND_KINDS, type Box, type Graphic, type SoundKind, type TextAnim, type TextItem } from './project'
import { buildMasks } from './cutout'
import { findFont } from './fonts'
import { TEXT_ANIMS, TRANSITIONS, clipLen, clipStarts as starts0, locate, type Clip, type TransitionKind } from './project'

const COLORS: Record<string, string> = { green: '#39ff6a', red: '#ff3040', yellow: '#FFD233', blue: '#3b9bff', white: '#ffffff', orange: '#ff8a1f', purple: '#b56bff', pink: '#ff4fa8', cyan: '#22e5ff' }
const color = (v: any, d: string) => (typeof v === 'string' && (COLORS[v.toLowerCase()] ?? (/^#[0-9a-f]{6}$/i.test(v) ? v : null))) || d
const boxOf = (op: Op): Box => {
  const w = Math.max(0.01, clamp01(num(op.w, 0.2)!))
  const h = Math.max(0.01, clamp01(num(op.h, 0.2)!))
  return { x: Math.min(1 - w, clamp01(num(op.x, 0.4)!)), y: Math.min(1 - h, clamp01(num(op.y, 0.4)!)), w, h }
}

/** Follow the thing in the box if asked (tracking costs a few seconds). */
async function maybeTrack(op: Op, a: number, b: number, box: Box) {
  if (op.track === false || op.follow === false) return undefined
  if (Array.isArray(op.keys) && op.keys.length > 1)
    return op.keys
      .map((k: any) => ({ t: num(k.t, a)!, x: clamp01(num(k.x, box.x)!), y: clamp01(num(k.y, box.y)!), w: clamp01(num(k.w, box.w)!), h: clamp01(num(k.h, box.h)!) }))
      .sort((m: any, n: any) => m.t - n.t)
  if (!op.track && !op.follow) return undefined
  ed().set({ busy: { text: 'Tracking' } })
  try {
    return await trackBox(ed().project, a, b, box, (v) => ed().set({ busy: { text: 'Tracking', progress: v } }))
  } finally {
    ed().set({ busy: null })
  }
}

export type Op = { type: string; [k: string]: any }

/** Text styling fields the assistant (or a person) can set: font, colours, outline, shadow, place, animations. */
function textStyling(op: Op, x?: TextItem): Partial<TextItem> {
  const out: Partial<TextItem> = {}
  const f = findFont(op.font)
  if (f) out.font = f
  if (op.color != null) out.color = color(op.color, x?.color ?? '#ffffff')
  if (op.outline != null) out.outline = op.outline === false || op.outline === 'none' ? 'none' : color(op.outline, '#000000')
  if (op.shadow != null) out.shadow = !!op.shadow
  if (op.background != null) out.bg = color(op.background, x?.bg ?? '#ffffff')
  if (op.x != null && op.y != null) out.at = { x: clamp01(num(op.x, 0.5)!), y: clamp01(num(op.y, 0.5)!) }
  if (TEXT_ANIMS.includes(op.animation)) out.anim = op.animation
  if (TEXT_ANIMS.includes(op.out_animation)) out.out = op.out_animation
  return out
}

const num = (v: any, d?: number) => (typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && isFinite(+v) ? +v : d)
const one = <T extends string>(v: any, allowed: readonly T[], d: T): T => (allowed.includes(v) ? v : d)

export async function ensureTranscript(): Promise<boolean> {
  const s = ed()
  const ids = [...new Set(s.project.clips.map((c) => c.mediaId))].filter((id) => !s.project.transcribed[id])
  for (const id of ids) {
    s.set({ busy: { text: 'Transcribing' } })
    try {
      const { words, language } = await transcribe(id, (text, progress) => ed().set({ busy: { text, progress } }), ed().project.language)
      // transcripts are not an edit: write them into every history entry so undo never loses them
      const add = (p: Project): Project => ({
        ...p,
        words: [...p.words.filter((w) => w.mediaId !== id), ...words],
        transcribed: { ...p.transcribed, [id]: true },
        languages: { ...p.languages, [id]: language },
      })
      const st = ed()
      st.set({ project: add(st.project), past: st.past.map(add), future: st.future.map(add) })
    } finally {
      ed().set({ busy: null })
    }
  }
  return true
}

/** Run one op. Returns a short line describing what changed (shown under the chat reply). */
export async function runOp(op: Op): Promise<string> {
  const s = ed()
  const p = s.project
  const T = totalDuration(p)
  const commit = s.commit
  const range = (): [number, number] | [undefined, undefined] => {
    const a = num(op.start)
    const b = num(op.end)
    if (a == null && b == null) return [undefined, undefined]
    return [Math.max(0, a ?? 0), Math.min(T, b ?? T)]
  }

  switch (op.type) {
    case 'split': {
      const t = num(op.time, s.time)!
      commit((q) => splitAt(q, t))
      return `Split at ${t.toFixed(1)}s`
    }
    case 'delete_range': {
      const [a, b] = range()
      if (a == null || b == null || b <= a) return 'Skipped a cut with no valid range'
      commit((q) => deleteRanges(q, [[a, b]]))
      return `Cut ${a.toFixed(1)}s to ${b.toFixed(1)}s`
    }
    case 'keep_range': {
      const [a, b] = range()
      if (a == null || b == null || b <= a) return 'Skipped a trim with no valid range'
      commit((q) => keepRange(q, a, b))
      return `Kept ${a.toFixed(1)}s to ${b.toFixed(1)}s`
    }
    case 'set_speed': {
      const speed = num(op.speed, 1)!
      const [a, b] = range()
      commit((q) => setSpeed(q, speed, a, b))
      return `Speed ${speed}x${a != null ? ` from ${a.toFixed(1)}s to ${b!.toFixed(1)}s` : ''}`
    }
    case 'set_volume': {
      const volume = Math.min(Math.max(num(op.volume, 1)!, 0), 2)
      const [a, b] = range()
      commit((q) => updateClipsInRange(q, (c) => ({ ...c, volume }), a, b))
      return volume === 0 ? 'Muted' : `Volume ${Math.round(volume * 100)}%`
    }
    case 'zoom': {
      const scale = Math.min(Math.max(num(op.scale, 1.2)!, 1), 2)
      const [a, b] = range()
      commit((q) => updateClipsInRange(q, (c) => ({ ...c, zoom: scale }), a, b))
      return scale === 1 ? 'Zoom reset' : `Zoomed in ${Math.round((scale - 1) * 100)}%`
    }
    case 'remove_silences': {
      const level = one<SilenceLevel>(op.level, ['gentle', 'normal', 'tight'], 'normal')
      s.set({ busy: { text: 'Finding pauses' } })
      try {
        const ids = [...new Set(p.clips.map((c) => c.mediaId))]
        let ranges: [number, number][] = []
        for (const id of ids) ranges.push(...sourceToTimeline(ed().project, id, await findSilences(id, level)))
        ranges = mergeRanges(ranges)
        if (!ranges.length) return 'No pauses long enough to cut'
        const saved = ranges.reduce((t, [a, b]) => t + b - a, 0)
        if (saved > 0.85 * totalDuration(ed().project)) return 'No pauses cut: the video is almost all quiet'
        commit((q) => deleteRanges(q, ranges))
        return `Removed ${ranges.length} pause${ranges.length > 1 ? 's' : ''} (${saved.toFixed(1)}s)`
      } finally {
        ed().set({ busy: null })
      }
    }
    case 'transcribe': {
      const lang = typeof op.language === 'string' && op.language ? op.language.toLowerCase().slice(0, 12) : undefined
      if (lang && lang !== p.language) {
        // new language: transcribe again (not an edit, so every history entry gets it)
        const reset = (q: Project): Project => ({ ...q, language: lang === 'auto' ? null : lang, transcribed: {}, words: [] })
        s.set({ project: reset(s.project), past: s.past.map(reset), future: s.future.map(reset) })
      }
      await ensureTranscript()
      return `Transcribed ${timelineWords(ed().project).length} words`
    }
    case 'remove_filler_words': {
      await ensureTranscript()
      const words = timelineWords(ed().project)
      const extra = new Set<string>((op.words ?? []).map((w: string) => cleanWord(w)))
      const hits = words.filter((w) => FILLERS.has(cleanWord(w.text)) || extra.has(cleanWord(w.text)))
      if (!hits.length) return 'No filler words found'
      commit((q) => deleteRanges(q, hits.map((w) => [w.t0, w.t1] as [number, number])))
      return `Removed ${hits.length} filler word${hits.length > 1 ? 's' : ''}`
    }
    case 'delete_words': {
      const words = timelineWords(p)
      const a = num(op.from_word)
      const b = num(op.to_word, a)
      if (a == null || !words[a]) return 'Could not find those words'
      const span = words.slice(a, (b ?? a) + 1)
      commit((q) => deleteRanges(q, [[span[0].t0, span[span.length - 1].t1]]))
      return `Cut "${span.map((w) => w.text).join(' ').slice(0, 60)}"`
    }
    case 'add_text': {
      const text = String(op.text ?? '').slice(0, 300)
      if (!text) return 'Skipped empty text'
      const style = one<TextStyle>(op.style, TEXT_STYLES, 'bold')
      const start = Math.max(0, num(op.start, 0)!)
      const end = Math.min(T, num(op.end, style === 'badge' ? T : Math.min(T, start + 3))!)
      const item = {
        id: uid('text'),
        text,
        start,
        end: Math.max(end, start + 0.5),
        position: one<TextPos>(op.position, TEXT_POSITIONS, style === 'badge' ? 'top-right' : style === 'pill' || style === 'card' ? 'top-left' : 'center'),
        style,
        size: Math.min(Math.max(num(op.size, STYLE_SIZE[style] ?? 0.075)!, 0.02), 0.2),
        label: op.label ? String(op.label).slice(0, 80) : undefined,
        accent: ACCENTS.includes(op.accent) ? op.accent : undefined,
        anim: (['pop', 'slide-up', 'typewriter', 'fade'] as TextAnim[]).includes(op.animation) ? (op.animation as TextAnim) : undefined,
        behind: undefined as TextItem['behind'],
      } as TextItem
      Object.assign(item, textStyling(op))
      if (op.behind_x != null && op.behind_w != null) {
        // text that sits behind a thing in the frame: follow it, then cut it out
        const box = boxOf({ type: 'box', x: op.behind_x, y: op.behind_y, w: op.behind_w, h: op.behind_h })
        const keys = await maybeTrack({ type: 'track', track: op.behind_track !== false, keys: op.behind_keys }, item.start, item.end, box)
        item.behind = { box, keys }
        if (!op.animation) item.anim = 'slide-up'
        // text behind things reads best big, heavy and solid (no sticker outline)
        if (!op.font) item.font = 'anton'
        if (op.outline == null) item.outline = 'none'
        if (op.shadow == null) item.shadow = true
        if (op.size == null) item.size = 0.13
      }
      commit((q) => ({ ...q, texts: [...q.texts, item] }))
      if (item.behind) {
        ed().set({ busy: { text: 'Cutting out the object' } })
        try {
          await buildMasks(ed().project, item, (v) => ed().set({ busy: { text: 'Cutting out the object', progress: v } }))
        } catch (e) {
          console.warn('[cutout]', e)
        } finally {
          ed().set({ busy: null })
        }
      }
      s.set({ selectedText: item.id })
      return `Added ${style === 'bold' ? 'text' : style} "${text.replace(/\n/g, ' ').slice(0, 40)}"`
    }
    case 'edit_text': {
      const t = p.texts.find((x) => x.id === op.id)
      if (!t) return 'Could not find that text'
      commit((q) => ({
        ...q,
        texts: q.texts.map((x) =>
          x.id !== op.id
            ? x
            : {
                ...x,
                text: op.text != null ? String(op.text) : x.text,
                start: num(op.start, x.start)!,
                end: num(op.end, x.end)!,
                position: one<TextPos>(op.position, TEXT_POSITIONS, x.position),
                style: one<TextStyle>(op.style, TEXT_STYLES, x.style),
                size: num(op.size, x.size)!,
                label: op.label != null ? String(op.label) : x.label,
                accent: ACCENTS.includes(op.accent) ? op.accent : x.accent,
                ...textStyling(op, x),
              },
        ),
      }))
      return 'Updated text'
    }
    case 'add_zoom': {
      const [a, b] = range()
      if (a == null || b == null || b - a < 0.3) return 'Skipped a zoom with no valid range'
      const z = { id: uid('zoom'), start: a, end: b, scale: Math.min(Math.max(num(op.scale, 1.3)!, 1.05), 4), x: clamp01(num(op.x, 0.5)!), y: clamp01(num(op.y, 0.45)!) }
      commit((q) => ({ ...q, zooms: [...q.zooms.filter((o) => o.end <= a || o.start >= b), z].sort((m, n) => m.start - n.start) }))
      return `Zoom ${z.scale.toFixed(1)}x at ${a.toFixed(1)}s`
    }
    case 'add_pip': {
      const [a, b] = range()
      if (a == null || b == null) return 'Skipped a picture-in-picture with no range'
      const pip: Pip = {
        id: uid('pip'),
        start: a,
        end: b,
        x: clamp01(num(op.x, 0)!),
        y: clamp01(num(op.y, 0)!),
        w: Math.max(0.05, clamp01(num(op.w, 0.25)!)),
        h: Math.max(0.05, clamp01(num(op.h, 0.3)!)),
        corner: one(op.corner, ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const, 'top-left'),
      }
      commit((q) => ({ ...q, pips: [...q.pips, pip] }))
      return `Face cam corner at ${a.toFixed(1)}s`
    }
    case 'add_effect': {
      const [a, b] = range()
      if (a == null || b == null) return 'Skipped an effect with no range'
      const kind = one<EffectKind>(op.kind, ['mono', 'snow', 'shake', 'flash', 'blur', 'glitch'], 'flash')
      commit((q) => ({ ...q, effects: [...q.effects, { id: uid('fx'), kind, start: a, end: Math.max(b, a + 0.3) }] }))
      return `Effect: ${kind === 'mono' ? 'black and white' : kind} at ${a.toFixed(1)}s`
    }
    case 'add_scanner':
    case 'add_highlight': {
      const [a, b] = range()
      if (a == null || b == null || b - a < 0.2) return 'Skipped a graphic with no valid range'
      const box = boxOf(op)
      const keys = await maybeTrack(op, a, b, box)
      const g: Graphic =
        op.type === 'add_scanner'
          ? { id: uid('gfx'), kind: 'scanner', start: a, end: b, box, keys, label: String(op.label ?? '').slice(0, 40) || 'TARGET', color: color(op.color, COLORS.green), glitchOut: !!op.glitch_out }
          : {
              id: uid('gfx'),
              kind: 'highlight',
              start: a,
              end: b,
              box,
              keys,
              color: color(op.color, COLORS.red),
              shape: op.shape === 'ellipse' ? 'ellipse' : 'rect',
              mode: one(op.mode, ['pulse', 'flash', 'glow'] as const, 'flash'),
            }
      commit((q) => ({ ...q, graphics: [...q.graphics, g] }))
      return `${op.type === 'add_scanner' ? `Scanner "${(g as any).label}"` : 'Highlight'} at ${a.toFixed(1)}s${keys && keys.length > 2 ? ', following it' : ''}`
    }
    case 'add_counter': {
      const events = (Array.isArray(op.times) ? op.times : []).map((v: any) => num(v)).filter((v: any): v is number => v != null && v >= 0 && v < T).sort((m: number, n: number) => m - n)
      if (!events.length) return 'Skipped a counter with no moments'
      const start = Math.max(0, num(op.start, events[0] - 0.3)!)
      const end = Math.min(T, num(op.end, events[events.length - 1] + 2)!)
      const g: Graphic = {
        id: uid('gfx'),
        kind: 'counter',
        start,
        end: Math.max(end, events[events.length - 1] + 1),
        events,
        text: String(op.text ?? '+1').slice(0, 12),
        icon: String(op.icon ?? '').slice(0, 8),
        corner: one(op.corner, ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const, 'top-right'),
        from: { x: clamp01(num(op.from_x, 0.5)!), y: clamp01(num(op.from_y, 0.5)!) },
        startAt: Math.max(0, Math.round(num(op.start_count, 0)!)),
      }
      commit((q) => ({ ...q, graphics: [...q.graphics, g] }))
      return `Counter "${g.kind === 'counter' ? g.text + ' ' + g.icon : ''}" x${events.length}`
    }
    case 'add_sound': {
      const time = num(op.time, num(op.start))
      if (time == null || time < 0 || time >= T) return 'Skipped a sound with no time'
      const kind = one<SoundKind>(op.kind, SOUND_KINDS, 'pop')
      const pitch = Math.max(-24, Math.min(24, Math.round(num(op.pitch, 0)!)))
      const volume = Math.max(0, Math.min(2, num(op.volume, 1)!))
      commit((q) => ({ ...q, sounds: [...q.sounds, { id: uid('snd'), time, kind, pitch, volume }].sort((m, n) => m.time - n.time) }))
      return `Sound: ${kind}${pitch ? ` ${pitch > 0 ? '+' : ''}${pitch}` : ''} at ${time.toFixed(1)}s`
    }
    case 'view_frames':
      return 'Looked closer'
    case 'remove_item': {
      const id = String(op.id ?? '')
      if (id === 'all_graphics') commit((q) => ({ ...q, graphics: [] }))
      else if (id === 'all_sounds') commit((q) => ({ ...q, sounds: [] }))
      else if (id === 'all_zooms') commit((q) => ({ ...q, zooms: [] }))
      else if (id === 'all_effects') commit((q) => ({ ...q, effects: [] }))
      else if (id === 'all_pips') commit((q) => ({ ...q, pips: [] }))
      else if (id === 'all_pictures') commit((q) => ({ ...q, overlays: [] }))
      else if (id === 'all_transitions') commit((q) => ({ ...q, clips: q.clips.map((c) => ({ ...c, transition: undefined })) }))
      else
        commit((q) => ({
          ...q,
          texts: q.texts.filter((x) => x.id !== id),
          zooms: q.zooms.filter((x) => x.id !== id),
          effects: q.effects.filter((x) => x.id !== id),
          pips: q.pips.filter((x) => x.id !== id),
          graphics: q.graphics.filter((x) => x.id !== id),
          sounds: q.sounds.filter((x) => x.id !== id),
          overlays: q.overlays.filter((x) => x.id !== id),
        }))
      return 'Removed'
    }
    case 'crop': {
      if (op.auto) {
        const id = p.clips[0]?.mediaId
        const box = id ? await detectBars(p.media[id]) : null
        if (!box) return 'No black bars to crop'
        commit((q) => ({ ...q, crop: box }))
        return 'Cropped the black bars'
      }
      if (op.reset) {
        commit((q) => ({ ...q, crop: null }))
        return 'Crop reset'
      }
      const box = { x: clamp01(num(op.x, 0)!), y: clamp01(num(op.y, 0)!), w: clamp01(num(op.w, 1)!), h: clamp01(num(op.h, 1)!) }
      commit((q) => ({ ...q, crop: box }))
      return 'Cropped'
    }
    case 'sound_effects': {
      commit((q) => ({ ...q, sfx: op.on !== false }))
      return op.on !== false ? 'Sound effects on' : 'Sound effects off'
    }
    case 'remove_text': {
      if (op.id === 'all' || !op.id) {
        commit((q) => ({ ...q, texts: [] }))
        return 'Removed all text'
      }
      commit((q) => ({ ...q, texts: q.texts.filter((x) => x.id !== op.id) }))
      return 'Removed text'
    }
    case 'captions': {
      const on = op.on !== false
      if (on) await ensureTranscript()
      commit((q) => ({
        ...q,
        captions: {
          on,
          style: one<CaptionStyle>(op.style, ['pop', 'clean', 'box'], q.captions.style),
          position: one<TextPos>(op.position, ['top', 'center', 'bottom'], q.captions.position),
          perLine: Math.round(Math.min(Math.max(num(op.words_per_line, q.captions.perLine)!, 1), 8)),
          font: findFont(op.font) ?? q.captions.font,
          color: op.color != null ? color(op.color, '#FFD233') : q.captions.color,
          size: op.size != null ? Math.min(1.6, Math.max(0.6, num(op.size, 1)!)) : q.captions.size,
        },
      }))
      return on ? 'Captions on' : 'Captions off'
    }
    case 'set_format': {
      const aspect = one<Aspect>(op.aspect, ['16:9', '9:16', '1:1', '4:5'], p.aspect)
      const fit = one(op.fit, ['fill', 'fit'] as const, p.fit)
      const background = op.background === 'blur' ? 'blur' : op.background != null ? color(op.background, '#000000') : p.background
      commit((q) => ({ ...q, aspect, fit, background }))
      return `Format ${aspect}${fit === 'fit' ? ', fit' : ''}`
    }
    case 'set_look': {
      const preset = typeof op.preset === 'string' && LOOKS[op.preset] ? op.preset : null
      commit((q) => {
        const base = preset ? { preset, vignette: 0, grain: 0, tint: 0, ...LOOKS[preset] } : { ...q.look, preset: 'custom' }
        return {
          ...q,
          look: {
            ...base,
            brightness: num(op.brightness, base.brightness)!,
            contrast: num(op.contrast, base.contrast)!,
            saturation: num(op.saturation, base.saturation)!,
            warmth: num(op.warmth, base.warmth)!,
            vignette: Math.min(1, Math.max(0, num(op.vignette, base.vignette ?? 0)!)),
            grain: Math.min(1, Math.max(0, num(op.grain, base.grain ?? 0)!)),
            tint: Math.min(1, Math.max(-1, num(op.tint, base.tint ?? 0)!)),
          },
        }
      })
      return preset ? `Look: ${preset}` : 'Adjusted color'
    }
    case 'fade': {
      commit((q) => ({
        ...q,
        fadeIn: Math.min(Math.max(num(op.fade_in, q.fadeIn)!, 0), 5),
        fadeOut: Math.min(Math.max(num(op.fade_out, q.fadeOut)!, 0), 5),
      }))
      return 'Set fades'
    }
    case 'music_volume': {
      if (!p.music) return 'There is no music track yet'
      const volume = Math.min(Math.max(num(op.volume, 0.3)!, 0), 1)
      commit((q) => ({ ...q, music: q.music && { ...q.music, volume } }))
      return `Music at ${Math.round(volume * 100)}%`
    }
    case 'remove_music': {
      commit((q) => ({ ...q, music: null }))
      return 'Removed music'
    }
    case 'set_transition': {
      if (p.clips.length < 2) return 'Transitions go between clips; this edit has one clip (split it first)'
      const none = op.kind === 'none' || op.kind === 'cut'
      const kind = one<TransitionKind>(op.kind, TRANSITIONS.map((x) => x.v), 'fade')
      const dur = Math.min(1.5, Math.max(0.15, num(op.duration, kind === 'whip' || kind === 'flash' || kind === 'glitch' ? 0.35 : 0.5)!))
      const st = starts0(p)
      // which cuts: all, or the one nearest each given time
      let idx: number[]
      if (op.all || op.at == null) idx = p.clips.map((_, i) => i).slice(1)
      else {
        const ats = (Array.isArray(op.at) ? op.at : [op.at]).map((v: any) => num(v)).filter((v: any) => v != null) as number[]
        idx = ats.map((a) => st.reduce((best, v, i) => (i > 0 && Math.abs(v - a) < Math.abs(st[best] - a) ? i : best), 1))
      }
      commit((q) => ({
        ...q,
        clips: q.clips.map((c, i) => (idx.includes(i) ? { ...c, transition: none ? undefined : { kind, dur: Math.min(dur, clipLen(c) / 2) } } : c)),
      }))
      return none ? `Removed ${idx.length} transition${idx.length > 1 ? 's' : ''}` : `${TRANSITIONS.find((x) => x.v === kind)!.label} on ${idx.length} cut${idx.length > 1 ? 's' : ''}`
    }
    case 'set_clip': {
      const at = num(op.at, s.time)!
      const loc = locate(p, at)
      if (!loc) return 'No clip there'
      const all = !!op.all
      commit((q) => ({
        ...q,
        clips: q.clips.map((c, i) =>
          all || i === loc.index
            ? {
                ...c,
                rotate: op.rotate != null ? ((((Math.round(num(op.rotate, 0)! / 90) * 90) % 360) + 360) % 360) as Clip['rotate'] : c.rotate,
                flipH: op.mirror != null ? !!op.mirror : c.flipH,
                flipV: op.flip_vertical != null ? !!op.flip_vertical : c.flipV,
              }
            : c,
        ),
      }))
      return all ? 'Changed every clip' : 'Changed the clip'
    }
    case 'add_censor': {
      const [a, b] = range()
      if (a == null || b == null || b - a < 0.2) return 'Skipped a blur box with no time range'
      const box = boxOf(op)
      const keys = await maybeTrack(op, a, b, box)
      const g: Graphic = { id: uid('censor'), kind: 'censor', start: a, end: b, box, keys, mode: one(op.mode, ['blur', 'pixelate', 'black'] as const, 'blur') }
      commit((q) => ({ ...q, graphics: [...q.graphics, g] }))
      s.set({ selectedText: g.id })
      return `${g.mode === 'pixelate' ? 'Pixelated' : g.mode === 'black' ? 'Blacked out' : 'Blurred'} a box${keys ? ' (follows it)' : ''}`
    }
    case 'add_image': {
      const m = p.media[op.media_id]
      if (!m || m.kind !== 'image') return 'Skipped a picture: no such uploaded image'
      const [a0, b0] = range()
      const a = a0 ?? 0
      const b = b0 ?? T
      const o = {
        id: uid('img'),
        mediaId: m.id,
        start: a,
        end: Math.max(a + 0.3, b),
        x: clamp01(num(op.x, 0.82)!),
        y: clamp01(num(op.y, 0.18)!),
        w: Math.min(1, Math.max(0.03, num(op.w, 0.2)!)),
        opacity: Math.min(1, Math.max(0.05, num(op.opacity, 1)!)),
        anim: TEXT_ANIMS.includes(op.animation) ? op.animation : undefined,
        round: !!op.rounded,
      }
      commit((q) => ({ ...q, overlays: [...q.overlays, o] }))
      return `Placed ${m.name}`
    }
    case 'progress_bar': {
      const on = op.on !== false
      commit((q) => ({ ...q, progress: on ? { color: color(op.color, q.progress?.color ?? '#ff5a1f'), position: one(op.position, ['top', 'bottom'] as const, q.progress?.position ?? 'bottom') } : null }))
      return on ? 'Progress bar on' : 'Progress bar off'
    }
    case 'audio': {
      commit((q) => ({ ...q, audio: { enhance: op.enhance_voice != null ? !!op.enhance_voice : q.audio.enhance, duck: op.duck_music != null ? !!op.duck_music : q.audio.duck } }))
      return [op.enhance_voice != null ? (op.enhance_voice ? 'Voice enhanced' : 'Voice enhance off') : '', op.duck_music != null ? (op.duck_music ? 'Music dips under speech' : 'Music ducking off') : ''].filter(Boolean).join(', ') || 'Audio unchanged'
    }
    case 'seek': {
      s.set({ time: Math.min(Math.max(num(op.time, 0)!, 0), T) })
      return `Moved to ${num(op.time, 0)!.toFixed(1)}s`
    }
    case 'undo': {
      s.undo()
      return 'Undid the last change'
    }
    default:
      return `Skipped unknown step "${op.type}"`
  }
}

export async function runOps(ops: Op[]): Promise<string[]> {
  const out: string[] = []
  for (const op of ops) {
    try {
      out.push(await runOp(op))
    } catch (e: any) {
      out.push(`Failed: ${e?.message ?? e}`)
    }
  }
  return out
}

/* ---------- whole plans from the assistant ---------- */

export type StepResult = { text: string; ok: boolean; why?: string }
const FAILED = /^(Skipped|Could not|Failed|No clip|There is no|Transitions go|No pauses cut)/

/**
 * Run a checked plan as ONE change (one undo step). Every time in the plan refers to the edit as it
 * was before the plan, so: things placed in time run first, then cuts and ranged speed changes from
 * the end of the video backwards (each one leaves earlier times untouched), then whole-video passes.
 */
export async function runPlan(steps: Op[]): Promise<StepResult[]> {
  const s0 = ed()
  const pastLen = s0.past.length
  const p0 = s0.project
  const T = totalDuration(p0)
  const words = timelineWords(p0)
  const results: StepResult[] = []
  const placed: Op[] = []
  const passes: Op[] = []
  // a whole-video speed change runs before the timed steps; their times are moved through it
  let f = (t: number) => t
  type Timed = { at: number; run: () => Promise<StepResult> }
  const timed: Timed[] = []
  const cut = (a: number, b: number, text: string, why?: string): Timed => ({
    at: a,
    run: async () => {
      ed().commit((q) => deleteRanges(q, [[f(a), f(b)]]))
      return { text, ok: true, why }
    },
  })
  const wholeSpeed: Op[] = []

  for (const op of steps) {
    const why = typeof op.why === 'string' ? op.why : undefined
    if (op.type === 'delete_range') {
      const a = Math.max(0, num(op.start, 0)!)
      const b = Math.min(T, num(op.end, 0)!)
      if (b > a) timed.push(cut(a, b, `Cut ${a.toFixed(1)}s to ${b.toFixed(1)}s`, why))
      else results.push({ text: 'Skipped a cut with no valid range', ok: false, why })
    } else if (op.type === 'keep_range') {
      const a = Math.max(0, num(op.start, 0)!)
      const b = Math.min(T, num(op.end, T)!)
      if (b <= a) results.push({ text: 'Skipped a trim with no valid range', ok: false, why })
      else {
        if (b < T) timed.push(cut(b, T, `Kept ${a.toFixed(1)}s to ${b.toFixed(1)}s`, why))
        if (a > 0) timed.push(cut(0, a, b < T ? 'Trimmed the start' : `Kept ${a.toFixed(1)}s to ${b.toFixed(1)}s`, why))
      }
    } else if (op.type === 'delete_words') {
      const a = num(op.from_word)
      const b = num(op.to_word, a)
      const span = a != null && b != null ? words.slice(a, b + 1) : []
      if (!span.length) results.push({ text: 'Could not find those words', ok: false, why })
      else timed.push(cut(span[0].t0, span[span.length - 1].t1, `Cut "${span.map((w) => w.text).join(' ').slice(0, 60)}"`, why))
    } else if (op.type === 'set_speed' && op.start != null && op.end != null) {
      const a = Math.max(0, num(op.start, 0)!)
      timed.push({ at: a, run: async () => ({ text: await runOp({ ...op, start: f(a), end: f(num(op.end, a)!) }), ok: true, why }) })
    } else if (op.type === 'set_speed') wholeSpeed.push(op)
    else if (op.type === 'remove_silences' || op.type === 'remove_filler_words') passes.push(op)
    else placed.push(op)
  }

  const run = async (op: Op) => {
    try {
      const text = await runOp(op)
      results.push({ text, ok: !FAILED.test(text), why: op.why })
    } catch (e: any) {
      results.push({ text: `Failed: ${e?.message ?? e}`, ok: false, why: op.why })
    }
  }
  for (const op of placed) await run(op)
  if (wholeSpeed.length) {
    const before = ed().project
    await run(wholeSpeed[wholeSpeed.length - 1]) // the last one wins; speeds are absolute
    if (ed().project.clips.length === before.clips.length) f = timeMap(before, ed().project)
  }
  // overlapping cuts: later ones first; a range already removed is simply shorter now
  for (const t of timed.sort((x, y) => y.at - x.at)) {
    try {
      results.push(await t.run())
    } catch (e: any) {
      results.push({ text: `Failed: ${e?.message ?? e}`, ok: false })
    }
  }
  for (const op of passes) await run(op)

  // one undo step for the whole request (skip if history was trimmed meanwhile)
  const st = ed()
  if (st.project !== p0 && st.past.length > pastLen && pastLen < 80) st.set({ past: st.past.slice(0, pastLen + 1) })
  return results
}
