// One chat request, start to finish: check the request, route it, build only the context it needs,
// call the model, check the plan, repair or escalate once if that is justified, log what it cost.
import { z } from 'zod'
import { route } from '../../src/shared/route.ts'
import { checkPlan, describeErrors } from '../../src/shared/plan.ts'
import { MODELS, EFFORT, LIMITS, costOf, priceOf } from './config.mjs'
import { SYSTEM, WORKFLOW, TOOL_DESCRIPTION } from './prompts.mjs'
import { ProviderError } from './providers.mjs'

const Frame = z.object({ t: z.number(), data: z.string().max(600_000), w: z.number().int().min(1).max(4096).optional(), h: z.number().int().min(1).max(4096).optional(), label: z.string().max(20).optional() })
export const ChatRequest = z.object({
  requestId: z.string().min(6).max(80),
  mode: z.enum(['chat', 'auto']).default('chat'),
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(20_000) })).min(1).max(40),
  context: z.object({ edit: z.string().max(60_000), words: z.string().max(200_000).optional(), segments: z.string().max(100_000).optional() }),
  meta: z.object({
    duration: z.number().min(0).max(6 * 3600),
    words: z.number().int().min(0),
    ids: z.array(z.string().max(64)).max(2000),
    images: z.array(z.string().max(64)).max(200),
    clips: z.number().int().min(0),
    hasMusic: z.boolean(),
  }),
  frames: z.array(Frame).max(64).default([]),
  closer: z.object({ ranges: z.string().max(400) }).optional(), // frames are a look-closer answer
  refs: z.array(z.string().regex(/^data:image\/(png|jpeg|webp|gif);base64,/).max(6_000_000)).max(4).default([]),
})

// failures that a stronger model would not fix: the plan needs something the edit doesn't have
const CONTEXT_ERRORS = /no item with id|no transcript|no music|no uploaded picture|one clip/

/** Rough tokens: text ~3 chars a token (Claude 4.7+ tokenizer), images per 28 px patch. */
const textTokens = (s) => Math.ceil(s.length / 3)
const imageTokens = (im) => Math.ceil((im.w || 512) / 28) * Math.ceil((im.h || 288) / 28)

function pick(list, n) {
  if (list.length <= n) return list
  return Array.from({ length: n }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / n)])
}

export async function runChat(input, { provider, providerName = provider?.name ?? 'unknown', log = () => {} }) {
  const body = ChatRequest.parse(input)
  const history = body.messages.slice(-12)
  while (history.length && history[0].role !== 'user') history.shift()
  const last = history[history.length - 1]
  if (!last || last.role !== 'user') throw new ProviderError('the last message must be from the user', { status: 400, kind: 'bad_request' })

  const r = route({ text: last.content, mode: body.mode, refs: body.refs.length, hasTranscript: body.meta.words > 0 })

  // ---- context, only what this route needs ----
  let level = r.transcript
  if (level === 'words' && (!body.context.words || body.meta.words > 3000)) level = body.context.segments ? 'segments' : 'none'
  if (level === 'segments' && !body.context.segments) level = 'none'
  const transcriptText = () =>
    level === 'words' ? `Transcript (index:word@seconds, | marks a pause):\n${body.context.words}` : level === 'segments' ? `Transcript by sentence ([first-last word index] start-end: text):\n${body.context.segments}` : body.meta.words ? `Transcript: ${body.meta.words} words (not included; ask a question if you need the words).` : ''
  const context = () => `<current_edit>\n${body.context.edit}\n${transcriptText()}\n</current_edit>`

  const frameCap = body.closer ? LIMITS.maxCloseFrames : Math.min(LIMITS.maxFrames, r.frames + (r.playhead ? 1 : 0))
  let frames = body.closer ? pick(body.frames, frameCap) : [...pick(body.frames.filter((f) => f.label !== 'playhead'), r.frames), ...(r.playhead ? body.frames.filter((f) => f.label === 'playhead').slice(0, 1) : [])]
  frames = frames.slice(0, Math.max(0, frameCap))
  const images = () => [
    ...frames.map((f) => ({ caption: `Frame at ${f.t.toFixed(2)}s${f.label === 'playhead' ? ' (where the playhead is now)' : ''}`, mediaType: 'image/jpeg', data: f.data, w: f.w, h: f.h })),
    ...body.refs.map((d) => {
      const [, mediaType, data] = d.match(/^data:(image\/[a-z]+);base64,(.*)$/s)
      return { caption: 'Reference image attached by the user (not part of the video):', mediaType, data, w: 1280, h: 720 }
    }),
  ]

  const question = () =>
    [
      body.closer ? `You asked to look closer: the frames from ${body.closer.ranges} are attached. Now make the edit (no more view_frames unless really needed).` : '',
      `Request: ${last.content}`,
      `Workflow notes: ${WORKFLOW[r.workflow]}`,
    ]
      .filter(Boolean)
      .join('\n\n')

  // ---- keep the estimated cost under the per-request cap: fewer frames, then a lighter transcript ----
  const tier0 = r.tier
  const estimate = (model, maxTokens) => {
    const p = priceOf(model)
    if (!p) return 0
    const inTok = textTokens(SYSTEM + TOOL_DESCRIPTION + context() + question() + history.map((m) => m.content).join('')) + images().reduce((s, im) => s + imageTokens(im), 0)
    return (inTok * p.in + maxTokens * 0.35 * p.out) / 1e6
  }
  const maxTokensFor = (tier) => (body.mode === 'auto' ? LIMITS.maxTokens.auto : LIMITS.maxTokens[tier])
  const trimmed = []
  while (estimate(MODELS[tier0], maxTokensFor(tier0)) > LIMITS.maxCostPerRequest) {
    if (frames.length > 4) frames = pick(frames, Math.floor(frames.length / 2)), trimmed.push('frames')
    else if (level === 'words' && body.context.segments) (level = 'segments'), trimmed.push('transcript')
    else throw new ProviderError('This request is too big for one go. Try a shorter part of the video.', { status: 413, kind: 'too_big' })
  }

  // ---- call, check, repair, escalate ----
  let calls = 0
  const usage = { cost: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, images: 0, calls: 0 }
  const call = async (tier, extra = '', attempt = 'first') => {
    const model = tier === 'fallback' ? MODELS.fallback : MODELS[tier]
    const effort = tier === 'fallback' ? EFFORT.fallback : body.mode === 'auto' ? EFFORT.auto : EFFORT[tier]
    const ims = images()
    const t0 = Date.now()
    calls++
    try {
      const res = await provider.call({
        model,
        system: SYSTEM,
        history: history.slice(0, -1),
        context: context(),
        images: ims,
        question: question() + (extra ? `\n\n${extra}` : ''),
        maxTokens: tier === 'fallback' ? maxTokensFor('main') : maxTokensFor(tier),
        effort,
        timeoutMs: body.mode === 'auto' ? LIMITS.timeoutMs.auto : LIMITS.timeoutMs.chat,
      })
      const cost = costOf(res.model || model, res.usage)
      for (const k of ['input', 'output', 'cacheRead', 'cacheWrite']) usage[k] += res.usage[k]
      usage.cost += cost ?? 0
      usage.images += ims.length
      usage.calls++
      log({ requestId: body.requestId, provider: providerName, model: res.model || model, tier, workflow: r.workflow, ...res.usage, images: ims.length, cost, ms: Date.now() - t0, ok: true, attempt: attempt === 'first' ? undefined : attempt, stop: res.stop, trimmed: trimmed.length ? trimmed : undefined })
      return res
    } catch (e) {
      log({ requestId: body.requestId, provider: providerName, model, tier, workflow: r.workflow, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, images: ims.length, cost: 0, ms: Date.now() - t0, ok: false, error: e.kind || e.message, attempt: attempt === 'first' ? undefined : attempt })
      throw e
    }
  }

  let tier = tier0
  let res = await call(tier)
  if (res.stop === 'refusal') return done({ reply: "I can't help with that one.", steps: [], check: null })

  let check = checkPlan(res.steps, body.meta, { mode: body.mode })
  let reply = res.text

  // a cheap model that produced nothing usable on a real request gets one go on the main model
  const reasoningErrors = (c) => c.errors.filter((e) => !CONTEXT_ERRORS.test(e.error))
  if (tier === 'simple' && ((res.toolCalled && reasoningErrors(check).length && !check.steps.length) || (!res.toolCalled && !res.text))) {
    tier = 'main'
    res = await call('main', '', 'escalated')
    check = checkPlan(res.steps, body.meta, { mode: body.mode })
    reply = res.text
  }

  // repair: send back only the invalid steps, once
  if (check.errors.length && LIMITS.maxRepairs > 0) {
    const broken = check.errors.map((e) => ({ ...e, raw: res.steps[e.step] }))
    const fixable = broken.filter((e) => !CONTEXT_ERRORS.test(e.error))
    if (fixable.length) {
      const extra = `Your edit_video call had invalid steps; the valid ones are already accepted:\n${describeErrors(fixable)}\nThe invalid steps were:\n${JSON.stringify(fixable.map((e) => e.raw))}\nCall edit_video with corrected versions of ONLY these steps (or none if they can't be done), and no text.`
      let fix = await call(tier, extra, 'repair')
      let fixed = checkPlan(fix.steps, body.meta, { mode: body.mode })
      // still wrong on the main model, and not for lack of context: one try on the strongest model
      if (fixed.errors.some((e) => !CONTEXT_ERRORS.test(e.error)) && tier === 'main' && MODELS.fallback && MODELS.fallback !== MODELS.main) {
        fix = await call('fallback', extra, 'fallback')
        fixed = checkPlan(fix.steps, body.meta, { mode: body.mode })
      }
      const merged = checkPlan([...check.steps, ...fixed.steps], body.meta, { mode: body.mode })
      // broken steps the repair did not replace stay reported as skipped
      const unresolved = check.errors.filter((e) => CONTEXT_ERRORS.test(e.error)).concat(fixed.steps.length ? fixed.errors : fixable)
      check = { ...merged, errors: unresolved, notes: [...check.notes, ...merged.notes] }
    }
  }

  if (res.stop === 'max_tokens' && !check.steps.length) {
    return done({ reply: 'That edit was too big to finish in one go. Try a shorter part of the video, or ask for one kind of change at a time.', steps: [], check })
  }
  return done({ reply: reply || (check.steps.length ? 'Done.' : ''), steps: check.steps, check })

  function done({ reply, steps, check }) {
    return {
      reply,
      steps,
      issues: check?.errors.map((e) => `Step ${e.step + 1} skipped: ${e.error}`) ?? [],
      notes: check?.notes ?? [],
      confirm: check?.confirm ?? null,
      route: { tier, workflow: r.workflow, reason: r.reason, models: [...new Set([MODELS[tier0], tier !== tier0 ? MODELS[tier] : null].filter(Boolean))] },
      usage: { ...usage, cost: Math.round(usage.cost * 1e5) / 1e5 },
    }
  }
}
