// Decides, without any AI call, how big a request is: which model tier answers it, which
// workflow prompt it gets, and how much context (frames, transcript) it needs.
// Shared: the browser uses it to grab only the frames needed, the server uses it to pick the
// model and to cap what it forwards (the server's answer wins).

export type Tier = 'simple' | 'main'
export type Workflow = 'simple' | 'general' | 'auto' | 'short' | 'motion' | 'transcript'
export type TranscriptLevel = 'none' | 'segments' | 'words'
export type Route = {
  tier: Tier
  workflow: Workflow
  frames: number // overview frames to send (the assistant can still ask for close ones)
  playhead: boolean // also send the frame under the playhead
  transcript: TranscriptLevel
  reason: string
}

export type RouteInput = {
  text: string
  mode?: 'chat' | 'auto'
  refs?: number // reference images attached
  hasTranscript?: boolean
}

// English and Norwegian cues. Kept as data so tests can cover them.
const MOTION = /\b(behind (me|him|her|them|it|the)|bak (meg|han|henne|dem|den)|follow|følg|track|scanner|scan|highlight|circle|arrow|point(s|ing)? at|on screen|på skjermen|in the (frame|shot|background)|face ?cam|webcam|picture[- ]in[- ]picture|pip|censor|blur (out )?(the |my |his |her )?(face|plate|screen)|sladd|object|counter|teller|when (i|he|she|they) (show|shows|point)|når (jeg|han|hun) viser|zoom (in )?(on|to)|zoom inn på|graphic|grafikk|sticker|label|callout|zoom)/i
const SHORT = /\b(tiktok|reels?|shorts?|youtube shorts|vertical|vertikal|9:16|portrait|\d+\s*(s|sec|secs|seconds|sek|sekunder)\b.*\b(video|version|edit|cut|clip|versjon)|short (version|edit|cut)|kort(ere)? versjon)\b/i
const STORY = /\b(when (i|he|she|they) (say|says|mention|mentions)|når (jeg|han|hun) (sier|nevner)|each time|every time|whenever|hver gang|repeat|repeats|repeating|gjentar|retake|part where|the bit where|delen der|section|says|said|mention|mentions|talk(s|ing)? about|snakker om|important|viktig|main (idea|point)|key (points?|moments?)|points|poeng|boring|kjedelig|keep only|bare behold|best (parts?|bits|moments)|beste|story|hook|engaging|engasjerende|pacing|tempo|professional|profesjonell|vlog|mrbeast|retention|youtuber|summar|oppsummer|highlights|tighten|stram|meaning|mening|natural|naturlig|flow|flyt|preserv|bevar)/i
const SIMPLE = /^(please |pls |kan du |can you |could you )?(split|cut|trim|remove|delete|fjern|klipp|kutt|speed|slow|faster|raskere|tregere|mute|louder|quieter|volume|volum|add (word[- ]by[- ]word )?(captions|subtitles)|captions|subtitles|undertekst|teksting|make it (vertical|square|black and white|brighter|darker|warmer|cooler|cinematic|faster|slower)|vertical|square|black and white|svart.?hvitt|fade|music|musikk|undo|angre|transcribe|transkriber|add (a )?(title|text)|crop|beskjær|rotate|roter|mirror|speil|progress bar|look|set|change|endre|bytt|gjør den)/i
const MULTI = /\b(and then|then|after that|also|but|og så|deretter|også|men)\b|[,;].*\b(and|og)\b/i

export function route({ text, mode = 'chat', refs = 0, hasTranscript = false }: RouteInput): Route {
  const s = text.trim()
  const words = s.split(/\s+/).filter(Boolean).length
  const transcript: TranscriptLevel = hasTranscript ? 'words' : 'none'

  if (mode === 'auto') return { tier: 'main', workflow: 'auto', frames: 24, playhead: false, transcript, reason: 'full edit pass' }
  if (refs > 0) return { tier: 'main', workflow: 'motion', frames: 8, playhead: true, transcript: hasTranscript ? 'segments' : 'none', reason: 'reference image attached' }

  const motion = MOTION.test(s)
  const short = SHORT.test(s)
  const story = STORY.test(s)

  if (motion) return { tier: 'main', workflow: 'motion', frames: 10, playhead: true, transcript, reason: 'needs to see the video' }
  if (story) return { tier: 'main', workflow: 'transcript', frames: 0, playhead: false, transcript, reason: 'about what is said' }
  // "make it vertical" is a command; "a 30-second TikTok" is an edit
  if (words <= 14 && SIMPLE.test(s) && !MULTI.test(s))
    return { tier: 'simple', workflow: 'simple', frames: 0, playhead: false, transcript: 'none', reason: 'one direct command' }
  if (short) return { tier: 'main', workflow: 'short', frames: 6, playhead: false, transcript, reason: 'short-form edit' }
  return { tier: 'main', workflow: 'general', frames: 4, playhead: true, transcript: hasTranscript ? 'segments' : 'none', reason: 'general request' }
}
