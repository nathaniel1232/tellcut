import { useEffect, useRef, useState } from 'react'
import { Pause, Play } from '../icons'
import { engine } from './engine'
import { aspectSize, fmt, totalDuration, type Project } from './project'
import { textBoxes } from './render'
import { ed, useEditor } from './store'

/** Things on screen now that can be dragged, topmost first. */
function hits(p: Project, t: number) {
  const on = (x: { start: number; end: number }) => t >= x.start && t < x.end
  return [
    ...p.overlays.filter(on).map((o) => ({ id: o.id, kind: 'overlay' as const })).reverse(),
    ...p.texts.filter((x) => on(x) && x.style !== 'fullcard' && !x.behind).map((x) => ({ id: x.id, kind: 'text' as const })).reverse(),
    ...p.graphics.filter((g) => g.kind === 'censor' && on(g)).map((g) => ({ id: g.id, kind: 'censor' as const })),
  ]
}

export default function Preview() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const aspect = useEditor((s) => s.project.aspect)
  const playing = useEditor((s) => s.playing)
  const time = useEditor((s) => s.time)
  const project = useEditor((s) => s.project)
  const selected = useEditor((s) => s.selectedText)
  const T = totalDuration(project)
  const busy = useEditor((s) => s.busy)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [hover, setHover] = useState(false)
  const [, redraw] = useState(0)

  useEffect(() => {
    engine.attach(canvas.current!)
    engine.showFrame(useEditor.getState().time)
    return () => engine.detach()
  }, [])

  useEffect(() => {
    const el = box.current!
    const ro = new ResizeObserver(() => {
      const [aw, ah] = aspectSize(aspect)
      const W = el.clientWidth - 48
      const H = el.clientHeight - 32
      const k = Math.min(W / aw, H / ah)
      setSize({ w: Math.floor(aw * k), h: Math.floor(ah * k) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [aspect])

  // the selection outline follows the drawn box a frame later
  useEffect(() => {
    const id = requestAnimationFrame(() => redraw((n) => n + 1))
    return () => cancelAnimationFrame(id)
  }, [time, project, selected])

  const toCanvas = (e: { clientX: number; clientY: number }) => {
    const c = canvas.current!
    const r = c.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height]
  }
  const hitAt = (x: number, y: number) => {
    const s = ed()
    return hits(s.project, s.time).find((h) => {
      const b = textBoxes.get(h.id)
      return b && x >= b[0] && x <= b[0] + b[2] && y >= b[1] && y <= b[1] + b[3]
    })
  }

  const down = (e: React.PointerEvent) => {
    const [x0, y0] = toCanvas(e)
    const hit = hitAt(x0, y0)
    if (!hit) {
      const up = () => (window.removeEventListener('pointerup', up), engine.toggle())
      window.addEventListener('pointerup', up)
      return
    }
    e.preventDefault()
    if (ed().playing) engine.pause()
    ed().set({ selectedText: hit.id, selectedClip: null, panel: hit.kind === 'text' ? 'text' : 'elements' })
    const before = ed().project
    const c = canvas.current!
    const W = c.width
    const H = c.height
    const b0 = textBoxes.get(hit.id)!
    const rect = engine.lastRect
    let moved = false
    const move = (ev: PointerEvent) => {
      const [x, y] = toCanvas(ev)
      const dx = x - x0
      const dy = y - y0
      if (!moved && Math.hypot(dx, dy) < 4) return
      moved = true
      const cx = Math.min(1, Math.max(0, (b0[0] + b0[2] / 2 + dx) / W))
      const cy = Math.min(1, Math.max(0, (b0[1] + b0[3] / 2 + dy) / H))
      let next = before
      if (hit.kind === 'text') next = { ...before, texts: before.texts.map((t) => (t.id === hit.id ? { ...t, at: { x: cx, y: cy } } : t)) }
      else if (hit.kind === 'overlay') next = { ...before, overlays: before.overlays.map((o) => (o.id === hit.id ? { ...o, x: cx, y: cy } : o)) }
      else
        next = {
          ...before,
          graphics: before.graphics.map((g) => {
            if (g.id !== hit.id || g.kind !== 'censor') return g
            const ddx = dx / rect[2]
            const ddy = dy / rect[3]
            return { ...g, box: { ...g.box, x: g.box.x + ddx, y: g.box.y + ddy }, keys: g.keys?.map((k) => ({ ...k, x: k.x + ddx, y: k.y + ddy })) }
          }),
        }
      ed().set({ project: next })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      if (moved) ed().set({ past: [...ed().past, before], future: [] })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  // outline around the selected item while paused
  const c = canvas.current
  const sel = selected && !playing && hits(project, time).some((h) => h.id === selected) ? textBoxes.get(selected) : null
  const k = c && c.width ? size.w / c.width : 0

  return (
    <div className="flex h-full flex-col">
      <div ref={box} className="relative flex min-h-0 flex-1 items-center justify-center">
        <div className="relative" style={{ width: size.w, height: size.h }}>
          <canvas
            ref={canvas}
            onPointerDown={down}
            onPointerMove={(e) => {
              const [x, y] = toCanvas(e)
              setHover(!!hitAt(x, y))
            }}
            style={{ width: size.w, height: size.h }}
            className={`${hover ? 'cursor-move' : 'cursor-pointer'} rounded-xl bg-black shadow-[0_0_0_1px_rgba(255,255,255,0.06),0_20px_60px_rgba(0,0,0,0.5)]`}
          />
          {sel && k > 0 && (
            <div
              className="pointer-events-none absolute rounded-md border-2 border-dashed border-white/80 shadow-[0_0_0_1px_rgba(0,0,0,0.4)]"
              style={{ left: sel[0] * k - 4, top: sel[1] * k - 4, width: sel[2] * k + 8, height: sel[3] * k + 8 }}
            />
          )}
        </div>
        {busy && (
          <div className="absolute left-1/2 top-5 flex -translate-x-1/2 items-center gap-3 rounded-full border border-ed-line bg-ed-panel/95 px-4 py-2 text-sm shadow-xl backdrop-blur">
            <span className="h-2 w-2 animate-pulse rounded-full bg-cut" />
            <span>{busy.text}</span>
            {busy.progress != null && <span className="text-ed-mute tnum">{Math.round(busy.progress * 100)}%</span>}
          </div>
        )}
      </div>
      <div className="flex h-12 shrink-0 items-center justify-center gap-4">
        <span className="w-14 text-right text-xs text-ed-mute tnum">{fmt(time, true)}</span>
        <button
          onClick={() => engine.toggle()}
          aria-label={playing ? 'Pause' : 'Play'}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-ed-text text-ed-bg transition hover:scale-105"
        >
          {playing ? <Pause size={16} /> : <Play size={16} className="translate-x-[1px]" />}
        </button>
        <span className="w-14 text-xs text-ed-dim tnum">{fmt(T, true)}</span>
      </div>
    </div>
  )
}
