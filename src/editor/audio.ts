// Voice clean-up and music ducking, shared by the preview (live AudioContext) and the export (offline).
import { timelineWords, type Project } from './project'

export type VoiceChain = { input: GainNode; set: (enhance: boolean) => void }

/** Rumble cut, a little presence, gentle compression and make-up gain. Off = transparent. */
export function voiceChain(ctx: BaseAudioContext, out: AudioNode): VoiceChain {
  const input = ctx.createGain()
  const hp = ctx.createBiquadFilter()
  hp.type = 'highpass'
  const mud = ctx.createBiquadFilter()
  mud.type = 'peaking'
  mud.frequency.value = 300
  mud.Q.value = 1
  const presence = ctx.createBiquadFilter()
  presence.type = 'peaking'
  presence.frequency.value = 3500
  presence.Q.value = 0.8
  const air = ctx.createBiquadFilter()
  air.type = 'highshelf'
  air.frequency.value = 9000
  const comp = ctx.createDynamicsCompressor()
  const makeup = ctx.createGain()
  input.connect(hp).connect(mud).connect(presence).connect(air).connect(comp).connect(makeup).connect(out)
  const set = (on: boolean) => {
    hp.frequency.value = on ? 85 : 10
    mud.gain.value = on ? -2.5 : 0
    presence.gain.value = on ? 3.5 : 0
    air.gain.value = on ? 2 : 0
    comp.threshold.value = on ? -26 : 0
    comp.ratio.value = on ? 3.5 : 1
    comp.knee.value = on ? 8 : 0
    comp.attack.value = 0.006
    comp.release.value = 0.2
    makeup.gain.value = on ? 1.6 : 1
  }
  set(false)
  return { input, set }
}

const DUCK = 0.35

/** Stretches of speech on the timeline (words closer than 0.45 s joined). */
let memo: { key: unknown; ranges: [number, number][] } = { key: null, ranges: [] }
export function speechRanges(p: Project): [number, number][] {
  if (memo.key === p.clips && memo.ranges && (memo as any).words === p.words) return memo.ranges
  const out: [number, number][] = []
  for (const w of timelineWords(p)) {
    const last = out[out.length - 1]
    if (last && w.t0 - last[1] < 0.45) last[1] = Math.max(last[1], w.t1)
    else out.push([w.t0, w.t1])
  }
  memo = { key: p.clips, ranges: out }
  ;(memo as any).words = p.words
  return out
}

/** Music level multiplier at time t (1 = full). */
export function duckAt(p: Project, t: number) {
  if (!p.audio.duck || !p.music) return 1
  return speechRanges(p).some(([a, b]) => t >= a - 0.15 && t <= b + 0.3) ? DUCK : 1
}

/** Gain automation for the export: dip under each stretch of speech. */
export function scheduleDuck(p: Project, g: GainNode, volume: number, T: number) {
  g.gain.setValueAtTime(volume, 0)
  if (!p.audio.duck) return
  for (const [a, b] of speechRanges(p)) {
    if (a > T) break
    const s = Math.max(0, a - 0.15)
    g.gain.setTargetAtTime(volume * DUCK, s, 0.06)
    g.gain.setTargetAtTime(volume, b + 0.3, 0.15)
  }
}
