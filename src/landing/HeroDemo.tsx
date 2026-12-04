import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Mic, Send, Spark } from '../icons'

type Scene = { prompt: string; steps: string[] }
const SCENES: Scene[] = [
  { prompt: 'Cut the pauses and the ums', steps: ['Removed 4 pauses (6.4s)', 'Removed 3 filler words'] },
  { prompt: 'Make it vertical with captions', steps: ['Format 9:16', 'Captions on'] },
  { prompt: 'Give it a warm, cinematic look', steps: ['Look: cinematic', 'Warmth +40'] },
]
const CAPTION = ['THIS', 'IS', 'A', 'QUICK', 'TEST', 'I', 'RECORDED', 'IT', 'IN', 'ONE', 'TAKE']

// speech blocks and the pauses between them (relative widths)
const SEGMENTS = [
  { w: 9 },
  { w: 4, gap: true },
  { w: 14 },
  { w: 6, gap: true },
  { w: 12 },
  { w: 2.5, gap: true },
  { w: 16 },
  { w: 5, gap: true },
  { w: 11 },
  { w: 3, gap: true },
  { w: 10 },
]

function useBars(n: number, seed: number) {
  return useMemo(() => {
    let s = seed
    const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280)
    return Array.from({ length: n }, (_, i) => 0.25 + 0.75 * Math.abs(Math.sin(i * 0.7 + seed)) * (0.5 + r() * 0.5))
  }, [n, seed])
}

export default function HeroDemo() {
  const [scene, setScene] = useState(0)
  const [typed, setTyped] = useState('')
  const [phase, setPhase] = useState<'typing' | 'thinking' | 'done'>('typing')
  const [applied, setApplied] = useState(0) // how many scenes have landed
  const [word, setWord] = useState(0)
  const timers = useRef<number[]>([])

  useEffect(() => {
    const later = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms))
    const sc = SCENES[scene]
    setTyped('')
    setPhase('typing')
    let i = 0
    const typeNext = () => {
      i++
      setTyped(sc.prompt.slice(0, i))
      if (i < sc.prompt.length) later(38 + Math.random() * 40, typeNext)
      else
        later(500, () => {
          setPhase('thinking')
          later(1100, () => {
            setPhase('done')
            setApplied(scene + 1)
            later(3600, () => {
              if (scene === SCENES.length - 1) {
                setApplied(0)
                later(900, () => setScene(0))
              } else setScene(scene + 1)
            })
          })
        })
    }
    later(700, typeNext)
    return () => {
      timers.current.forEach(clearTimeout)
      timers.current = []
    }
  }, [scene])

  useEffect(() => {
    const id = setInterval(() => setWord((w) => (w + 1) % CAPTION.length), 330)
    return () => clearInterval(id)
  }, [])

  const cut = applied >= 1
  const vertical = applied >= 2
  const graded = applied >= 3
  const line = Math.floor(word / 3) * 3
  const showUser = phase !== 'typing'

  return (
    <div className="relative mx-auto w-full max-w-[1120px] overflow-hidden rounded-[22px] bg-[#0c0c0e] text-[#ededf0] shadow-[0_40px_120px_-30px_rgba(11,11,12,0.45),0_0_0_1px_rgba(11,11,12,0.08)]">
      {/* window bar */}
      <div className="flex h-10 items-center gap-2 border-b border-white/[0.06] px-4">
        <span className="h-3 w-3 rounded-full bg-white/15" />
        <span className="h-3 w-3 rounded-full bg-white/15" />
        <span className="h-3 w-3 rounded-full bg-white/15" />
        <span className="ml-3 text-xs text-white/40">Sample talk.mp4</span>
        <span className="ml-auto rounded-full bg-[#ff5a1f] px-3 py-1 text-[11px] font-semibold text-white">Export</span>
      </div>

      <div className="flex flex-col md:flex-row">
        <div className="min-w-0 flex-1">
          {/* preview */}
          <div className="flex h-[300px] items-center justify-center bg-[#08080a] sm:h-[380px]">
            <motion.div
              layout
              transition={{ type: 'spring', stiffness: 120, damping: 20 }}
              className="relative overflow-hidden rounded-lg bg-black"
              style={vertical ? { height: '88%', aspectRatio: '9 / 16' } : { width: '82%', aspectRatio: '16 / 9', maxHeight: '88%' }}
            >
              <video
                src="/samples/sample.mp4"
                autoPlay
                muted
                loop
                playsInline
                className="absolute inset-0 h-full w-full object-cover transition-[filter] duration-1000"
                style={{ filter: graded ? 'contrast(1.2) saturate(0.85) sepia(0.25) brightness(0.95)' : 'none' }}
              />
              <AnimatePresence>
                {vertical && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-x-0 top-[64%] flex justify-center gap-[0.35em] px-2 text-center text-[17px] font-black tracking-tight sm:text-[20px]">
                    {CAPTION.slice(line, line + 3).map((w, i) => (
                      <motion.span
                        key={line + i}
                        animate={{ scale: line + i === word ? 1.12 : 1 }}
                        className={line + i === word ? 'text-[#FFD233]' : 'text-white'}
                        style={{ WebkitTextStroke: '5px rgba(0,0,0,0.9)', paintOrder: 'stroke fill' }}
                      >
                        {w}
                      </motion.span>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          </div>

          {/* timeline */}
          <div className="border-t border-white/[0.06] px-4 pb-4 pt-3">
            <div className="mb-2 flex items-center justify-between text-[11px] text-white/40 tnum">
              <span>Timeline</span>
              <motion.span key={cut ? 'a' : 'b'} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}>
                {cut ? '0:17' : '0:24'}
              </motion.span>
            </div>
            <div className="flex h-14 overflow-hidden rounded-md">
              {SEGMENTS.map((s, i) => (
                <motion.div
                  key={i}
                  animate={{ flexGrow: s.gap && cut ? 0.0001 : s.w, opacity: s.gap && cut ? 0 : 1 }}
                  transition={{ duration: 0.7, delay: s.gap ? i * 0.05 : 0, ease: [0.65, 0, 0.35, 1] }}
                  style={{ flexBasis: 0 }}
                  className={`relative overflow-hidden ${s.gap ? 'bg-[#ff5a1f]/25' : 'bg-[#1e2a4a]'} ${!s.gap ? 'mx-[1px] rounded-[4px]' : ''}`}
                >
                  <Bars seed={i + 1} gap={!!s.gap} />
                </motion.div>
              ))}
            </div>
          </div>
        </div>

        {/* chat */}
        <div className="flex w-full flex-col border-t border-white/[0.06] md:w-[300px] md:border-l md:border-t-0">
          <div className="flex h-11 items-center gap-2 border-b border-white/[0.06] px-4 text-[13px] font-semibold">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#ff5a1f]">
              <Spark size={13} />
            </span>
            Assistant
          </div>
          <div className="flex min-h-[180px] flex-1 flex-col justify-end gap-3 p-4">
            <AnimatePresence mode="popLayout">
              {showUser && (
                <motion.div key={`u${scene}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="self-end rounded-2xl rounded-br-md bg-[#ededf0] px-3.5 py-2 text-[13px] text-[#0c0c0e]">
                  {SCENES[scene].prompt}
                </motion.div>
              )}
              {phase === 'thinking' && (
                <motion.p key={`t${scene}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="shimmer text-[13px]">
                  Editing
                </motion.p>
              )}
              {phase === 'done' && (
                <motion.div key={`d${scene}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="overflow-hidden rounded-xl border border-white/[0.08]">
                  {SCENES[scene].steps.map((s) => (
                    <div key={s} className="flex items-center gap-2 border-b border-white/[0.08] px-3 py-2 text-[12px] last:border-0">
                      <Check size={13} className="text-[#46d483]" />
                      {s}
                    </div>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <div className="p-3 pt-0">
            <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-black/40 p-2 pl-3">
              <span className="min-h-[20px] flex-1 truncate text-[13px] text-white/90">
                {phase === 'typing' ? typed : ''}
                {phase === 'typing' && <span className="caret ml-[1px] inline-block h-[14px] w-[1.5px] translate-y-[2px] bg-white" />}
                {phase !== 'typing' && <span className="text-white/30">Ask for an edit…</span>}
              </span>
              <Mic size={15} className="text-white/40" />
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#ff5a1f]">
                <Send size={14} />
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function Bars({ seed, gap }: { seed: number; gap: boolean }) {
  const bars = useBars(40, seed)
  return (
    <div className="absolute inset-0 flex items-center gap-[2px] px-1">
      {bars.map((b, i) => (
        <div key={i} className={`w-[2px] shrink-0 rounded-full ${gap ? 'bg-[#ff5a1f]/50' : 'bg-[#7aa2ff]'}`} style={{ height: `${(gap ? 0.08 : b) * 80}%` }} />
      ))}
    </div>
  )
}
