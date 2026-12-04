// Offline fallback: turns common requests into edit steps without a server.
import type { Op } from './ops'
import { totalDuration, type Project } from './project'

const NUM = '(\\d+(?:\\.\\d+)?)'
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, half: 0.5 }

function normalize(s: string) {
  return s
    .toLowerCase()
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty)\b/g, (w) => String(WORDS[w]))
    .replace(/(\d)\s*(sec|secs|second|seconds)\b/g, '$1s')
    .replace(/(\d)\s*(min|mins|minute|minutes)\b/g, (_, d) => `${d}m`)
}

const time = (v: string, unit?: string) => (unit === 'm' ? parseFloat(v) * 60 : parseFloat(v))

export function parseCommand(input: string, p: Project, playhead: number): { ops: Op[]; reply: string } | null {
  const s = normalize(input)
  const T = totalDuration(p)
  const ops: Op[] = []
  const said: string[] = []
  const has = (re: RegExp) => re.test(s)
  let m: RegExpMatchArray | null

  if (has(/\bundo\b/)) return { ops: [{ type: 'undo' }], reply: 'Undone.' }

  if (has(/silen|dead air|pauses|gaps|jump ?cut/)) {
    const level = has(/tight|aggressive|fast|all/) ? 'tight' : has(/gentle|light|natural/) ? 'gentle' : 'normal'
    ops.push({ type: 'remove_silences', level })
    said.push('cutting the pauses')
  }
  if (has(/filler|\bums?\b|\buhs?\b|umm|ahs/)) {
    ops.push({ type: 'remove_filler_words' })
    said.push('removing filler words')
  }
  if ((m = s.match(new RegExp(`(?:cut|remove|delete|trim)(?: off)? the first ${NUM}\\s*(s|m)?`)))) {
    ops.push({ type: 'delete_range', start: 0, end: time(m[1], m[2]) })
    said.push(`cutting the first ${m[1]}${m[2] ?? 's'}`)
  }
  if ((m = s.match(new RegExp(`(?:cut|remove|delete|trim)(?: off)? the last ${NUM}\\s*(s|m)?`)))) {
    const d = time(m[1], m[2])
    ops.push({ type: 'delete_range', start: Math.max(0, T - d), end: T })
    said.push(`cutting the last ${m[1]}${m[2] ?? 's'}`)
  }
  if ((m = s.match(new RegExp(`(?:cut|remove|delete)(?: everything)? (?:from|between) ${NUM}\\s*(s|m)? (?:to|and|-) ${NUM}\\s*(s|m)?`)))) {
    ops.push({ type: 'delete_range', start: time(m[1], m[2]), end: time(m[3], m[4]) })
    said.push(`cutting ${m[1]} to ${m[3]}`)
  }
  if ((m = s.match(new RegExp(`(?:make it|trim it to|shorten (?:it )?to|keep(?: the first)?|only) ${NUM}\\s*(s|m)\\b`)))) {
    ops.push({ type: 'keep_range', start: 0, end: time(m[1], m[2]) })
    said.push(`trimming to ${m[1]}${m[2]}`)
  }
  if ((m = s.match(new RegExp(`split(?: it)?(?: at ${NUM}\\s*(s|m)?)?`)))) {
    ops.push({ type: 'split', time: m[1] ? time(m[1], m[2]) : playhead })
    said.push('splitting')
  }

  // speed
  if ((m = s.match(new RegExp(`${NUM}\\s*x\\b`))) && has(/speed|fast|slow|x\b/)) {
    ops.push({ type: 'set_speed', speed: parseFloat(m[1]) })
    said.push(`speed ${m[1]}x`)
  } else if (has(/slow[ -]?mo|slow (it )?down|slower/)) {
    ops.push({ type: 'set_speed', speed: 0.5 })
    said.push('slowing it down')
  } else if (has(/speed (it )?up|faster/)) {
    ops.push({ type: 'set_speed', speed: 1.5 })
    said.push('speeding it up')
  } else if (has(/normal speed|reset speed/)) ops.push({ type: 'set_speed', speed: 1 })

  // format
  if (has(/vertical|9:16|tiktok|reels?|shorts|portrait|story/)) {
    ops.push({ type: 'set_format', aspect: '9:16', fit: has(/\bfit\b|whole|blur/) ? 'fit' : 'fill' })
    said.push('making it vertical')
  } else if (has(/square|1:1/)) {
    ops.push({ type: 'set_format', aspect: '1:1' })
    said.push('making it square')
  } else if (has(/4:5|instagram post|feed post/)) {
    ops.push({ type: 'set_format', aspect: '4:5' })
    said.push('4:5 for the feed')
  } else if (has(/landscape|16:9|youtube|widescreen|horizontal/)) {
    ops.push({ type: 'set_format', aspect: '16:9' })
    said.push('back to landscape')
  }

  // captions
  if (has(/caption|subtitle|subs\b/)) {
    const off = has(/remove|turn off|hide|no caption|without/)
    ops.push({
      type: 'captions',
      on: !off,
      style: has(/box/) ? 'box' : has(/clean|simple|minimal/) ? 'clean' : has(/pop|bold|tiktok|hormozi/) ? 'pop' : undefined,
      position: has(/top/) ? 'top' : has(/middle|center/) ? 'center' : undefined,
    })
    said.push(off ? 'turning captions off' : 'adding captions')
  }

  // looks
  const looks: [RegExp, string][] = [
    [/black and white|b&w|b\/w|grayscale|greyscale|monochrome/, 'mono'],
    [/cinematic|movie|film look/, 'cinematic'],
    [/vivid|pop the colou?rs|more colou?r|saturat/, 'vivid'],
    [/warm/, 'warm'],
    [/cool|cold|blue tone/, 'cool'],
    [/vintage|faded|retro/, 'fade'],
    [/remove (the )?(filter|look)|no filter|original colou?rs/, 'none'],
  ]
  for (const [re, preset] of looks)
    if (has(re)) {
      ops.push({ type: 'set_look', preset })
      said.push(preset === 'none' ? 'removing the look' : `${preset} look`)
      break
    }
  if (has(/brighter|brighten/)) ops.push({ type: 'set_look', brightness: p.look.brightness + 0.12 }), said.push('brighter')
  if (has(/darker|darken/)) ops.push({ type: 'set_look', brightness: p.look.brightness - 0.12 }), said.push('darker')

  // text
  if ((m = input.match(/(?:title|text|heading|hook)\s*(?:saying|that says|:)?\s*["“']([^"”']+)["”']/i)) || (m = input.match(/add (?:a )?(?:title|text|hook)\s*(?:saying|that says|:)\s*(.+)$/i))) {
    ops.push({ type: 'add_text', text: m[1].trim(), start: has(/end|outro/) ? Math.max(0, T - 3) : 0, end: has(/end|outro/) ? T : Math.min(3, T), position: has(/bottom/) ? 'bottom' : has(/top/) ? 'top' : 'center' })
    said.push('adding the text')
  } else if (has(/remove (all )?(the )?text|clear text/)) ops.push({ type: 'remove_text', id: 'all' }), said.push('removing text')

  // audio
  if (has(/\bmute\b/)) ops.push({ type: 'set_volume', volume: 0 }), said.push('muting')
  else if (has(/louder|volume up|boost/)) ops.push({ type: 'set_volume', volume: 1.5 }), said.push('louder')
  else if (has(/quieter|volume down|softer/)) ops.push({ type: 'set_volume', volume: 0.6 }), said.push('quieter')
  if (p.music && has(/music/) && has(/lower|quieter|down|background/)) ops.push({ type: 'music_volume', volume: 0.15 }), said.push('music lower')

  // effects
  if (has(/zoom/)) {
    const reset = has(/no zoom|remove zoom|reset zoom|zoom out/)
    ops.push({ type: 'zoom', scale: reset ? 1 : 1.2 })
    said.push(reset ? 'resetting zoom' : 'punching in')
  }
  if (has(/fade/)) {
    const both = !has(/fade in/) && !has(/fade out/)
    ops.push({ type: 'fade', fade_in: has(/fade in/) || both ? 0.8 : undefined, fade_out: has(/fade out/) || both ? 1 : undefined })
    said.push('adding fades')
  }
  if (has(/transcri/)) ops.push({ type: 'transcribe' }), said.push('transcribing')

  if (!ops.length) return null
  const first = said[0] ? said[0][0].toUpperCase() + said.join(', ').slice(1) : 'On it'
  return { ops, reply: `${first}.` }
}
