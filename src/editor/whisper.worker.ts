// Speech to text in the browser with word timings. The model downloads once and is cached by the browser.
import { pipeline, env, Tensor } from '@huggingface/transformers'

env.allowLocalModels = false

// base is small and good at English; small is needed for most other languages (and tells no/sv/da apart)
const BASE = 'onnx-community/whisper-base_timestamped'
const SMALL = 'onnx-community/whisper-small_timestamped'
const loaded = new Map<string, any>()

async function load(name: string) {
  if (loaded.has(name)) return loaded.get(name)
  const adapter = typeof navigator !== 'undefined' && 'gpu' in navigator ? await (navigator as any).gpu?.requestAdapter?.() : null
  const webgpu = !!adapter
  const f16 = !!adapter?.features?.has?.('shader-f16')
  const progress = (p: any) => {
    if (p.status === 'progress' && p.file?.endsWith('.onnx')) self.postMessage({ type: 'progress', value: p.progress / 100 })
  }
  // int8 weights are slow on WebGPU: use fp16 where the GPU has it, else fp32 encoder + 4-bit decoder
  const gpuDtype =
    name === BASE
      ? { encoder_model: 'fp32', decoder_model_merged: 'q4' }
      : f16
        ? { encoder_model: 'fp32', decoder_model_merged: 'q4f16' } // fp16 encoder overflows into garbage
        : { encoder_model: 'fp32', decoder_model_merged: 'q4' }
  let asr
  try {
    asr = await pipeline('automatic-speech-recognition', name, { device: webgpu ? 'webgpu' : 'wasm', dtype: webgpu ? gpuDtype : 'q8', progress_callback: progress } as any)
  } catch {
    asr = await pipeline('automatic-speech-recognition', name, { device: 'wasm', dtype: 'q8', progress_callback: progress } as any)
  }
  loaded.set(name, asr)
  return asr
}

const SR = 16000

/** The loudest 30 s, where the speech most likely is. */
function loudest(audio: Float32Array) {
  const win = SR * 30
  if (audio.length <= win) return audio
  const secs = Math.floor(audio.length / SR)
  const e = new Float64Array(secs)
  for (let s = 0; s < secs; s++) for (let i = s * SR; i < (s + 1) * SR; i += 4) e[s] += audio[i] * audio[i]
  let best = 0
  let sum = 0
  let bestSum = -1
  for (let s = 0; s < secs; s++) {
    sum += e[s] - (s >= 30 ? e[s - 30] : 0)
    if (s >= 29 && sum > bestSum) (bestSum = sum), (best = s - 29)
  }
  return audio.subarray(best * SR, best * SR + win)
}

/** Whisper's own language guess: one decoder step from <|startoftranscript|>, best language token wins. */
async function detectLanguage(asr: any, audio: Float32Array): Promise<string> {
  const model = asr.model
  const cfg = model.generation_config
  const langToId: Record<string, number> = cfg.lang_to_id ?? {}
  const { input_features } = await asr.processor(loudest(audio))
  const sot = cfg.decoder_start_token_id
  const out = await model({ input_features, decoder_input_ids: new Tensor('int64', BigInt64Array.from([BigInt(sot)]), [1, 1]) })
  const logits = out.logits.data as Float32Array
  const vocab = out.logits.dims.at(-1)
  const row = logits.subarray(logits.length - vocab)
  let best = 'en'
  let bestV = -Infinity
  for (const [tok, idx] of Object.entries(langToId)) {
    if (row[idx] > bestV) (bestV = row[idx]), (best = tok.replace(/[<|>]/g, ''))
  }
  // Whisper knows Bokmål far better than Nynorsk, and Norwegians mostly speak Bokmål-like dialects on video
  return best === 'nn' ? 'no' : best
}

self.onmessage = async (e: MessageEvent) => {
  const { audio, id, language: forced } = e.data as { audio: Float32Array; id: string; language?: string | null }
  try {
    self.postMessage({ type: 'status', text: 'Loading speech model' })
    let model = await load(BASE)
    let language = forced || 'en'
    if (!forced) {
      self.postMessage({ type: 'status', text: 'Detecting the language' })
      try {
        language = await detectLanguage(model, audio)
      } catch (err) {
        console.warn('[whisper] language detection failed, using English', err)
      }
    }
    if (language !== 'en') {
      self.postMessage({ type: 'status', text: 'Loading the multilingual speech model' })
      try {
        model = await load(SMALL)
        // the bigger model is much better at close languages (Norwegian vs Swedish vs Danish)
        if (!forced) language = await detectLanguage(model, audio).catch(() => language)
      } catch (err) {
        console.warn('[whisper] small model failed, staying on base', err)
      }
    }
    self.postMessage({ type: 'status', text: 'Listening to your video' })
    const out = await model(audio, { return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5, language, task: 'transcribe' })
    const chunks = (out.chunks ?? []).map((c: any) => ({ text: String(c.text).trim(), start: c.timestamp[0], end: c.timestamp[1] }))
    self.postMessage({ type: 'done', id, chunks, language })
  } catch (err: any) {
    self.postMessage({ type: 'error', id, message: err?.message ?? String(err) })
  }
}
