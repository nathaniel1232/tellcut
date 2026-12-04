import { parseCommand } from './commands'
import { grabFrames, grabRange, type Frame } from './frames'
import { runOps, type Op } from './ops'
import { ed } from './store'
import { clipLen, fmt, languageName, timelineWords, totalDuration, type Project } from './project'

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

/** A compact description of the edit, so the assistant knows what it is working on. */
export function describe(p: Project, playhead: number): string {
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
  const words = timelineWords(p)
  if (words.length) {
    lines.push('Transcript (index:word@timeline seconds):')
    lines.push(words.slice(0, 2500).map((w) => `${w.i}:${w.text}@${w.t0.toFixed(2)}`).join(' '))
  } else lines.push(Object.keys(p.transcribed).length ? 'Transcript: no speech found.' : 'Not transcribed yet (use the transcribe step if you need the words).')
  return lines.join('\n')
}

export async function askAssistant(
  history: ChatTurn[],
  p: Project,
  playhead: number,
  mode: 'chat' | 'auto' = 'chat',
  refs: string[] = [], // reference images the user attached, base64 jpeg/png data URLs
): Promise<{ reply: string; ops: Op[]; offline: boolean }> {
  const last = history[history.length - 1].content
  if (await checkAI()) {
    let frames: Frame[] = []
    try {
      frames = await grabFrames(p, mode === 'auto' ? 48 : 24)
      // what the user is looking at right now
      if (mode === 'chat') frames.push(...(await grabRange(p, playhead, playhead, 1, 768)).map((f) => ({ ...f, label: 'playhead' })))
    } catch {
      /* frames are a bonus */
    }
    let closer: Frame[] = []
    let note = ''
    // the assistant may ask to look closer at a stretch (to time things exactly); up to two rounds
    for (let round = 0; round < 3; round++) {
      const r = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: history.slice(-16), state: describe(p, playhead) + note, frames: [...frames, ...closer], refs, mode }),
      })
      if (!r.ok) break
      const j = await r.json()
      const ops: Op[] = Array.isArray(j.ops) ? j.ops : []
      const looks = ops.filter((o) => o.type === 'view_frames')
      if (!looks.length || round === 2) return { reply: j.reply ?? '', ops: ops.filter((o) => o.type !== 'view_frames'), offline: false }
      // up to 8 stretches, 64 frames in all per round
      const per = Math.max(4, Math.floor(64 / Math.min(8, looks.length)))
      closer = []
      for (const v of looks.slice(0, 8)) {
        const a = Number(v.start) || 0
        const b = Number(v.end) || a + 2
        closer.push(...(await grabRange(p, a, b, Math.min(per, Number(v.count) || Math.ceil((b - a) * 4)), 640)))
      }
      note = `\n\nYou asked to look closer: the extra frames from ${looks.map((v) => `${v.start}-${v.end}s`).join(', ')} are attached. Now make the edit (no more view_frames unless really needed).`
    }
    if (mode === 'auto') throw new Error('The assistant is unavailable right now.')
  }
  const parsed = parseCommand(last, p, playhead)
  if (parsed) return { ...parsed, offline: true }
  return {
    reply: `I can do that kind of edit once the assistant is connected. Right now I understand direct requests like "remove the silences", "add captions", "make it vertical", "cut the first 3 seconds", "speed it up" or "black and white". Video is ${fmt(totalDuration(p))} long.`,
    ops: [],
    offline: true,
  }
}

/** One click: the full edit, like a human editor's first pass. */
export async function autoEdit(note: string, onStatus: (s: string) => void): Promise<{ reply: string; steps: string[] }> {
  const steps: string[] = []
  onStatus('Cropping and cutting dead air')
  steps.push(...(await runOps([{ type: 'crop', auto: true }, { type: 'remove_silences', level: 'normal' }])).filter((x) => !/^No /.test(x)))
  onStatus('Transcribing')
  steps.push(...(await runOps([{ type: 'remove_filler_words' }, { type: 'captions', on: true, style: 'pop', position: 'bottom', words_per_line: 3 }])).filter((x) => !/^No /.test(x)))
  if (!(await checkAI())) {
    return { reply: 'I cut the dead air and the ums and added captions. Connect the assistant for retake cuts, zooms, callouts and cards.', steps }
  }
  onStatus('Watching the video and planning the edit')
  const req = `Edit this video for me.${note ? ` Notes from me: ${note}` : ''}`
  const { reply, ops } = await askAssistant([{ role: 'user', content: req }], ed().project, ed().time, 'auto')
  onStatus('Applying the edit')
  steps.push(...(await runOps(ops)))
  return { reply, steps }
}
