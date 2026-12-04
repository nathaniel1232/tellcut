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
- Chat: type or speak (Web Speech API). The server sends the request plus a text description of the edit (clips, text, transcript) to Claude, which answers with edit steps the browser runs. With no key, a local parser handles common requests ("Basic mode").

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
- `server/index.mjs` `/api/chat` and static hosting
