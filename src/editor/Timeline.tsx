import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Copy, FlipH, Gauge, Minus, Music, Plus, Rotate, Scissors, Shapes, Trash, Type } from '../icons'
import { IconBtn } from './Editor'
import { engine } from './engine'
import { getAssets, onAssets } from './media'
import { TRANSITIONS, clipLen, clipStarts, fmt, splitAt, totalDuration, uid, type Clip, type Project } from './project'
import { ed, useEditor } from './store'

const TRACK_X = 16 // left padding inside the scroller

/** Drag helper: edits the project live, then records one undo step when released. */
function liveDrag(e: React.PointerEvent, onMove: (dx: number, before: Project) => Project | null) {
  e.stopPropagation()
  e.preventDefault()
  const before = ed().project
  const x0 = e.clientX
  let moved = false
  const move = (ev: PointerEvent) => {
    const next = onMove(ev.clientX - x0, before)
    if (next) {
      moved = true
      ed().set({ project: next })
    }
  }
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    if (moved) ed().set({ past: [...ed().past, before], future: [] })
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

export default function Timeline() {
  const project = useEditor((s) => s.project)
  const time = useEditor((s) => s.time)
  const pps = useEditor((s) => s.pxPerSec)
  const playing = useEditor((s) => s.playing)
  const selectedClip = useEditor((s) => s.selectedClip)
  const selectedText = useEditor((s) => s.selectedText)
  const selectedCut = useEditor((s) => s.selectedCut)
  const setClip = (id: string, fn: (c: Clip) => Clip) => ed().commit((p) => ({ ...p, clips: p.clips.map((c) => (c.id === id ? fn(c) : c)) }))
  const scroller = useRef<HTMLDivElement>(null)
  const T = totalDuration(project)
  const starts = clipStarts(project)
  const width = Math.max(T * pps + 200, 600)
  const sel = project.clips.find((c) => c.id === selectedClip)

  // fit to width when a video first arrives
  const lastCount = useRef(0)
  useLayoutEffect(() => {
    // refit when clips arrive or a cut changes the length a lot
    if (project.clips.length !== lastCount.current && project.clips.length > 0 && scroller.current) {
      const el = scroller.current
      const w = totalDuration(project) * ed().pxPerSec
      if (lastCount.current === 0 || w < el.clientWidth * 0.55 || w > el.clientWidth - 40) fit()
    }
    lastCount.current = project.clips.length
  }, [project.clips.length])

  // follow the playhead
  useEffect(() => {
    const el = scroller.current
    if (!el || !playing) return
    const x = TRACK_X + time * pps
    if (x > el.scrollLeft + el.clientWidth - 80) el.scrollLeft = x - 80
    if (x < el.scrollLeft) el.scrollLeft = x - 40
  }, [time, playing, pps])

  function fit() {
    const el = scroller.current
    const T = totalDuration(ed().project)
    if (!el || !T) return
    ed().set({ pxPerSec: Math.max(4, Math.min(400, (el.clientWidth - 80) / T)) })
  }
  const zoom = (k: number) => ed().set({ pxPerSec: Math.max(4, Math.min(400, pps * k)) })

  const scrub = (e: React.PointerEvent) => {
    const el = scroller.current!
    const at = (cx: number) => {
      const r = el.getBoundingClientRect()
      return (cx - r.left + el.scrollLeft - TRACK_X) / ed().pxPerSec
    }
    engine.seek(at(e.clientX))
    ed().set({ selectedClip: null, selectedText: null })
    const move = (ev: PointerEvent) => engine.seek(at(ev.clientX))
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const tick = pps > 120 ? 1 : pps > 50 ? 2 : pps > 20 ? 5 : pps > 8 ? 10 : 30
  const ticks: number[] = []
  for (let t = 0; t <= T + tick; t += tick) ticks.push(t)

  const deleteSelected = () => {
    const s = ed()
    if (s.selectedText) {
      s.commit((p) => ({ ...p, texts: p.texts.filter((t) => t.id !== s.selectedText), overlays: p.overlays.filter((o) => o.id !== s.selectedText), graphics: p.graphics.filter((g) => g.id !== s.selectedText) }))
      s.set({ selectedText: null })
    } else if (s.selectedClip) {
      s.commit((p) => ({ ...p, clips: p.clips.filter((c) => c.id !== s.selectedClip) }))
      s.set({ selectedClip: null })
    }
  }

  return (
    <div className="flex h-[264px] shrink-0 flex-col border-t border-ed-line bg-ed-panel">
      {/* toolbar */}
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-ed-line px-3">
        <IconBtn label="Split at playhead (S)" disabled={!project.clips.length} onClick={() => ed().commit((p) => splitAt(p, ed().time))}>
          <Scissors />
        </IconBtn>
        <IconBtn label="Delete selected (⌫)" disabled={!selectedClip && !selectedText} onClick={deleteSelected}>
          <Trash />
        </IconBtn>
        {sel && (
          <div className="ml-2 flex items-center gap-1 rounded-full bg-ed-raise py-1 pl-3 pr-1 text-xs">
            <Gauge size={14} className="text-ed-mute" />
            <span className="mr-1 text-ed-mute">Speed</span>
            {[0.25, 0.5, 1, 1.5, 2, 3].map((v) => (
              <button
                key={v}
                onClick={() => ed().commit((p) => ({ ...p, clips: p.clips.map((c) => (c.id === sel.id ? { ...c, speed: v } : c)) }))}
                className={`rounded-full px-2.5 py-1 tnum ${sel.speed === v ? 'bg-ed-text text-ed-bg' : 'text-ed-mute hover:text-ed-text'}`}
              >
                {v}x
              </button>
            ))}
          </div>
        )}
        {sel && (
          <div className="ml-1 flex items-center gap-2 rounded-full bg-ed-raise px-3 py-1.5 text-xs text-ed-mute">
            Volume
            <input
              type="range"
              className="slim w-20"
              min={0}
              max={2}
              step={0.05}
              value={sel.volume}
              onChange={(e) => {
                const v = +e.target.value
                ed().set({ project: { ...ed().project, clips: ed().project.clips.map((c) => (c.id === sel.id ? { ...c, volume: v } : c)) } })
              }}
            />
            <span className="w-8 tnum text-ed-text">{Math.round(sel.volume * 100)}%</span>
          </div>
        )}
        {sel && (
          <div className="ml-1 flex items-center gap-0.5 rounded-full bg-ed-raise px-1 py-0.5">
            <IconBtn label="Rotate 90°" onClick={() => setClip(sel.id, (c) => ({ ...c, rotate: (((c.rotate ?? 0) + 90) % 360) as Clip['rotate'] }))}>
              <Rotate size={15} />
            </IconBtn>
            <IconBtn label="Mirror" onClick={() => setClip(sel.id, (c) => ({ ...c, flipH: !c.flipH }))}>
              <FlipH size={15} />
            </IconBtn>
            <IconBtn label="Duplicate clip" onClick={() => ed().commit((p) => ({ ...p, clips: p.clips.flatMap((c) => (c.id === sel.id ? [c, { ...c, id: uid('clip'), transition: undefined }] : [c])) }))}>
              <Copy size={15} />
            </IconBtn>
          </div>
        )}
        <div className="flex-1" />
        <span className="mr-2 text-xs text-ed-dim">
          {project.clips.length} clip{project.clips.length === 1 ? '' : 's'} · {fmt(T)}
        </span>
        <IconBtn label="Zoom out" onClick={() => zoom(1 / 1.5)}>
          <Minus />
        </IconBtn>
        <button onClick={fit} className="rounded-full px-3 py-1.5 text-xs font-medium text-ed-mute hover:bg-ed-hover hover:text-ed-text">
          Fit
        </button>
        <IconBtn label="Zoom in" onClick={() => zoom(1.5)}>
          <Plus />
        </IconBtn>
      </div>

      {/* tracks */}
      <div ref={scroller} className="ed-scroll relative min-h-0 flex-1 overflow-x-auto overflow-y-auto">
        <div className="relative h-full" style={{ width: width + TRACK_X }}>
          {/* ruler */}
          <div className="relative h-7 cursor-text border-b border-ed-line/60" onPointerDown={scrub}>
            {ticks.map((t) => (
              <div key={t} className="absolute top-0 h-full" style={{ left: TRACK_X + t * pps }}>
                <div className="h-2 w-px bg-ed-dim" />
                <span className="absolute left-1 top-2 text-[10px] text-ed-dim tnum">{fmt(t)}</span>
              </div>
            ))}
          </div>

          <div className="relative" onPointerDown={scrub}>
            {/* video track */}
            <div className="relative mt-2 h-[84px]">
              {project.clips.map((c, i) => (
                <ClipView key={c.id} clip={c} x={TRACK_X + starts[i] * pps} w={clipLen(c) * pps} selected={c.id === selectedClip} />
              ))}
              {/* transitions between clips */}
              {project.clips.map((c, i) =>
                i === 0 ? null : (
                  <button
                    key={'tr' + c.id}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => ed().set({ selectedCut: i, panel: 'transitions', selectedClip: null, selectedText: null })}
                    title={c.transition ? `${TRANSITIONS.find((x) => x.v === c.transition!.kind)?.label} (${c.transition.dur.toFixed(1)}s)` : 'Add a transition'}
                    className={`absolute top-1/2 z-10 flex h-[22px] w-[22px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-md text-[11px] font-bold shadow-lg transition ${
                      c.transition ? 'bg-white text-ed-bg' : 'bg-ed-bg/80 text-ed-mute opacity-60 hover:opacity-100'
                    } ${selectedCut === i ? 'ring-2 ring-cut' : ''}`}
                    style={{ left: TRACK_X + starts[i] * pps }}
                  >
                    {c.transition ? '⧓' : '+'}
                  </button>
                ),
              )}
            </div>
            {/* text track */}
            <div className="relative mt-2 h-8">
              {project.texts.map((t) => (
                <div
                  key={t.id}
                  onPointerDown={(e) => {
                    ed().set({ selectedText: t.id, selectedClip: null, panel: 'text' })
                    liveDrag(e, (dx, before) => {
                      const d = dx / ed().pxPerSec
                      const len = t.end - t.start
                      const start = Math.max(0, Math.min(totalDuration(before) - len, t.start + d))
                      return { ...before, texts: before.texts.map((x) => (x.id === t.id ? { ...x, start, end: start + len } : x)) }
                    })
                  }}
                  className={`absolute top-0 flex h-8 cursor-grab items-center gap-1.5 overflow-hidden rounded-lg px-2 text-xs font-medium active:cursor-grabbing ${selectedText === t.id ? 'bg-[#ffd233] text-ed-bg ring-2 ring-white' : 'bg-[#e0b81f] text-ed-bg'}`}
                  style={{ left: TRACK_X + t.start * pps, width: Math.max(24, (t.end - t.start) * pps) }}
                >
                  <Type size={12} className="shrink-0" />
                  <span className="truncate">{t.text}</span>
                  <Handle
                    side="right"
                    onPointerDown={(e) =>
                      liveDrag(e, (dx, before) => {
                        const end = Math.max(t.start + 0.3, Math.min(totalDuration(before), t.end + dx / ed().pxPerSec))
                        return { ...before, texts: before.texts.map((x) => (x.id === t.id ? { ...x, end } : x)) }
                      })
                    }
                  />
                </div>
              ))}
            </div>
            {/* pictures over the video */}
            {project.overlays.length > 0 && (
              <div className="relative mt-2 h-7">
                {project.overlays.map((o) => (
                  <div
                    key={o.id}
                    onPointerDown={(e) => {
                      ed().set({ selectedText: o.id, selectedClip: null, panel: 'elements' })
                      liveDrag(e, (dx, before) => {
                        const len = o.end - o.start
                        const start = Math.max(0, Math.min(totalDuration(before) - len, o.start + dx / ed().pxPerSec))
                        return { ...before, overlays: before.overlays.map((x) => (x.id === o.id ? { ...x, start, end: start + len } : x)) }
                      })
                    }}
                    className={`absolute top-0 flex h-7 cursor-grab items-center gap-1.5 overflow-hidden rounded-lg px-2 text-xs font-medium text-white active:cursor-grabbing ${selectedText === o.id ? 'bg-[#d0548c] ring-2 ring-white' : 'bg-[#a8396d]'}`}
                    style={{ left: TRACK_X + o.start * pps, width: Math.max(24, (o.end - o.start) * pps) }}
                  >
                    <Shapes size={12} className="shrink-0" />
                    <span className="truncate">{project.media[o.mediaId]?.name ?? 'Picture'}</span>
                    <Handle
                      side="right"
                      onPointerDown={(e) =>
                        liveDrag(e, (dx, before) => {
                          const end = Math.max(o.start + 0.3, Math.min(totalDuration(before), o.end + dx / ed().pxPerSec))
                          return { ...before, overlays: before.overlays.map((x) => (x.id === o.id ? { ...x, end } : x)) }
                        })
                      }
                    />
                  </div>
                ))}
              </div>
            )}
            {/* zooms, face cam corners and effects */}
            {(project.zooms.length > 0 || project.pips.length > 0 || project.effects.length > 0) && (
              <div className="relative mt-2 h-6">
                {[
                  ...project.zooms.map((z) => ({ id: z.id, start: z.start, end: z.end, label: `Zoom ${z.scale.toFixed(1)}x`, color: 'bg-[#2f6fed]' })),
                  ...project.pips.map((z) => ({ id: z.id, start: z.start, end: z.end, label: 'Face cam', color: 'bg-[#0e9f6e]' })),
                  ...project.effects.map((z) => ({ id: z.id, start: z.start, end: z.end, label: z.kind === 'mono' ? 'B&W' : z.kind, color: 'bg-[#b4235a]' })),
                ].map((x) => (
                  <div
                    key={x.id}
                    onPointerDown={(e) => e.stopPropagation()}
                    className={`group absolute top-0 flex h-6 items-center overflow-hidden rounded-md px-1.5 text-[10px] font-semibold capitalize text-white ${x.color}`}
                    style={{ left: TRACK_X + x.start * pps, width: Math.max(18, (x.end - x.start) * pps) }}
                    title={x.label}
                  >
                    <span className="truncate">{x.label}</span>
                    <button
                      onClick={() => ed().commit((p) => ({ ...p, zooms: p.zooms.filter((o) => o.id !== x.id), pips: p.pips.filter((o) => o.id !== x.id), effects: p.effects.filter((o) => o.id !== x.id) }))}
                      className="absolute right-0.5 hidden h-4 w-4 items-center justify-center rounded bg-black/40 group-hover:flex"
                      aria-label="Remove"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            {/* motion graphics */}
            {project.graphics.length > 0 && (
              <div className="relative mt-2 h-6">
                {project.graphics.map((g) => (
                  <div
                    key={g.id}
                    onPointerDown={(e) => e.stopPropagation()}
                    className={`group absolute top-0 flex h-6 items-center overflow-hidden rounded-md px-1.5 text-[10px] font-semibold text-white ${g.kind === 'scanner' ? 'bg-[#127a3a]' : g.kind === 'highlight' ? 'bg-[#a3261f]' : g.kind === 'censor' ? 'bg-[#52525b]' : 'bg-[#7a4fd6]'}`}
                    style={{ left: TRACK_X + g.start * pps, width: Math.max(18, (g.end - g.start) * pps) }}
                    title={g.kind === 'scanner' ? `Scanner: ${g.label}` : g.kind === 'counter' ? `Counter ${g.text} ${g.icon}` : g.kind === 'censor' ? `Censor (${g.mode})` : `Highlight (${g.mode})`}
                  >
                    <span className="truncate">{g.kind === 'scanner' ? `⌖ ${g.label}` : g.kind === 'counter' ? `${g.text} ${g.icon} ×${g.events.length}` : g.kind === 'censor' ? `▦ ${g.mode}` : `◉ ${g.mode}`}</span>
                    <button
                      onClick={() => ed().commit((p) => ({ ...p, graphics: p.graphics.filter((o) => o.id !== g.id) }))}
                      className="absolute right-0.5 hidden h-4 w-4 items-center justify-center rounded bg-black/40 group-hover:flex"
                      aria-label="Remove"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            {/* placed sound effects: little blocks that step up with pitch */}
            {project.sounds.length > 0 && (
              <div className="relative mt-2 h-7">
                {project.sounds.map((x) => (
                  <div
                    key={x.id}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="group absolute flex h-4 items-center overflow-hidden rounded bg-[#c27c0e] px-1 text-[9px] font-semibold text-white"
                    style={{ left: TRACK_X + x.time * pps, width: Math.max(14, 0.5 * pps), top: Math.max(0, Math.min(12, 6 - x.pitch / 2)) }}
                    title={`${x.kind}${x.pitch ? ` (pitch ${x.pitch > 0 ? '+' : ''}${x.pitch})` : ''} at ${x.time.toFixed(2)}s`}
                  >
                    <span className="truncate">♪ {x.kind}</span>
                    <button
                      onClick={() => ed().commit((p) => ({ ...p, sounds: p.sounds.filter((o) => o.id !== x.id) }))}
                      className="absolute right-0 hidden h-4 w-3 items-center justify-center bg-black/40 group-hover:flex"
                      aria-label="Remove"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            {/* music track */}
            {project.music && (
              <div className="relative mt-2 h-7">
                <div
                  className="absolute top-0 flex h-7 items-center gap-1.5 overflow-hidden rounded-lg bg-[#0f5f4a] px-2 text-xs font-medium text-white/90"
                  style={{ left: TRACK_X, width: Math.min(T, project.media[project.music.mediaId].duration) * pps }}
                >
                  <Music size={12} />
                  <span className="truncate">{project.media[project.music.mediaId].name}</span>
                </div>
              </div>
            )}
          </div>

          {/* playhead */}
          <div className="pointer-events-none absolute bottom-0 top-0 z-20" style={{ left: TRACK_X + time * pps }}>
            <div className="absolute -left-[5px] top-0 h-3 w-[11px] rounded-b-[4px] bg-cut" />
            <div className="absolute left-0 top-0 h-full w-px bg-cut" />
          </div>
        </div>
      </div>
    </div>
  )
}

function Handle({ side, onPointerDown }: { side: 'left' | 'right'; onPointerDown: (e: React.PointerEvent) => void }) {
  return (
    <div
      onPointerDown={onPointerDown}
      className={`absolute top-0 z-10 flex h-full w-2.5 cursor-ew-resize items-center justify-center ${side === 'left' ? 'left-0' : 'right-0'}`}
    >
      <div className="h-1/2 w-[3px] rounded-full bg-white/70" />
    </div>
  )
}

function ClipView({ clip, x, w, selected }: { clip: Clip; x: number; w: number; selected: boolean }) {
  const cv = useRef<HTMLCanvasElement>(null)
  const media = useEditor((s) => s.project.media[clip.mediaId])
  const [, bump] = useState(0)
  useEffect(() => onAssets(() => bump((n) => n + 1)), [])

  useEffect(() => {
    const c = cv.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    const W = Math.max(1, Math.floor(w))
    const H = 84
    c.width = W * dpr
    c.height = H * dpr
    const ctx = c.getContext('2d')!
    ctx.scale(dpr, dpr)
    ctx.fillStyle = '#1e2a4a'
    ctx.fillRect(0, 0, W, H)
    const a = getAssets(clip.mediaId)
    const thumbH = 52
    // filmstrip
    if (a?.thumbs.length) {
      const tw = (a.thumbs[0].width / a.thumbs[0].height) * thumbH
      for (let px = 0; px < W; px += tw) {
        const src = clip.in + (px / W) * (clip.out - clip.in)
        const idx = Math.min(a.thumbs.length - 1, Math.floor(src / a.thumbEvery))
        ctx.drawImage(a.thumbs[idx], px, 0, tw, thumbH)
      }
    }
    // waveform
    ctx.fillStyle = '#121a30'
    ctx.fillRect(0, thumbH, W, H - thumbH)
    if (a?.peaks) {
      ctx.fillStyle = '#7aa2ff'
      const mid = thumbH + (H - thumbH) / 2
      const amp = (H - thumbH) / 2 - 2
      for (let px = 0; px < W; px += 2) {
        const s0 = clip.in + (px / W) * (clip.out - clip.in)
        const s1 = clip.in + ((px + 2) / W) * (clip.out - clip.in)
        let m = 0
        for (let k = Math.floor(s0 * 100); k < Math.ceil(s1 * 100) && k < a.peaks.length; k++) m = Math.max(m, a.peaks[k])
        const h = Math.max(1, Math.min(1, m * 1.6) * amp * clip.volume)
        ctx.fillRect(px, mid - h, 1.4, h * 2)
      }
    }
  })

  const trim = (side: 'left' | 'right') => (e: React.PointerEvent) =>
    liveDrag(e, (dx, before) => {
      const pps = ed().pxPerSec
      const ds = (dx / pps) * clip.speed
      return {
        ...before,
        clips: before.clips.map((c) => {
          if (c.id !== clip.id) return c
          if (side === 'left') return { ...c, in: Math.max(0, Math.min(c.out - 0.1, clip.in + ds)) }
          return { ...c, out: Math.min(media.duration, Math.max(c.in + 0.1, clip.out + ds)) }
        }),
      }
    })

  return (
    <div
      onPointerDown={(e) => {
        e.stopPropagation()
        ed().set({ selectedClip: clip.id, selectedText: null })
      }}
      className={`absolute top-0 h-[84px] overflow-hidden rounded-lg ${selected ? 'ring-2 ring-white' : 'ring-1 ring-black/40'}`}
      style={{ left: x + 1, width: Math.max(2, w - 2) }}
    >
      <canvas ref={cv} className="block h-full w-full" />
      {w > 60 && (
        <div className="pointer-events-none absolute left-1.5 top-1.5 flex gap-1">
          {clip.speed !== 1 && <span className="rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold tnum">{clip.speed}x</span>}
          {clip.zoom !== 1 && <span className="rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold">Zoom</span>}
          {clip.volume === 0 && <span className="rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold">Muted</span>}
        </div>
      )}
      {selected && (
        <>
          <Handle side="left" onPointerDown={trim('left')} />
          <Handle side="right" onPointerDown={trim('right')} />
        </>
      )}
    </div>
  )
}
