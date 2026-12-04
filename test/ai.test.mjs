// Unit tests for the AI layer. No network, no API key: the provider is a fake that returns what each test needs.
// Run: npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { route } from '../src/shared/route.ts'
import { parseStep } from '../src/shared/steps.ts'
import { checkPlan } from '../src/shared/plan.ts'
import { runChat } from '../server/ai/pipeline.mjs'
import { costOf, MODELS } from '../server/ai/config.mjs'
import { ProviderError } from '../server/ai/providers.mjs'

const meta = { duration: 60, words: 120, ids: ['text_a', 'zoom_b'], images: ['img_1'], clips: 3, hasMusic: false }

/* ---------- routing ---------- */

test('direct commands go to the cheap tier with no frames or transcript', () => {
  for (const s of ['Split this clip at 00:12', 'add captions', 'make it vertical', 'remove the long pauses', 'Fjern pausene', 'gjør den svart-hvitt', 'cut the first 10 seconds']) {
    const r = route({ text: s, hasTranscript: true })
    assert.equal(r.tier, 'simple', s)
    assert.equal(r.frames, 0, s)
    assert.equal(r.transcript, 'none', s)
  }
})

test('requests about what is said get the transcript and no frames', () => {
  for (const s of ['Remove where I repeat myself', 'Make a short edit using only the most important parts', 'Remove filler words but preserve the meaning', 'Make this feel like a professional vlog', 'Kutt delen der jeg snakker om feil produkt']) {
    const r = route({ text: s, hasTranscript: true })
    assert.equal(r.tier, 'main', s)
    assert.equal(r.transcript, 'words', s)
  }
  assert.equal(route({ text: 'Remove where I repeat myself', hasTranscript: true }).frames, 0)
})

test('requests about the picture get frames', () => {
  for (const s of ['Add text behind me when I mention the product', 'Put my facecam in the bottom-right corner', 'Zoom in whenever I say something important', 'Legg tekst bak meg når jeg nevner appen']) {
    const r = route({ text: s, hasTranscript: true })
    assert.equal(r.workflow, 'motion', s)
    assert.ok(r.frames > 0, s)
  }
})

test('short-form and auto routes', () => {
  assert.equal(route({ text: 'Make this into a 30-second TikTok' }).workflow, 'short')
  assert.equal(route({ text: 'Lag en 30 sekunders versjon til Reels' }).workflow, 'short')
  const auto = route({ text: 'Edit this video for me', mode: 'auto', hasTranscript: true })
  assert.equal(auto.workflow, 'auto')
  assert.equal(auto.frames, 24)
})

test('timing on spoken words needs the transcript, not frames', () => {
  const r = route({ text: 'put a title TEST at the start and a ding when I say captions', hasTranscript: true })
  assert.equal(r.workflow, 'transcript')
  assert.equal(r.frames, 0)
  assert.equal(route({ text: 'Add sound effects every time I mention money', hasTranscript: true }).frames, 0)
  assert.equal(route({ text: 'Legg til en lyd hver gang jeg sier penger', hasTranscript: true }).frames, 0)
})

test('two commands in one message are not "simple"', () => {
  assert.equal(route({ text: 'add captions and then make it vertical' }).tier, 'main')
})

/* ---------- step schema ---------- */

test('steps: coerces numbers, drops unknown fields, rejects bad values', () => {
  const ok = parseStep({ type: 'add_zoom', start: '1.5', end: 3, scale: 1.2, x: 0.5, y: 0.4, bogus: 1 })
  assert.ok(ok.ok)
  assert.equal(ok.step.start, 1.5)
  assert.equal('bogus' in ok.step, false)
  assert.equal(parseStep({ type: 'add_zoom', start: 1, end: 3, scale: 9 }).ok, false)
  assert.equal(parseStep({ type: 'make_it_pop' }).ok, false)
  assert.equal(parseStep({ type: 'set_format', aspect: '2:1' }).ok, false)
  assert.equal(parseStep('nope').ok, false)
})

/* ---------- plan checks ---------- */

test('plan: times past the end are dropped or pulled back', () => {
  const c = checkPlan(
    [
      { type: 'add_text', text: 'Hi', start: 70, end: 72 },
      { type: 'add_text', text: 'End', start: 58, end: 65 },
      { type: 'split', time: 61 },
      { type: 'delete_range', start: 10, end: 5 },
    ],
    meta,
  )
  assert.equal(c.steps.length, 1)
  assert.equal(c.steps[0].end, 60)
  assert.equal(c.errors.length, 3)
})

test('plan: unknown ids, missing transcript and missing music are caught', () => {
  const c = checkPlan(
    [
      { type: 'remove_item', id: 'zoom_b' },
      { type: 'remove_item', id: 'zoom_zzz' },
      { type: 'remove_item', id: 'all_zooms' },
      { type: 'add_image', media_id: 'nope' },
      { type: 'music_volume', volume: 0.2 },
    ],
    meta,
  )
  assert.deepEqual(c.steps.map((s) => s.id), ['zoom_b', 'all_zooms'])
  assert.equal(c.errors.length, 3)
  const noWords = checkPlan([{ type: 'delete_words', from_word: 3, to_word: 5 }], { ...meta, words: 0 })
  assert.match(noWords.errors[0].error, /no transcript/)
  const past = checkPlan([{ type: 'delete_words', from_word: 3, to_word: 500 }], meta)
  assert.match(past.errors[0].error, /past the last word/)
})

test('plan: a repeated step runs once', () => {
  const s = { type: 'add_sound', time: 3, kind: 'ding' }
  const c = checkPlan([s, { ...s, why: 'again' }], meta)
  assert.equal(c.steps.length, 1)
  assert.equal(c.notes.length, 1)
})

test('plan: big cuts ask for a confirm, small ones do not', () => {
  assert.equal(checkPlan([{ type: 'delete_range', start: 0, end: 5 }], meta).confirm, null)
  assert.match(checkPlan([{ type: 'keep_range', start: 0, end: 20 }], meta).confirm, /67%/)
  // an automatic pass may cut more before asking
  assert.equal(checkPlan([{ type: 'delete_range', start: 0, end: 30 }], meta, { mode: 'auto' }).confirm, null)
})

/* ---------- pipeline with a fake provider ---------- */

const usage = (i = 1000, o = 200) => ({ input: i, output: o, cacheRead: 0, cacheWrite: 0 })
function fake(answers) {
  const calls = []
  return {
    calls,
    name: 'fake',
    async call(args) {
      calls.push(args)
      const a = answers[Math.min(calls.length - 1, answers.length - 1)]
      if (a instanceof Error) throw a
      return { text: '', steps: [], toolCalled: true, stop: 'end', usage: usage(), ...a }
    },
  }
}
const body = (text, extra = {}) => ({
  requestId: 'req-' + Math.random().toString(36).slice(2),
  mode: 'chat',
  messages: [{ role: 'user', content: text }],
  context: { edit: 'Duration 60s', words: '0:Hello@0.00 1:world@0.40', segments: '[0-1] 0.0-0.8: Hello world' },
  meta,
  frames: [],
  ...extra,
})

test('pipeline: simple command uses the simple model, no images, no transcript words', async () => {
  const p = fake([{ text: 'Split at 12s.', steps: [{ type: 'split', time: 12, why: 'Split' }] }])
  const out = await runChat(body('Split this clip at 00:12'), { provider: p })
  assert.equal(p.calls.length, 1)
  assert.equal(p.calls[0].model, MODELS.simple)
  assert.equal(p.calls[0].images.length, 0)
  assert.doesNotMatch(p.calls[0].context, /Hello@0.00/)
  assert.deepEqual(out.steps, [{ type: 'split', time: 12, why: 'Split' }])
  assert.equal(out.route.tier, 'simple')
  assert.ok(out.usage.cost > 0)
})

test('pipeline: invalid steps get one repair round with only the broken steps', async () => {
  const p = fake([
    { text: 'Added a zoom and a title.', steps: [{ type: 'add_zoom', start: 2, end: 4, scale: 1.2, x: 0.5, y: 0.5 }, { type: 'add_text', text: 'Hi', start: 'soon' }] },
    { steps: [{ type: 'add_text', text: 'Hi', start: 1, end: 3 }] },
  ])
  const out = await runChat(body('Zoom in on my face at 2 seconds and add a title'), { provider: p })
  assert.equal(p.calls.length, 2)
  assert.match(p.calls[1].question, /invalid steps/)
  assert.doesNotMatch(p.calls[1].question, /add_zoom/)
  assert.equal(out.steps.length, 2)
  assert.equal(out.issues.length, 0)
})

test('pipeline: still-broken plan on the main model escalates once to the fallback model', async () => {
  const bad = { steps: [{ type: 'add_zoom', start: 2, end: 4, scale: 99 }] }
  const p = fake([bad, bad, { steps: [{ type: 'add_zoom', start: 2, end: 4, scale: 1.3 }] }])
  const out = await runChat(body('Zoom in on my face at 2 seconds'), { provider: p })
  assert.equal(p.calls.length, 3)
  assert.equal(p.calls[2].model, MODELS.fallback)
  assert.equal(out.steps[0].scale, 1.3)
})

test('pipeline: missing-context errors are not escalated or repaired', async () => {
  const p = fake([{ text: 'Removed it.', steps: [{ type: 'remove_item', id: 'zoom_missing' }] }])
  const out = await runChat(body('Remove the zoom please, the one at the start'), { provider: p })
  assert.equal(p.calls.length, 1)
  assert.equal(out.steps.length, 0)
  assert.equal(out.issues.length, 1)
})

test('pipeline: an empty answer from the cheap model goes to the main model once', async () => {
  const p = fake([{ text: '', steps: [], toolCalled: false }, { text: 'Captions on.', steps: [{ type: 'captions', on: true }] }])
  const out = await runChat(body('add captions'), { provider: p })
  assert.equal(p.calls[0].model, MODELS.simple)
  assert.equal(p.calls[1].model, MODELS.main)
  assert.equal(out.steps.length, 1)
})

test('pipeline: malformed tool output becomes issues, never steps', async () => {
  const p = fake([{ text: 'Done', steps: ['garbage', null, { type: 42 }] }, { steps: [] }])
  const out = await runChat(body('Make this more engaging'), { provider: p })
  assert.equal(out.steps.length, 0)
  assert.ok(out.issues.length >= 3)
})

test('pipeline: provider errors pass through as typed errors', async () => {
  const p = fake([new ProviderError('provider timed out', { status: 504, kind: 'timeout' })])
  await assert.rejects(runChat(body('add captions'), { provider: p }), (e) => e.kind === 'timeout')
})

test('pipeline: refusal returns no steps', async () => {
  const p = fake([{ stop: 'refusal', steps: [{ type: 'split', time: 1 }] }])
  const out = await runChat(body('add captions'), { provider: p })
  assert.equal(out.steps.length, 0)
})

test('pipeline: bad request shapes are rejected before any model call', async () => {
  const p = fake([{}])
  await assert.rejects(runChat({ messages: [] }, { provider: p }))
  await assert.rejects(runChat(body('x', { frames: [{ t: 1, data: 'x'.repeat(700_000) }] }), { provider: p }))
  assert.equal(p.calls.length, 0)
})

test('pipeline: frames are capped by the route, playhead frame kept', async () => {
  const frames = Array.from({ length: 30 }, (_, i) => ({ t: i, data: 'AAAA', w: 512, h: 288 }))
  frames.push({ t: 5, data: 'BBBB', w: 768, h: 432, label: 'playhead' })
  const p = fake([{ steps: [] }])
  await runChat(body('Put a green scanner on the car', { frames }), { provider: p })
  const ims = p.calls[0].images
  assert.equal(ims.length, 11)
  assert.match(ims[ims.length - 1].caption, /playhead/)
})

/* ---------- cost ---------- */

test('cost: per-million prices and the Haiku long-prompt tier', () => {
  assert.equal(costOf('claude-sonnet-5-5', { input: 1e6, output: 0 }), 2)
  assert.equal(costOf('claude-sonnet-5-5', { input: 0, output: 1e6 }), 10)
  assert.equal(costOf('claude-haiku-5-5', { input: 50_000, output: 0 }), 0.005)
  assert.equal(costOf('claude-haiku-5-5', { input: 200_000, output: 0 }), 0.1)
  assert.equal(costOf('unknown-model', { input: 1 }), null)
})
