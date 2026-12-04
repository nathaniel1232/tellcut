import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Trash, Upload } from '../icons'
import { addFiles } from './Editor'
import { engine } from './engine'
import { getAssets, onAssets } from './media'
import { runOp } from './ops'
import { FILLERS, LANGUAGES, LOOKS, TEXT_ANIMS, TRANSITIONS, languageName, cleanWord, deleteRanges, fmt, timelineWords, totalDuration, type CaptionStyle, type TextAnim, type TextPos, type TextStyle, type TransitionKind } from './project'
import { FONTS } from './fonts'
import { trackBox } from './tracker'

const STYLE_NAMES: { v: TextStyle; label: string }[] = [
  { v: 'bold', label: 'Bold' },
  { v: 'sticker', label: 'Sticker' },
  { v: 'pill', label: 'Pill' },
  { v: 'card', label: 'Card' },
  { v: 'stamp', label: 'Stamp' },
  { v: 'badge', label: 'Badge' },
  { v: 'fullcard', label: 'Full card' },
  { v: 'box', label: 'Box' },
  { v: 'clean', label: 'Clean' },
]
const POS_NAMES: { v: TextPos; label: string }[] = [
  { v: 'top-left', label: '↖' },
  { v: 'top', label: '↑' },
  { v: 'top-right', label: '↗' },
  { v: 'bottom-left', label: '↙' },
  { v: 'center', label: '•' },
  { v: 'bottom-right', label: '↘' },
  { v: 'bottom', label: '↓' },
]
import { ed, useEditor } from './store'

export default function Panels() {
  const panel = useEditor((s) => s.panel)
  return (
    <div className="p-4">
      {panel === 'media' && <MediaPanel />}
      {panel === 'transcript' && <TranscriptPanel />}
      {panel === 'captions' && <CaptionsPanel />}
      {panel === 'text' && <TextPanel />}
      {panel === 'transitions' && <TransitionsPanel />}
      {panel === 'elements' && <ElementsPanel />}
      {panel === 'look' && <LookPanel />}
      {panel === 'audio' && <AudioPanel />}
    </div>
  )
}

const Title = ({ children, hint }: { children: React.ReactNode; hint?: string }) => (
  <div className="mb-4">
    <h3 className="font-display text-[15px] font-semibold tracking-tight">{children}</h3>
    {hint && <p className="mt-1 text-xs leading-relaxed text-ed-mute">{hint}</p>}
  </div>
)
const Label = ({ children }: { children: React.ReactNode }) => <div className="mb-2 mt-5 text-xs font-medium text-ed-mute">{children}</div>

function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1 rounded-xl bg-ed-raise p-1">
      {options.map((o) => (
        <button
          key={String(o.v)}
          onClick={() => onChange(o.v)}
          className={`flex-1 rounded-lg py-1.5 text-xs font-medium transition ${value === o.v ? 'bg-ed-text text-ed-bg' : 'text-ed-mute hover:text-ed-text'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Slider({ label, value, min, max, step, onChange, show }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; show?: (v: number) => string }) {
  const before = useRef<any>(null)
  return (
    <label className="mt-3 block">
      <div className="mb-1.5 flex justify-between text-xs">
        <span className="text-ed-mute">{label}</span>
        <span className="tnum">{show ? show(value) : value.toFixed(2)}</span>
      </div>
      <input
        type="range"
        className="slim w-full"
        min={min}
        max={max}
        step={step}
        value={value}
        onPointerDown={() => (before.current = ed().project)}
        onPointerUp={() => before.current && ed().set({ past: [...ed().past, before.current], future: [] })}
        onChange={(e) => onChange(+e.target.value)}
      />
    </label>
  )
}

/** Change the project without an undo step (sliders record one when released). */
const live = (fn: (p: any) => any) => ed().set({ project: fn(ed().project) })

const Action = ({ children, onClick, primary, disabled }: { children: React.ReactNode; onClick: () => void; primary?: boolean; disabled?: boolean }) => (
  <button
    disabled={disabled}
    onClick={onClick}
    className={`flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-medium transition disabled:opacity-40 ${primary ? 'bg-ed-text text-ed-bg hover:bg-white' : 'bg-ed-raise text-ed-text hover:bg-ed-hover'}`}
  >
    {children}
  </button>
)


const SWATCHES = ['#ffffff', '#0b0b0c', '#FFD233', '#ff5a1f', '#ef4444', '#ff4fa8', '#b56bff', '#3b9bff', '#22e5ff', '#22c55e', '#a3e635']

function Colors({ value, onChange, none }: { value?: string; onChange: (v: string | undefined) => void; none?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {none && (
        <button
          onClick={() => onChange(undefined)}
          className={`h-6 rounded-full px-2 text-[11px] ${!value ? 'bg-ed-text text-ed-bg' : 'bg-ed-raise text-ed-mute hover:text-ed-text'}`}
        >
          {none}
        </button>
      )}
      {SWATCHES.map((c) => (
        <button
          key={c}
          onClick={() => onChange(c)}
          aria-label={c}
          className={`h-6 w-6 rounded-full border border-white/15 transition ${value?.toLowerCase() === c.toLowerCase() ? 'ring-2 ring-ed-text ring-offset-2 ring-offset-ed-panel' : 'hover:scale-110'}`}
          style={{ background: c }}
        />
      ))}
      <label className="relative h-6 w-6 cursor-pointer overflow-hidden rounded-full border border-white/15 bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]" title="Any colour">
        <input type="color" value={value && value.startsWith('#') ? value : '#ffffff'} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
    </div>
  )
}

function FontPicker({ value, onChange }: { value?: string; onChange: (id: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {FONTS.map((f) => (
        <button
          key={f.id}
          onClick={() => onChange(f.id)}
          className={`truncate rounded-lg px-2 py-2 text-[15px] leading-none transition ${(value ?? 'system') === f.id ? 'bg-ed-text text-ed-bg' : 'bg-ed-raise text-ed-text hover:bg-ed-hover'}`}
          style={{ fontFamily: f.family ? `"${f.family}"` : undefined, fontWeight: f.weight }}
        >
          {f.name}
        </button>
      ))}
    </div>
  )
}

function Toggle({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button onClick={() => onChange(!on)} className="mt-2 flex w-full items-center justify-between gap-3 rounded-xl bg-ed-raise px-3 py-2.5 text-left">
      <span>
        <span className="block text-sm">{label}</span>
        {hint && <span className="mt-0.5 block text-[11px] leading-snug text-ed-mute">{hint}</span>}
      </span>
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition ${on ? 'bg-cut' : 'bg-ed-hover'}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
    </button>
  )
}

const ANIM_LABEL: Record<TextAnim, string> = {
  pop: 'Pop', fade: 'Fade', 'slide-up': 'Rise', 'slide-down': 'Drop', 'slide-left': 'From right', 'slide-right': 'From left',
  zoom: 'Zoom', blur: 'Blur', bounce: 'Bounce', typewriter: 'Type', none: 'None',
}

function MediaPanel() {
  const media = useEditor((s) => s.project.media)
  const fit = useEditor((s) => s.project.fit)
  const background = useEditor((s) => s.project.background)
  const input = useRef<HTMLInputElement>(null)
  const [, bump] = useState(0)
  useEffect(() => onAssets(() => bump((n) => n + 1)), [])
  const list = Object.values(media)
  return (
    <>
      <Title hint="Drag files anywhere on the editor to add them. Videos go on the end of the timeline, audio becomes background music, pictures go over the video.">Media</Title>
      <Action primary onClick={() => input.current?.click()}>
        <Upload size={16} /> Add files
      </Action>
      <input ref={input} type="file" accept="video/*,audio/*,image/*" multiple hidden onChange={(e) => e.target.files && addFiles(e.target.files)} />
      <div className="mt-4 space-y-2">
        {list.map((m) => {
          const thumb = getAssets(m.id)?.thumbs[0]
          return (
            <div key={m.id} className="flex items-center gap-3 rounded-xl bg-ed-raise p-2">
              <div className="flex h-10 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-black text-[10px] text-ed-mute">
                {thumb ? <BitmapImg bmp={thumb} /> : m.kind === 'audio' ? 'Audio' : ''}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm">{m.name}</div>
                <div className="text-xs text-ed-mute tnum">
                  {fmt(m.duration)} {m.width ? `· ${m.width}×${m.height}` : ''}
                </div>
              </div>
            </div>
          )
        })}
      </div>
      {list.length > 0 && (
        <>
          <Label>Frame</Label>
          <Seg
            value={fit}
            options={[
              { v: 'fill', label: 'Fill frame' },
              { v: 'fit', label: 'Fit + blur' },
            ]}
            onChange={(v) => ed().commit((p) => ({ ...p, fit: v }))}
          />
          <p className="mt-2 text-xs leading-relaxed text-ed-dim">Fill crops to the format. Fit keeps the whole shot and fills the edges.</p>
          {fit === 'fit' && (
            <>
              <Label>Edges</Label>
              <div className="flex items-center gap-2">
                <button onClick={() => ed().commit((p) => ({ ...p, background: 'blur' }))} className={`h-6 rounded-full px-2 text-[11px] ${background === 'blur' ? 'bg-ed-text text-ed-bg' : 'bg-ed-raise text-ed-mute'}`}>
                  Blurred
                </button>
                <Colors value={background === 'blur' ? undefined : background} onChange={(v) => ed().commit((p) => ({ ...p, background: v ?? 'blur' }))} />
              </div>
            </>
          )}
        </>
      )}
    </>
  )
}

function BitmapImg({ bmp }: { bmp: ImageBitmap }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!
    c.width = bmp.width
    c.height = bmp.height
    c.getContext('2d')!.drawImage(bmp, 0, 0)
  }, [bmp])
  return <canvas ref={ref} className="h-full w-full object-cover" />
}

function LanguageRow() {
  const project = useEditor((s) => s.project)
  const busy = useEditor((s) => s.busy)
  const detected = Object.values(project.languages)[0]
  const value = project.language ?? 'auto'
  return (
    <label className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-ed-raise px-3 py-2 text-xs text-ed-mute">
      <span>Spoken language</span>
      <select
        disabled={!!busy}
        value={value}
        onChange={(e) => runOp({ type: 'transcribe', language: e.target.value })}
        className="max-w-[60%] cursor-pointer bg-transparent text-right text-[13px] font-medium text-ed-text outline-none"
      >
        <option value="auto">{detected ? `${languageName(detected)} (detected)` : 'Detect'}</option>
        {LANGUAGES.map(([c, n]) => (
          <option key={c} value={c}>
            {n}
          </option>
        ))}
      </select>
    </label>
  )
}

function TranscriptPanel() {
  const project = useEditor((s) => s.project)
  const time = useEditor((s) => s.time)
  const busy = useEditor((s) => s.busy)
  const words = useMemo(() => timelineWords(project), [project.clips, project.words])
  const [sel, setSel] = useState<[number, number] | null>(null)
  const anchor = useRef<number | null>(null)
  const done = project.clips.length > 0 && project.clips.every((c) => project.transcribed[c.mediaId])
  const fillers = words.filter((w) => FILLERS.has(cleanWord(w.text))).length

  if (!project.clips.length) return <Title hint="Add a video first.">Script</Title>
  if (!done)
    return (
      <>
        <Title hint="Turn speech into text. Then edit the video by deleting words, like a document.">Script</Title>
        <Action primary disabled={!!busy} onClick={() => runOp({ type: 'transcribe' })}>
          {busy ? busy.text : 'Transcribe'}
        </Action>
        <p className="mt-3 text-xs leading-relaxed text-ed-dim">Runs on your computer. The first time downloads a speech model (about 80 MB).</p>
      </>
    )

  const lo = sel ? Math.min(sel[0], sel[1]) : -1
  const hi = sel ? Math.max(sel[0], sel[1]) : -1
  const cut = () => {
    if (!sel) return
    ed().commit((p) => deleteRanges(p, [[words[lo].t0, words[hi].t1]]))
    setSel(null)
  }

  return (
    <>
      <Title hint="Click a word to jump there. Drag or shift-click to select, then cut.">Script</Title>
      <LanguageRow />
      <div className="mb-3 flex gap-2">
        <Action disabled={!sel} onClick={cut}>
          <Trash size={15} /> Cut selection
        </Action>
        <Action disabled={!fillers} onClick={() => runOp({ type: 'remove_filler_words' })}>
          {fillers ? `Remove ${fillers} um${fillers > 1 ? 's' : ''}` : 'No ums'}
        </Action>
      </div>
      {!words.length && <p className="text-sm text-ed-mute">No speech found in this video.</p>}
      <div
        className="text-[15px] leading-[1.9]"
        onKeyDown={(e) => (e.key === 'Backspace' || e.key === 'Delete') && (e.stopPropagation(), cut())}
        tabIndex={0}
        style={{ outline: 'none' }}
      >
        {words.map((w) => {
          const active = time >= w.t0 && time < w.t1
          const inSel = w.i >= lo && w.i <= hi
          const filler = FILLERS.has(cleanWord(w.text))
          return (
            <span
              key={w.i}
              onPointerDown={(e) => {
                if (e.shiftKey && anchor.current != null) setSel([anchor.current, w.i])
                else {
                  anchor.current = w.i
                  setSel([w.i, w.i])
                  engine.seek(w.t0)
                }
              }}
              onPointerEnter={(e) => e.buttons === 1 && anchor.current != null && setSel([anchor.current, w.i])}
              className={`cursor-text rounded-[4px] px-[2px] py-[1px] ${inSel ? 'bg-cut text-white' : active ? 'bg-ed-text text-ed-bg' : filler ? 'text-ed-dim line-through decoration-ed-dim/60' : 'hover:bg-ed-hover'}`}
            >
              {w.text}{' '}
            </span>
          )
        })}
      </div>
    </>
  )
}

function CaptionsPanel() {
  const c = useEditor((s) => s.project.captions)
  const busy = useEditor((s) => s.busy)
  const set = (patch: Partial<typeof c>) => ed().commit((p) => ({ ...p, captions: { ...p.captions, ...patch } }))
  const styles: { v: CaptionStyle; label: string; preview: React.ReactNode }[] = [
    { v: 'pop', label: 'Pop', preview: <span className="font-black uppercase tracking-tight [text-shadow:0_2px_0_#000]">Say <span className="text-[#FFD233]">it</span></span> },
    { v: 'clean', label: 'Clean', preview: <span className="font-semibold [text-shadow:0_1px_3px_#000]">Say it</span> },
    { v: 'box', label: 'Box', preview: <span className="rounded bg-black/80 px-1.5 py-0.5 font-bold">Say it</span> },
  ]
  return (
    <>
      <Title hint="Word-by-word captions from what's said. They stay in sync when you cut.">Captions</Title>
      <Action primary={!c.on} disabled={!!busy} onClick={() => runOp({ type: 'captions', on: !c.on })}>
        {busy ? busy.text : c.on ? 'Turn captions off' : 'Add captions'}
      </Action>
      <Label>Style</Label>
      <div className="grid grid-cols-3 gap-2">
        {styles.map((s) => (
          <button
            key={s.v}
            onClick={() => set({ style: s.v })}
            className={`flex flex-col items-center gap-2 rounded-xl p-1.5 pb-2 text-xs transition ${c.style === s.v ? 'bg-ed-hover ring-2 ring-ed-text' : 'bg-ed-raise hover:bg-ed-hover'}`}
          >
            <div className="flex h-14 w-full items-center justify-center rounded-lg bg-gradient-to-b from-[#3b4a5e] to-[#1d2430] text-[13px] text-white">{s.preview}</div>
            {s.label}
          </button>
        ))}
      </div>
      <Label>Position</Label>
      <Seg<TextPos>
        value={c.position}
        options={[
          { v: 'top', label: 'Top' },
          { v: 'center', label: 'Middle' },
          { v: 'bottom', label: 'Bottom' },
        ]}
        onChange={(v) => set({ position: v })}
      />
      <Label>Font</Label>
      <FontPicker value={c.font} onChange={(id) => set({ font: id })} />
      {c.style === 'pop' && (
        <>
          <Label>Spoken word colour</Label>
          <Colors value={c.color ?? '#FFD233'} onChange={(v) => set({ color: v })} />
        </>
      )}
      <Slider label="Size" value={c.size ?? 1} min={0.6} max={1.6} step={0.05} show={(v) => `${Math.round(v * 100)}%`} onChange={(v) => live((p) => ({ ...p, captions: { ...p.captions, size: v } }))} />
      <Label>Words on screen</Label>
      <Seg<number>
        value={c.perLine}
        options={[1, 2, 3, 4, 6].map((n) => ({ v: n, label: String(n) }))}
        onChange={(v) => set({ perLine: v })}
      />
    </>
  )
}

function TextPanel() {
  const texts = useEditor((s) => s.project.texts)
  const selected = useEditor((s) => s.selectedText)
  const time = useEditor((s) => s.time)
  const T = useEditor((s) => totalDuration(s.project))
  const t = texts.find((x) => x.id === selected)
  const update = (patch: any) => ed().commit((p) => ({ ...p, texts: p.texts.map((x) => (x.id === selected ? { ...x, ...patch } : x)) }))
  const disabled = T === 0
  return (
    <>
      <Title hint="Titles, hooks and labels. Drag them on the timeline to change when, and in the preview to change where.">Text</Title>
      <Action primary disabled={disabled} onClick={() => runOp({ type: 'add_text', text: 'Your text', start: time, end: Math.min(T, time + 3) })}>
        <Plus size={16} /> Add text at playhead
      </Action>
      {t ? (
        <div className="mt-5">
          <textarea
            value={t.text}
            onChange={(e) => live((p) => ({ ...p, texts: p.texts.map((x: any) => (x.id === t.id ? { ...x, text: e.target.value } : x)) }))}
            rows={3}
            className="w-full resize-none rounded-xl border border-ed-line bg-ed-bg p-3 text-sm outline-none focus:border-ed-mute"
          />
          {(t.style === 'card' || t.style === 'fullcard') && (
            <input
              value={t.label ?? ''}
              placeholder="Small label above (optional)"
              onChange={(e) => live((p) => ({ ...p, texts: p.texts.map((x: any) => (x.id === t.id ? { ...x, label: e.target.value } : x)) }))}
              className="mt-2 w-full rounded-xl border border-ed-line bg-ed-bg px-3 py-2 text-sm outline-none focus:border-ed-mute"
            />
          )}
          <Label>Style</Label>
          <div className="grid grid-cols-3 gap-1.5">
            {STYLE_NAMES.map((o) => (
              <button
                key={o.v}
                onClick={() => update({ style: o.v })}
                className={`rounded-lg py-1.5 text-xs font-medium transition ${t.style === o.v ? 'bg-ed-text text-ed-bg' : 'bg-ed-raise text-ed-mute hover:text-ed-text'}`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <Label>Font</Label>
          <FontPicker value={t.font} onChange={(id) => update({ font: id })} />
          <Label>Text colour</Label>
          <Colors value={t.color} none="Auto" onChange={(v) => update({ color: v })} />
          <Label>Outline</Label>
          <Colors value={t.outline === 'none' ? undefined : t.outline} none={t.outline === 'none' ? 'None' : 'Auto'} onChange={(v) => update({ outline: v ?? (t.outline === 'none' ? undefined : 'none') })} />
          {(t.style === 'box' || t.style === 'pill' || t.style === 'card' || t.style === 'sticker' || t.style === 'badge') && (
            <>
              <Label>Background</Label>
              <Colors value={t.bg} none="Auto" onChange={(v) => update({ bg: v })} />
            </>
          )}
          <Toggle label="Drop shadow" on={!!t.shadow} onChange={(v) => update({ shadow: v })} />
          <Label>Comes in</Label>
          <div className="grid grid-cols-4 gap-1">
            {TEXT_ANIMS.map((a) => (
              <button key={a} onClick={() => update({ anim: a })} className={`rounded-lg py-1.5 text-[11px] font-medium ${(t.anim ?? 'pop') === a ? 'bg-ed-text text-ed-bg' : 'bg-ed-raise text-ed-mute hover:text-ed-text'}`}>
                {ANIM_LABEL[a]}
              </button>
            ))}
          </div>
          <Label>Goes out</Label>
          <div className="grid grid-cols-4 gap-1">
            {(['fade', 'pop', 'zoom', 'blur', 'slide-up', 'slide-down', 'slide-left', 'slide-right', 'none'] as TextAnim[]).map((a) => (
              <button key={a} onClick={() => update({ out: a })} className={`rounded-lg py-1.5 text-[11px] font-medium ${(t.out ?? 'fade') === a ? 'bg-ed-text text-ed-bg' : 'bg-ed-raise text-ed-mute hover:text-ed-text'}`}>
                {a === 'pop' ? 'Shrink' : a === 'slide-up' ? 'Up' : a === 'slide-down' ? 'Down' : a === 'slide-left' ? 'To left' : a === 'slide-right' ? 'To right' : ANIM_LABEL[a]}
              </button>
            ))}
          </div>
          <Label>Position</Label>
          <p className="-mt-1 mb-2 text-[11px] text-ed-dim">Or drag the text in the preview.</p>
          <div className="grid grid-cols-7 gap-1">
            {POS_NAMES.map((o) => (
              <button
                key={o.v}
                title={o.v}
                onClick={() => update({ position: o.v, at: undefined })}
                className={`rounded-lg py-1.5 text-sm transition ${t.position === o.v && !t.at ? 'bg-ed-text text-ed-bg' : 'bg-ed-raise text-ed-mute hover:text-ed-text'}`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <Slider label="Size" value={t.size} min={0.03} max={0.16} step={0.005} show={(v) => `${Math.round(v * 1000) / 10}`} onChange={(v) => live((p) => ({ ...p, texts: p.texts.map((x: any) => (x.id === t.id ? { ...x, size: v } : x)) }))} />
          <div className="mt-4 flex gap-2 text-xs text-ed-mute tnum">
            <span className="flex-1 rounded-lg bg-ed-raise px-3 py-2">Starts {fmt(t.start, true)}</span>
            <span className="flex-1 rounded-lg bg-ed-raise px-3 py-2">Ends {fmt(t.end, true)}</span>
          </div>
          <div className="mt-4">
            <Action
              onClick={() => {
                ed().commit((p) => ({ ...p, texts: p.texts.filter((x) => x.id !== t.id) }))
                ed().set({ selectedText: null })
              }}
            >
              <Trash size={15} /> Delete text
            </Action>
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-2">
          {texts.map((x) => (
            <button key={x.id} onClick={() => (ed().set({ selectedText: x.id }), engine.seek(x.start))} className="block w-full truncate rounded-xl bg-ed-raise px-3 py-2.5 text-left text-sm hover:bg-ed-hover">
              {x.text}
              <span className="ml-2 text-xs text-ed-mute tnum">{fmt(x.start)}</span>
            </button>
          ))}
        </div>
      )}
    </>
  )
}

function LookPanel() {
  const look = useEditor((s) => s.project.look)
  const fadeIn = useEditor((s) => s.project.fadeIn)
  const fadeOut = useEditor((s) => s.project.fadeOut)
  const firstMedia = useEditor((s) => s.project.clips[0]?.mediaId)
  const [, bump] = useState(0)
  useEffect(() => onAssets(() => bump((n) => n + 1)), [])
  const thumb = firstMedia ? getAssets(firstMedia)?.thumbs[Math.floor((getAssets(firstMedia)?.thumbs.length ?? 0) / 3)] : undefined
  const setLook = (k: string, v: number) => live((p) => ({ ...p, look: { ...p.look, preset: 'custom', [k]: v } }))
  return (
    <>
      <Title hint="Color for the whole video.">Look</Title>
      <div className="grid grid-cols-3 gap-2">
        {Object.entries(LOOKS).map(([name, l]) => (
          <button
            key={name}
            onClick={() => runOp({ type: 'set_look', preset: name })}
            className={`overflow-hidden rounded-xl text-xs capitalize transition ${look.preset === name ? 'ring-2 ring-ed-text' : 'hover:opacity-90'}`}
          >
            <div className="relative h-14 w-full bg-ed-raise" style={{ filter: `brightness(${l.brightness}) contrast(${l.contrast}) saturate(${l.saturation}) sepia(${Math.max(0, l.warmth) * 0.5}) hue-rotate(${Math.min(0, l.warmth) * 30}deg)` }}>
              {!!l.vignette && <div className="pointer-events-none absolute inset-0" style={{ background: `radial-gradient(circle, transparent 45%, rgba(0,0,0,${l.vignette * 0.85}) 100%)` }} />}
              {thumb ? <BitmapImg bmp={thumb} /> : <div className="h-full w-full bg-gradient-to-br from-[#d9774a] via-[#5d8fb0] to-[#2c3d2a]" />}
            </div>
            <div className="bg-ed-raise py-1.5">{name === 'none' ? 'Original' : name}</div>
          </button>
        ))}
      </div>
      <Slider label="Brightness" value={look.brightness} min={0.5} max={1.5} step={0.01} onChange={(v) => setLook('brightness', v)} />
      <Slider label="Contrast" value={look.contrast} min={0.5} max={1.6} step={0.01} onChange={(v) => setLook('contrast', v)} />
      <Slider label="Saturation" value={look.saturation} min={0} max={2} step={0.01} onChange={(v) => setLook('saturation', v)} />
      <Slider label="Warmth" value={look.warmth} min={-1} max={1} step={0.01} onChange={(v) => setLook('warmth', v)} />
      <Slider label="Tint" value={look.tint ?? 0} min={-1} max={1} step={0.01} onChange={(v) => setLook('tint', v)} />
      <Slider label="Vignette" value={look.vignette ?? 0} min={0} max={1} step={0.01} onChange={(v) => setLook('vignette', v)} />
      <Slider label="Film grain" value={look.grain ?? 0} min={0} max={1} step={0.01} onChange={(v) => setLook('grain', v)} />
      <Label>Fades</Label>
      <Slider label="Fade in" value={fadeIn} min={0} max={3} step={0.1} show={(v) => `${v.toFixed(1)}s`} onChange={(v) => live((p) => ({ ...p, fadeIn: v }))} />
      <Slider label="Fade out" value={fadeOut} min={0} max={3} step={0.1} show={(v) => `${v.toFixed(1)}s`} onChange={(v) => live((p) => ({ ...p, fadeOut: v }))} />
    </>
  )
}

function AudioPanel() {
  const music = useEditor((s) => s.project.music)
  const audio = useEditor((s) => s.project.audio)
  const media = useEditor((s) => s.project.media)
  const busy = useEditor((s) => s.busy)
  const hasClips = useEditor((s) => s.project.clips.length > 0)
  const input = useRef<HTMLInputElement>(null)
  const [level, setLevel] = useState<'gentle' | 'normal' | 'tight'>('normal')
  return (
    <>
      <Title hint="Cut dead air automatically, set levels and add music.">Audio</Title>
      <Label>Remove pauses</Label>
      <Seg
        value={level}
        options={[
          { v: 'gentle', label: 'Gentle' },
          { v: 'normal', label: 'Normal' },
          { v: 'tight', label: 'Tight' },
        ]}
        onChange={setLevel}
      />
      <div className="mt-2">
        <Action primary disabled={!hasClips || !!busy} onClick={() => runOp({ type: 'remove_silences', level })}>
          {busy ? busy.text : 'Cut the pauses'}
        </Action>
      </div>
      <Label>Voice</Label>
      <Toggle label="Enhance voice" hint="Cuts rumble, adds clarity and evens out loud and quiet parts." on={audio.enhance} onChange={(v) => ed().commit((p) => ({ ...p, audio: { ...p.audio, enhance: v } }))} />
      <Label>Background music</Label>
      {music && <Toggle label="Lower music while talking" hint="Music dips under speech and comes back up in the gaps." on={audio.duck} onChange={(v) => ed().commit((p) => ({ ...p, audio: { ...p.audio, duck: v } }))} />}
      {music ? (
        <div className="rounded-xl bg-ed-raise p-3">
          <div className="truncate text-sm">{media[music.mediaId]?.name}</div>
          <Slider label="Music volume" value={music.volume} min={0} max={1} step={0.01} show={(v) => `${Math.round(v * 100)}%`} onChange={(v) => live((p) => ({ ...p, music: { ...p.music, volume: v } }))} />
          <button onClick={() => runOp({ type: 'remove_music' })} className="mt-3 text-xs text-ed-mute hover:text-ed-text">
            Remove music
          </button>
        </div>
      ) : (
        <Action disabled={!hasClips} onClick={() => input.current?.click()}>
          <Plus size={16} /> Add a music file
        </Action>
      )}
      <input ref={input} type="file" accept="audio/*" hidden onChange={(e) => e.target.files && addFiles(e.target.files)} />
    </>
  )
}

function TransitionsPanel() {
  const clips = useEditor((s) => s.project.clips)
  const cut = useEditor((s) => s.selectedCut)
  const i = cut != null && cut > 0 && cut < clips.length ? cut : null
  const cur = i != null ? clips[i].transition : undefined
  const [dur, setDur] = useState(0.5)
  const starts = useMemo(() => {
    let s = 0
    return clips.map((c) => {
      const v = s
      s += (c.out - c.in) / c.speed
      return v
    })
  }, [clips])
  const setAt = (idx: number, kind: TransitionKind | null, d = dur) =>
    ed().commit((p) => ({ ...p, clips: p.clips.map((c, j) => (j === idx ? { ...c, transition: kind ? { kind, dur: Math.min(d, (c.out - c.in) / c.speed / 2) } : undefined } : c)) }))
  const setAll = (kind: TransitionKind | null) =>
    ed().commit((p) => ({ ...p, clips: p.clips.map((c, j) => (j === 0 ? c : { ...c, transition: kind ? { kind, dur: Math.min(dur, (c.out - c.in) / c.speed / 2) } : undefined })) }))
  if (clips.length < 2)
    return (
      <>
        <Title hint="Transitions go between clips.">Transitions</Title>
        <p className="text-sm leading-relaxed text-ed-mute">You have one clip. Split it (S) where you want a transition, or add another video, then pick one here.</p>
      </>
    )
  const pick = (k: TransitionKind) => (i != null ? setAt(i, k, cur?.dur ?? dur) : setAll(k))
  const active = i != null ? cur?.kind : undefined
  return (
    <>
      <Title hint="Click a ⧓ / + between clips on the timeline to pick one cut, or set every cut at once.">Transitions</Title>
      <div className="mb-3 flex gap-1 rounded-xl bg-ed-raise p-1 text-xs">
        <button onClick={() => ed().set({ selectedCut: null })} className={`flex-1 rounded-lg py-1.5 font-medium ${i == null ? 'bg-ed-text text-ed-bg' : 'text-ed-mute'}`}>
          Every cut
        </button>
        <button onClick={() => ed().set({ selectedCut: i ?? 1 })} className={`flex-1 rounded-lg py-1.5 font-medium ${i != null ? 'bg-ed-text text-ed-bg' : 'text-ed-mute'}`}>
          {i != null ? `Cut at ${fmt(starts[i], true)}` : 'One cut'}
        </button>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {TRANSITIONS.map((o) => (
          <button
            key={o.v}
            onClick={() => pick(o.v)}
            onMouseEnter={() => i != null && engine.seek(Math.max(0, starts[i] - 0.15))}
            className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${active === o.v ? 'bg-ed-text text-ed-bg' : 'bg-ed-raise text-ed-text hover:bg-ed-hover'}`}
          >
            <TransitionGlyph kind={o.v} />
            {o.label}
          </button>
        ))}
      </div>
      <Slider
        label="Length"
        value={i != null ? cur?.dur ?? dur : dur}
        min={0.15}
        max={1.5}
        step={0.05}
        show={(v) => `${v.toFixed(2)}s`}
        onChange={(v) => {
          setDur(v)
          if (i != null && cur) live((p) => ({ ...p, clips: p.clips.map((c: any, j: number) => (j === i ? { ...c, transition: { ...c.transition, dur: v } } : c)) }))
        }}
      />
      <div className="mt-4 flex gap-2">
        {i != null ? (
          <>
            <Action onClick={() => (engine.seek(Math.max(0, starts[i] - 0.8)), engine.play())}>Preview</Action>
            <Action disabled={!cur} onClick={() => setAt(i, null)}>
              Remove
            </Action>
          </>
        ) : (
          <Action onClick={() => setAll(null)}>Remove all</Action>
        )}
      </div>
      <Label>Cuts</Label>
      <div className="space-y-1">
        {clips.map((c, j) =>
          j === 0 ? null : (
            <button
              key={c.id}
              onClick={() => (ed().set({ selectedCut: j }), engine.seek(Math.max(0, starts[j] - 0.15)))}
              className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs ${i === j ? 'bg-ed-hover' : 'bg-ed-raise hover:bg-ed-hover'}`}
            >
              <span className="tnum text-ed-mute">{fmt(starts[j], true)}</span>
              <span>{c.transition ? TRANSITIONS.find((x) => x.v === c.transition!.kind)?.label : 'Cut'}</span>
            </button>
          ),
        )}
      </div>
    </>
  )
}

function TransitionGlyph({ kind }: { kind: TransitionKind }) {
  const a = 'absolute inset-0 rounded-[3px]'
  const map: Partial<Record<TransitionKind, React.ReactNode>> = {
    fade: <div className={`${a} bg-gradient-to-r from-[#6b7280] to-[#ff5a1f]`} />,
    black: <div className={`${a} bg-gradient-to-r from-[#6b7280] via-black to-[#ff5a1f]`} />,
    white: <div className={`${a} bg-gradient-to-r from-[#6b7280] via-white to-[#ff5a1f]`} />,
    flash: <div className={`${a} bg-gradient-to-r from-[#6b7280] via-white to-[#ff5a1f] [background-size:100%]`} />,
    circle: <div className={`${a} bg-[#6b7280]`}><div className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#ff5a1f]" /></div>,
  }
  return (
    <span className="relative h-4 w-6 shrink-0 overflow-hidden rounded-[3px] bg-[#6b7280]">
      {map[kind] ?? (
        <div
          className="absolute inset-y-0 bg-[#ff5a1f]"
          style={kind.includes('left') || kind === 'whip' || kind === 'wipe' ? { right: 0, width: '50%' } : kind.includes('right') ? { left: 0, width: '50%' } : kind.includes('up') ? { left: 0, right: 0, top: '50%' } : kind.includes('down') ? { left: 0, right: 0, bottom: '50%' } : { inset: '25%' }}
        />
      )}
    </span>
  )
}

function ElementsPanel() {
  const project = useEditor((s) => s.project)
  const selected = useEditor((s) => s.selectedText)
  const time = useEditor((s) => s.time)
  const busy = useEditor((s) => s.busy)
  const T = totalDuration(project)
  const input = useRef<HTMLInputElement>(null)
  const o = project.overlays.find((x) => x.id === selected)
  const g = project.graphics.find((x) => x.id === selected && x.kind === 'censor') as Extract<(typeof project.graphics)[number], { kind: 'censor' }> | undefined
  const setO = (patch: any, undo = true) => {
    const fn = (p: any) => ({ ...p, overlays: p.overlays.map((x: any) => (x.id === o!.id ? { ...x, ...patch } : x)) })
    undo ? ed().commit(fn) : live(fn)
  }
  const setG = (patch: any) => ed().commit((p) => ({ ...p, graphics: p.graphics.map((x) => (x.id === g!.id ? ({ ...x, ...patch } as any) : x)) }))
  return (
    <>
      <Title hint="Pictures and logos, a progress bar, and blur for faces, plates or anything private.">Elements</Title>
      <Label>Pictures and logos</Label>
      <Action primary disabled={!T} onClick={() => input.current?.click()}>
        <Upload size={16} /> Add a picture at playhead
      </Action>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => (e.target.files && addFiles(e.target.files), (e.target.value = ''))} />
      {o && (
        <div className="mt-3 rounded-xl bg-ed-raise p-3">
          <div className="truncate text-sm">{project.media[o.mediaId]?.name}</div>
          <p className="mt-1 text-[11px] text-ed-dim">Drag it in the preview to move it.</p>
          <Slider label="Size" value={o.w} min={0.04} max={1} step={0.01} show={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setO({ w: v }, false)} />
          <Slider label="Opacity" value={o.opacity} min={0.1} max={1} step={0.01} show={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setO({ opacity: v }, false)} />
          <Label>Comes in</Label>
          <div className="grid grid-cols-4 gap-1">
            {(['pop', 'fade', 'slide-up', 'zoom', 'none'] as TextAnim[]).map((a) => (
              <button key={a} onClick={() => setO({ anim: a })} className={`rounded-lg py-1.5 text-[11px] font-medium ${(o.anim ?? 'pop') === a ? 'bg-ed-text text-ed-bg' : 'bg-ed-hover text-ed-mute hover:text-ed-text'}`}>
                {ANIM_LABEL[a]}
              </button>
            ))}
          </div>
          <Toggle label="Rounded corners" on={!!o.round} onChange={(v) => setO({ round: v })} />
          <div className="mt-3 flex gap-2">
            <Action onClick={() => setO({ start: 0, end: T })}>Whole video</Action>
            <Action onClick={() => (ed().commit((p) => ({ ...p, overlays: p.overlays.filter((x) => x.id !== o.id) })), ed().set({ selectedText: null }))}>
              <Trash size={15} /> Remove
            </Action>
          </div>
        </div>
      )}
      {!o &&
        project.overlays.map((x) => (
          <button key={x.id} onClick={() => (ed().set({ selectedText: x.id }), engine.seek(x.start))} className="mt-2 block w-full truncate rounded-xl bg-ed-raise px-3 py-2 text-left text-sm hover:bg-ed-hover">
            {project.media[x.mediaId]?.name}
            <span className="ml-2 text-xs text-ed-mute tnum">{fmt(x.start)}</span>
          </button>
        ))}

      <Label>Progress bar</Label>
      <Toggle label="Show a progress bar" hint="A thin bar that fills up as the video plays." on={!!project.progress} onChange={(v) => ed().commit((p) => ({ ...p, progress: v ? { color: '#ff5a1f', position: 'bottom' } : null }))} />
      {project.progress && (
        <div className="mt-2 space-y-2">
          <Seg value={project.progress.position} options={[{ v: 'top', label: 'Top' }, { v: 'bottom', label: 'Bottom' }]} onChange={(v) => ed().commit((p) => ({ ...p, progress: { ...p.progress!, position: v } }))} />
          <Colors value={project.progress.color} onChange={(v) => v && ed().commit((p) => ({ ...p, progress: { ...p.progress!, color: v } }))} />
        </div>
      )}

      <Label>Blur or hide something</Label>
      <Action disabled={!T} onClick={() => runOp({ type: 'add_censor', start: time, end: Math.min(T, time + 3), x: 0.4, y: 0.35, w: 0.2, h: 0.28, mode: 'blur' })}>
        <Plus size={16} /> Add a blur box at playhead
      </Action>
      {g && (
        <div className="mt-3 rounded-xl bg-ed-raise p-3">
          <p className="text-[11px] text-ed-dim">Drag the box in the preview onto what you want hidden, then press Follow it if it moves.</p>
          <div className="mt-2">
            <Seg value={g.mode} options={[{ v: 'blur', label: 'Blur' }, { v: 'pixelate', label: 'Pixels' }, { v: 'black', label: 'Black' }]} onChange={(v) => setG({ mode: v })} />
          </div>
          <Slider label="Width" value={g.box.w} min={0.03} max={1} step={0.01} show={(v) => `${Math.round(v * 100)}%`} onChange={(v) => live((p) => ({ ...p, graphics: p.graphics.map((x: any) => (x.id === g.id ? { ...x, box: { ...x.box, w: v }, keys: undefined } : x)) }))} />
          <Slider label="Height" value={g.box.h} min={0.03} max={1} step={0.01} show={(v) => `${Math.round(v * 100)}%`} onChange={(v) => live((p) => ({ ...p, graphics: p.graphics.map((x: any) => (x.id === g.id ? { ...x, box: { ...x.box, h: v }, keys: undefined } : x)) }))} />
          <div className="mt-3 flex gap-2">
            <Action
              disabled={!!busy}
              onClick={async () => {
                ed().set({ busy: { text: 'Following it' } })
                try {
                  const keys = await trackBox(ed().project, g.start, g.end, g.box, (v) => ed().set({ busy: { text: 'Following it', progress: v } }))
                  setG({ keys })
                } finally {
                  ed().set({ busy: null })
                }
              }}
            >
              {g.keys ? 'Follow again' : 'Follow it'}
            </Action>
            <Action onClick={() => (ed().commit((p) => ({ ...p, graphics: p.graphics.filter((x) => x.id !== g.id) })), ed().set({ selectedText: null }))}>
              <Trash size={15} /> Remove
            </Action>
          </div>
        </div>
      )}
      {!g &&
        project.graphics
          .filter((x) => x.kind === 'censor')
          .map((x) => (
            <button key={x.id} onClick={() => (ed().set({ selectedText: x.id }), engine.seek(x.start))} className="mt-2 block w-full rounded-xl bg-ed-raise px-3 py-2 text-left text-sm capitalize hover:bg-ed-hover">
              {(x as any).mode} box
              <span className="ml-2 text-xs text-ed-mute tnum">{fmt(x.start)}</span>
            </button>
          ))}
    </>
  )
}
