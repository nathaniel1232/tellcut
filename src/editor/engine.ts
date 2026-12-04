// Plays the edit: one hidden <video> per file, drawn to a canvas with the look, text and captions.
// Export records that same canvas, so the preview is exactly what you get.
import {
  aspectSize,
  captionLines,
  clipLen,
  locate,
  timelineWords,
  totalDuration,
  type Clip,
  type Media,
  type Project,
} from './project'
import { ed, useEditor } from './store'

import { canFastExport, fastExport } from './export'
import { boxAt, drawFrameGraphics, drawGlitch, drawScreenGraphics, playSound } from './graphics'
import { fontCss, loadFonts, whenFontLoads } from './fonts'
import { compose, ensureTransitionFrames, transitionAt, transitionSound } from './transitions'
import { duckAt, voiceChain, type VoiceChain } from './audio'
import { ensureMasks, maskAt, requestMasks, type MaskPart } from './cutout'
import { FONT, textBoxes, activeZoom, applyZoom, drawEffectsOver, drawOverlay, drawOverlayImage, drawPip, drawProgress, effectOn, imageFor, loadImages, playSfx, sfxFor } from './render'

class Engine {
  canvas: HTMLCanvasElement | null = null
  ctx: CanvasRenderingContext2D | null = null
  // two players per file: one plays while the other waits, already seeked, at the next cut
  els = new Map<string, HTMLVideoElement[]>()
  gains = new Map<HTMLVideoElement, GainNode>()
  actx: AudioContext | null = null
  master: GainNode | null = null
  recordDest: MediaStreamAudioDestinationNode | null = null
  voice: VoiceChain | null = null
  enhanced = false
  raf = 0
  activeIdx = -1
  active: HTMLVideoElement | null = null
  prepared: { index: number; el: HTMLVideoElement; ready: boolean } | null = null
  switching = false
  recorder: MediaRecorder | null = null
  onEnd: (() => void) | null = null
  captionCache: { key: unknown; lines: ReturnType<typeof captionLines> } = { key: null, lines: [] }

  attach(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d', { alpha: false })
    this.resize()
    this.loop()
  }

  detach() {
    cancelAnimationFrame(this.raf)
    this.canvas = null
    this.ctx = null
  }

  resize(long = 1920) {
    if (!this.canvas) return
    const [w, h] = aspectSize(ed().project.aspect, long)
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w
      this.canvas.height = h
    }
  }

  audio() {
    if (!this.actx) {
      this.actx = new AudioContext()
      this.master = this.actx.createGain()
      this.master.connect(this.actx.destination)
      this.voice = voiceChain(this.actx, this.master)
      this.recordDest = this.actx.createMediaStreamDestination()
      this.master.connect(this.recordDest)
    }
    if (this.actx.state === 'suspended') this.actx.resume()
    return this.actx
  }

  players(media: Media) {
    let list = this.els.get(media.id)
    if (!list) {
      list = []
      const count = media.kind === 'audio' ? 1 : 2
      for (let i = 0; i < count; i++) {
        const v = document.createElement(media.kind === 'audio' ? 'audio' : 'video') as HTMLVideoElement
        v.src = media.url
        v.preload = 'auto'
        v.playsInline = true
        v.crossOrigin = 'anonymous'
        const actx = this.audio()
        const g = actx.createGain()
        g.gain.value = 0
        actx.createMediaElementSource(v).connect(g).connect(media.kind === 'audio' ? this.master! : this.voice!.input)
        this.gains.set(v, g)
        v.addEventListener('seeked', () => this.invalidate())
        v.addEventListener('loadeddata', () => this.invalidate())
        list.push(v)
      }
      this.els.set(media.id, list)
    }
    return list
  }
  el(media: Media) {
    return this.players(media)[0]
  }

  private setGains(active: Clip | null, el: HTMLVideoElement | null, p: Project) {
    const music = p.music ? this.els.get(p.music.mediaId)?.[0] : null
    for (const [v, g] of this.gains) {
      let vol = 0
      if (active && v === el) vol = active.volume
      if (music && v === music) vol = p.music!.volume * duckAt(p, ed().time)
      g.gain.value = vol
    }
  }

  async play() {
    const s = ed()
    const p = s.project
    if (!p.clips.length) return
    this.audio()
    let t = s.time
    if (t >= totalDuration(p) - 0.05) t = 0
    s.set({ playing: true, time: t })
    await this.startAt(t)
  }

  pause() {
    for (const list of this.els.values()) for (const v of list) v.pause()
    ed().set({ playing: false })
    this.activeIdx = -1
    this.prepared = null
  }

  toggle() {
    ed().playing ? this.pause() : this.play()
  }

  /** Seek a player to timeline time t and start playing from there (used for jumps, not for cuts). */
  private async startAt(t: number) {
    const p = ed().project
    const loc = locate(p, t)
    if (!loc) return
    this.switching = true
    this.prepared = null
    this.recorder?.state === 'recording' && this.recorder.pause()
    for (const list of this.els.values()) for (const v of list) v.pause()
    const v = this.el(p.media[loc.clip.mediaId])
    v.playbackRate = loc.clip.speed
    if (Math.abs(v.currentTime - loc.source) > 0.04) {
      v.currentTime = loc.source
      await new Promise((r) => v.addEventListener('seeked', r, { once: true }))
    }
    this.active = v
    this.activeIdx = loc.index
    this.lastSfxT = -1
    this.setGains(loc.clip, v, p)
    if (this.voice) this.voice.set((this.enhanced = p.audio.enhance))
    this.syncMusic(t, true)
    if (!ed().playing) {
      this.switching = false
      return
    }
    try {
      await v.play()
    } catch {
      /* autoplay blocked: user presses play again */
    }
    this.draw()
    this.recorder?.state === 'paused' && this.recorder.resume()
    this.switching = false
  }

  /** Get the player for clip i+1 seeked and waiting before the current clip ends. */
  private prepareNext(i: number) {
    const p = ed().project
    const c = p.clips[i]
    const next = p.clips[i + 1]
    if (!next || (this.prepared && this.prepared.index === i + 1)) return
    if (next.mediaId === c.mediaId && Math.abs(next.in - c.out) < 0.05) return
    const list = this.players(p.media[next.mediaId])
    const el = list.find((v) => v !== this.active) ?? list[0]
    if (el === this.active) return
    const prep = { index: i + 1, el, ready: false }
    this.prepared = prep
    el.pause()
    el.playbackRate = next.speed
    el.currentTime = next.in
    el.addEventListener('seeked', () => (prep.ready = true), { once: true })
  }

  private syncMusic(t: number, force = false) {
    const p = ed().project
    if (!p.music) return
    const m = this.el(p.media[p.music.mediaId])
    const dur = p.media[p.music.mediaId].duration
    if (!ed().playing || t >= dur) {
      m.pause()
      return
    }
    if (force || Math.abs(m.currentTime - t) > 0.3) m.currentTime = t
    if (m.paused) m.play().catch(() => {})
  }

  seek(t: number) {
    const s = ed()
    const T = totalDuration(s.project)
    t = Math.min(Math.max(t, 0), Math.max(0, T - 0.001))
    s.set({ time: t })
    if (s.playing) this.startAt(t)
    else this.showFrame(t)
  }

  showFrame(t: number) {
    const p = ed().project
    const loc = locate(p, t)
    if (!loc) return this.draw()
    const v = this.el(p.media[loc.clip.mediaId])
    this.active = v
    if (Math.abs(v.currentTime - loc.source) > 0.02) v.currentTime = loc.source
    else this.draw()
  }

  // Background tabs throttle requestAnimationFrame to a few frames a second. A worker timer
  // keeps cuts and export frames on time when the tab is hidden.
  lastFrame = 0
  clock: Worker | null = null
  startClock() {
    if (this.clock) return
    const src = 'setInterval(() => postMessage(0), 16)'
    this.clock = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })))
    this.clock.onmessage = () => {
      if (ed().playing && performance.now() - this.lastFrame > 40) this.frame()
    }
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop)
    this.startClock()
    this.frame()
  }

  private frame() {
    this.lastFrame = performance.now()
    const s = ed()
    if (s.playing && !this.switching) this.tick()
    if (s.playing || this.dirty) {
      this.dirty = false
      this.draw()
    }
  }
  dirty = true
  invalidate() {
    this.dirty = true
  }

  private tick() {
    const s = ed()
    const p = s.project
    const i = this.activeIdx
    const c = p.clips[i]
    const v = this.active
    if (!c || !v) return
    const start = p.clips.slice(0, i).reduce((a, x) => a + clipLen(x), 0)
    const t = start + (v.currentTime - c.in) / c.speed
    if ((c.out - v.currentTime) / c.speed < 1.5) this.prepareNext(i)
    if (v.currentTime >= c.out - 0.02 || v.ended) {
      const next = p.clips[i + 1]
      if (!next) {
        s.set({ time: totalDuration(p) })
        this.pause()
        this.onEnd?.()
        return
      }
      const nt = start + clipLen(c)
      s.set({ time: nt })
      const prep = this.prepared
      if (next.mediaId === c.mediaId && Math.abs(next.in - c.out) < 0.05) {
        // contiguous piece of the same file: keep playing
        v.playbackRate = next.speed
        this.activeIdx = i + 1
        this.setGains(next, v, p)
      } else if (prep && prep.index === i + 1 && prep.ready) {
        // instant cut to the waiting player
        v.pause()
        this.active = prep.el
        this.activeIdx = i + 1
        this.prepared = null
        this.setGains(next, prep.el, p)
        prep.el.play().catch(() => {})
      } else this.startAt(nt + 0.0001)
      return
    }
    s.set({ time: Math.max(t, start) })
    this.sfx(p, t)
    this.syncMusic(t)
    if (this.voice && this.enhanced !== p.audio.enhance) {
      this.enhanced = p.audio.enhance
      this.voice.set(this.enhanced)
    }
    // music dips under speech
    const music = p.music ? this.els.get(p.music.mediaId)?.[0] : null
    const mg = music && this.gains.get(music)
    if (mg && this.actx) mg.gain.setTargetAtTime(p.music!.volume * duckAt(p, t), this.actx.currentTime, 0.08)
    // fades on audio too
    if (this.master) {
      const T = totalDuration(p)
      this.master.gain.value = fadeAt(p, t, T)
    }
  }

  draw() {
    const ctx = this.ctx
    const cv = this.canvas
    if (!ctx || !cv) return
    const s = ed()
    const p = s.project
    this.resize()
    const t = s.time
    const loc = p.clips.length ? locate(p, t) : null
    let frame: { src: CanvasImageSource; w: number; h: number } | null = null
    if (loc) {
      const m = p.media[loc.clip.mediaId]
      const v = this.active && this.els.get(m.id)?.includes(this.active) ? this.active : this.els.get(m.id)?.[0]
      if (v && v.readyState >= 2 && m.width) frame = { src: v, w: v.videoWidth, h: v.videoHeight }
    }
    this.drawScene(ctx, p, t, frame)
  }

  /** One finished frame at timeline time t from a source frame (a playing <video> or a decoded frame). */
  drawScene(ctx: CanvasRenderingContext2D, p: Project, t: number, frame: { src: CanvasImageSource; w: number; h: number } | null) {
    const W = ctx.canvas.width
    const H = ctx.canvas.height
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, W, H)
    const T = totalDuration(p)
    const loc = p.clips.length ? locate(p, t) : null
    let rect: [number, number, number, number] = [0, 0, W, H]
    if (loc && frame) {
      rect = this.drawLayer(ctx, p, t, frame, loc.clip, true)
      // transition from the clip before: hold its last frame and mix
      const tr = transitionAt(p, t, () => this.invalidate())
      if (tr && tr.tail) {
        const a = scratch('ta', W, H)
        const actx = a.getContext('2d')!
        actx.fillStyle = '#000'
        actx.fillRect(0, 0, W, H)
        this.drawLayer(actx, p, t, { src: tr.tail, w: tr.tail.width, h: tr.tail.height }, tr.from, false)
        const b = scratch('tb', W, H)
        b.getContext('2d')!.drawImage(ctx.canvas, 0, 0)
        compose(ctx, a, b, tr.kind, tr.k, W, H)
      }
      // the plain frame, for putting cut-out objects back over text that goes behind them
      if (p.texts.some((x) => x.behind && t >= x.start && t < x.end)) {
        const b = (this.base ??= document.createElement('canvas'))
        if (b.width !== W || b.height !== H) (b.width = W), (b.height = H)
        b.getContext('2d')!.drawImage(ctx.canvas, 0, 0)
      }
      drawGrade(ctx, p, t, W, H)
      const cr = p.crop ?? { x: 0, y: 0, w: 1, h: 1 }
      for (const pip of p.pips) if (t >= pip.start && t < pip.end) drawPip(ctx, frame.src, frame.w, frame.h, pip, W, H, t, cr)
    }
    drawEffectsOver(ctx, p.effects, W, H, t)
    const gl = p.effects.find((e) => e.kind === 'glitch' && t >= e.start && t < e.end)
    if (gl) drawGlitch(ctx, t, 1)
    const card = p.texts.find((x) => x.style === 'fullcard' && t >= x.start && t < x.end)
    for (const o of p.overlays) {
      if (t < o.start || t >= o.end) continue
      const img = imageFor(p, o.mediaId, () => this.invalidate())
      if (img) drawOverlayImage(ctx, o, img, W, H, t)
    }
    for (const x of p.texts) {
      if (x.style === 'fullcard' || t < x.start || t >= x.end) continue
      if (!x.behind) {
        drawOverlay(ctx, x, W, H, t)
        continue
      }
      const b = boxAt(x.behind, t)
      const [dx, dy, dw, dh] = rect
      drawOverlay(ctx, x, W, H, t, { x: dx + b.x * dw, y: dy + b.y * dh, w: b.w * dw, h: b.h * dh })
      const mask = maskAt(x, t)
      if (mask && this.base) this.drawCutout(ctx, p, t, mask, rect)
      else if (!mask) requestMasks(p, x, () => this.invalidate())
    }
    drawScreenGraphics(ctx, p, t, rect)
    if (p.captions.on && !card) this.drawCaptions(ctx, p, t, W, H)
    if (card) drawOverlay(ctx, card, W, H, t)
    drawProgress(ctx, p, t, T, W, H)
    const fd = fadeAt(p, t, T)
    if (fd < 1) {
      ctx.fillStyle = `rgba(0,0,0,${1 - fd})`
      ctx.fillRect(0, 0, W, H)
    }
  }

  /** One source frame drawn for a clip: background, crop, fit, rotation, zoom moves, colour, censor boxes and (live) frame graphics. */
  drawLayer(ctx: CanvasRenderingContext2D, p: Project, t: number, frame: { src: CanvasImageSource; w: number; h: number }, clip: Clip, live: boolean): [number, number, number, number] {
    const W = ctx.canvas.width
    const H = ctx.canvas.height
    const v = frame.src
    const vw = frame.w
    const vh = frame.h
    const cr = p.crop ?? { x: 0, y: 0, w: 1, h: 1 }
    const sx = cr.x * vw
    const sy = cr.y * vh
    const sw = cr.w * vw
    const sh = cr.h * vh
    const rot = clip.rotate ?? 0
    const side = rot === 90 || rot === 270
    const ew = side ? sh : sw // size on screen after rotation
    const eh = side ? sw : sh
    const scaleFill = Math.max(W / ew, H / eh)
    const scaleFit = Math.min(W / ew, H / eh)
    const sc = (p.fit === 'fit' ? scaleFit : scaleFill) * clip.zoom
    const dw = ew * sc
    const dh = eh * sc
    const dx = (W - dw) / 2
    const dy = (H - dh) / 2
    const flip = clip.flipH || clip.flipV || rot
    const put = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => {
      if (!flip) return c.drawImage(v, sx, sy, sw, sh, x, y, w, h)
      c.save()
      c.translate(x + w / 2, y + h / 2)
      c.rotate((rot * Math.PI) / 180)
      c.scale(clip.flipH ? -1 : 1, clip.flipV ? -1 : 1)
      const [rw, rh] = side ? [h, w] : [w, h]
      c.drawImage(v, sx, sy, sw, sh, -rw / 2, -rh / 2, rw, rh)
      c.restore()
    }
    if (dw < W - 1 || dh < H - 1) {
      if (p.background === 'blur' || !p.background) {
        // blurred fill behind, like vertical edits of landscape footage
        ctx.save()
        ctx.filter = `blur(${Math.round(W / 40)}px) brightness(0.55)`
        const k = Math.max(W / ew, H / eh) * 1.1
        put(ctx, (W - ew * k) / 2, (H - eh * k) / 2, ew * k, eh * k)
        ctx.restore()
      } else {
        ctx.fillStyle = p.background
        ctx.fillRect(0, 0, W, H)
      }
    }
    ctx.save()
    const zm = activeZoom(p, t)
    if (zm) applyZoom(ctx, zm, [dx, dy, dw, dh], W, H)
    if (effectOn(p, 'shake', t)) ctx.translate(Math.sin(t * 61) * W * 0.004, Math.cos(t * 53) * H * 0.004)
    let f = lookFilter(p)
    if (effectOn(p, 'mono', t)) f += ' grayscale(1)'
    if (effectOn(p, 'blur', t)) f += ` blur(${Math.round(W / 120)}px)`
    ctx.filter = f
    put(ctx, dx, dy, dw, dh)
    ctx.filter = 'none'
    // blurred / pixelated boxes (faces, plates, private info), following the thing when tracked
    for (const g of p.graphics) {
      if (g.kind !== 'censor' || t < g.start || t >= g.end) continue
      const b = boxAt(g, t)
      const x = dx + b.x * dw
      const y = dy + b.y * dh
      const w = b.w * dw
      const h = b.h * dh
      if (live) textBoxes.set(g.id, [x, y, w, h])
      ctx.save()
      ctx.beginPath()
      ctx.roundRect(x, y, w, h, Math.min(w, h) * 0.18)
      ctx.clip()
      if (g.mode === 'black') {
        ctx.fillStyle = '#000'
        ctx.fillRect(x, y, w, h)
      } else if (g.mode === 'pixelate') {
        const px = scratch('px', Math.max(2, Math.round(w / Math.max(8, w / 14))), Math.max(2, Math.round(h / Math.max(8, w / 14))))
        const pc = px.getContext('2d')!
        pc.drawImage(ctx.canvas, x, y, w, h, 0, 0, px.width, px.height)
        ctx.imageSmoothingEnabled = false
        ctx.drawImage(px, 0, 0, px.width, px.height, x, y, w, h)
        ctx.imageSmoothingEnabled = true
      } else {
        ctx.filter = `blur(${Math.round(Math.max(w, h) / 10)}px)`
        put(ctx, dx, dy, dw, dh)
        ctx.filter = 'none'
      }
      ctx.restore()
    }
    if (live) drawFrameGraphics(ctx, p, t, [dx, dy, dw, dh])
    ctx.restore()
    if (live) this.lastRect = [dx, dy, dw, dh]
    return [dx, dy, dw, dh]
  }

  base: HTMLCanvasElement | null = null
  lastRect: [number, number, number, number] = [0, 0, 1, 1]
  fg: HTMLCanvasElement | null = null
  /** The object (mask, in frame space) cut from the plain frame and laid back on top. */
  private drawCutout(ctx: CanvasRenderingContext2D, p: Project, t: number, mask: MaskPart[], rect: [number, number, number, number]) {
    const W = ctx.canvas.width
    const H = ctx.canvas.height
    const fg = (this.fg ??= document.createElement('canvas'))
    if (fg.width !== W || fg.height !== H) (fg.width = W), (fg.height = H)
    const f = fg.getContext('2d')!
    f.clearRect(0, 0, W, H)
    f.save()
    const zm = activeZoom(p, t)
    if (zm) applyZoom(f, zm, rect, W, H)
    // blend the two nearest masks so the edge moves smoothly instead of jumping
    f.globalCompositeOperation = 'lighter'
    for (const m of mask) {
      f.globalAlpha = m.w
      f.drawImage(m.c, rect[0] + m.dx * rect[2], rect[1] + m.dy * rect[3], rect[2], rect[3])
    }
    f.restore()
    f.globalCompositeOperation = 'source-in'
    f.drawImage(this.base!, 0, 0)
    f.globalCompositeOperation = 'source-over'
    ctx.drawImage(fg, 0, 0)
  }

  /** Sounds for overlays that start between the last frame and now. */
  private lastSfxT = -1
  private sfx(p: Project, t: number) {
    const prev = this.lastSfxT
    this.lastSfxT = t
    if (!this.actx || !this.master || prev < 0 || t < prev || t - prev > 0.5) return
    const hit = (start: number) => start > prev && start <= t
    // placed sounds always play (the sfx switch is for the automatic ones)
    for (const x of p.sounds) if (hit(x.time)) playSound(this.actx, this.master, x.kind, x.pitch, x.volume)
    if (!p.sfx) return
    let cs = 0
    for (const c of p.clips) {
      if (c.transition && hit(cs) && transitionSound(c.transition.kind)) playSfx(this.actx, this.master, 'whoosh')
      cs += clipLen(c)
    }
    for (const x of p.texts) {
      const k = sfxFor(x.style)
      if (k && hit(x.start)) return playSfx(this.actx, this.master, k)
    }
    for (const z of p.zooms) if (hit(z.start)) return playSfx(this.actx, this.master, 'whoosh')
    for (const e of p.effects) if (e.kind === 'flash' && hit(e.start)) return playSfx(this.actx, this.master, 'whoosh')
  }

  private drawCaptions(ctx: CanvasRenderingContext2D, p: Project, t: number, W: number, H: number) {
    const key = [p.clips, p.words, p.captions.perLine]
    const ck = this.captionCache
    if (ck.key === null || (ck.key as any[]).some((k, i) => k !== key[i])) {
      ck.key = key
      ck.lines = captionLines(timelineWords(p), p.captions.perLine)
    }
    const line = ck.lines.find((l) => t >= l.t0 && t < l.t1 + 0.05)
    if (!line) return
    const { style, position } = p.captions
    const base = Math.min(W, H)
    const size = Math.round(base * (style === 'pop' ? 0.075 : 0.055) * (p.captions.size ?? 1))
    ctx.save()
    ctx.font = p.captions.font && p.captions.font !== 'system' ? fontCss(p.captions.font, size) : `${style === 'clean' ? 600 : 800} ${size}px ${FONT}`
    ctx.textBaseline = 'middle'
    const words = line.words.map((w) => (style === 'pop' ? w.text.toUpperCase() : w.text).trim())
    const space = ctx.measureText(' ').width * 1.7
    const widths = words.map((w) => ctx.measureText(w).width)
    const total = widths.reduce((a, b) => a + b, 0) + space * (words.length - 1)
    const y = position === 'top' ? H * 0.16 : position === 'center' ? H * 0.5 : H * (H > W ? 0.72 : 0.84)
    let x = (W - total) / 2
    if (style === 'box') {
      const pad = size * 0.4
      ctx.fillStyle = 'rgba(0,0,0,0.72)'
      roundRect(ctx, x - pad, y - size * 0.75, total + pad * 2, size * 1.5, size * 0.3)
      ctx.fill()
    }
    words.forEach((w, i) => {
      const word = line.words[i]
      const active = t >= word.t0 && t < word.t1 + 0.08
      const spoken = t >= word.t0
      ctx.save()
      if (style === 'pop' && active) {
        const k = Math.min(1, (t - word.t0) / 0.09)
        const sc = 1 + 0.07 * (1 - Math.abs(1 - k))
        ctx.translate(x + widths[i] / 2, y)
        ctx.scale(sc, sc)
        ctx.translate(-(x + widths[i] / 2), -y)
      }
      if (style !== 'box') {
        ctx.lineJoin = 'round'
        ctx.lineWidth = size * (style === 'pop' ? 0.2 : 0.12)
        ctx.strokeStyle = 'rgba(0,0,0,0.9)'
        ctx.strokeText(w, x, y)
      }
      ctx.fillStyle = style === 'pop' ? (active ? p.captions.color ?? '#FFD233' : '#fff') : spoken ? '#fff' : 'rgba(255,255,255,0.55)'
      ctx.fillText(w, x, y)
      ctx.restore()
      x += widths[i] + space
    })
    ctx.restore()
  }

  fastCancelled = false
  /** Export: WebCodecs (faster than real time) where the browser can, else record the canvas in real time. */
  async export(onProgress: (v: number) => void): Promise<Blob> {
    const p = ed().project
    if (!this.canvas || !totalDuration(p)) throw new Error('Nothing to export yet')
    this.pause()
    if (p.texts.some((x) => x.behind)) {
      ed().set({ busy: { text: 'Cutting out objects' } })
      try {
        await ensureMasks(p)
      } finally {
        ed().set({ busy: null })
      }
    }
    await loadFonts([...p.texts.map((x) => x.font), p.captions.font])
    await ensureTransitionFrames(p)
    await loadImages(p)
    if (await canFastExport()) {
      this.fastCancelled = false
      ed().set({ exporting: 0 })
      try {
        const blob = await fastExport(p, (ctx, q, t, f) => this.drawScene(ctx, q, t, f), onProgress, () => this.fastCancelled)
        ed().set({ exporting: null })
        return blob
      } catch (e) {
        if (this.fastCancelled) throw new Error('Export cancelled')
        console.warn('[export] fast export failed, recording in real time instead', e)
      }
    }
    return this.recordExport(onProgress)
  }

  /** Real-time export of the canvas plus mixed audio. */
  async recordExport(onProgress: (v: number) => void): Promise<Blob> {
    const s = ed()
    const p = s.project
    const T = totalDuration(p)
    if (!this.canvas || !T) throw new Error('Nothing to export yet')
    this.pause()
    this.audio()
    const stream = this.canvas.captureStream(30)
    this.recordDest!.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr))
    const types = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm']
    const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t)) ?? ''
    const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 12_000_000 })
    const chunks: Blob[] = []
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    const done = new Promise<Blob>((res) => (rec.onstop = () => res(new Blob(chunks, { type: mimeType.split(';')[0] || 'video/webm' }))))
    this.recorder = rec
    s.set({ time: 0, exporting: 0 })
    // prime the first frame before recording starts
    await this.startAt(0)
    rec.start(250)
    rec.pause()
    const unsub = useEditor.subscribe((st, prev) => {
      if (st.time !== prev.time && st.exporting != null) onProgress(Math.min(st.time / T, 1))
    })
    const ended = new Promise<void>((r) => (this.onEnd = r))
    s.set({ playing: true })
    await this.startAt(0)
    await ended
    unsub()
    this.onEnd = null
    // let the last frame land
    await new Promise((r) => setTimeout(r, 200))
    rec.stop()
    this.recorder = null
    const blob = await done
    ed().set({ exporting: null })
    return blob
  }

  cancelExport() {
    this.fastCancelled = true
    if (!this.recorder) {
      ed().set({ exporting: null })
      return
    }
    this.recorder.onstop = null
    this.recorder.stop()
    this.recorder = null
    this.onEnd?.()
    this.onEnd = null
    this.pause()
    ed().set({ exporting: null })
  }
}


const scratches = new Map<string, HTMLCanvasElement>()
function scratch(name: string, w: number, h: number) {
  let c = scratches.get(name)
  if (!c) scratches.set(name, (c = document.createElement('canvas')))
  if (c.width !== w || c.height !== h) (c.width = w), (c.height = h)
  return c
}

let grainTile: HTMLCanvasElement | null = null
let grainSeed = -1
/** Warmth, tint, vignette and film grain over the whole picture. */
function drawGrade(ctx: CanvasRenderingContext2D, p: Project, t: number, W: number, H: number) {
  const l = p.look
  if (l.warmth !== 0) {
    ctx.save()
    ctx.globalCompositeOperation = 'soft-light'
    ctx.globalAlpha = Math.min(Math.abs(l.warmth), 1) * 0.5
    ctx.fillStyle = l.warmth > 0 ? '#ff9a3c' : '#3c8cff'
    ctx.fillRect(0, 0, W, H)
    ctx.restore()
  }
  if (l.tint) {
    ctx.save()
    ctx.globalCompositeOperation = 'soft-light'
    ctx.globalAlpha = Math.min(Math.abs(l.tint), 1) * 0.45
    ctx.fillStyle = l.tint > 0 ? '#ff3cc8' : '#3cff6e'
    ctx.fillRect(0, 0, W, H)
    ctx.restore()
  }
  if (l.vignette) {
    ctx.save()
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.55)
    g.addColorStop(0, 'rgba(0,0,0,0)')
    g.addColorStop(1, `rgba(0,0,0,${Math.min(1, l.vignette) * 0.85})`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
    ctx.restore()
  }
  if (l.grain) {
    const seed = Math.floor(t * 24)
    if (!grainTile) grainTile = document.createElement('canvas')
    if (seed !== grainSeed) {
      grainSeed = seed
      grainTile.width = grainTile.height = 256
      const g = grainTile.getContext('2d')!
      const img = g.createImageData(256, 256)
      let r = seed * 9301 + 49297
      for (let i = 0; i < img.data.length; i += 4) {
        r = (r * 9301 + 49297) % 233280
        const v = (r / 233280) * 255
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v
        img.data[i + 3] = 255
      }
      g.putImageData(img, 0, 0)
    }
    ctx.save()
    ctx.globalCompositeOperation = 'overlay'
    ctx.globalAlpha = Math.min(1, l.grain) * 0.35
    const k = Math.max(1, Math.round(Math.min(W, H) / 540))
    ctx.fillStyle = ctx.createPattern(grainTile, 'repeat')!
    ctx.scale(k, k)
    ctx.fillRect(0, 0, W / k, H / k)
    ctx.restore()
  }
}

function fadeAt(p: Project, t: number, T: number) {
  let f = 1
  if (p.fadeIn > 0 && t < p.fadeIn) f = Math.min(f, t / p.fadeIn)
  if (p.fadeOut > 0 && t > T - p.fadeOut) f = Math.min(f, Math.max(0, (T - t) / p.fadeOut))
  return f
}

function lookFilter(p: Project) {
  const l = p.look
  return `brightness(${l.brightness}) contrast(${l.contrast}) saturate(${l.saturation})`
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

export const engine = new Engine()
whenFontLoads(() => engine.invalidate())

// redraw whenever the edit changes while paused
useEditor.subscribe((s, prev) => {
  if (s.project !== prev.project) {
    engine.resize()
    if (!s.playing) engine.showFrame(s.time)
    engine.invalidate()
  } else if (s.time !== prev.time && !s.playing) engine.invalidate()
})
