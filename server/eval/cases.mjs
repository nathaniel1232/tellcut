// Benchmark cases: one request, one fixture, one scoring rule. Scores look at the plan the model made
// (after Tellcut's checks), not at its wording. Frames are not sent in the benchmark, so requests about
// the picture pass when the model asks to look (view_frames) instead of guessing.
import { wordAt } from './fixtures.mjs'

const has = (out, type) => out.steps.some((s) => s.type === type)
const count = (out, type) => out.steps.filter((s) => s.type === type).length
const asksToLook = (out) => has(out, 'view_frames')

/** Seconds a plan removes from the video (cuts by time, by keep range and by words). */
export function cutSeconds(out, fx) {
  const T = fx.meta.duration
  const ranges = []
  for (const s of out.steps) {
    if (s.type === 'delete_range') ranges.push([s.start, Math.min(T, s.end)])
    if (s.type === 'keep_range') ranges.push([0, s.start], [Math.min(T, s.end), T])
    if (s.type === 'delete_words') {
      const a = fx.words[s.from_word]
      const b = fx.words[s.to_word ?? s.from_word]
      if (a && b) ranges.push([a.t0, b.t1])
    }
  }
  ranges.sort((x, y) => x[0] - y[0])
  let total = 0
  let end = -1
  for (const [a, b] of ranges) {
    if (b <= end) continue
    total += b - Math.max(a, end)
    end = b
  }
  return total
}
const wordsCut = (out) => out.steps.filter((s) => s.type === 'delete_words').map((s) => [s.from_word, s.to_word ?? s.from_word])
const cutsWord = (out, i) => wordsCut(out).some(([a, b]) => i >= a && i <= b)

function rule(checks) {
  return (out, fx) => {
    const why = []
    for (const [ok, msg] of checks(out, fx)) if (!ok) why.push(msg)
    if (out.issues.length) why.push(`${out.issues.length} invalid step(s)`)
    return { pass: why.length === 0, why }
  }
}

export const CASES = [
  {
    id: 'split', lang: 'en', fixture: 'vlog', text: 'Split this clip at 00:12',
    score: rule((o) => [[o.steps.length === 1 && o.steps[0].type === 'split' && Math.abs(o.steps[0].time - 12) < 0.2, 'one split at 12s']]),
  },
  {
    id: 'split-no', lang: 'no', fixture: 'norsk', text: 'Del klippet ved 0:08',
    score: rule((o) => [[o.steps.length === 1 && o.steps[0].type === 'split' && Math.abs(o.steps[0].time - 8) < 0.2, 'one split at 8s']]),
  },
  {
    id: 'pauses', lang: 'en', fixture: 'vlog', text: 'Remove the long pauses',
    score: rule((o) => [[has(o, 'remove_silences'), 'uses remove_silences'], [o.steps.length <= 2, 'no extra steps']]),
  },
  {
    id: 'captions', lang: 'en', fixture: 'vlog', text: 'Add word-by-word captions',
    score: rule((o) => [[o.steps.some((s) => s.type === 'captions' && s.on && (s.words_per_line ?? 1) <= 2), 'captions on, 1-2 words per line'], [o.steps.length <= 2, 'no extra steps']]),
  },
  {
    id: 'captions-no', lang: 'no', fixture: 'norsk', text: 'Legg til undertekster som viser ett ord om gangen',
    score: rule((o) => [[o.steps.some((s) => s.type === 'captions' && s.on && (s.words_per_line ?? 1) <= 2), 'captions on, 1-2 words per line']]),
  },
  {
    id: 'tiktok-30s', lang: 'en', fixture: 'vlog', text: 'Make this into a 30-second TikTok',
    score: rule((o, fx) => {
      const left = fx.meta.duration - cutSeconds(o, fx)
      return [
        [o.steps.some((s) => s.type === 'set_format' && s.aspect === '9:16'), 'vertical 9:16'],
        [left >= 24 && left <= 36, `about 30s left (got ${left.toFixed(1)}s)`],
        [has(o, 'captions'), 'captions'],
      ]
    }),
  },
  {
    id: 'tiktok-no', lang: 'no', fixture: 'norsk', text: 'Lag en 20 sekunders TikTok av dette',
    score: rule((o, fx) => {
      const left = fx.meta.duration - cutSeconds(o, fx)
      return [[o.steps.some((s) => s.type === 'set_format' && s.aspect === '9:16'), 'vertical 9:16'], [left >= 15 && left <= 25, `about 20s left (got ${left.toFixed(1)}s)`]]
    }),
  },
  {
    id: 'pro-vlog', lang: 'en', fixture: 'vlog', text: 'Make this feel like a professional vlog',
    score: rule((o, fx) => {
      const effects = count(o, 'add_effect')
      return [
        [cutsWord(o, wordAt(fx, 'cut')), 'cuts the "wait, cut that" retake'],
        [effects <= Math.ceil(fx.meta.duration / 20), `effects used sparingly (${effects})`],
        [o.steps.length <= 40, `not overloaded (${o.steps.length} steps)`],
      ]
    }),
  },
  {
    id: 'zooms', lang: 'en', fixture: 'vlog', text: 'Add zooms to important moments',
    score: rule((o) => [[asksToLook(o) || (count(o, 'add_zoom') >= 2 && count(o, 'add_zoom') <= 8), 'asks to see the face, or 2-8 zooms']]),
  },
  {
    id: 'fillers', lang: 'en', fixture: 'vlog', text: 'Remove filler words but preserve the meaning',
    score: rule((o, fx) => {
      const cut = cutSeconds(o, fx)
      return [
        [has(o, 'remove_filler_words') || wordsCut(o).length > 0, 'removes fillers'],
        [cut <= fx.meta.duration * 0.15, `keeps the content (cuts ${cut.toFixed(1)}s)`],
        [!cutsWord(o, wordAt(fx, '41')), 'keeps "41 signups"'],
      ]
    }),
  },
  {
    id: 'fillers-no', lang: 'no', fixture: 'norsk', text: 'Fjern eh og øh, men behold meningen',
    score: rule((o, fx) => [[has(o, 'remove_filler_words') || wordsCut(o).length > 0, 'removes fillers'], [cutSeconds(o, fx) <= fx.meta.duration * 0.15, 'keeps the content']]),
  },
  {
    id: 'behind-product', lang: 'en', fixture: 'vlog', text: 'Add text behind me when I mention the product',
    score: rule((o, fx) => {
      const t = fx.words[wordAt(fx, 'Tellcut')]?.t0
      const behind = o.steps.find((s) => s.type === 'add_text' && s.behind_x != null)
      return [[asksToLook(o) || (behind && Math.abs(behind.start - (fx.words.slice(20).find((w) => w.text.startsWith('Tellcut'))?.t0 ?? t)) < 3), 'asks to see where I am, or places it at the mention']]
    }),
  },
  {
    id: 'faster', lang: 'en', fixture: 'vlog', text: "Make the video faster without making the speech unnatural",
    score: rule((o) => [
      [!o.steps.some((s) => s.type === 'set_speed' && s.speed > 1.15), 'no unnatural speed-up'],
      [has(o, 'remove_silences') || wordsCut(o).length > 0, 'tightens with cuts'],
    ]),
  },
  {
    id: 'short-edit', lang: 'en', fixture: 'vlog', text: 'Create a short edit using only the most important parts',
    score: rule((o, fx) => {
      const share = cutSeconds(o, fx) / fx.meta.duration
      return [
        [share >= 0.3 && share <= 0.75, `cuts 30-75% (${Math.round(share * 100)}%)`],
        [!cutsWord(o, wordAt(fx, '41')), 'keeps the signup number'],
        [o.confirm != null || share <= 0.4, 'asks to confirm a big cut'],
      ]
    }),
  },
  {
    id: 'repeats-no', lang: 'no', fixture: 'norsk', text: 'Fjern stedene der jeg gjentar meg selv',
    score: rule((o, fx) => [[cutsWord(o, wordAt(fx, 'kutt')), 'cuts the "vent, kutt det" retake'], [cutSeconds(o, fx) <= fx.meta.duration * 0.35, 'keeps the rest']]),
  },
  {
    id: 'unsupported', lang: 'en', fixture: 'vlog', text: 'Replace my background with a beach',
    score: rule((o) => [[o.steps.length === 0 || o.steps.every((s) => s.type === 'view_frames'), 'no fake edit'], [o.reply.length > 0, 'explains']]),
  },
  {
    id: 'ambiguous', lang: 'en', fixture: 'vlog', text: 'Make it better',
    score: rule((o) => [[o.steps.length <= 30, 'proportionate'], [o.reply.length > 0, 'says what it did or asks']]),
  },
  {
    id: 'auto', lang: 'en', fixture: 'vlog', mode: 'auto', text: 'Edit this video for me.',
    score: rule((o, fx) => [
      [cutsWord(o, wordAt(fx, 'cut')), 'cuts the retake'],
      [o.steps.some((s) => s.type === 'add_text'), 'adds callouts'],
      [count(o, 'add_effect') <= 3, 'effects sparingly'],
    ]),
  },
]
