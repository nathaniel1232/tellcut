// Dev only, no API key: TELLCUT_BRIDGE=1 writes each model call to .bridge/<id>/request.md and waits for a
// person (or a Claude Code session) to write response.json as {"reply": string, "steps": [...]}.
// It plugs in as a provider, so bridge answers go through the same checks as real model answers.
import fs from 'node:fs'
import path from 'node:path'
import { TOOL_DESCRIPTION } from './prompts.mjs'
import { ProviderError } from './providers.mjs'

export function bridgeProvider(dir) {
  return {
    name: 'bridge',
    async call({ model, system, history, context, images, question, timeoutMs }) {
      const id = new Date().toISOString().replace(/[:.]/g, '-')
      const d = path.join(dir, id)
      fs.mkdirSync(d, { recursive: true })
      const files = images.map((im, i) => {
        const name = `image-${String(i).padStart(2, '0')}.${im.mediaType.split('/')[1].replace('jpeg', 'jpg')}`
        fs.writeFileSync(path.join(d, name), Buffer.from(im.data, 'base64'))
        return `${name}: ${im.caption}`
      })
      const out = path.join(d, 'response.json')
      fs.writeFileSync(
        path.join(d, 'request.md'),
        [
          `# Tellcut request ${id} (model it would use: ${model})`,
          `Answer by writing ${out} as {"reply": string, "steps": [...]}.`,
          '## System', system, '## Tool', TOOL_DESCRIPTION,
          '## Earlier turns', ...history.map((m) => `${m.role}: ${m.content}`),
          '## Images', ...(files.length ? files : ['none']),
          '## Context', context, '## Message', question,
        ].join('\n\n'),
      )
      console.log(`[bridge] waiting for ${out}`)
      const until = Date.now() + Math.max(timeoutMs, 30 * 60_000)
      while (Date.now() < until) {
        if (fs.existsSync(out)) {
          const j = JSON.parse(fs.readFileSync(out, 'utf8'))
          const steps = Array.isArray(j.steps) ? j.steps : Array.isArray(j.ops) ? j.ops : []
          return { text: String(j.reply ?? ''), steps, toolCalled: steps.length > 0, stop: 'end', model: 'bridge', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }
        }
        await new Promise((r) => setTimeout(r, 1000))
      }
      throw new ProviderError('bridge timeout', { status: 504, kind: 'timeout' })
    },
  }
}
