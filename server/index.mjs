// Tellcut API: /api/chat turns a request plus the current edit into checked edit steps.
// In production it also serves the built site from dist/.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ZodError } from 'zod'
import { PROVIDER, MODELS, LIMITS, keyPresent } from './ai/config.mjs'
import { makeProvider, ProviderError } from './ai/providers.mjs'
import { bridgeProvider } from './ai/bridge.mjs'
import { runChat } from './ai/pipeline.mjs'
import { checkLimits, addCost, clientKey, record, summary } from './ai/usage.mjs'

const PROD = process.env.NODE_ENV === 'production'
const PORT = Number(process.env.API_PORT || (PROD ? process.env.PORT : 0) || 8797)
const here = path.dirname(fileURLToPath(import.meta.url))
const dist = path.join(here, '..', 'dist')

const hasKey = keyPresent()
const BRIDGE = !hasKey && process.env.TELLCUT_BRIDGE === '1' && !PROD
const provider = hasKey ? makeProvider(PROVIDER) : BRIDGE ? bridgeProvider(path.join(here, '..', '.bridge')) : null
const aiOn = Boolean(provider)

// the same request id twice (a client retry) gets the first answer, never a second model call
const answers = new Map() // requestId -> { at, promise }
setInterval(() => {
  const cut = Date.now() - 10 * 60_000
  for (const [k, v] of answers) if (v.at < cut) answers.delete(k)
}, 60_000).unref()

function send(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(data))
}

async function readJson(req, limit) {
  let size = 0
  const chunks = []
  for await (const c of req) {
    size += c.length
    if (size > limit) throw Object.assign(new Error('too_large'), { status: 413 })
    chunks.push(c)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw Object.assign(new Error('bad_json'), { status: 400 })
  }
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webm': 'video/webm', '.task': 'application/octet-stream' }

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  try {
    if (url.pathname === '/api/health') return send(res, 200, { ai: aiOn, mode: hasKey ? 'live' : BRIDGE ? 'bridge' : 'basic' })

    // usage totals: dev, or with the admin token in production
    if (url.pathname === '/api/usage') {
      const token = process.env.ADMIN_TOKEN
      if (PROD && (!token || req.headers['x-admin-token'] !== token)) return send(res, 404, { error: 'not_found' })
      return send(res, 200, summary({ days: Math.min(90, Number(url.searchParams.get('days')) || 7) }))
    }

    // dev only: save a rendered frame for checking the look
    if (url.pathname === '/api/dev/snapshot' && req.method === 'POST' && !PROD) {
      const { name, data } = await readJson(req, 20e6)
      const dir = process.env.TELLCUT_SNAP_DIR || path.join(here, '..', '.snapshots')
      fs.mkdirSync(dir, { recursive: true })
      const file = path.join(dir, path.basename(String(name)).replace(/[^\w.-]/g, '_'))
      fs.writeFileSync(file, Buffer.from(String(data).split(',').pop(), 'base64'))
      return send(res, 200, { file })
    }

    if (url.pathname === '/api/chat' && req.method === 'POST') {
      if (!aiOn) return send(res, 503, { error: 'no_key' })
      const body = await readJson(req, LIMITS.bodyBytes)
      const id = typeof body?.requestId === 'string' ? body.requestId : null
      if (id && answers.has(id)) return send(res, 200, await answers.get(id).promise)
      const who = clientKey(req)
      if (!BRIDGE) {
        const blocked = checkLimits(who)
        if (blocked) return send(res, blocked.status, { error: blocked.error, message: blocked.message })
      }
      const promise = runChat(body, { provider, providerName: provider.name, log: record }).then((out) => {
        addCost(who, out.usage.cost)
        return out
      })
      if (id) answers.set(id, { at: Date.now(), promise })
      try {
        return send(res, 200, await promise)
      } catch (e) {
        if (id) answers.delete(id) // a failed attempt may be retried
        throw e
      }
    }

    if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'not_found' })

    // static files for production
    if (fs.existsSync(dist)) {
      let file = path.join(dist, path.normalize(decodeURIComponent(url.pathname)))
      if (!file.startsWith(dist + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html')
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' })
      return fs.createReadStream(file).pipe(res)
    }
    send(res, 404, { error: 'not_found' })
  } catch (e) {
    if (e instanceof ZodError) return send(res, 400, { error: 'bad_request', message: 'The request was not in the expected shape.' })
    if (e instanceof ProviderError) {
      if (e.kind === 'too_big') return send(res, 413, { error: 'too_big', message: e.message })
      console.error('[chat]', e.kind, e.message)
      const status = e.kind === 'rate_limited' ? 429 : e.kind === 'timeout' ? 504 : e.kind === 'bad_request' && e.status === 400 ? 400 : 502
      return send(res, status, { error: e.kind === 'timeout' ? 'timeout' : e.kind === 'rate_limited' ? 'busy' : 'assistant_failed' })
    }
    if (e?.status === 413) return send(res, 413, { error: 'too_large', message: 'That request is too large.' })
    if (e?.status === 400) return send(res, 400, { error: 'bad_request' })
    console.error('[server]', e)
    send(res, 500, { error: 'server_error' })
  }
})

process.on('unhandledRejection', (e) => console.error('[unhandled]', e))

server.listen(PORT, () => {
  const mode = hasKey ? `live: ${PROVIDER} (simple ${MODELS.simple}, main ${MODELS.main}, fallback ${MODELS.fallback})` : BRIDGE ? 'bridge mode: answer requests in .bridge/' : 'basic mode: set ANTHROPIC_API_KEY (or AI_PROVIDER=openai + OPENAI_API_KEY) in .env'
  console.log(`Tellcut API on http://localhost:${PORT} (assistant ${mode})`)
})
