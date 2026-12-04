// Usage log (one JSON line per model call, no video content), per-client limits, and a summary.
// Clients are keyed by a hash of their IP until accounts exist; swap clientKey() for the user id then.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { LIMITS } from './config.mjs'

const dir = process.env.AI_USAGE_DIR || path.join(path.dirname(new URL(import.meta.url).pathname), '..', '..', '.usage')
const file = path.join(dir, 'usage.jsonl')
let dirReady = false

export function clientKey(req) {
  const ip = (process.env.TRUST_PROXY === '1' && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket?.remoteAddress || 'unknown'
  return crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16)
}

/* ---------- limits ---------- */

const day = () => new Date().toISOString().slice(0, 10)
const clients = new Map() // key -> { day, count, cost, recent: number[] }

function bucket(key) {
  let b = clients.get(key)
  if (!b || b.day !== day()) {
    b = { day: day(), count: 0, cost: 0, recent: [] }
    clients.set(key, b)
  }
  return b
}

/** null when the request may go ahead, otherwise { status, error, message }. */
export function checkLimits(key, now = Date.now()) {
  const b = bucket(key)
  b.recent = b.recent.filter((t) => now - t < 60_000)
  if (b.recent.length >= LIMITS.perMinute) return { status: 429, error: 'rate_limited', message: 'Too many requests in a minute. Wait a moment and try again.' }
  if (b.count >= LIMITS.perDay) return { status: 429, error: 'limit_reached', message: "You've reached today's assistant limit. It resets tomorrow." }
  if (b.cost >= LIMITS.costPerDay) return { status: 429, error: 'limit_reached', message: "You've reached today's assistant limit. It resets tomorrow." }
  b.recent.push(now)
  b.count++
  return null
}

export function addCost(key, usd) {
  if (usd > 0) bucket(key).cost += usd
}

/* ---------- log ---------- */

export function record(entry) {
  const line = { at: new Date().toISOString(), ...entry }
  const cost = line.cost == null ? 'unknown' : `$${line.cost.toFixed(4)}`
  console.log(
    `[ai] ${line.requestId} ${line.provider}/${line.model} ${line.tier}/${line.workflow} in=${line.input}+${line.cacheRead}c out=${line.output} img=${line.images} ${cost} ${line.ms}ms ${line.ok ? 'ok' : 'fail:' + line.error}${line.attempt ? ' attempt=' + line.attempt : ''}`,
  )
  if (process.env.NODE_ENV === 'test') return
  try {
    if (!dirReady) fs.mkdirSync(dir, { recursive: true }), (dirReady = true)
    fs.appendFileSync(file, JSON.stringify(line) + '\n')
  } catch (e) {
    console.warn('[ai] could not write usage log:', e.message)
  }
}

/** Totals per day and per model from the log (for /api/usage and future plan limits). */
export function summary({ days = 7 } = {}) {
  if (!fs.existsSync(file)) return { days: [], models: {} }
  const since = new Date(Date.now() - days * 864e5).toISOString()
  const byDay = {}
  const models = {}
  for (const l of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!l) continue
    let e
    try {
      e = JSON.parse(l)
    } catch {
      continue
    }
    if (e.at < since) continue
    const d = (byDay[e.at.slice(0, 10)] ??= { calls: 0, failed: 0, cost: 0, input: 0, output: 0, cacheRead: 0, images: 0 })
    const m = (models[e.model] ??= { calls: 0, cost: 0, avgMs: 0 })
    d.calls++
    if (!e.ok) d.failed++
    d.cost += e.cost || 0
    d.input += e.input || 0
    d.output += e.output || 0
    d.cacheRead += e.cacheRead || 0
    d.images += e.images || 0
    m.avgMs = (m.avgMs * m.calls + (e.ms || 0)) / (m.calls + 1)
    m.calls++
    m.cost += e.cost || 0
  }
  return { days: Object.entries(byDay).map(([date, v]) => ({ date, ...v })), models }
}
