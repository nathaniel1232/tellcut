// Hand-written test videos for the benchmark: what the browser would send for a real talking-head vlog
// (edit description, transcript in both formats, plan facts). Written for testing, not real recordings.
// Each sentence: [text, pause after in seconds]. Speech runs at about 2.6 words a second.

function build(name, sentences, { fps = 30, size = '1920x1080' } = {}) {
  const words = []
  let t = 0.4
  for (const [text, pause] of sentences) {
    for (const w of text.split(' ')) {
      const d = Math.max(0.18, 0.12 + w.length * 0.045)
      words.push({ i: words.length, text: w, t0: t, t1: t + d })
      t += d + 0.04
    }
    t += pause
  }
  const T = +(t + 0.6).toFixed(2)
  const wordsText = words.map((w, k) => `${k && w.t0 - words[k - 1].t1 >= 0.5 ? '| ' : ''}${w.i}:${w.text}@${w.t0.toFixed(2)}`).join(' ')
  const segs = []
  let a = 0
  for (let k = 0; k < words.length; k++) {
    const w = words[k]
    const next = words[k + 1]
    if (!(!next || /[.!?]$/.test(w.text) || next.t0 - w.t1 >= 0.6 || k - a >= 24)) continue
    const span = words.slice(a, k + 1)
    segs.push(`[${span[0].i}-${w.i}] ${span[0].t0.toFixed(1)}-${w.t1.toFixed(1)}: ${span.map((x) => x.text).join(' ')}`)
    a = k + 1
  }
  return {
    name,
    words,
    context: {
      edit: [
        `Duration ${T.toFixed(2)}s, format 16:9 (fill), playhead at 0.00s.`,
        'Clips (timeline seconds):',
        `- 0.00-${T.toFixed(2)} from "${name}" speed 1 volume 1 zoom 1 (${size}, ${fps} fps)`,
        'No text overlays.',
        'Audio: voice enhance off, music ducking on.',
        'Crop: none. Automatic pop/whoosh sounds on overlays on.',
        'Captions off.',
        'Look: none.',
        'Fades and music: Fade in 0s, fade out 0s. Music: none.',
        `Spoken language: ${name.includes('norsk') ? 'Norwegian' : 'English'}. Write on-screen text in that language unless the user asks otherwise.`,
      ].join('\n'),
      words: wordsText,
      segments: segs.join('\n'),
    },
    meta: { duration: T, words: words.length, ids: [], images: [], clips: 1, hasMusic: false },
  }
}

export const FIXTURES = {
  vlog: build('day12-raw.mov', [
    ['Day 12 of building Tellcut.', 0.9],
    ['So today I want to, um, so today I want to show you the new auto edit.', 0.4],
    ['Yesterday I had exactly 3 signups.', 0.3],
    ['Today I have 41 signups, which is honestly crazy.', 1.2],
    ['Uh, let me, let me show you the dashboard real quick.', 0.5],
    ['So this is the dashboard, and you can see the signups going up here.', 0.4],
    ['The main thing I changed is the landing page.', 0.3],
    ['Before, it just said AI video editor, which means nothing.', 0.3],
    ['Now it says drop your raw vlog, get a finished edit.', 1.4],
    ['Wait, cut that, I said it wrong.', 0.8],
    ['Now it says drop your raw vlog and get a finished edit in two minutes.', 0.6],
    ['And Tellcut is the product, so you just upload, type what you want, and it edits.', 0.5],
    ['The thing I am most excited about is text behind objects.', 0.3],
    ['You can put a title behind yourself and it follows you.', 1.0],
    ['Um, the bad news is I spent like 40 dollars on ads and got nothing.', 0.4],
    ['Zero downloads from ads.', 1.1],
    ['So I am turning the ads off and doing TikTok instead.', 0.4],
    ['Plan for tomorrow: fix the export bug, post 3 TikToks, and email 10 creators.', 0.6],
    ['That is it for day 12, see you tomorrow.', 0.3],
  ]),
  norsk: build('dag5-norsk.mov', [
    ['Dag 5 av å bygge appen min.', 0.8],
    ['Så i dag skal jeg, eh, i dag skal jeg vise dere den nye funksjonen.', 0.5],
    ['I går hadde jeg 2 brukere.', 0.3],
    ['I dag har jeg 17 brukere, og det er helt sykt.', 1.1],
    ['Øh, la meg vise dere dashbordet.', 0.4],
    ['Her ser dere at antall brukere går opp.', 0.5],
    ['Det viktigste jeg endret var forsiden.', 0.3],
    ['Før sto det bare AI app, og det betyr ingenting.', 1.3],
    ['Vent, kutt det, jeg sa det feil.', 0.7],
    ['Før sto det bare AI app, nå står det hva appen faktisk gjør.', 0.6],
    ['Appen heter Tellcut, og du laster bare opp videoen og skriver hva du vil.', 0.5],
    ['Plan for i morgen: fikse eksport, lage 3 TikToks og sende e-post til 10 skapere.', 0.6],
    ['Det var dag 5, vi ses i morgen.', 0.3],
  ]),
}

/** Word index of the first word containing this text (for checks). */
export const wordAt = (fx, text) => fx.words.findIndex((w) => w.text.toLowerCase().includes(text.toLowerCase()))
