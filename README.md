# Chinese Tutor

A Chrome extension to help you learn Chinese:

1. **Read-aloud** — Speechify-style ElevenLabs TTS that reads any page or selection out loud, with character-level highlighting and a floating mini-player (play / pause / sentence skip / speed presets).
2. **AI tutor sidebar** — Right-click highlighted Chinese text → it appears in a sidebar with pinyin + definition + example, gets saved to a review list, and you can chat with an LLM about it.

```
/extension     Chrome MV3 extension (Vite + React + TypeScript + Tailwind)
/backend       Next.js 16 API on Vercel (AI SDK v6 + AI Gateway)
```

## Quick start

The backend supports two auth modes. Pick one:

- **Shared secret** (no Auth0): paste a random token into both backend `.env.local` and the extension's Settings. Personal use.
- **Auth0 + Google**: real OAuth, email allowlist. Use this if you'll host the backend publicly.

### 1a. Backend — shared-secret mode (no Auth0)

```bash
cd backend
cp .env.example .env.local
# Set BACKEND_SECRET=<run `openssl rand -hex 32`>
# Leave AUTH0_DOMAIN and AUTH0_AUDIENCE blank.
# Fill in ELEVENLABS_API_KEY and at least one of OPENAI_API_KEY /
# ANTHROPIC_API_KEY / OPENROUTER_API_KEY.
pnpm install
pnpm dev          # http://localhost:3000
```

### 1b. Backend — Auth0 mode

Fill in `AUTH0_DOMAIN`, `AUTH0_AUDIENCE`, `ALLOWED_EMAILS` instead of `BACKEND_SECRET`. See [`backend/README.md`](backend/README.md) for the Auth0 tenant + Google connection walkthrough.

### 2. Extension

```bash
cd extension
# For shared-secret mode: no .env needed.
# For Auth0 mode: cp .env.example .env and fill VITE_AUTH0_* values.
pnpm install
pnpm build        # builds to extension/dist
```

Then in Chrome:
1. Visit `chrome://extensions`.
2. Toggle "Developer mode" (top right).
3. Click "Load unpacked" → select `extension/dist`.
4. Pin the extension, click its icon → side panel opens.
5. Open Settings (gear in the side panel header). Either:
   - **Shared-secret mode**: paste the same `BACKEND_SECRET` value you set on the backend into the "Backend secret" field. Done.
   - **Auth0 mode**: copy the displayed "OAuth callback URL" into your Auth0 app's "Allowed Callback URLs", then click "Sign in with Google".
6. Pick AI provider/model, click "Load voices", choose a voice, set default speed, customize shortcuts.

### 3. Try it

- Open a Chinese page (e.g. `https://zh.wikipedia.org/wiki/中文`).
- Press `Ctrl/Cmd+Shift+R` to read the page, or select text and right-click → **Send to Chinese Tutor**.
- In the mini-player: `Space` to pause, `←` `→` to skip a sentence, `↑` `↓` to nudge speed, `1`–`4` for speed presets, `Esc` to stop.

## Deploy

```bash
cd backend
vercel --prod
# Add env vars: AUTH0_DOMAIN, AUTH0_AUDIENCE, ALLOWED_EMAILS,
# ELEVENLABS_API_KEY, plus AI provider keys (or attach the Vercel
# AI Gateway integration to auto-route OpenAI/Anthropic).
```

Then update the extension's "Backend URL" setting to your Vercel URL and re-load the unpacked extension.

## Plan & architecture notes

The full design doc lives at `~/.claude/plans/build-me-a-browser-frolicking-duckling.md`.
