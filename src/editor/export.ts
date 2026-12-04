// Fast export with WebCodecs: decode source frames, draw each output frame, encode, mux to MP4.
// Runs as fast as the machine allows (not real time) and does not care if the tab is hidden.
import {
  ALL_FORMATS,
  AudioBufferSink,
  AudioBufferSource,
  BlobSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  canEncodeAudio,
  canEncodeVideo,
} from 'mediabunny'
import { aspectSize, clipLen, totalDuration, type Project } from './project'
import { playSfx, sfxFor } from './render'
import { playSound } from './graphics'
import { scheduleDuck, voiceChain } from './audio'
import { transitionSound } from './transitions'

const FPS = 30
const RATE = 48000

type DrawScene = (ctx: CanvasRenderingContext2D, p: Project, t: number, frame: { src: CanvasImageSource; w: number; h: number } | null) => void

export async function canFastExport() {
  return typeof VideoEncoder !== 'undefined' && (await canEncodeVideo('avc', { width: 1920, height: 1080 })) && (await canEncodeAudio('aac'))
}

export async function fastExport(p: Project, drawScene: DrawScene, onProgress: (v: number) => void, cancelled: () => boolean): Promise<Blob> {
  const T = totalDuration(p)
  const [W, H] = aspectSize(p.aspect, 1920)
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d', { alpha: false })!

  const inputs = new Map<string, Input>()
  const input = async (id: string) => {
    let i = inputs.get(id)
    if (!i) {
      const blob = await (await fetch(p.media[id].url)).blob()
      i = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) })
      inputs.set(id, i)
    }
    return i
  }

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
  const video = new CanvasSource(canvas, { codec: 'avc', bitrate: QUALITY_HIGH })
  output.addVideoTrack(video, { frameRate: FPS })
  const audio = new AudioBufferSource({ codec: 'aac', bitrate: 192_000 })
  output.addAudioTrack(audio)
  await output.start()

  // audio first (a small share of the work): mix the whole edit offline
  onProgress(0.01)
  const mix = await renderAudio(p, T, input)
  onProgress(0.05)
  // don't await here: the muxer interleaves tracks, so audio waits for video to catch up
  const audioDone = audio.add(mix).then(() => audio.close())

  // video: walk the clips in order, decoding only the frames each one needs
  const frames = Math.max(1, Math.round(T * FPS))
  let n = 0
  let start = 0
  for (const c of p.clips) {
    const len = clipLen(c)
    const end = start + len
    const times: number[] = []
    const local: number[] = []
    while (n + times.length < frames && (n + times.length) / FPS < end - 1e-6) {
      const t = (n + times.length) / FPS
      times.push(t)
      local.push(c.in + Math.max(0, t - start) * c.speed)
    }
    const m = p.media[c.mediaId]
    const track = m.kind === 'video' && times.length ? await (await input(m.id)).getPrimaryVideoTrack() : null
    if (track) {
      const sink = new CanvasSink(track, { poolSize: 2 })
      let k = 0
      for await (const wc of sink.canvasesAtTimestamps(local)) {
        if (cancelled()) throw new Error('cancelled')
        const t = times[k++]
        drawScene(ctx, p, t, wc ? { src: wc.canvas, w: wc.canvas.width, h: wc.canvas.height } : null)
        await video.add(t, 1 / FPS)
        n++
        if (n % 15 === 0) onProgress(0.05 + 0.93 * (n / frames))
      }
    } else {
      for (const t of times) {
        drawScene(ctx, p, t, null)
        await video.add(t, 1 / FPS)
        n++
      }
    }
    start = end
  }
  video.close()
  await audioDone
  await output.finalize()
  for (const i of inputs.values()) i.dispose?.()
  onProgress(1)
  return new Blob([output.target.buffer!], { type: 'video/mp4' })
}

export async function renderAudio(p: Project, T: number, input: (id: string) => Promise<Input>): Promise<AudioBuffer> {
  const actx = new OfflineAudioContext(2, Math.max(1, Math.ceil(T * RATE)), RATE)
  const master = actx.createGain()
  master.connect(actx.destination)
  // fades
  master.gain.setValueAtTime(p.fadeIn > 0 ? 0 : 1, 0)
  if (p.fadeIn > 0) master.gain.linearRampToValueAtTime(1, Math.min(p.fadeIn, T))
  if (p.fadeOut > 0) {
    master.gain.setValueAtTime(1, Math.max(0, T - p.fadeOut))
    master.gain.linearRampToValueAtTime(0, T)
  }

  const voice = voiceChain(actx, master)
  voice.set(p.audio.enhance)
  const place = async (mediaId: string, from: number, to: number, at: number, speed: number, volume: number, out: AudioNode = voice.input) => {
    if (volume <= 0 || to <= from) return null
    const track = await (await input(mediaId)).getPrimaryAudioTrack()
    if (!track) return null
    // decoded chunks are ~20 ms each: copy them into one buffer per clip (one node each is very slow)
    const rate = track.sampleRate
    const len = Math.ceil((to - from) * rate)
    if (len <= 0) return null
    const chans = Math.min(2, track.numberOfChannels) || 1
    const joined = actx.createBuffer(chans, len, rate)
    for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers(from, to)) {
      const dst = Math.round((timestamp - from) * rate)
      const srcOff = Math.max(0, -dst)
      const n = Math.min(buffer.length - srcOff, len - Math.max(0, dst))
      if (n <= 0) continue
      for (let ch = 0; ch < chans; ch++) {
        const data = buffer.getChannelData(Math.min(ch, buffer.numberOfChannels - 1)).subarray(srcOff, srcOff + n)
        joined.copyToChannel(data, ch, Math.max(0, dst))
      }
    }
    const g = actx.createGain()
    g.gain.value = volume
    g.connect(out)
    const src = actx.createBufferSource()
    src.buffer = joined
    src.playbackRate.value = speed
    src.connect(g)
    src.start(at)
    return g
  }

  let s = 0
  for (const c of p.clips) {
    await place(c.mediaId, c.in, c.out, s, c.speed, c.volume)
    s += clipLen(c)
  }
  if (p.music) {
    const m = p.media[p.music.mediaId]
    const g = await place(m.id, 0, Math.min(m.duration, T), 0, 1, p.music.volume, master)
    if (g) scheduleDuck(p, g, p.music.volume, T)
  }
  for (const x of p.sounds) if (x.time >= 0 && x.time < T) playSound(actx, master, x.kind, x.pitch, x.volume, x.time)
  if (p.sfx) {
    for (const x of p.texts) {
      const k = sfxFor(x.style)
      if (k && x.start > 0) playSfx(actx, master, k, x.start)
    }
    for (const z of p.zooms) if (z.start > 0) playSfx(actx, master, 'whoosh', z.start)
    let cs = 0
    for (const c of p.clips) {
      if (c.transition && cs > 0 && transitionSound(c.transition.kind)) playSfx(actx, master, 'whoosh', cs)
      cs += clipLen(c)
    }
    for (const e of p.effects) if (e.kind === 'flash' && e.start > 0) playSfx(actx, master, 'whoosh', e.start)
  }
  return actx.startRendering()
}
