// One interface over the providers: call({ model, system, history, context, images, question, maxTokens, effort, timeoutMs })
// returns { text, steps, stop, usage }. The editor never sees which provider answered.
import Anthropic from '@anthropic-ai/sdk'
import OpenAI from 'openai'
import { LIMITS } from './config.mjs'
import { TOOL_NAME, TOOL_DESCRIPTION, TOOL_SCHEMA } from './prompts.mjs'

export class ProviderError extends Error {
  constructor(message, { status = 502, kind = 'provider', retryable = false } = {}) {
    super(message)
    this.status = status
    this.kind = kind // provider | rate_limited | timeout | auth | bad_request
    this.retryable = retryable
  }
}

/* ---------- Anthropic ---------- */

function anthropicProvider() {
  const client = new Anthropic({ maxRetries: LIMITS.maxRetries })
  // server-side refusal fallback is offered on these models (not on Haiku)
  const hasFallback = (m) => /^claude-(sonnet-5-5|opus-5-5|opus-5|fable)/.test(m)

  return {
    name: 'anthropic',
    async call({ model, system, history, context, images, question, maxTokens, effort, timeoutMs }) {
      const content = [
        // stable for the whole request (and its look-closer rounds): cached
        { type: 'text', text: context, cache_control: { type: 'ephemeral' } },
      ]
      for (const im of images) {
        content.push({ type: 'text', text: im.caption })
        content.push({ type: 'image', source: { type: 'base64', media_type: im.mediaType, data: im.data } })
      }
      content.push({ type: 'text', text: question })
      const params = {
        model,
        max_tokens: maxTokens,
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        tools: [{ name: TOOL_NAME, description: TOOL_DESCRIPTION, input_schema: TOOL_SCHEMA }],
        tool_choice: { type: 'auto' },
        output_config: { effort },
        messages: [...history.map((m) => ({ role: m.role, content: m.content })), { role: 'user', content }],
      }
      let res
      try {
        const opts = { timeout: timeoutMs }
        const stream = hasFallback(model)
          ? client.beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, opts)
          : client.messages.stream(params, opts)
        res = await stream.finalMessage()
      } catch (e) {
        throw mapAnthropicError(e)
      }
      let text = ''
      const steps = []
      let toolCalled = false
      for (const b of res.content) {
        if (b.type === 'text') text += b.text
        if (b.type === 'tool_use' && b.name === TOOL_NAME) {
          toolCalled = true
          if (Array.isArray(b.input?.steps)) steps.push(...b.input.steps)
        }
      }
      const u = res.usage ?? {}
      return {
        text: text.trim(),
        steps,
        toolCalled,
        stop: res.stop_reason === 'max_tokens' ? 'max_tokens' : res.stop_reason === 'refusal' ? 'refusal' : 'end',
        model: res.model || model,
        usage: { input: u.input_tokens || 0, output: u.output_tokens || 0, cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0 },
      }
    },
  }
}

function mapAnthropicError(e) {
  if (e instanceof Anthropic.RateLimitError) return new ProviderError('rate limited by provider', { status: 429, kind: 'rate_limited', retryable: true })
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new ProviderError('provider rejected the key', { status: 503, kind: 'auth' })
  if (e instanceof Anthropic.BadRequestError) return new ProviderError(`provider rejected the request: ${e.message}`, { status: 502, kind: 'bad_request' })
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new ProviderError('provider timed out', { status: 504, kind: 'timeout', retryable: true })
  if (e instanceof Anthropic.APIError) return new ProviderError(`provider error ${e.status ?? ''}`, { status: 502, kind: 'provider', retryable: (e.status ?? 500) >= 500 })
  return new ProviderError(e?.message || 'provider failed', { status: 502 })
}

/* ---------- OpenAI (Responses API) ---------- */

function openaiProvider() {
  const client = new OpenAI({ maxRetries: LIMITS.maxRetries })
  return {
    name: 'openai',
    async call({ model, system, history, context, images, question, maxTokens, effort, timeoutMs }) {
      const content = [{ type: 'input_text', text: context }]
      for (const im of images) {
        content.push({ type: 'input_text', text: im.caption })
        content.push({ type: 'input_image', image_url: `data:${im.mediaType};base64,${im.data}`, detail: 'auto' })
      }
      content.push({ type: 'input_text', text: question })
      let res
      try {
        res = await client.responses.create(
          {
            model,
            instructions: system,
            input: [...history.map((m) => ({ role: m.role, content: m.content })), { role: 'user', content }],
            tools: [{ type: 'function', name: TOOL_NAME, description: TOOL_DESCRIPTION, parameters: TOOL_SCHEMA, strict: false }],
            tool_choice: 'auto',
            reasoning: { effort },
            max_output_tokens: maxTokens,
            store: false, // nothing kept on OpenAI's side
          },
          { timeout: timeoutMs },
        )
      } catch (e) {
        throw mapOpenAIError(e)
      }
      const steps = []
      let toolCalled = false
      for (const item of res.output ?? []) {
        if (item.type === 'function_call' && item.name === TOOL_NAME) {
          toolCalled = true
          try {
            const args = JSON.parse(item.arguments)
            if (Array.isArray(args?.steps)) steps.push(...args.steps)
          } catch {
            /* malformed arguments: no steps; the pipeline treats it as an invalid plan */
          }
        }
      }
      const u = res.usage ?? {}
      const cached = u.input_tokens_details?.cached_tokens || 0
      return {
        text: (res.output_text || '').trim(),
        steps,
        toolCalled,
        stop: res.status === 'incomplete' && res.incomplete_details?.reason === 'max_output_tokens' ? 'max_tokens' : res.incomplete_details?.reason === 'content_filter' ? 'refusal' : 'end',
        model: res.model || model,
        // OpenAI counts cached tokens inside input_tokens
        usage: { input: Math.max(0, (u.input_tokens || 0) - cached), output: u.output_tokens || 0, cacheRead: cached, cacheWrite: u.input_tokens_details?.cache_write_tokens || 0 },
      }
    },
  }
}

function mapOpenAIError(e) {
  if (e instanceof OpenAI.RateLimitError) return new ProviderError('rate limited by provider', { status: 429, kind: 'rate_limited', retryable: true })
  if (e instanceof OpenAI.AuthenticationError || e instanceof OpenAI.PermissionDeniedError) return new ProviderError('provider rejected the key', { status: 503, kind: 'auth' })
  if (e instanceof OpenAI.BadRequestError) return new ProviderError(`provider rejected the request: ${e.message}`, { status: 502, kind: 'bad_request' })
  if (e instanceof OpenAI.APIConnectionTimeoutError) return new ProviderError('provider timed out', { status: 504, kind: 'timeout', retryable: true })
  if (e instanceof OpenAI.APIError) return new ProviderError(`provider error ${e.status ?? ''}`, { status: 502, kind: 'provider', retryable: (e.status ?? 500) >= 500 })
  return new ProviderError(e?.message || 'provider failed', { status: 502 })
}

export function makeProvider(name) {
  if (name === 'anthropic') return anthropicProvider()
  if (name === 'openai') return openaiProvider()
  throw new Error(`Unknown AI_PROVIDER "${name}" (use anthropic or openai)`)
}
