import { waitForAudio } from './media'
import type { Word } from './project'

let worker: Worker | null = null

export async function transcribe(
  mediaId: string,
  onStatus: (text: string, progress?: number) => void,
  language: string | null = null,
): Promise<{ words: Word[]; language: string }> {
  const audio = await waitForAudio(mediaId)
  if (!audio) throw new Error('This clip has no audio to transcribe.')
  worker ??= new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' })
  const w = worker
  return new Promise((resolve, reject) => {
    w.onmessage = (e) => {
      const m = e.data
      if (m.type === 'status') onStatus(m.text)
      else if (m.type === 'progress') onStatus('Downloading speech model (first time only)', m.value)
      else if (m.type === 'error') reject(new Error(m.message))
      else if (m.type === 'done') {
        const words: Word[] = []
        for (const c of m.chunks as { text: string; start: number; end: number | null }[]) {
          if (!c.text) continue
          const end = c.end ?? c.start + 0.3
          words.push({ mediaId, text: c.text, start: c.start, end: Math.max(end, c.start + 0.05) })
        }
        resolve({ words: dropHallucinations(words), language: m.language ?? 'en' })
      }
    }
    // copy so the decoded audio stays usable here
    w.postMessage({ audio: audio.slice(), id: mediaId, language })
  })
}

const norm = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** Whisper loops a phrase over noise or music and invents web addresses: keep one copy, drop the rest. */
export function dropHallucinations(words: Word[]): Word[] {
  let out = words.filter((w) => !/www|https?:|^\.[a-z]{2,4}$|\.(com|se|no|dk|org|net)\b/i.test(w.text))
  for (let len = 1; len <= 8; len++) {
    const keep: Word[] = []
    let i = 0
    while (i < out.length) {
      // how many times does the phrase starting here repeat back to back?
      let reps = 1
      while (i + (reps + 1) * len <= out.length && out.slice(i + reps * len, i + (reps + 1) * len).every((w, k) => norm(w.text) === norm(out[i + k].text))) reps++
      const limit = len === 1 ? 3 : 2 // "no no no" is real speech; a sentence three times in a row is not
      if (reps > limit) {
        keep.push(...out.slice(i, i + len))
        i += reps * len
      } else {
        keep.push(out[i])
        i++
      }
    }
    out = keep
  }
  return out
}
