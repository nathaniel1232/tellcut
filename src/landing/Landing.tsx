import Lenis from 'lenis'
import { AnimatePresence, motion, useMotionValueEvent, useScroll, useTransform } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { Arrow, Check, Mic, Plus, Undo } from '../icons'
import { Logo } from '../icons'
import { go } from '../main'
import { DotField, Magnetic, Reveal, Spotlight } from './fx'
import HeroDemo from './HeroDemo'

const COMMANDS = [
  'Cut the pauses',
  'Remove the ums',
  'Make it 9:16 for TikTok',
  'Add captions at the bottom',
  'Cut the first 3 seconds',
  'Put a green scanner on the car',
  'Flash them red one by one',
  'Add a ding going up in pitch',
  'Pop +1 every time I score',
  'Make it glitch out when it dies',
  'Add a title that says “Day one”',
  'Trim it to 30 seconds',
  'Edit it for me',
  'Zoom in when I say the price',
  'Fade out at the end',
  'Make the music quieter',
]

export default function Landing() {
  useEffect(() => {
    document.title = 'Tellcut · Edit video by telling it what to do'
    const lenis = new Lenis({ lerp: 0.1 })
    let raf = 0
    const loop = (t: number) => {
      lenis.raf(t)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      lenis.destroy()
    }
  }, [])

  return (
    <div className="bg-paper text-ink">
      <Nav />
      <Hero />
      <Marquee />
      <Features />
      <ScriptStory />
      <Privacy />
      <Faq />
      <Final />
      <Footer />
    </div>
  )
}

function Nav() {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
  return (
    <header className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${scrolled ? 'border-b border-line bg-white/80 backdrop-blur-xl' : 'border-b border-transparent'}`}>
      <div className="mx-auto flex h-16 max-w-[1200px] items-center px-5 sm:px-8">
        <a href="/" onClick={(e) => (e.preventDefault(), window.scrollTo({ top: 0, behavior: 'smooth' }))}>
          <Logo size={24} />
        </a>
        <nav className="ml-10 hidden gap-1 text-sm text-ink-2 md:flex">
          {[
            ['features', 'What it does'],
            ['script', 'Script editing'],
            ['faq', 'FAQ'],
          ].map(([id, label]) => (
            <button key={id} onClick={() => jump(id)} className="rounded-full px-3.5 py-2 transition hover:bg-wash hover:text-ink">
              {label}
            </button>
          ))}
        </nav>
        <button onClick={() => go('/editor')} className="ml-auto rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-black">
          Open the editor
        </button>
      </div>
    </header>
  )
}

function Hero() {
  return (
    <section className="relative overflow-hidden pt-32 sm:pt-40">
      <DotField className="pointer-events-none absolute inset-x-0 top-0 h-[760px] w-full" />
      <div className="relative mx-auto max-w-[1200px] px-5 sm:px-8">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }} className="mb-7 flex justify-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3.5 py-1.5 text-[13px] text-ink-2">
            <span className="h-1.5 w-1.5 rounded-full bg-cut" />
            Free while in early access
          </span>
        </motion.div>
        <h1 className="mx-auto max-w-[980px] text-center font-display text-[41px] font-semibold leading-[0.98] tracking-[-0.045em] sm:text-[76px] lg:text-[96px]">
          {['Edit video by', 'telling it what to do.'].map((line, i) => (
            <span key={i} className="block overflow-hidden pb-[0.06em]">
              <motion.span className="block" initial={{ y: '105%' }} animate={{ y: 0 }} transition={{ duration: 0.9, delay: 0.1 + i * 0.12, ease: [0.22, 1, 0.36, 1] }}>
                {i === 1 ? (
                  <>
                    telling it <span className="text-cut">what to do.</span>
                  </>
                ) : (
                  line
                )}
              </motion.span>
            </span>
          ))}
        </h1>
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5, duration: 0.8 }} className="mx-auto mt-7 max-w-[520px] text-center text-[17px] leading-relaxed text-ink-2 sm:text-lg">
          Drop in a raw take and say “edit it for me”. You get cuts, captions, zooms and callouts on a timeline you can still change.
        </motion.p>
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.65, duration: 0.8 }} className="mt-9 flex flex-wrap items-center justify-center gap-3">
          <Magnetic onClick={() => go('/editor')} className="flex items-center gap-2 rounded-full bg-cut px-7 py-4 text-[15px] font-semibold text-white shadow-[0_10px_30px_-10px_rgba(255,90,31,0.7)] transition-colors hover:bg-cut-2">
            Start editing <Arrow size={17} />
          </Magnetic>
          <Magnetic onClick={() => go('/editor?sample')} strength={0.2} className="rounded-full border border-line bg-white px-7 py-4 text-[15px] font-semibold text-ink transition-colors hover:border-ink-3">
            Try it on a sample
          </Magnetic>
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 60 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.8, duration: 1.1, ease: [0.22, 1, 0.36, 1] }} className="mt-16 sm:mt-20">
          <HeroDemo />
        </motion.div>
      </div>
    </section>
  )
}

function Marquee() {
  const row = [...COMMANDS, ...COMMANDS]
  return (
    <section className="relative mt-20 overflow-hidden py-6 [mask-image:linear-gradient(90deg,transparent,#000_12%,#000_88%,transparent)]">
      <div className="marquee flex w-max gap-3">
        {row.map((c, i) => (
          <span key={i} className="whitespace-nowrap rounded-full border border-line px-5 py-2.5 text-[15px] text-ink-2">
            “{c}”
          </span>
        ))}
      </div>
    </section>
  )
}

function Features() {
  return (
    <section id="features" className="mx-auto max-w-[1200px] px-5 pt-28 sm:px-8 sm:pt-36">
      <Reveal>
        <h2 className="max-w-[760px] font-display text-[38px] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-[56px]">
          The boring part of editing, <span className="text-ink-3">done in a sentence.</span>
        </h2>
      </Reveal>
      <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card title="Cuts the dead air" body="Finds every pause from the audio itself and closes the gap. Gentle, normal or tight." visual={<VisPauses />} />
        <Card title="Captions that follow the voice" body="Word by word, highlighted as they're spoken. They stay in sync after every cut." visual={<VisCaptions />} delay={0.05} />
        <Card title="Any format" body="16:9 for YouTube, 9:16 for TikTok and Reels, 1:1 and 4:5 for the feed. Fill or fit with a blurred edge." visual={<VisFormats />} delay={0.1} />
        <Card title="Zooms, callouts and cards" body="Punch-ins on your face, zooms into your screen with your face cam in the corner, and the real numbers called out." visual={<VisCallouts />} />
        <Card title="Speak your edit" body="Tap the mic and say what you want. Works in any language your browser understands." visual={<VisVoice />} delay={0.05} />
        <Card title="Nothing is final" body="Every change lands on the timeline. Drag it, trim it, or undo just that request." visual={<VisUndo />} delay={0.1} />
      </div>
    </section>
  )
}

function Card({ title, body, visual, delay = 0 }: { title: string; body: string; visual: React.ReactNode; delay?: number }) {
  return (
    <Reveal delay={delay}>
      <Spotlight className="h-full rounded-[24px] border border-line bg-white p-2 transition-colors hover:border-[#d8d8dc]">
        <div className="flex h-[200px] items-center justify-center overflow-hidden rounded-[18px] bg-wash">{visual}</div>
        <div className="px-4 pb-4 pt-5">
          <h3 className="text-[17px] font-semibold tracking-tight">{title}</h3>
          <p className="mt-1.5 text-[15px] leading-relaxed text-ink-3">{body}</p>
        </div>
      </Spotlight>
    </Reveal>
  )
}

function VisPauses() {
  const [cut, setCut] = useState(false)
  useEffect(() => {
    const id = setInterval(() => setCut((c) => !c), 2200)
    return () => clearInterval(id)
  }, [])
  const segs = [10, 4, 14, 5, 9, 3, 12]
  return (
    <div className="flex h-16 w-[78%] items-center">
      {segs.map((w, i) => {
        const gap = i % 2 === 1
        return (
          <motion.div
            key={i}
            animate={{ flexGrow: gap && cut ? 0.0001 : w }}
            transition={{ duration: 0.6, ease: [0.65, 0, 0.35, 1] }}
            style={{ flexBasis: 0 }}
            className={`flex h-full items-center justify-center gap-[3px] overflow-hidden ${gap ? 'bg-cut/15' : 'mx-[1px] rounded-md bg-ink'}`}
          >
            {!gap && Array.from({ length: w }, (_, k) => <span key={k} className="w-[2px] shrink-0 rounded-full bg-white/80" style={{ height: `${25 + ((k * 37 + i * 11) % 60)}%` }} />)}
          </motion.div>
        )
      })}
    </div>
  )
}

function VisCaptions() {
  const words = ['one', 'take', 'is', 'enough']
  const [i, setI] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setI((x) => (x + 1) % (words.length + 2)), 420)
    return () => clearInterval(id)
  }, [])
  return (
    <div className="flex h-[150px] w-[260px] items-end justify-center rounded-xl bg-[#1d1a18] pb-6">
      <div className="flex flex-wrap justify-center gap-x-2 px-4 text-[19px] font-black uppercase tracking-tight">
        {words.map((w, k) => (
          <motion.span key={k} animate={{ scale: k === i ? 1.12 : 1, opacity: k <= i ? 1 : 0.25 }} className={k === i ? 'text-[#FFD233]' : 'text-white'}>
            {w}
          </motion.span>
        ))}
      </div>
    </div>
  )
}

function VisFormats() {
  const forms = [
    { r: '16 / 9', h: 74, label: '16:9' },
    { r: '9 / 16', h: 128, label: '9:16' },
    { r: '1 / 1', h: 90, label: '1:1' },
  ]
  const [a, setA] = useState(1)
  useEffect(() => {
    const id = setInterval(() => setA((x) => (x + 1) % 3), 1600)
    return () => clearInterval(id)
  }, [])
  return (
    <div className="flex items-end gap-4">
      {forms.map((f, i) => (
        <div key={f.label} className="flex flex-col items-center gap-2">
          <motion.div animate={{ backgroundColor: i === a ? '#0b0b0c' : '#e2e2e6' }} className="rounded-lg" style={{ height: f.h, aspectRatio: f.r }} />
          <span className={`text-xs font-medium tnum ${i === a ? 'text-ink' : 'text-ink-3'}`}>{f.label}</span>
        </div>
      ))}
    </div>
  )
}

function VisCallouts() {
  return (
    <div className="relative h-[150px] w-[260px] overflow-hidden rounded-xl bg-gradient-to-br from-[#3a2a22] to-[#151515]">
      <motion.div initial={{ scale: 0.6, rotate: -8, opacity: 0 }} whileInView={{ scale: 1, rotate: -4, opacity: 1 }} viewport={{ once: false }} transition={{ type: 'spring', stiffness: 260, damping: 14 }} className="absolute left-4 top-4 rounded-md border-[3px] border-ink bg-[#FFD233] px-2.5 py-0.5 text-[20px] font-black text-ink shadow-[3px_3px_0_#0b0b0c]">
        DAY 7
      </motion.div>
      <span className="absolute right-3 top-3 rounded-full bg-black/70 px-2 py-0.5 text-[9px] font-bold text-white">DAY 7 · <span className="text-[#FFD233]">ROAD TO $1M</span></span>
      <motion.span initial={{ y: 10, opacity: 0 }} whileInView={{ y: 0, opacity: 1 }} transition={{ delay: 0.35 }} className="absolute right-3 top-10 rounded-full bg-white px-3 py-1 text-[12px] font-semibold text-ink shadow-lg">
        1 download
      </motion.span>
      <div className="absolute bottom-3 left-3 h-12 w-[72px] rounded-md border-2 border-white/90 bg-gradient-to-b from-[#c9a27f] to-[#6e4f3a]" />
      <span className="absolute bottom-4 right-4 text-[15px] font-black uppercase tracking-tight text-white [text-shadow:0_2px_0_#000]">
        That's <span className="text-[#FFD233]">insane</span>
      </span>
    </div>
  )
}

function VisLooks() {
  const looks = [
    ['Original', 'none'],
    ['Cinematic', 'contrast(1.25) saturate(0.8) sepia(0.2)'],
    ['Warm', 'sepia(0.35) saturate(1.2)'],
    ['Mono', 'grayscale(1) contrast(1.2)'],
  ]
  return (
    <div className="grid grid-cols-4 gap-2 px-6">
      {looks.map(([n, f]) => (
        <div key={n} className="flex flex-col items-center gap-2">
          <div className="h-[96px] w-[64px] rounded-lg bg-gradient-to-b from-[#7fb2d9] via-[#e5a066] to-[#3a5a3a]" style={{ filter: f }} />
          <span className="text-[11px] text-ink-3">{n}</span>
        </div>
      ))}
    </div>
  )
}

function VisVoice() {
  const text = 'Make the intro shorter'
  const [n, setN] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setN((x) => (x > text.length + 8 ? 0 : x + 1)), 90)
    return () => clearInterval(id)
  }, [])
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="rec-pulse flex h-14 w-14 items-center justify-center rounded-full bg-cut text-white">
        <Mic size={22} />
      </div>
      <div className="h-6 text-[17px] font-medium tracking-tight">{text.slice(0, n)}</div>
    </div>
  )
}

function VisUndo() {
  return (
    <div className="w-[240px] overflow-hidden rounded-xl border border-line bg-white text-[13px]">
      {['Removed 6 pauses (9.1s)', 'Captions on', 'Format 9:16'].map((s) => (
        <div key={s} className="flex items-center gap-2 border-b border-line px-3 py-2.5">
          <Check size={14} className="text-[#1f9d57]" />
          {s}
        </div>
      ))}
      <div className="flex items-center gap-2 bg-wash px-3 py-2.5 text-ink-3">
        <Undo size={13} /> Undo this
      </div>
    </div>
  )
}

const SCRIPT: { t: string; cut?: boolean }[] = [
  { t: 'So' },
  { t: 'um,', cut: true },
  { t: 'today' },
  { t: 'I' },
  { t: 'want' },
  { t: 'to' },
  { t: 'show' },
  { t: 'you' },
  { t: 'how' },
  { t: 'I' },
  { t: 'uh,', cut: true },
  { t: 'edit' },
  { t: 'my' },
  { t: 'videos.' },
  { t: 'Wait,', cut: true },
  { t: 'let', cut: true },
  { t: 'me', cut: true },
  { t: 'start', cut: true },
  { t: 'over.', cut: true },
  { t: 'I' },
  { t: 'film' },
  { t: 'one' },
  { t: 'take,' },
  { t: 'like,', cut: true },
  { t: 'delete' },
  { t: 'the' },
  { t: 'words' },
  { t: 'I' },
  { t: "don't" },
  { t: 'want,' },
  { t: 'and' },
  { t: 'the' },
  { t: 'video' },
  { t: 'follows.' },
]

function ScriptStory() {
  const ref = useRef<HTMLDivElement>(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] })
  const cuts = SCRIPT.map((w, i) => (w.cut ? i : -1)).filter((i) => i >= 0)
  const [done, setDone] = useState(0)
  useMotionValueEvent(scrollYProgress, 'change', (v) => setDone(Math.round(Math.min(1, Math.max(0, (v - 0.1) / 0.7)) * cuts.length)))
  const struck = new Set(cuts.slice(0, done))
  const seconds = (38 - done * 1.4).toFixed(1)
  const barW = useTransform(scrollYProgress, [0.1, 0.8], ['100%', '74%'])

  return (
    <section id="script" ref={ref} className="relative mt-32 h-[260vh] sm:mt-40">
      <div className="sticky top-0 flex h-screen items-center">
        <div className="mx-auto grid w-full max-w-[1200px] items-center gap-12 px-5 sm:px-8 lg:grid-cols-[1fr_1.1fr]">
          <div>
            <h2 className="font-display text-[38px] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-[56px]">
              Or just edit
              <br />
              the words.
            </h2>
            <p className="mt-5 max-w-[420px] text-[17px] leading-relaxed text-ink-2">Tellcut writes out everything you say. Delete a word from the script and it's gone from the video.</p>
          </div>
          <div className="rounded-[24px] border border-line bg-white p-6 shadow-[0_30px_80px_-40px_rgba(11,11,12,0.25)] sm:p-8">
            <p className="text-[21px] leading-[1.7] tracking-tight sm:text-[25px]">
              {SCRIPT.map((w, i) => {
                const gone = struck.has(i)
                return (
                  <motion.span key={i} animate={{ opacity: gone ? 0.28 : 1 }} className={`relative ${gone ? 'text-cut line-through decoration-2' : ''}`}>
                    {w.t}{' '}
                  </motion.span>
                )
              })}
            </p>
            <div className="mt-8 flex items-center gap-4">
              <div className="h-3 flex-1 overflow-hidden rounded-full bg-wash">
                <motion.div className="h-full rounded-full bg-ink" style={{ width: barW }} />
              </div>
              <span className="w-14 text-right text-sm font-semibold tnum">{seconds}s</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

function Privacy() {
  return (
    <section className="mx-auto max-w-[1200px] px-5 py-28 sm:px-8 sm:py-36">
      <Reveal>
        <div className="grid gap-10 rounded-[28px] bg-ink p-8 text-white sm:p-14 lg:grid-cols-[1.3fr_1fr]">
          <h2 className="font-display text-[34px] font-semibold leading-[1.05] tracking-[-0.03em] sm:text-[48px]">Your video file never leaves your computer.</h2>
          <ul className="space-y-4 self-end text-[15px] leading-relaxed text-white/70">
            <li className="flex gap-3">
              <Check size={18} className="mt-0.5 shrink-0 text-cut" />
              Playback, speech-to-text and export all run in your browser.
            </li>
            <li className="flex gap-3">
              <Check size={18} className="mt-0.5 shrink-0 text-cut" />
              The assistant sees your request, the transcript and a few still frames, never the video file.
            </li>
            <li className="flex gap-3">
              <Check size={18} className="mt-0.5 shrink-0 text-cut" />
              No upload wait, so a long take opens as fast as a short one.
            </li>
          </ul>
        </div>
      </Reveal>
    </section>
  )
}

const FAQ = [
  ['What does it cost?', 'Nothing while Tellcut is in early access. You need no account to try it.'],
  ['What can I export?', 'A 1080p MP4, rendered on your own computer, usually faster than the video plays. Your footage is never uploaded.'],
  ['Which videos work best?', 'Talking videos, gameplay and screen recordings: vlogs, tutorials, product demos and TikToks. Clips up to about 20 minutes run smoothly today.'],
  ['Can it do motion graphics?', 'Yes. Ask for a scanner that follows something, highlights that flash in turn, counters that pop and fly to a corner, glitches and sounds that rise in pitch. Attach a screenshot of a style you like and it matches it.'],
  ['What can the assistant not do yet?', "It edits what you filmed. It doesn't generate new footage, change voices, or remove backgrounds. Text behind a moving object works, but on busy footage the cut-out edge can be rough."],
  ['Which languages?', 'It hears which language you speak and captions in it, Norwegian and Swedish included. You can talk to the assistant in yours too.'],
]

function Faq() {
  const [open, setOpen] = useState<number | null>(0)
  return (
    <section id="faq" className="mx-auto max-w-[860px] px-5 pb-28 sm:px-8 sm:pb-36">
      <Reveal>
        <h2 className="font-display text-[38px] font-semibold tracking-[-0.035em] sm:text-[48px]">Questions</h2>
      </Reveal>
      <div className="mt-10 border-t border-line">
        {FAQ.map(([q, a], i) => (
          <div key={q} className="border-b border-line">
            <button onClick={() => setOpen(open === i ? null : i)} className="flex w-full items-center justify-between gap-6 py-6 text-left text-[17px] font-medium tracking-tight sm:text-lg">
              {q}
              <motion.span animate={{ rotate: open === i ? 45 : 0 }} className="shrink-0 text-ink-3">
                <Plus size={20} />
              </motion.span>
            </button>
            <AnimatePresence initial={false}>
              {open === i && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
                  <p className="max-w-[640px] pb-6 text-[16px] leading-relaxed text-ink-3">{a}</p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        ))}
      </div>
    </section>
  )
}

function Final() {
  return (
    <section className="px-3 pb-3 sm:px-4 sm:pb-4">
      <div className="relative overflow-hidden rounded-[28px] bg-cut px-6 py-24 text-center text-white sm:py-32">
        <Reveal>
          <h2 className="mx-auto max-w-[820px] font-display text-[42px] font-semibold leading-[1] tracking-[-0.04em] sm:text-[72px]">Your next edit is one sentence away.</h2>
          <div className="mt-10 flex justify-center">
            <Magnetic onClick={() => go('/editor')} className="flex items-center gap-2 rounded-full bg-white px-8 py-4 text-[16px] font-semibold text-ink transition-colors hover:bg-[#f1f1f1]">
              Open the editor <Arrow size={18} />
            </Magnetic>
          </div>
        </Reveal>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-4 px-5 py-10 text-sm text-ink-3 sm:flex-row sm:items-center sm:px-8">
      <Logo size={20} />
      <span>© {new Date().getFullYear()} Tellcut</span>
    </footer>
  )
}
