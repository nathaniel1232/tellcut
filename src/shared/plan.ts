// Checks a whole edit plan against the project it will run on, before anything runs.
// Pure functions: used by the server (gate + repair loop) and by tests.
import { parseStep, type Step } from './steps.ts'

/** What the browser tells the server about the edit (facts, not trusted for anything but checking). */
export type PlanMeta = {
  duration: number // timeline seconds
  words: number // transcript words still in the edit
  ids: string[] // ids of texts, zooms, effects, graphics, sounds, pictures
  images: string[] // uploaded picture media ids
  clips: number
  hasMusic: boolean
}

export type Issue = { step: number; type: string; error: string }
export type PlanCheck = {
  steps: Step[] // valid steps, in the order given
  errors: Issue[] // steps dropped
  notes: string[] // things fixed silently (clamped times, duplicates)
  confirm: string | null // why the user should confirm before it runs, if anything
}

const BULK_IDS = new Set(['all', 'all_zooms', 'all_effects', 'all_pips', 'all_graphics', 'all_sounds', 'all_pictures', 'all_transitions'])
const MAX_STEPS = 250

const r2 = (v: number) => Math.round(v * 100) / 100

export function checkPlan(raw: unknown[], meta: PlanMeta, opts: { mode?: 'chat' | 'auto' } = {}): PlanCheck {
  const T = Math.max(0, meta.duration)
  const errors: Issue[] = []
  const notes: string[] = []
  const steps: Step[] = []
  const seen = new Set<string>()
  const ids = new Set(meta.ids)
  const list = Array.isArray(raw) ? raw.slice(0, MAX_STEPS) : []
  if (Array.isArray(raw) && raw.length > MAX_STEPS) notes.push(`Only the first ${MAX_STEPS} steps were kept`)

  list.forEach((r, i) => {
    const p = parseStep(r)
    const type = typeof (r as any)?.type === 'string' ? (r as any).type : '?'
    const fail = (error: string) => errors.push({ step: i, type, error })
    if (!p.ok) return fail(p.error)
    const s = { ...p.step }

    // times must land inside the edit; ends past the end are pulled back
    if (typeof s.start === 'number' && s.start >= T && T > 0) return fail(`${type}: start ${s.start}s is past the end of the video (${r2(T)}s)`)
    if (typeof s.end === 'number' && s.end > T + 0.05) {
      s.end = r2(T)
      notes.push(`Step ${i + 1} (${type}) ended past the video; pulled back to ${r2(T)}s`)
    }
    if (typeof s.start === 'number' && typeof s.end === 'number' && s.end <= s.start) return fail(`${type}: end (${s.end}) must be after start (${s.start})`)
    for (const k of ['time', 'at'] as const)
      if (typeof s[k] === 'number' && s[k] > T + 0.05) return fail(`${type}: ${k} ${s[k]}s is past the end of the video (${r2(T)}s)`)
    if (type === 'add_counter') {
      const inside = (s.times as number[]).filter((v) => v < T)
      if (!inside.length) return fail('add_counter: every moment is past the end of the video')
      s.times = inside
    }
    if (type === 'delete_words') {
      if (!meta.words) return fail('delete_words: the video has no transcript yet (add a transcribe step first or cut by time)')
      const to = s.to_word ?? s.from_word
      if (s.from_word >= meta.words || to >= meta.words) return fail(`delete_words: index past the last word (${meta.words - 1})`)
      if (to < s.from_word) return fail('delete_words: to_word is before from_word')
    }
    if ((type === 'edit_text' || type === 'remove_text' || type === 'remove_item') && !BULK_IDS.has(s.id) && !ids.has(s.id))
      return fail(`${type}: there is no item with id "${s.id}"`)
    if (type === 'add_image' && !meta.images.includes(s.media_id)) return fail(`add_image: no uploaded picture with media_id "${s.media_id}"`)
    if (type === 'music_volume' && !meta.hasMusic) return fail('music_volume: there is no music track')
    // transitions sit on cuts; a split or cut earlier in the same plan makes one
    if (type === 'set_transition' && meta.clips < 2 && !steps.some((x) => x.type === 'split' || x.type === 'delete_range' || x.type === 'remove_silences'))
      return fail('set_transition: the edit is one clip; split it first')
    if (type === 'add_text' && s.behind_x != null && (s.behind_w == null || s.behind_h == null || s.behind_y == null)) return fail('add_text: text behind a thing needs behind_x, behind_y, behind_w and behind_h')

    // the same step twice (a retried or repeated plan) runs once
    const key = JSON.stringify(s, Object.keys(s).filter((k) => k !== 'why').sort())
    if (seen.has(key)) {
      notes.push(`Step ${i + 1} (${type}) repeated an earlier step; kept one`)
      return
    }
    seen.add(key)
    steps.push(s)
  })

  return { steps, errors, notes, confirm: destructive(steps, meta, opts.mode ?? 'chat') }
}

/** Big removals get a confirm before they run (undo still works afterwards). */
function destructive(steps: Step[], meta: PlanMeta, mode: 'chat' | 'auto'): string | null {
  const T = meta.duration
  if (!T) return null
  let cut = 0
  for (const s of steps) {
    if (s.type === 'delete_range') cut += Math.max(0, Math.min(T, s.end) - s.start)
    if (s.type === 'keep_range') cut += T - Math.max(0, Math.min(T, s.end) - s.start)
    if (s.type === 'delete_words' && meta.words) cut += ((s.to_word ?? s.from_word) - s.from_word + 1) * (T / meta.words)
  }
  const share = cut / T
  // an automatic pass is expected to cut retakes; ask only when it would cut most of the video
  const limit = mode === 'auto' ? 0.6 : 0.4
  if (share > limit) return `This cuts about ${Math.round(share * 100)}% of the video (${Math.round(cut)}s of ${Math.round(T)}s).`
  const wipes = steps.filter((s) => (s.type === 'remove_text' && s.id === 'all') || (s.type === 'remove_item' && String(s.id).startsWith('all_')))
  if (wipes.length && meta.ids.length >= 8) return `This removes ${wipes.length > 1 ? 'several groups of' : 'a whole group of'} items you have added.`
  return null
}

/** Short text for the model when it has to fix steps (the repair round). */
export function describeErrors(errors: Issue[]): string {
  return errors.map((e) => `- step ${e.step + 1} (${e.type}): ${e.error}`).join('\n')
}
