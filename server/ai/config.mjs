// All AI settings in one place, read from the environment. Model ids live only here and in .env.
// Prices: USD per million tokens, from the providers' official pricing pages (checked 2026-12-04).

const env = process.env
const num = (v, d) => (v != null && v !== '' && isFinite(+v) ? +v : d)

export const PROVIDER = (env.AI_PROVIDER || 'anthropic').toLowerCase()

const DEFAULT_MODELS = {
  anthropic: { simple: 'claude-haiku-5-5', main: 'claude-sonnet-5-5', fallback: 'claude-opus-5-5' },
  openai: { simple: 'gpt-6-luna', main: 'gpt-6.2-sol', fallback: 'gpt-6.2-astra' },
}

export const MODELS = {
  simple: env.AI_SIMPLE_MODEL || DEFAULT_MODELS[PROVIDER]?.simple,
  main: env.AI_MAIN_MODEL || env.TELLCUT_MODEL || DEFAULT_MODELS[PROVIDER]?.main,
  fallback: env.AI_FALLBACK_MODEL || DEFAULT_MODELS[PROVIDER]?.fallback,
}

// input, output, cached read, cache write (5 min). `over` = prices above a prompt-size threshold.
const PRICES = {
  'claude-haiku-5-5': { in: 0.1, out: 0.5, cacheRead: 0.01, cacheWrite: 0.125, over: { tokens: 100_000, in: 0.5, out: 2.5, cacheRead: 0.05, cacheWrite: 0.625 } },
  'claude-sonnet-5-5': { in: 2, out: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-opus-5-5': { in: 4, out: 20, cacheRead: 0.2, cacheWrite: 5 },
  'gpt-6-luna': { in: 0.1, out: 0.5, cacheRead: 0.01, cacheWrite: 0.125, over: { tokens: 272_000, in: 0.2, out: 0.75, cacheRead: 0.02, cacheWrite: 0.25 } },
  'gpt-6.2-sol': { in: 2, out: 10, cacheRead: 0.1, cacheWrite: 2.5, over: { tokens: 272_000, in: 4, out: 15, cacheRead: 0.2, cacheWrite: 5 } },
  'gpt-6.2-astra': { in: 8, out: 40, cacheRead: 0.4, cacheWrite: 10, over: { tokens: 272_000, in: 16, out: 60, cacheRead: 0.8, cacheWrite: 20 } },
}
// extra or corrected prices without a code change: AI_PRICES='{"model-id":{"in":1,"out":5}}'
try {
  Object.assign(PRICES, JSON.parse(env.AI_PRICES || '{}'))
} catch {
  console.warn('[ai] AI_PRICES is not valid JSON; ignored')
}

/** Cost in USD of one call from its token counts. Unknown model = null (logged as unknown). */
export function costOf(model, u) {
  const p0 = PRICES[model]
  if (!p0) return null
  const prompt = (u.input || 0) + (u.cacheRead || 0) + (u.cacheWrite || 0)
  const p = p0.over && prompt > p0.over.tokens ? { ...p0, ...p0.over } : p0
  return ((u.input || 0) * p.in + (u.output || 0) * p.out + (u.cacheRead || 0) * (p.cacheRead ?? p.in) + (u.cacheWrite || 0) * (p.cacheWrite ?? p.in)) / 1e6
}
export const priceOf = (model) => PRICES[model] ?? null

export const LIMITS = {
  maxTokens: { simple: num(env.AI_MAX_OUTPUT_SIMPLE, 2_000), main: num(env.AI_MAX_OUTPUT_MAIN, 12_000), auto: num(env.AI_MAX_OUTPUT_AUTO, 24_000) },
  maxFrames: num(env.AI_MAX_FRAMES, 24), // overview frames per request
  maxCloseFrames: num(env.AI_MAX_CLOSE_FRAMES, 32), // frames after the assistant asks to look closer
  maxCostPerRequest: num(env.AI_MAX_COST_PER_REQUEST, 0.3), // estimated before the call; context is trimmed to fit
  maxRetries: num(env.AI_MAX_RETRIES, 2), // network retries inside the SDK
  maxRepairs: num(env.AI_MAX_REPAIRS, 1), // rounds that fix invalid steps
  timeoutMs: { chat: num(env.AI_TIMEOUT_MS, 90_000), auto: num(env.AI_TIMEOUT_AUTO_MS, 240_000) },
  perMinute: num(env.AI_RATE_PER_MINUTE, 12), // requests per client per minute
  perDay: num(env.AI_DAILY_REQUESTS, 300), // requests per client per day
  costPerDay: num(env.AI_DAILY_COST, 3), // USD per client per day
  bodyBytes: num(env.AI_MAX_BODY_MB, 16) * 1e6,
}

// effort per tier and workflow (lower = fewer thinking tokens)
export const EFFORT = {
  simple: env.AI_EFFORT_SIMPLE || 'low',
  main: env.AI_EFFORT_MAIN || 'low',
  auto: env.AI_EFFORT_AUTO || 'medium',
  fallback: env.AI_EFFORT_FALLBACK || 'medium',
}

export function keyPresent() {
  if (PROVIDER === 'anthropic') return Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN)
  if (PROVIDER === 'openai') return Boolean(env.OPENAI_API_KEY)
  return false
}
