// The edit steps the assistant may send, as Zod schemas. One source of truth for the
// server (checks every step before the browser sees it) and the browser (src/editor/ops.ts runs them).
// Plain TypeScript with explicit .ts imports so Node can load it directly (type stripping).
import { z } from 'zod'

const n = z.coerce.number()
const t = n.min(0) // timeline seconds
const frac = n.min(0).max(1) // fraction of the frame
const str = (max: number) => z.string().max(max)
const COLORS = z.string().max(24) // a named colour or #hex
const POS = z.enum(['top', 'center', 'bottom', 'top-left', 'top-right', 'bottom-left', 'bottom-right'])
const CORNER = z.enum(['top-left', 'top-right', 'bottom-left', 'bottom-right'])
const ANIM = z.enum(['pop', 'fade', 'slide-up', 'slide-down', 'slide-left', 'slide-right', 'zoom', 'blur', 'bounce', 'typewriter', 'none'])
const SOUND = z.enum(['ding', 'pop', 'whoosh', 'swoosh-up', 'thump', 'coin', 'glitch', 'riser', 'boom', 'click'])
const TRANSITION = z.enum(['fade', 'black', 'white', 'flash', 'whip', 'zoom-in', 'zoom-out', 'push-left', 'push-right', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'wipe', 'circle', 'blur', 'spin', 'glitch', 'none', 'cut'])
const LOOK = z.enum(['none', 'vivid', 'warm', 'cool', 'cinematic', 'mono', 'fade', 'film', 'blockbuster', 'retro', 'noir', 'pastel', 'punchy', 'moody', 'golden'])

/** Fields every step may carry: a short reason shown to the user. */
const base = { why: str(160).optional() }
const box = { x: frac, y: frac, w: frac, h: frac }
const textFields = {
  text: str(300).optional(),
  start: t.optional(),
  end: t.optional(),
  style: z.enum(['bold', 'clean', 'box', 'outline', 'sticker', 'pill', 'card', 'stamp', 'badge', 'fullcard']).optional(),
  position: POS.optional(),
  label: str(80).optional(),
  accent: z.enum(['white', 'yellow', 'green', 'red', 'dark']).optional(),
  size: n.min(0.02).max(0.2).optional(),
  font: str(40).optional(),
  color: COLORS.optional(),
  outline: COLORS.optional(),
  shadow: z.boolean().optional(),
  background: COLORS.optional(),
  x: frac.optional(),
  y: frac.optional(),
  animation: ANIM.optional(),
  out_animation: ANIM.optional(),
}

export const STEP_SCHEMAS = {
  split: z.object({ ...base, time: t }),
  delete_range: z.object({ ...base, start: t, end: t }),
  keep_range: z.object({ ...base, start: t, end: t }),
  delete_words: z.object({ ...base, from_word: n.int().min(0), to_word: n.int().min(0).optional() }),
  set_speed: z.object({ ...base, speed: n.min(0.25).max(4), start: t.optional(), end: t.optional() }),
  set_volume: z.object({ ...base, volume: n.min(0).max(2), start: t.optional(), end: t.optional() }),
  remove_silences: z.object({ ...base, level: z.enum(['gentle', 'normal', 'tight']).optional() }),
  remove_filler_words: z.object({ ...base, words: z.array(str(30)).max(30).optional() }),
  transcribe: z.object({ ...base, language: str(12).optional() }),
  add_text: z.object({
    ...base,
    ...textFields,
    text: str(300).min(1),
    start: t,
    behind_x: frac.optional(),
    behind_y: frac.optional(),
    behind_w: frac.optional(),
    behind_h: frac.optional(),
    behind_track: z.boolean().optional(),
  }),
  edit_text: z.object({ ...base, ...textFields, id: str(64) }),
  remove_text: z.object({ ...base, id: str(64) }),
  add_zoom: z.object({ ...base, start: t, end: t, scale: n.min(1.05).max(4), x: frac.optional(), y: frac.optional() }),
  add_pip: z.object({ ...base, start: t, end: t, ...box, corner: CORNER.optional() }),
  add_effect: z.object({ ...base, kind: z.enum(['mono', 'snow', 'shake', 'flash', 'blur', 'glitch']), start: t, end: t }),
  add_scanner: z.object({ ...base, start: t, end: t, ...box, label: str(40).optional(), color: COLORS.optional(), track: z.boolean().optional(), glitch_out: z.boolean().optional() }),
  add_highlight: z.object({ ...base, start: t, end: t, ...box, color: COLORS.optional(), mode: z.enum(['flash', 'pulse', 'glow']).optional(), shape: z.enum(['rect', 'ellipse']).optional(), track: z.boolean().optional() }),
  add_counter: z.object({
    ...base,
    times: z.array(t).min(1).max(200),
    text: str(12).optional(),
    icon: str(8).optional(),
    corner: CORNER.optional(),
    from_x: frac.optional(),
    from_y: frac.optional(),
    start_count: n.int().min(0).optional(),
  }),
  add_sound: z.object({ ...base, time: t, kind: SOUND, pitch: n.min(-24).max(24).optional(), volume: n.min(0).max(2).optional() }),
  view_frames: z.object({ ...base, start: t, end: t, count: n.int().min(1).max(32).optional() }),
  remove_item: z.object({ ...base, id: str(64) }),
  crop: z.object({ ...base, auto: z.boolean().optional(), reset: z.boolean().optional(), x: frac.optional(), y: frac.optional(), w: frac.optional(), h: frac.optional() }),
  sound_effects: z.object({ ...base, on: z.boolean() }),
  captions: z.object({
    ...base,
    on: z.boolean(),
    style: z.enum(['pop', 'clean', 'box']).optional(),
    position: z.enum(['top', 'center', 'bottom']).optional(),
    words_per_line: n.int().min(1).max(8).optional(),
    font: str(40).optional(),
    color: COLORS.optional(),
    size: n.min(0.6).max(1.6).optional(),
  }),
  set_format: z.object({ ...base, aspect: z.enum(['16:9', '9:16', '1:1', '4:5']), fit: z.enum(['fill', 'fit']).optional(), background: COLORS.optional() }),
  set_look: z.object({
    ...base,
    preset: LOOK.optional(),
    brightness: n.min(-1).max(1).optional(),
    contrast: n.min(-1).max(1).optional(),
    saturation: n.min(-1).max(1).optional(),
    warmth: n.min(-1).max(1).optional(),
    tint: n.min(-1).max(1).optional(),
    vignette: frac.optional(),
    grain: frac.optional(),
  }),
  fade: z.object({ ...base, fade_in: n.min(0).max(5).optional(), fade_out: n.min(0).max(5).optional() }),
  music_volume: z.object({ ...base, volume: n.min(0).max(1) }),
  remove_music: z.object({ ...base }),
  seek: z.object({ ...base, time: t }),
  undo: z.object({ ...base }),
  set_transition: z.object({ ...base, kind: TRANSITION, duration: n.min(0.15).max(1.5).optional(), at: z.union([t, z.array(t).max(100)]).optional(), all: z.boolean().optional() }),
  set_clip: z.object({ ...base, at: t, rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(), mirror: z.boolean().optional(), flip_vertical: z.boolean().optional(), all: z.boolean().optional() }),
  add_censor: z.object({ ...base, start: t, end: t, ...box, mode: z.enum(['blur', 'pixelate', 'black']).optional(), track: z.boolean().optional() }),
  add_image: z.object({ ...base, media_id: str(64), start: t.optional(), end: t.optional(), x: frac.optional(), y: frac.optional(), w: frac.optional(), opacity: frac.optional(), animation: ANIM.optional(), rounded: z.boolean().optional() }),
  progress_bar: z.object({ ...base, on: z.boolean(), color: COLORS.optional(), position: z.enum(['top', 'bottom']).optional() }),
  audio: z.object({ ...base, enhance_voice: z.boolean().optional(), duck_music: z.boolean().optional() }),
} as const

export type StepType = keyof typeof STEP_SCHEMAS
export const STEP_TYPES = Object.keys(STEP_SCHEMAS) as StepType[]
export type Step = { type: string; [k: string]: any }

/** Steps that change the length of the timeline (they run after everything that places things in time). */
export const CUT_STEPS = new Set(['delete_range', 'keep_range', 'delete_words', 'remove_silences', 'remove_filler_words'])

export type ParsedStep = { ok: true; step: Step } | { ok: false; error: string }

/** Check one raw step from a model: right type, right fields, values in range. Unknown fields are dropped. */
export function parseStep(raw: unknown): ParsedStep {
  if (!raw || typeof raw !== 'object' || typeof (raw as any).type !== 'string') return { ok: false, error: 'not a step (needs a "type")' }
  const type = (raw as any).type as string
  const schema = (STEP_SCHEMAS as Record<string, z.ZodTypeAny>)[type]
  if (!schema) return { ok: false, error: `unknown step type "${type}"` }
  const r = schema.safeParse(raw)
  if (!r.success) return { ok: false, error: `${type}: ` + r.error.issues.map((i) => `${i.path.join('.') || 'step'} ${i.message}`).join('; ') }
  return { ok: true, step: { type, ...(r.data as object) } }
}
