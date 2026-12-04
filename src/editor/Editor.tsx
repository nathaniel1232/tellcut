import { useEffect, useRef, useState } from 'react'
import { go } from '../main'
import { CC, Doc, Download, Film, Logo, Music, Redo, Shapes, Sun, Transition, Type, Undo, Upload, X } from '../icons'
import Chat from './Chat'
import { engine } from './engine'
import { loadFile } from './media'
import Panels from './Panels'
import Preview from './Preview'
import { splitAt, totalDuration, uid, type Aspect, type Clip } from './project'
import { ed, useEditor, type Panel } from './store'
import Timeline from './Timeline'

export async function addFiles(files: File[] | FileList) {
  for (const f of Array.from(files)) {
    if (!f.type.startsWith('video/') && !f.type.startsWith('audio/') && !f.type.startsWith('image/')) continue
    if (f.type.startsWith('image/') && !ed().project.clips.length) continue
    ed().set({ busy: { text: `Importing ${f.name}` } })
    try {
      const media = await loadFile(f)
      const first = !ed().project.clips.length
      ed().commit((p) => {
        const next = { ...p, media: { ...p.media, [media.id]: media } }
        if (media.kind === 'audio') return { ...next, music: { mediaId: media.id, volume: 0.25 } }
        if (media.kind === 'image') {
          // a picture goes over the video at the playhead, top right, for 4 seconds
          const T = totalDuration(p)
          const start = Math.min(ed().time, Math.max(0, T - 1))
          const w = media.width >= media.height ? 0.22 : 0.14
          const o = { id: uid('img'), mediaId: media.id, start, end: Math.min(T, start + 4), x: 0.82, y: 0.2, w, opacity: 1 }
          ed().set({ selectedText: o.id, panel: 'elements' })
          return { ...next, overlays: [...p.overlays, o] }
        }
        const clip: Clip = { id: uid('clip'), mediaId: media.id, in: 0, out: media.duration, speed: 1, volume: 1, zoom: 1 }
        const aspect: Aspect = first ? (media.height > media.width ? '9:16' : media.height === media.width ? '1:1' : '16:9') : p.aspect
        return { ...next, clips: [...p.clips, clip], aspect }
      })
      if (first) {
        // a fresh project: nothing to undo before the first import
        ed().set({ past: [] })
        engine.seek(0)
      }
    } catch (e: any) {
      alert(e?.message ?? 'Could not import that file')
    } finally {
      ed().set({ busy: null })
    }
  }
}

let sampleLoading = false
export async function loadSample() {
  if (sampleLoading || ed().project.clips.length) return
  sampleLoading = true
  ed().set({ busy: { text: 'Loading the sample' } })
  const r = await fetch('/samples/sample.mp4')
  const blob = await r.blob()
  await addFiles([new File([blob], 'Sample talk.mp4', { type: 'video/mp4' })])
}

const RAIL: { id: Panel; label: string; icon: React.ReactNode }[] = [
  { id: 'media', label: 'Media', icon: <Film /> },
  { id: 'transcript', label: 'Script', icon: <Doc /> },
  { id: 'captions', label: 'Captions', icon: <CC /> },
  { id: 'text', label: 'Text', icon: <Type /> },
  { id: 'transitions', label: 'Transitions', icon: <Transition /> },
  { id: 'elements', label: 'Elements', icon: <Shapes /> },
  { id: 'look', label: 'Look', icon: <Sun /> },
  { id: 'audio', label: 'Audio', icon: <Music /> },
]

const ASPECTS: Aspect[] = ['16:9', '9:16', '1:1', '4:5']

export default function Editor() {
  const panel = useEditor((s) => s.panel)
  const project = useEditor((s) => s.project)
  const canUndo = useEditor((s) => s.past.length > 0)
  const canRedo = useEditor((s) => s.future.length > 0)
  const [drag, setDrag] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const hasClips = project.clips.length > 0

  useEffect(() => {
    document.title = 'Editor · Tellcut'
    document.body.style.background = '#0c0c0e'
    const qs = new URLSearchParams(location.search)
    if (qs.has('sample') && !ed().project.clips.length) loadSample()
    // dev: open a local file from public/, e.g. /editor?src=/samples/local/take.mov
    const src = qs.get('src')
    if (import.meta.env.DEV && src && src.startsWith('/') && !ed().project.clips.length && !(window as any).__tcSrc)
      ((window as any).__tcSrc = true), fetch(src)
        .then((r) => r.blob())
        .then((b) => addFiles([new File([b], src.split('/').pop()!, { type: b.type || 'video/mp4' })]))
    if (import.meta.env.DEV) Promise.all([import('./ops'), import('./ai')]).then(([m, a]) => ((window as any).tellcut = { runOps: m.runOps, runPlan: m.runPlan, ai: a, ed, engine }))
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.closest('input, textarea, [contenteditable=true]')) return
      const s = ed()
      const mod = e.metaKey || e.ctrlKey
      if (e.code === 'Space') {
        e.preventDefault()
        engine.toggle()
      } else if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        e.shiftKey ? s.redo() : s.undo()
      } else if (e.key === 's' && !mod) {
        s.commit((p) => splitAt(p, s.time))
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        if (s.selectedText) {
          s.commit((p) => ({ ...p, texts: p.texts.filter((t) => t.id !== s.selectedText), overlays: p.overlays.filter((o) => o.id !== s.selectedText), graphics: p.graphics.filter((g) => g.id !== s.selectedText) }))
          s.set({ selectedText: null })
        } else if (s.selectedClip) {
          s.commit((p) => ({ ...p, clips: p.clips.filter((c) => c.id !== s.selectedClip) }))
          s.set({ selectedClip: null })
        }
      } else if (e.key === 'ArrowLeft') engine.seek(s.time - (e.shiftKey ? 1 : 1 / 30))
      else if (e.key === 'ArrowRight') engine.seek(s.time + (e.shiftKey ? 1 : 1 / 30))
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.background = ''
      engine.pause()
    }
  }, [])

  return (
    <div
      className="flex h-screen flex-col overflow-hidden bg-ed-bg text-ed-text select-none"
      onDragOver={(e) => {
        e.preventDefault()
        setDrag(true)
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDrag(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        addFiles(e.dataTransfer.files)
      }}
    >
      {/* top bar */}
      <header className="flex h-14 shrink-0 items-center gap-4 border-b border-ed-line px-4">
        <button onClick={() => go('/')} className="rounded-lg px-1.5 py-1 hover:bg-ed-hover" title="Back to the site">
          <Logo dark size={22} />
        </button>
        <div className="h-5 w-px bg-ed-line" />
        <span className="text-sm text-ed-mute">{hasClips ? Object.values(project.media).find((m) => m.kind === 'video')?.name : 'New edit'}</span>
        <div className="flex-1" />
        {hasClips && (
          <div className="flex items-center gap-1 rounded-full bg-ed-raise p-1">
            {ASPECTS.map((a) => (
              <button
                key={a}
                onClick={() => ed().commit((p) => ({ ...p, aspect: a }))}
                className={`rounded-full px-3 py-1 text-xs font-medium tnum transition ${project.aspect === a ? 'bg-ed-text text-ed-bg' : 'text-ed-mute hover:text-ed-text'}`}
              >
                {a}
              </button>
            ))}
          </div>
        )}
        <div className="flex-1" />
        <div className="flex items-center gap-1">
          <IconBtn label="Undo (⌘Z)" disabled={!canUndo} onClick={() => ed().undo()}>
            <Undo />
          </IconBtn>
          <IconBtn label="Redo (⇧⌘Z)" disabled={!canRedo} onClick={() => ed().redo()}>
            <Redo />
          </IconBtn>
        </div>
        <button
          disabled={!hasClips}
          onClick={() => setExportOpen(true)}
          className="flex items-center gap-2 rounded-full bg-cut px-5 py-2 text-sm font-semibold text-white transition hover:bg-cut-2 disabled:opacity-40"
        >
          <Download size={16} /> Export
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* rail */}
        <nav className="flex w-[72px] shrink-0 flex-col items-center gap-1 border-r border-ed-line py-3">
          {RAIL.map((r) => (
            <button
              key={r.id}
              onClick={() => ed().set({ panel: r.id })}
              className={`flex w-[60px] flex-col items-center gap-1 rounded-xl py-2.5 text-[11px] font-medium transition ${panel === r.id ? 'bg-ed-raise text-ed-text' : 'text-ed-mute hover:bg-ed-panel hover:text-ed-text'}`}
            >
              {r.icon}
              {r.label}
            </button>
          ))}
        </nav>

        {/* side panel */}
        <aside className="ed-scroll w-[288px] shrink-0 overflow-y-auto border-r border-ed-line bg-ed-panel">
          <Panels />
        </aside>

        {/* stage */}
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1">{hasClips ? <Preview /> : <Empty />}</div>
          <Timeline />
        </main>

        {/* chat */}
        <aside className="flex w-[372px] shrink-0 flex-col border-l border-ed-line bg-ed-panel">
          <Chat />
        </aside>
      </div>

      {drag && (
        <div className="pointer-events-none fixed inset-3 z-50 flex items-center justify-center rounded-3xl border-2 border-dashed border-cut bg-black/60 text-lg font-medium">
          Drop to add to your edit
        </div>
      )}
      {exportOpen && <ExportDialog onClose={() => setExportOpen(false)} />}
      <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-ed-bg p-8 text-center lg:hidden">
        <Logo dark size={26} />
        <h2 className="mt-4 font-display text-2xl font-semibold tracking-tight">The editor needs a bigger screen</h2>
        <p className="max-w-[320px] text-sm leading-relaxed text-ed-mute">Open Tellcut on a laptop or desktop to edit. Phones are on the way.</p>
        <button onClick={() => go('/')} className="mt-2 rounded-full bg-ed-text px-5 py-2.5 text-sm font-semibold text-ed-bg">
          Back to the site
        </button>
      </div>
    </div>
  )
}

export function IconBtn({ label, children, disabled, onClick, active }: { label: string; children: React.ReactNode; disabled?: boolean; onClick?: () => void; active?: boolean }) {
  return (
    <button
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-9 w-9 items-center justify-center rounded-full transition disabled:opacity-30 ${active ? 'bg-ed-text text-ed-bg' : 'text-ed-mute hover:bg-ed-hover hover:text-ed-text'}`}
    >
      {children}
    </button>
  )
}

function Empty() {
  const input = useRef<HTMLInputElement>(null)
  const busy = useEditor((s) => s.busy)
  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="flex w-full max-w-[520px] flex-col items-center rounded-[28px] border border-dashed border-ed-line px-10 py-14 text-center">
        <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-ed-raise text-ed-text">
          <Upload size={24} />
        </div>
        <h2 className="font-display text-2xl font-semibold tracking-tight">Drop a video to start</h2>
        <p className="mt-2 max-w-[360px] text-sm leading-relaxed text-ed-mute">MP4, MOV or WebM. It stays on your computer: nothing is uploaded.</p>
        <div className="mt-7 flex gap-3">
          <button onClick={() => input.current?.click()} className="rounded-full bg-ed-text px-5 py-2.5 text-sm font-semibold text-ed-bg transition hover:bg-white">
            Choose a file
          </button>
          <button onClick={loadSample} className="rounded-full bg-ed-raise px-5 py-2.5 text-sm font-medium text-ed-text transition hover:bg-ed-hover">
            Try a sample
          </button>
        </div>
        {busy && <p className="shimmer mt-6 text-sm">{busy.text}</p>}
        <input ref={input} type="file" accept="video/*,audio/*" multiple hidden onChange={(e) => e.target.files && addFiles(e.target.files)} />
      </div>
    </div>
  )
}

function ExportDialog({ onClose }: { onClose: () => void }) {
  const progress = useEditor((s) => s.exporting)
  const project = useEditor((s) => s.project)
  const [result, setResult] = useState<{ url: string; ext: string; size: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const started = progress != null
  const T = totalDuration(project)

  const start = async () => {
    setError(null)
    try {
      const blob = await engine.export((v) => ed().set({ exporting: v }))
      const ext = blob.type.includes('mp4') ? 'mp4' : 'webm'
      setResult({ url: URL.createObjectURL(blob), ext, size: blob.size })
    } catch (e: any) {
      setError(e?.message ?? 'Export failed')
      ed().set({ exporting: null })
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="w-[440px] rounded-3xl border border-ed-line bg-ed-panel p-7 shadow-2xl">
        <div className="flex items-start justify-between">
          <h3 className="font-display text-xl font-semibold tracking-tight">Export</h3>
          {!started && (
            <button onClick={onClose} className="-mr-2 -mt-1 rounded-full p-2 text-ed-mute hover:bg-ed-hover hover:text-ed-text">
              <X size={16} />
            </button>
          )}
        </div>
        {!started && !result && (
          <>
            <div className="mt-5 grid grid-cols-3 gap-2 text-sm">
              <Stat k="Format" v={project.aspect} />
              <Stat k="Length" v={`${T.toFixed(1)}s`} />
              <Stat k="Quality" v="1080p" />
            </div>
            <p className="mt-5 text-sm leading-relaxed text-ed-mute">Export renders a 1080p MP4 on your computer, usually faster than the video plays. Keep this tab open until it finishes.</p>
            {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
            <button onClick={start} className="mt-6 w-full rounded-full bg-cut py-3 text-sm font-semibold text-white transition hover:bg-cut-2">
              Start export
            </button>
          </>
        )}
        {started && !result && (
          <div className="mt-6">
            <div className="h-2 overflow-hidden rounded-full bg-ed-raise">
              <div className="h-full rounded-full bg-cut transition-[width] duration-200" style={{ width: `${(progress ?? 0) * 100}%` }} />
            </div>
            <div className="mt-3 flex justify-between text-sm text-ed-mute tnum">
              <span>Rendering</span>
              <span>{Math.round((progress ?? 0) * 100)}%</span>
            </div>
            <button onClick={() => engine.cancelExport()} className="mt-6 w-full rounded-full bg-ed-raise py-3 text-sm font-medium hover:bg-ed-hover">
              Cancel
            </button>
          </div>
        )}
        {result && (
          <div className="mt-5">
            <p className="text-sm text-ed-mute">
              Your video is ready. {(result.size / 1e6).toFixed(1)} MB, .{result.ext}
            </p>
            <a
              href={result.url}
              download={`tellcut-edit.${result.ext}`}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-cut py-3 text-sm font-semibold text-white transition hover:bg-cut-2"
            >
              <Download size={16} /> Download
            </a>
            <button onClick={onClose} className="mt-2 w-full rounded-full py-3 text-sm font-medium text-ed-mute hover:text-ed-text">
              Back to editing
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

const Stat = ({ k, v }: { k: string; v: string }) => (
  <div className="rounded-2xl bg-ed-raise px-3 py-3">
    <div className="text-xs text-ed-mute">{k}</div>
    <div className="mt-0.5 font-semibold tnum">{v}</div>
  </div>
)
