# ClipKit — notes for Claude

Turns gaming clips into vertical videos (TikTok, Shorts, Reels). Everything runs in the browser; videos never
leave the device. Static site; pushing to `main` deploys right away, so work on a branch and open a pull request.
**Merging:** the owner wants Claude to merge its own pull requests: test the change for bugs first (see Checking your work),
then merge it (squash) and say it's live, with the PR link. Don't merge if a test fails or a check on the PR fails; say what's wrong instead.

## Layout
- `index.html` — phone version (installable). `desktop.html` — computer version (Chrome).
  **They are two separate copies of most of the same code.** A fix or feature in one almost always needs the same
  change in the other; say so if you only change one.
- Modes: Clip (crop/split/blur layouts, trim, captions), Highlights, Montage (cut to the beat), batch "Make all videos".
- Captions: Whisper via transformers.js, downloaded on first use.
- Export (single clip): `fastExport` decodes frames straight from the file and encodes H.264 MP4 with WebCodecs
  through Mediabunny (`vendor/mediabunny.js`, MPL-2.0, a slim build). AAC sound is copied across untouched.
  It returns `null` when the browser or file can't use it, and the real-time `MediaRecorder` path runs instead.
  Batch ("Make all videos") and Montage still use `MediaRecorder` only.
- `drawFrameAt(src, t)` draws one output frame for any time; keep it in step with `draw()` when changing overlays.
- `autoclipper/` — separate Cloudflare Worker (Durable Object `Watcher`) that watches Twitch chat and makes clips.
  Deployed with root directory `autoclipper`.
  `autoclipper/src/rising.js` is the Rising streamers tab (viewer/follower history and ranking). On the free plan a
  Worker run may make only 50 outside requests, so long jobs there are split into budgeted steps.

## Rules
- **Offline cache:** `sw.js` caches the app under `CACHE` (for example `clipkit-v18`). Bump it whenever you change
  `index.html`, `desktop.html` or anything in its `SHELL` list, or phones keep the old version.
- Keep it working on iPhone Safari. Check for an API (`'VideoEncoder' in window`, `MediaRecorder.isTypeSupported`)
  before using it, and keep a fallback.
- Don't upload user videos anywhere.

## Checking your work
- Run locally: `python3 -m http.server 8000`, then open http://localhost:8000.
- Extract the `<script>` blocks and run `node --check` on them to catch syntax errors.
- For export changes, export a short test clip and confirm it plays, has sound, and is the right length and size.
