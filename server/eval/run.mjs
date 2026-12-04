// Model benchmark: the same Tellcut requests, scored the same way, for any provider/model.
// Spends real API money, so it asks for --yes after printing an estimate.
//
//   node --env-file=.env server/eval/run.mjs                         # configured models, all cases
//   node --env-file=.env server/eval/run.mjs --model claude-haiku-5-5 # one model on every tier
//   node --env-file=.env server/eval/run.mjs --only tiktok,behind --repeat 2 --yes
//
// Writes a JSON report to .usage/eval-<time>.json and prints a table.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PROVIDER, MODELS, keyPresent, priceOf } from '../ai/config.mjs'
import { makeProvider } from '../ai/providers.mjs'
import { runChat } from '../ai/pipeline.mjs'
import { FIXTURES } from './fixtures.mjs'
import { CASES } from './cases.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const arg = (k) => {
  const i = args.indexOf(`--${k}`)
  return i >= 0 ? args[i + 1] : undefined
}
const only = arg('only')?.split(',')
const repeat = Math.max(1, Number(arg('repeat')) || 1)
const forced = arg('model')
if (forced) MODELS.simple = MODELS.main = MODELS.fallback = forced

if (!keyPresent()) {
  console.error(`No key for AI_PROVIDER=${PROVIDER}. Put it in .env (never in code), then run with --env-file=.env.`)
  process.exit(1)
}

const cases = CASES.filter((c) => !only || only.some((o) => c.id.includes(o)))
const runs = cases.length * repeat
const p = priceOf(MODELS.main)
const est = p ? runs * ((15_000 * p.in + 2_500 * p.out) / 1e6) : null
console.log(`${runs} requests on ${PROVIDER} (simple ${MODELS.simple}, main ${MODELS.main}, fallback ${MODELS.fallback}).`)
console.log(`Estimated cost: ${est == null ? 'unknown (no price for this model)' : `about $${est.toFixed(2)} at most`}.`)
if (!args.includes('--yes')) {
  console.log('Add --yes to run it.')
  process.exit(0)
}

const provider = makeProvider(PROVIDER)
const rows = []
for (const c of cases) {
  for (let k = 0; k < repeat; k++) {
    const fx = FIXTURES[c.fixture]
    const calls = []
    const t0 = Date.now()
    let out = null
    let error = null
    try {
      out = await runChat(
        {
          requestId: `eval-${c.id}-${k}-${Date.now()}`,
          mode: c.mode ?? 'chat',
          messages: [{ role: 'user', content: c.text }],
          context: fx.context,
          meta: fx.meta,
          frames: [],
        },
        { provider, providerName: PROVIDER, log: (e) => calls.push(e) },
      )
    } catch (e) {
      error = e.kind || e.message
    }
    const score = out ? c.score(out, fx) : { pass: false, why: ['request failed: ' + error] }
    const valid = out ? out.steps.length / Math.max(1, out.steps.length + out.issues.length) : 0
    rows.push({
      case: c.id,
      lang: c.lang,
      pass: score.pass,
      why: score.why,
      steps: out?.steps.length ?? 0,
      invalid: out?.issues.length ?? 0,
      valid: +valid.toFixed(2),
      calls: calls.length,
      models: [...new Set(calls.map((x) => x.model))],
      cost: +(out?.usage.cost ?? 0).toFixed(5),
      ms: Date.now() - t0,
      reply: out?.reply?.slice(0, 200),
      plan: out?.steps,
    })
    const r = rows[rows.length - 1]
    console.log(`${r.pass ? 'PASS' : 'FAIL'} ${c.id.padEnd(22)} ${String(r.steps).padStart(3)} steps ${r.invalid} invalid  $${r.cost.toFixed(4)}  ${(r.ms / 1000).toFixed(1)}s  ${r.why.join('; ')}`)
  }
}

const sum = (f) => rows.reduce((s, r) => s + f(r), 0)
const total = {
  provider: PROVIDER,
  models: MODELS,
  passRate: +(sum((r) => (r.pass ? 1 : 0)) / rows.length).toFixed(3),
  validStepRate: +(sum((r) => r.valid) / rows.length).toFixed(3),
  avgSteps: +(sum((r) => r.steps) / rows.length).toFixed(1),
  avgCost: +(sum((r) => r.cost) / rows.length).toFixed(5),
  totalCost: +sum((r) => r.cost).toFixed(4),
  avgSeconds: +(sum((r) => r.ms) / rows.length / 1000).toFixed(1),
}
console.log('\n', total)
const dir = path.join(here, '..', '..', '.usage')
fs.mkdirSync(dir, { recursive: true })
const file = path.join(dir, `eval-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
fs.writeFileSync(file, JSON.stringify({ total, rows }, null, 2))
console.log(`Report: ${file}`)
