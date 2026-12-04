// Tiny API server: /api/chat turns a request plus the current edit into edit steps.
// In production it also serves the built site from dist/.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Anthropic from '@anthropic-ai/sdk'

const PORT = Number(process.env.API_PORT || (process.env.NODE_ENV === "production" ? process.env.PORT : 0) || 8797)
const MODEL = process.env.TELLCUT_MODEL || 'claude-opus-5-5'
const here = path.dirname(fileURLToPath(import.meta.url))
const dist = path.join(here, '..', 'dist')
const hasKey = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN)
const client = hasKey ? new Anthropic() : null
// Temporary dev testing without an API key: TELLCUT_BRIDGE=1 writes each request to .bridge/
// and waits for a human (or a Claude Code session) to write .bridge/<id>.response.json.
const BRIDGE = !hasKey && process.env.TELLCUT_BRIDGE === '1' && process.env.NODE_ENV !== 'production'
const bridgeDir = path.join(here, '..', '.bridge')
const aiOn = hasKey || BRIDGE

const SYSTEM = `You are the editor inside Tellcut, a video editor people control by chatting. The user sees a preview, a timeline and this chat. You change the video by calling the edit_video tool with a list of steps; the app runs them in order and shows the result immediately. You get the current edit as text (clips, overlays, transcript with word indexes and timeline seconds) and still frames of the video with their timeline times, so you can read what is on screen.

How to work:
- If the request needs an edit, call edit_video once with every step needed, then write one or two short plain sentences saying what you changed. No lists, no emojis, no em dashes.
- If the request is a question or too vague to act on, answer briefly or ask one short question. A sensible default beats a question for small things.
- All times are timeline seconds of the current edit. Steps run in order, and cuts shift everything after them. So put every overlay, zoom and effect step BEFORE any cut step, and order cuts from the end of the video backwards.
- To cut by what is said, use delete_words with transcript word indexes (inclusive).
- Coordinates (zoom focus x/y, face cam box) are fractions 0..1 of the frames you see (left/top = 0).
- Motion graphics: add_scanner (HUD lock-on brackets with a label) and add_highlight (a box or ellipse that flashes, pulses or glows) sit on a thing in the frame. Give its box at the START time, read from the frame at that time, and set track: true when the thing moves so the app follows it through the video. "Flash them one by one" = one add_highlight per thing with staggered starts. Counters (add_counter) pop "+1" with an icon from a spot and fly it to a running tally in a corner; give every moment in times.
- Sounds: add_sound places a synthesized sound at a time, with pitch in semitones ("going up in pitch" = +2 or +3 each). When the user asks for "the sound effect for that", add a fitting add_sound at the same moments.
- Timing things to what happens on screen (a block breaking, a hit, a death) needs frames close together: if the frames you have are too far apart, return ONLY a view_frames step {start, end, count} first and say nothing else; you will get those frames and then make the edit. Never guess exact moments you cannot see.
- Reference images: the user may attach images (a style they like from another video). Match their look with the steps you have (colour, shape, label style) and say what you matched.
- Text behind a thing ("XP slides up from behind the dragon", "title behind me"): add_text with behind_x/behind_y/behind_w/behind_h = the thing's box at the start time, read from the frames. The app follows it and cuts it out so the text sits behind it; it slides up from behind by default. Keep the text big and short.
- Styling text: pick fonts and colours that fit the video (e.g. Anton or Bebas for punchy hooks, Playfair for calm or classy, Bangers or Luckiest Guy for gaming and fun, Press Start for retro games). Keep one or two fonts per video.
- Transitions: only where a cut changes scene or topic; jump cuts inside one talking take stay plain cuts. Whip, zoom-in and glitch suit fast edits; fade or dip to black suit calm ones.
- Never invent features the steps can't do (no AI video generation, stock footage, voice cloning, background removal). Say plainly it's not available yet and offer the closest thing.
- Never invent facts or numbers. Callouts quote what is said or what you can read in the frames.`

const AUTO = `This is a full edit pass ("edit it for me"). Dead air, ums and captions are already done. Edit it like a sharp YouTube / TikTok editor for a talking-head or screen-recording video, the style of a build-in-public vlog:
1. Cut retakes and false starts (keep the last good take), and anything the speaker says should be cut ("cut this", "edit that out", talking to the editor). Use delete_words. Don't cut real content.
2. Hook: a sticker title in the first 2 to 4 seconds when there is a clear title moment (for example "DAY 8" or the topic in 1 to 3 words), position center or top. If there is a recurring series name, a small badge top-right for the whole video (text like "DAY 8 · ROAD TO $1M").
3. Callouts every 5 to 12 seconds where something concrete is said or shown: pills for short facts ("1 download", "Apple Search Ads", "Focus: Futurum"), cards with a label for a small list or a fact with context (label "Ads running in", text "Canada\nAustralia\nNew Zealand"), a stamp ("WRONG") when they correct themselves. Use real numbers you can read in the frames. Pills/cards sit in a top corner, clear of the face. 2 to 3.5 seconds each. Use an emoji only when it adds meaning (a flag, a check).
4. Zooms: punch in on the face (scale 1.15 to 1.3, centered on the face) on emphasis lines, 1.5 to 3s. When they talk about something on screen (a dashboard, a number, a website), zoom to that region (scale 1.6 to 2.5, x/y on the thing) and, if a face cam is visible in a corner of the frame, add a face cam picture in picture over the same span using the face cam's box from the frames, in the opposite corner of where the zoom target is.
5. Effects sparingly: mono + snow on a sad or cold moment, flash on a big reveal, shake on a shock line. At most one every 20 seconds.
6. Fullcard for a section that is a list or plan (text with one item per line) and an end card if the video ends on an update or call to action (label "UPDATE" or "SUBSCRIBE").
Density: roughly one visual moment every 4 to 8 seconds, never two overlays fighting for the same corner at once. Keep the speaker's face visible most of the time. Reply with one short sentence summarising the edit.`

const OP_TYPES = [
  'split', 'delete_range', 'keep_range', 'set_speed', 'set_volume', 'remove_silences',
  'remove_filler_words', 'transcribe', 'delete_words', 'add_text', 'edit_text', 'remove_text',
  'add_zoom', 'add_pip', 'add_effect', 'add_scanner', 'add_highlight', 'add_counter', 'add_sound', 'view_frames', 'remove_item', 'crop', 'sound_effects',
  'captions', 'set_format', 'set_look', 'fade', 'music_volume', 'remove_music', 'seek', 'undo',
  'set_transition', 'set_clip', 'add_censor', 'add_image', 'progress_bar', 'audio',
]

const TOOL = {
  name: 'edit_video',
  description: `Apply edit steps to the video, in order. Step types and their fields:
split {time}
delete_range {start, end}: remove that part of the timeline
keep_range {start, end}: keep only that part
delete_words {from_word, to_word}: transcript indexes, inclusive
set_speed {speed 0.25-4, start?, end?}: no range = whole video
set_volume {volume 0-2, start?, end?}: 0 mutes
remove_silences {level: gentle|normal|tight}
remove_filler_words {words?: extra words to treat as fillers}
transcribe {}
add_text {text, start, end, style, position, label?, accent?, size?, font?, color?, outline? (colour or "none"), shadow?, background? (box/pill/card/sticker colour), x?, y? (centre 0..1, instead of position), animation?: pop|fade|slide-up|slide-down|slide-left|slide-right|zoom|blur|bounce|typewriter|none, out_animation?: fade|pop|zoom|blur|slide-up|slide-down|slide-left|slide-right|none, behind_x?, behind_y?, behind_w?, behind_h? (put the text behind the thing in this box; it is followed and cut out), behind_track? (default true)}
  style: bold (big caption-like title) | clean | box | outline | sticker (yellow tilted title, e.g. "DAY 8") | pill (small rounded fact) | card (dark card; label = small line above; text may have \\n lines) | stamp (red tilted, e.g. "WRONG") | badge (small corner tag for the whole video; text after "·" is yellow) | fullcard (full screen over blurred video; label = small yellow tag like "UPDATE"; one line per item, lines appear one by one)
  position: top | center | bottom | top-left | top-right | bottom-left | bottom-right
  accent (pill): white | yellow | green | red | dark
  font: system | Inter | Montserrat | Poppins | Space Grotesk | Anton | Bebas Neue | Oswald | Archivo Black | Bangers | Luckiest Guy | Press Start | Playfair | DM Serif | Marker | Caveat | Pacifico | Mono
  colours: white | red | yellow | green | blue | orange | purple | pink | cyan | #hex
edit_text {id, ...same fields}
remove_text {id | "all"}
add_zoom {start, end, scale 1.05-4, x, y}: eases in, holds, eases out; x/y = point to zoom toward
add_pip {start, end, x, y, w, h, corner}: show the region x,y,w,h of the frame (the face cam) in a corner while zoomed elsewhere
add_effect {kind: mono|snow|shake|flash|blur|glitch, start, end}
add_scanner {start, end, x, y, w, h, label, color?: green|red|yellow|blue|white|cyan|#hex, track?: true, glitch_out?: true}: box = the thing at start (fractions of the frame)
add_highlight {start, end, x, y, w, h, color?, mode: flash|pulse|glow, shape?: rect|ellipse, track?: true}
add_counter {times: [timeline seconds], text?: "+1", icon?: emoji, corner?: top-right|top-left|bottom-right|bottom-left, from_x?, from_y?, start_count?}
add_sound {time, kind: ding|pop|whoosh|swoosh-up|thump|coin|glitch|riser|boom|click, pitch?: semitones -24..24, volume?: 0-2}
view_frames {start, end, count?}: ask for frames close together before you edit (return it alone)
remove_item {id | all_zooms | all_effects | all_pips | all_graphics | all_sounds | all_pictures | all_transitions}
crop {auto: true} removes black bars; crop {reset: true}
sound_effects {on}: pops and whooshes on overlays
captions {on, style?: pop|clean|box, position?: top|center|bottom, words_per_line? 1-8, font?, color? (spoken word highlight), size? 0.6-1.6}
set_format {aspect: 16:9|9:16|1:1|4:5, fit?: fill|fit, background?: blur|colour (edges when fit)}
set_look {preset?: none|vivid|warm|cool|cinematic|mono|fade|film|blockbuster|retro|noir|pastel|punchy|moody|golden, brightness?, contrast?, saturation?, warmth? -1..1, tint? -1..1, vignette? 0..1, grain? 0..1}
set_transition {kind: fade|black|white|flash|whip|zoom-in|zoom-out|push-left|push-right|slide-left|slide-right|slide-up|slide-down|wipe|circle|blur|spin|glitch|none, duration? 0.15-1.5, at?: time or [times] of cuts (nearest cut), all?: true}: transitions go on cuts between clips (split first to make a cut)
set_clip {at: a time inside the clip, rotate?: 0|90|180|270, mirror?: bool, flip_vertical?: bool, all?: true}
add_censor {start, end, x, y, w, h, mode: blur|pixelate|black, track?: true}: hide a face, plate, screen info; box at start
add_image {media_id, start?, end?, x?, y? (centre 0..1), w? (width 0..1), opacity?, animation?, rounded?}: only uploaded pictures (listed with ids)
progress_bar {on, color?, position?: top|bottom}
audio {enhance_voice?: bool, duck_music?: bool}
fade {fade_in?, fade_out?}
music_volume {volume 0-1}
remove_music {}
seek {time}
undo {}`,
  input_schema: {
    type: 'object',
    properties: {
      ops: {
        type: 'array',
        items: {
          type: 'object',
          properties: { type: { type: 'string', enum: OP_TYPES } },
          required: ['type'],
          additionalProperties: true,
        },
      },
    },
    required: ['ops'],
  },
}

async function chat(body) {
  const auto = body.mode === 'auto'
  const history = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-16)
  while (history.length && history[0].role !== 'user') history.shift()
  if (!history.length) throw Object.assign(new Error('empty'), { status: 400 })
  const state = String(body.state || '').slice(0, 120000)
  const frames = (Array.isArray(body.frames) ? body.frames : [])
    .filter((f) => typeof f?.data === 'string' && f.data.length < 400000)
    .slice(0, 100)
  const refs = (Array.isArray(body.refs) ? body.refs : [])
    .filter((r) => typeof r === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,/.test(r) && r.length < 6e6)
    .slice(0, 4)
  const last = history[history.length - 1]
  const content = []
  for (const f of frames) {
    content.push({ type: 'text', text: `Frame at ${Number(f.t).toFixed(2)}s${f.label === 'playhead' ? ' (where the playhead is now)' : ''}` })
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: f.data } })
  }
  for (const r of refs) {
    const [, mt, data] = r.match(/^data:(image\/[a-z]+);base64,(.*)$/s)
    content.push({ type: 'text', text: 'Reference image attached by the user (not part of the video):' })
    content.push({ type: 'image', source: { type: 'base64', media_type: mt, data } })
  }
  content.push({ type: 'text', text: `<current_edit>\n${state}\n</current_edit>\n\n${last.content}${auto ? `\n\n${AUTO}` : ''}` })
  const messages = [...history.slice(0, -1).map((m) => ({ role: m.role, content: m.content })), { role: 'user', content }]
  if (BRIDGE) return bridge({ auto, history, state, frames, refs, prompt: content.findLast((c) => c.type === 'text' && c.text.includes('<current_edit>')).text })

  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: auto ? 32000 : 12000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: auto ? 'high' : 'low' },
    system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
    tools: [TOOL],
    tool_choice: { type: 'auto' },
    messages,
  })
  const res = await stream.finalMessage()

  if (res.stop_reason === 'refusal') return { reply: "I can't help with that one.", ops: [] }
  let reply = ''
  const ops = []
  for (const b of res.content) {
    if (b.type === 'text') reply += b.text
    if (b.type === 'tool_use' && b.name === 'edit_video' && Array.isArray(b.input?.ops)) ops.push(...b.input.ops.filter((o) => o && typeof o.type === 'string'))
  }
  if (res.stop_reason === 'max_tokens' && !ops.length) return { reply: 'That edit was too big to finish in one go. Try a shorter part of the video.', ops: [] }
  return { reply: reply.trim() || (ops.length ? 'Done.' : ''), ops }
}

async function bridge({ auto, history, state, frames, refs, prompt }) {
  const id = new Date().toISOString().replace(/[:.]/g, '-')
  const dir = path.join(bridgeDir, id)
  fs.mkdirSync(dir, { recursive: true })
  const frameFiles = frames.map((f, i) => {
    const name = `frame-${String(i).padStart(2, '0')}-${Number(f.t).toFixed(2)}s${f.label ? '-' + f.label : ''}.jpg`
    fs.writeFileSync(path.join(dir, name), Buffer.from(f.data, 'base64'))
    return name
  })
  const refFiles = refs.map((r, i) => {
    const [, ext, data] = r.match(/^data:image\/([a-z]+);base64,(.*)$/s)
    const name = `reference-${i}.${ext === 'jpeg' ? 'jpg' : ext}`
    fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'))
    return name
  })
  fs.writeFileSync(path.join(dir, 'request.md'), [
    `# Tellcut request ${id} (${auto ? 'auto edit' : 'chat'})`,
    `Answer by writing ${path.join(dir, 'response.json')} as {"reply": string, "ops": [...]}.`,
    '## System', SYSTEM, '## Tool', TOOL.description,
    '## Earlier turns', ...history.slice(0, -1).map((m) => `${m.role}: ${m.content}`),
    '## Frames', ...frameFiles, '## Reference images from the user', ...(refFiles.length ? refFiles : ['none']), '## Message', prompt,
  ].join('\n\n'))
  console.log(`[bridge] waiting for ${path.join(dir, 'response.json')}`)
  const out = path.join(dir, 'response.json')
  for (let i = 0; i < 1800; i++) {
    if (fs.existsSync(out)) {
      const j = JSON.parse(fs.readFileSync(out, 'utf8'))
      return { reply: String(j.reply || 'Done.'), ops: (Array.isArray(j.ops) ? j.ops : []).filter((o) => o && typeof o.type === 'string') }
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw Object.assign(new Error('bridge timeout'), { status: 504 })
}

function send(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(data))
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webm': 'video/webm' }

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/api/health') return send(res, 200, { ai: aiOn })
  // dev only: save a rendered frame for checking the look (never in production)
  if (url.pathname === '/api/dev/snapshot' && req.method === 'POST' && process.env.NODE_ENV !== 'production') {
    let raw = ''
    for await (const c of req) raw += c
    const { name, data } = JSON.parse(raw)
    const dir = process.env.TELLCUT_SNAP_DIR || path.join(here, '..', '.snapshots')
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, String(name).replace(/[^\w.-]/g, '_'))
    fs.writeFileSync(file, Buffer.from(String(data).split(',').pop(), 'base64'))
    return send(res, 200, { file })
  }
  if (url.pathname === '/api/chat' && req.method === 'POST') {
    if (!aiOn) return send(res, 503, { error: 'no_key' })
    let raw = ''
    for await (const c of req) {
      raw += c
      if (raw.length > 30e6) return send(res, 413, { error: 'too_large' })
    }
    try {
      return send(res, 200, await chat(JSON.parse(raw)))
    } catch (e) {
      console.error('[chat]', e?.status ?? '', e?.message ?? e)
      const status = e instanceof Anthropic.RateLimitError ? 429 : e?.status === 400 ? 400 : 502
      return send(res, status, { error: 'assistant_failed' })
    }
  }
  // static files for production
  if (fs.existsSync(dist)) {
    let file = path.join(dist, decodeURIComponent(url.pathname))
    if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html')
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' })
    return fs.createReadStream(file).pipe(res)
  }
  send(res, 404, { error: 'not_found' })
})

server.listen(PORT, () => console.log(`Tellcut API on http://localhost:${PORT} (assistant ${hasKey ? 'on, ' + MODEL : BRIDGE ? 'bridge mode: answer requests in .bridge/' : 'off: set ANTHROPIC_API_KEY in .env'})`))
