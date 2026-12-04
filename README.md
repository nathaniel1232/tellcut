# Tellcut

Edit video by telling it what to do. A landing page (`/`) and an in-browser editor (`/editor`) with a chat assistant.

## Run

```bash
npm install
cp .env.example .env   # add ANTHROPIC_API_KEY for the full assistant
npm run dev            # site on http://localhost:5180, API on :8797
```

Production: `npm run build && npm start` (one Node server serves `dist/` and `/api`, on `PORT`).

## What the editor does

- **Edit it for me**: one click does a full pass in the style of a build-in-public vlog (reference: `~/Movies/2026-11-27 09-19-14 edited.mp4` and `2026-11-28 16-22-17 edited.mp4`). Locally: crop black bars, cut pauses and ums, captions. Then the assistant gets the transcript and up to 48 still frames and plans retake cuts, a sticker hook, a series badge, pills/cards/stamps with real on-screen numbers, face punch-ins, screen zooms with a face-cam corner, effects and full-screen cards.

- Import video (drag anywhere) and music. Files never leave the browser.
- Timeline with filmstrip and waveform, split (S), delete, trim handles, per-clip speed and volume, undo/redo.
- Script panel: in-browser speech-to-text (Whisper via transformers.js, downloads ~80 MB once), click words to seek, select and cut words, remove ums.
- Remove pauses (audio-based, gentle / normal / tight).
- Word-by-word captions (pop, clean, box) that stay synced after cuts.
- Text overlays, formats 16:9 / 9:16 / 1:1 / 4:5 with fill or fit-with-blur, looks and color sliders, fades, zoom.
- Export: records the canvas plus mixed audio in real time to MP4 (Chrome, Safari) or WebM.
- Chat: type or speak (Web Speech API). See "How the assistant works" below. With no key, a local parser handles common requests ("Basic mode").

## How the assistant works

1. **Route** (`src/shared/route.ts`, no AI call): the request is sorted into a tier and a workflow. One direct command goes to the cheap model with no frames and no transcript. Requests about what is said get the transcript and no frames. Requests about the picture get about 10 frames. "Edit it for me" gets 24 frames and the full transcript. English and Norwegian.
2. **Context**: the browser sends the edit as text, the transcript in two forms (word level, or sentences with word ranges) and only the frames the route needs. The server picks what goes to the model and trims it if the estimated cost is over `AI_MAX_COST_PER_REQUEST`.
3. **Model** (`server/ai/providers.mjs`): Anthropic or OpenAI, chosen in `.env`. The model calls one tool, `edit_video`, with a list of steps. It can ask to see frames close together first (`view_frames`), up to two rounds.
4. **Check** (`src/shared/steps.ts`, `src/shared/plan.ts`): every step is checked with Zod and against the project (times inside the video, ids that exist, word indexes, a transcript before word cuts). Invalid steps are dropped and sent back once for repair. If the main model still fails for reasons a stronger model could fix, the fallback model gets one try. Big cuts (over 40% of the video) wait for the user to press Apply.
5. **Run** (`runPlan` in `src/editor/ops.ts`): steps that place things run first, then cuts and ranged speed changes from the end backwards, then whole-video passes. The whole request is one undo step. Each step reports success or failure in the chat.
6. **Log** (`server/ai/usage.mjs`): one line per model call in `.usage/usage.jsonl` with model, tokens, cached tokens, images, cost, time and outcome. No video, frames or transcript are logged. `GET /api/usage` sums it (dev, or with `ADMIN_TOKEN`).

Limits per client (until accounts exist, a hash of the IP): requests per minute and per day, and dollars per day. All settings are in `.env.example`.

Tests: `npm test` (no network). Model benchmark: `npm run eval` (spends money; prints an estimate and needs `--yes`).

## Code map

- `src/landing/` landing page (Lenis, Motion, WebGL dot field, live demo)
- `src/editor/project.ts` data model and pure edit functions
- `src/editor/ops.ts` edit steps shared by chat, offline parser and UI
- `src/editor/engine.ts` playback, canvas rendering, export
- `src/editor/render.ts` overlay styles, zoom moves, face cam corner, effects, sound effects
- `src/editor/frames.ts` still frames for the assistant, black-bar detection

Dev: `/editor?src=/samples/local/<file>` opens a local file from `public/samples/local/` (gitignored); `POST /api/dev/snapshot` saves a canvas frame to `.snapshots/` (dev only).
- `src/editor/media.ts` import, thumbnails, audio decode, silence detection
- `src/editor/whisper.worker.ts` speech-to-text
- `server/index.mjs` routes, limits, static hosting; `server/ai/` the assistant (config, providers, prompts, pipeline, usage, bridge); `server/eval/` the benchmark
- `src/shared/` step schemas, plan checks and routing, shared by browser and server
