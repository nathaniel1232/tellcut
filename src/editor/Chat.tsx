import { useEffect, useRef, useState } from 'react'
import { Check, Clip, Mic, Send, Spark, Undo, X } from '../icons'
import { askAssistant, autoEdit, checkAI, type ChatTurn } from './ai'
import { runOps } from './ops'
import type { Project } from './project'
import { ed, useEditor } from './store'

type Msg = { id: number; role: 'user' | 'assistant'; text: string; images?: string[]; steps?: string[]; before?: Project; undone?: boolean; error?: boolean }

const SUGGESTIONS = [
  'Make it vertical for TikTok with captions',
  'Remove the ums and uhs',
  'Put a green scanner on the thing that moves',
  'Add a ding going up in pitch on each title',
  'Make it look cinematic',
]

/** Shrink an image to a data URL the assistant can read (long side 1280). */
async function toDataUrl(file: Blob): Promise<string> {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.85)
}

let nextId = 1
const SR: any = typeof window !== 'undefined' ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : null

export default function Chat() {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [images, setImages] = useState<string[]>([])
  const fileInput = useRef<HTMLInputElement>(null)
  const addImages = async (files: Iterable<File>) => {
    const list = [...files].filter((f) => f.type.startsWith('image/')).slice(0, 4)
    const urls = await Promise.all(list.map(toDataUrl))
    setImages((im) => [...im, ...urls].slice(0, 4))
  }
  const [thinking, setThinking] = useState(false)
  const [listening, setListening] = useState(false)
  const [ai, setAi] = useState<boolean | null>(null)
  const hasClips = useEditor((s) => s.project.clips.length > 0)
  const busy = useEditor((s) => s.busy)
  const list = useRef<HTMLDivElement>(null)
  const ta = useRef<HTMLTextAreaElement>(null)
  const rec = useRef<any>(null)

  useEffect(() => {
    checkAI().then(setAi)
  }, [])
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' })
  }, [msgs, thinking, busy])
  useEffect(() => {
    const el = ta.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = Math.min(160, el.scrollHeight) + 'px'
  }, [input])

  async function send(text: string) {
    text = text.trim()
    if (!text || thinking) return
    if (!ed().project.clips.length) {
      setMsgs((m) => [...m, { id: nextId++, role: 'user', text }, { id: nextId++, role: 'assistant', text: 'Add a video first, then tell me what to change. You can drop a file anywhere or use the sample.' }])
      setInput('')
      return
    }
    const refs = images
    const userMsg: Msg = { id: nextId++, role: 'user', text, images: refs.length ? refs : undefined }
    const history: ChatTurn[] = [...msgs, userMsg].filter((m) => !m.error).map((m) => ({ role: m.role, content: m.text + (m.steps?.length ? `\n[Applied: ${m.steps.join('; ')}]` : '') }))
    setMsgs((m) => [...m, userMsg])
    setInput('')
    setImages([])
    setThinking(true)
    try {
      const before = ed().project
      const { reply, ops } = await askAssistant(history, before, ed().time, 'chat', refs)
      setThinking(false)
      const steps = ops.length ? await runOps(ops) : []
      const changed = ed().project !== before
      setMsgs((m) => [...m, { id: nextId++, role: 'assistant', text: reply, steps, before: changed ? before : undefined }])
    } catch (e: any) {
      setThinking(false)
      setMsgs((m) => [...m, { id: nextId++, role: 'assistant', text: 'Something went wrong reaching the assistant. Try again in a moment.', error: true }])
    }
  }

  async function runAuto() {
    if (thinking || !ed().project.clips.length) return
    const note = input.trim()
    setMsgs((m) => [...m, { id: nextId++, role: 'user', text: note ? `Edit it for me. ${note}` : 'Edit it for me' }])
    setInput('')
    setThinking(true)
    const before = ed().project
    try {
      const { reply, steps } = await autoEdit(note, (text) => ed().set({ busy: { text } }))
      setMsgs((m) => [...m, { id: nextId++, role: 'assistant', text: reply, steps, before }])
    } catch (e: any) {
      setMsgs((m) => [...m, { id: nextId++, role: 'assistant', text: e?.message ?? 'The edit failed. Try again.', error: true, before: ed().project !== before ? before : undefined }])
    } finally {
      ed().set({ busy: null })
      setThinking(false)
    }
  }

  function undoMsg(msg: Msg) {
    if (!msg.before) return
    const before = msg.before
    ed().commit(() => before)
    setMsgs((m) => m.map((x) => (x.id === msg.id ? { ...x, undone: true } : x)))
  }

  function toggleMic() {
    if (!SR) return
    if (listening) {
      rec.current?.stop()
      return
    }
    const r = new SR()
    r.lang = navigator.language || 'en-US'
    r.interimResults = true
    r.continuous = false
    let finalText = ''
    r.onresult = (e: any) => {
      let interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript
        else interim += e.results[i][0].transcript
      }
      setInput(finalText + interim)
    }
    r.onend = () => {
      setListening(false)
      if (finalText.trim()) send(finalText)
    }
    r.onerror = () => setListening(false)
    rec.current = r
    r.start()
    setListening(true)
  }

  return (
    <>
      <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-ed-line px-5">
        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-cut text-white">
          <Spark size={15} />
        </div>
        <div className="flex-1">
          <div className="text-sm font-semibold">Assistant</div>
        </div>
        {ai === false && (
          <span className="rounded-full bg-ed-raise px-2.5 py-1 text-[11px] text-ed-mute" title="The full assistant needs a server key. Direct commands still work.">
            Basic mode
          </span>
        )}
      </div>

      <div ref={list} className="ed-scroll min-h-0 flex-1 overflow-y-auto px-5 py-5">
        {msgs.length === 0 && (
          <div className="flex h-full flex-col justify-end">
            <h3 className="font-display text-[22px] font-semibold leading-tight tracking-tight">Tell me what to change.</h3>
            <p className="mt-2 text-sm leading-relaxed text-ed-mute">Type it, or tap Speak and say it. Every change lands on the timeline, so you can tweak or undo it.</p>
            <button
              disabled={!hasClips || thinking}
              onClick={runAuto}
              className="mt-5 flex w-full items-center gap-3 rounded-2xl bg-cut p-4 text-left text-white transition hover:bg-cut-2 disabled:opacity-40"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20">
                <Spark size={18} />
              </span>
              <span>
                <span className="block text-[15px] font-semibold">Edit it for me</span>
                <span className="block text-[12px] text-white/80">Cuts, captions, zooms, callouts and cards in one go</span>
              </span>
            </button>
            <p className="mt-4 text-xs text-ed-dim">Or ask for something specific:</p>
            <div className="mt-2 flex flex-col items-start gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  disabled={!hasClips}
                  onClick={() => send(s)}
                  className="rounded-full border border-ed-line px-3.5 py-1.5 text-left text-[13px] text-ed-text transition hover:border-ed-mute hover:bg-ed-raise disabled:opacity-40"
                >
                  {s}
                </button>
              ))}
            </div>
            {!hasClips && <p className="mt-4 text-xs text-ed-dim">Add a video to try these.</p>}
          </div>
        )}
        <div className="space-y-5">
          {msgs.map((m) =>
            m.role === 'user' ? (
              <div key={m.id} className="flex justify-end">
                <div className="flex max-w-[85%] flex-col items-end gap-1.5">
                  {m.images && (
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {m.images.map((u, i) => (
                        <img key={i} src={u} alt="Reference" className="h-16 rounded-lg border border-ed-line object-cover" />
                      ))}
                    </div>
                  )}
                  <div className="rounded-2xl rounded-br-md bg-ed-text px-4 py-2.5 text-[14px] leading-relaxed text-ed-bg">{m.text}</div>
                </div>
              </div>
            ) : (
              <div key={m.id} className="max-w-[95%]">
                {m.text && <p className={`text-[14px] leading-relaxed ${m.error ? 'text-red-400' : 'text-ed-text'}`}>{m.text}</p>}
                {!!m.steps?.length && (
                  <div className={`mt-2.5 overflow-hidden rounded-xl border border-ed-line ${m.undone ? 'opacity-50' : ''}`}>
                    {m.steps.map((s, i) => (
                      <div key={i} className="flex items-center gap-2.5 border-b border-ed-line px-3 py-2 text-[13px] last:border-b-0">
                        <Check size={14} className={m.undone ? 'text-ed-dim' : 'text-[#46d483]'} />
                        <span className={m.undone ? 'line-through' : ''}>{s}</span>
                      </div>
                    ))}
                    {m.before && (
                      <button
                        disabled={m.undone}
                        onClick={() => undoMsg(m)}
                        className="flex w-full items-center gap-2 bg-ed-raise px-3 py-2 text-[12px] text-ed-mute transition hover:text-ed-text disabled:hover:text-ed-mute"
                      >
                        <Undo size={13} /> {m.undone ? 'Undone' : 'Undo this'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ),
          )}
          {(thinking || (busy && msgs.length > 0)) && <p className="shimmer text-sm">{thinking ? 'Thinking' : busy?.text}</p>}
        </div>
      </div>

      <div className="shrink-0 p-4 pt-2">
        <div
          onDragOver={(e) => e.dataTransfer.types.includes('Files') && [...e.dataTransfer.items].some((i) => i.type.startsWith('image/')) && (e.preventDefault(), e.stopPropagation())}
          onDrop={(e) => {
            const imgs = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'))
            if (!imgs.length) return
            e.preventDefault()
            e.stopPropagation()
            addImages(imgs)
          }}
          className={`rounded-2xl border bg-ed-bg p-2 transition ${listening ? 'border-cut' : 'border-ed-line focus-within:border-ed-mute'}`}
        >
          {images.length > 0 && (
            <div className="flex flex-wrap gap-2 px-1 pb-2 pt-1">
              {images.map((u, i) => (
                <div key={i} className="relative">
                  <img src={u} alt="Reference" className="h-14 rounded-lg border border-ed-line object-cover" />
                  <button
                    onClick={() => setImages((im) => im.filter((_, j) => j !== i))}
                    aria-label="Remove image"
                    className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-ed-text text-ed-bg"
                  >
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <textarea
            onPaste={(e) => {
              const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))
              if (files.length) (e.preventDefault(), addImages(files))
            }}
            ref={ta}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send(input)
              }
            }}
            rows={1}
            placeholder={listening ? 'Listening…' : images.length ? 'What should I take from this?' : 'Ask for an edit…'}
            className="block w-full resize-none bg-transparent px-2 py-1.5 text-[14px] leading-relaxed text-ed-text outline-none placeholder:text-ed-dim"
          />
          <div className="mt-1 flex items-center justify-between">
            <div className="flex items-center">
            <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => (e.target.files && addImages(e.target.files), (e.target.value = ''))} />
            <button
              onClick={() => fileInput.current?.click()}
              title="Attach a reference image (a style you like, a screenshot)"
              aria-label="Attach image"
              className="flex h-9 w-9 items-center justify-center rounded-full text-ed-mute transition hover:bg-ed-hover hover:text-ed-text"
            >
              <Clip size={16} />
            </button>
            <button
              onClick={toggleMic}
              disabled={!SR}
              title={SR ? (listening ? 'Stop' : 'Speak your edit') : 'Voice input needs Chrome, Edge or Safari'}
              className={`flex h-9 items-center gap-2 rounded-full px-3 text-xs font-medium transition disabled:opacity-30 ${listening ? 'rec-pulse bg-cut text-white' : 'text-ed-mute hover:bg-ed-hover hover:text-ed-text'}`}
            >
              <Mic size={16} /> {listening ? 'Listening' : 'Speak'}
            </button>
            </div>
            <button
              onClick={() => send(input)}
              disabled={!input.trim() || thinking}
              aria-label="Send"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-cut text-white transition hover:bg-cut-2 disabled:bg-ed-raise disabled:text-ed-dim"
            >
              <Send size={17} />
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
