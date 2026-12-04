import { parseCommand } from './commands'
import { grabFrames, grabRange, type Frame } from './frames'
import { runPlan, type Op, type StepResult } from './ops'
import { ed } from './store'
import { clipLen, fmt, languageName, timelineWords, totalDuration, type Project } from './project'
import { route } from '../shared/route'
import type { PlanMeta } from '../shared/plan'

export type ChatTurn = { role: 'user' | 'assistant'; content: string }

let aiAvailable: boolean | null = null
export async function checkAI(): Promise<boolean> {
  if (aiAvailable != null) return aiAvailable
  try {
    const r = await fetch('/api/health')
    aiAvailable = r.ok && (await r.json()).ai === true
  } catch {
    aiAvailable = false
  }
  return aiAvailable
}

/** A compact description of the edit (no transcript), so the assistant knows what it is working on. */
export function describeEdit(p: Project, playhead: number): string {
  const T = totalDuration(p)
  const lines: string[] = []
  lines.push(`Duration ${T.toFixed(2)}s, format ${p.aspect} (${p.fit}), playhead at ${playhead.toFixed(2)}s.`)
  let s = 0
  lines.push('Clips (timeline seconds):')
  for (const c of p.clips) {
    const len = clipLen(c)
    lines.push(
      `- ${s.toFixed(2)}-${(s + len).toFixed(2)} from "${p.media[c.mediaId]?.name}" speed ${c.speed} volume ${c.volume} zoom ${c.zoom}${c.transition ? `, comes in with ${c.transition.kind} ${c.transition.dur}s` : ''}${c.rotate ? `, rotated ${c.rotate}` : ''}${c.flipH ? ', mirrored' : ''}`,
    )
    s += len
    if (lines.length > 60) {
      lines.push(`- ...${p.clips.length} clips in total`)
      break
    }
  }
  lines.push(p.texts.length ? 'Text overlays:' : 'No text overlays.')
  for (const t of p.texts) lines.push(`- id=${t.id} "${t.text.replace(/\n/g, ' / ')}"${t.label ? ` label "${t.label}"` : ''} ${t.start.toFixed(2)}-${t.end.toFixed(2)} ${t.at ? `at (${t.at.x.toFixed(2)},${t.at.y.toFixed(2)})` : t.position} ${t.style}${t.font ? ` font ${t.font}` : ''}${t.color ? ` colour ${t.color}` : ''}${t.anim ? ` in ${t.anim}` : ''}${t.behind ? ' (behind an object)' : ''}`)
  if (p.zooms.length) lines.push('Zooms: ' + p.zooms.map((z) => `id=${z.id} ${z.start.toFixed(1)}-${z.end.toFixed(1)} ${z.scale}x at (${z.x.toFixed(2)},${z.y.toFixed(2)})`).join('; '))
  if (p.pips.length) lines.push('Face cam corners: ' + p.pips.map((x) => `id=${x.id} ${x.start.toFixed(1)}-${x.end.toFixed(1)}`).join('; '))
  if (p.effects.length) lines.push('Effects: ' + p.effects.map((e) => `id=${e.id} ${e.kind} ${e.start.toFixed(1)}-${e.end.toFixed(1)}`).join('; '))
  for (const g of p.graphics) {
    if (g.kind === 'counter') lines.push(`Counter id=${g.id} "${g.text} ${g.icon}" ${g.corner}, pops at ${g.events.map((e) => e.toFixed(1)).join(', ')}s`)
    else lines.push(`${g.kind === 'scanner' ? `Scanner "${g.label}"` : g.kind === 'censor' ? `Censor ${g.mode}` : `Highlight ${g.mode}`} id=${g.id} ${g.start.toFixed(1)}-${g.end.toFixed(1)}s box (${g.box.x.toFixed(2)},${g.box.y.toFixed(2)},${g.box.w.toFixed(2)},${g.box.h.toFixed(2)})${g.keys?.length ? ' tracked' : ''}`)
  }
  const pics = Object.values(p.media).filter((m) => m.kind === 'image')
  if (pics.length) lines.push('Uploaded pictures (for add_image): ' + pics.map((m) => `media_id=${m.id} "${m.name}" ${m.width}x${m.height}`).join('; '))
  if (p.overlays.length) lines.push('Pictures on the video: ' + p.overlays.map((o) => `id=${o.id} "${p.media[o.mediaId]?.name}" ${o.start.toFixed(1)}-${o.end.toFixed(1)} at (${o.x.toFixed(2)},${o.y.toFixed(2)}) width ${o.w}`).join('; '))
  if (p.progress) lines.push(`Progress bar ${p.progress.position}, ${p.progress.color}.`)
  lines.push(`Audio: voice enhance ${p.audio.enhance ? 'on' : 'off'}, music ducking ${p.audio.duck ? 'on' : 'off'}.`)
  if (p.sounds.length) lines.push('Sounds: ' + p.sounds.map((x) => `id=${x.id} ${x.kind}${x.pitch ? ` pitch ${x.pitch}` : ''} at ${x.time.toFixed(2)}s`).join('; '))
  lines.push(`Crop: ${p.crop ? 'black bars removed' : 'none'}. Automatic pop/whoosh sounds on overlays ${p.sfx ? 'on' : 'off'}.`)
  lines.push(`Captions ${p.captions.on ? `on (${p.captions.style}, ${p.captions.position}, ${p.captions.perLine} words per line)` : 'off'}.`)
  lines.push(`Look: ${p.look.preset}${p.look.vignette ? `, vignette ${p.look.vignette}` : ''}${p.look.grain ? `, grain ${p.look.grain}` : ''}.`)
  lines.push(`Captions font: ${p.captions.font ?? 'system'}.`)
  lines.push(`Fades and music: Fade in ${p.fadeIn}s, fade out ${p.fadeOut}s. Music: ${p.music ? `yes, volume ${p.music.volume}` : 'none'}.`)
  const langs = [...new Set(Object.values(p.languages))]
  if (langs.length) lines.push(`Spoken language: ${langs.map(languageName).join(', ')}. Write on-screen text in that language unless the user asks otherwise.`)
  if (!timelineWords(p).length) lines.push(Object.keys(p.transcribed).length ? 'Transcript: no speech found.' : 'Not transcribed yet (use the transcribe step if you need the words).')
  return lines.join('\n')
}

/** Every word with its index and time; "|" marks a pause of half a second or more. */
export function transcriptWords(p: Project): string {
  const words = timelineWords(p)
  return words.map((w, k) => `${k && w.t0 - words[k - 1].t1 >= 0.5 ? '| ' : ''}${w.i}:${w.text}@${w.t0.toFixed(2)}`).join(' ')
}

/** The transcript in sentences with their word index range and times (a third of the size). */
export function transcriptSegments(p: Project): string {
  const words = timelineWords(p)
  const out: string[] = []
  let a = 0
  for (let k = 0; k < words.length; k++) {
    const w = words[k]
    const next = words[k + 1]
    const end = !next || /[.!?]$/.test(w.text) || next.t0 - w.t1 >= 0.6 || k - a >= 24
    if (!end) continue
    const span = words.slice(a, k + 1)
    out.push(`[${span[0].i}-${w.i}] ${span[0].t0.toFixed(1)}-${w.t1.toFixed(1)}: ${span.map((x) => x.text).join(' ')}`)
    a = k + 1
  }
  return out.join('\n')
}

/** Facts the server uses to check a plan before it runs. */
export function planMeta(p: Project): PlanMeta {
  return {
    duration: +totalDuration(p).toFixed(3),
    words: timelineWords(p).length,
    ids: [...p.texts, ...p.zooms, ...p.effects, ...p.pips, ...p.graphics, ...p.sounds, ...p.overlays].map((x) => x.id),
    images: Object.values(p.media).filter((m) => m.kind === 'image').map((m) => m.id),
    clips: p.clips.length,
    hasMusic: !!p.music,
  }
}

export type Answer = {
  reply: string
  steps: Op[]
  issues: string[]
  confirm: string | null
  offline: boolean
  cost?: number
}

const ERRORS: Record<string, string> = {
  rate_limited: 'Too many requests in a minute. Wait a moment and try again.',
  limit_reached: "You've reached today's assistant limit. It resets tomorrow.",
  busy: 'The assistant is busy right now. Try again in a moment.',
  timeout: 'The assistant took too long. Try again, or ask for a smaller change.',
  too_big: 'This request is too big for one go. Try a shorter part of the video.',
  too_large: 'That request is too large. Try fewer or smaller reference images.',
}
export class AssistantError extends Error {}

async function post(body: object): Promise<any> {
  // one retry on a dropped connection; the same request id means the server never runs it twice
  for (let attempt = 0; ; attempt++) {
    let r: Response
    try {
      r = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    } catch {
      if (attempt < 1) continue
      throw new AssistantError('Could not reach the assistant. Check your connection and try again.')
    }
    const j = await r.json().catch(() => ({}))
    if (r.ok) return j
    throw new AssistantError(j.message || ERRORS[j.error] || 'Something went wrong reaching the assistant. Try again in a moment.')
  }
}

export async function askAssistant(
  history: ChatTurn[],
  p: Project,
  playhead: number,
  mode: 'chat' | 'auto' = 'chat',
  refs: string[] = [], // reference images the user attached, base64 jpeg/png data URLs
): Promise<Answer> {
  const last = history[history.length - 1].content
  if (await checkAI()) {
    const r = route({ text: last, mode, refs: refs.length, hasTranscript: timelineWords(p).length > 0 })
    let frames: Frame[] = []
    try {
      if (r.frames) frames = await grabFrames(p, r.frames)
      if (r.playhead) frames.push(...(await grabRange(p, playhead, playhead, 1, 768)).map((f) => ({ ...f, label: 'playhead' })))
    } catch {
      /* frames are a bonus */
    }
    const base = {
      mode,
      messages: history.slice(-12),
      context: { edit: describeEdit(p, playhead), words: r.transcript === 'words' ? transcriptWords(p) : undefined, segments: r.transcript !== 'none' ? transcriptSegments(p) : undefined },
      meta: planMeta(p),
      refs,
    }
    let closer: { ranges: string } | undefined
    let cost = 0
    // the assistant may ask to look closer at a stretch (to time things exactly); up to two rounds
    for (let round = 0; round < 3; round++) {
      const j = await post({ ...base, requestId: crypto.randomUUID(), frames, closer })
      cost += j.usage?.cost ?? 0
      const steps: Op[] = Array.isArray(j.steps) ? j.steps : []
      const looks = steps.filter((o) => o.type === 'view_frames')
      if (!looks.length || round === 2)
        return { reply: j.reply ?? '', steps: steps.filter((o) => o.type !== 'view_frames'), issues: j.issues ?? [], confirm: j.confirm ?? null, offline: false, cost }
      // up to 8 stretches, 32 frames in all per round
      const per = Math.max(3, Math.floor(32 / Math.min(8, looks.length)))
      frames = []
      for (const v of looks.slice(0, 8)) {
        const a = Number(v.start) || 0
        const b = Number(v.end) || a + 2
        frames.push(...(await grabRange(p, a, b, Math.min(per, Number(v.count) || Math.ceil((b - a) * 4)), 640)))
      }
      closer = { ranges: looks.map((v) => `${v.start}-${v.end}s`).join(', ') }
    }
  }
  const parsed = parseCommand(last, p, playhead)
  if (parsed) return { reply: parsed.reply, steps: parsed.ops, issues: [], confirm: null, offline: true }
  return {
    reply: `I can do that kind of edit once the assistant is connected. Right now I understand direct requests like "remove the silences", "add captions", "make it vertical", "cut the first 3 seconds", "speed it up" or "black and white". Video is ${fmt(totalDuration(p))} long.`,
    steps: [],
    issues: [],
    confirm: null,
    offline: true,
  }
}

/** One click: the full edit, like a human editor's first pass. Returns the plan if it needs a confirm first. */
export async function autoEdit(
  note: string,
  onStatus: (s: string) => void,
): Promise<{ reply: string; results: StepResult[]; issues: string[]; pending?: { steps: Op[]; confirm: string } }> {
  const results: StepResult[] = []
  const local = async (ops: Op[]) => results.push(...(await runPlan(ops)).filter((x) => !/^No /.test(x.text)))
  onStatus('Cropping and cutting dead air')
  await local([{ type: 'crop', auto: true }, { type: 'remove_silences', level: 'normal' }])
  onStatus('Transcribing')
  await local([{ type: 'remove_filler_words' }, { type: 'captions', on: true, style: 'pop', position: 'bottom', words_per_line: 3 }])
  if (!(await checkAI())) {
    return { reply: 'I cut the dead air and the ums and added captions. Connect the assistant for retake cuts, zooms, callouts and cards.', results, issues: [] }
  }
  onStatus('Watching the video and planning the edit')
  const req = `Edit this video for me.${note ? ` Notes from me: ${note}` : ''}`
  const a = await askAssistant([{ role: 'user', content: req }], ed().project, ed().time, 'auto')
  if (a.confirm) return { reply: a.reply, results, issues: a.issues, pending: { steps: a.steps, confirm: a.confirm } }
  onStatus('Applying the edit')
  results.push(...(await runPlan(a.steps)))
  return { reply: a.reply, results, issues: a.issues }
}

