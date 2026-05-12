# Learn Chinese — Backend

Next.js 16 API for the Chrome extension. Proxies AI (OpenAI / Anthropic / OpenRouter) and ElevenLabs TTS. Two auth modes:

- **Shared secret** — set `BACKEND_SECRET` in `.env.local`. Skip Auth0 entirely. Single-user personal mode. Recommended for local dev or a private deploy.
- **Auth0 + Google** — set `AUTH0_DOMAIN`, `AUTH0_AUDIENCE`, `ALLOWED_EMAILS`. Real OAuth with an email allowlist. Use this if the URL is publicly reachable.

Both can be set simultaneously; the shared secret wins when it matches.

## Shared-secret mode (no Auth0)

```bash
cp .env.example .env.local
# In .env.local:
echo "BACKEND_SECRET=$(openssl rand -hex 32)" >> .env.local
# Then add ELEVENLABS_API_KEY and one of OPENAI/ANTHROPIC/OPENROUTER keys.
pnpm install && pnpm dev
```

Paste the same `BACKEND_SECRET` value into the extension's Settings → "Backend secret" field. That's it.

## One-time Auth0 setup

1. Create an Auth0 tenant.
2. **Applications → Create Application**: type **Native**. Name "Learn Chinese Extension".
   - Token Endpoint Authentication Method: `None` (public client, PKCE required).
   - Refresh Token Rotation: `Rotating` + Reuse Interval `0`.
   - Refresh Token Expiration: `Expiring`, Absolute Lifetime `2592000` (30d).
   - Allowed Callback URLs: `https://<EXTENSION_ID>.chromiumapp.org/`
     - Get `<EXTENSION_ID>` after first loading the unpacked extension. The extension manifest sets a `key` so the ID is stable.
   - Allowed Logout URLs: same.
3. **Authentication → Social → Google**: enable, use your dev keys (Auth0 ships defaults; for prod, plug your own Google Cloud OAuth client).
   - In Connections > Social, ensure only Google is enabled for this Application (Connections tab).
4. **Applications → APIs → Create API**: identifier `https://learn-chinese.api`, signing alg `RS256`, "Allow Offline Access" ON, "Allow Skipping User Consent" ON.
5. Copy your tenant domain (`xxx.us.auth0.com`) and the API identifier — these become `AUTH0_DOMAIN` and `AUTH0_AUDIENCE`.

## Environment variables

Copy `.env.example` → `.env.local` and fill in.

```
AUTH0_DOMAIN=your-tenant.us.auth0.com
AUTH0_AUDIENCE=https://learn-chinese.api
ALLOWED_EMAILS=you@example.com         # comma-separated allowlist; required for prod

ELEVENLABS_API_KEY=...
OPENAI_API_KEY=...                     # or use Vercel AI Gateway integration
ANTHROPIC_API_KEY=...                  # or use Vercel AI Gateway integration
OPENROUTER_API_KEY=...                 # optional, only if you'll use OpenRouter
```

For Vercel: prefer attaching the **AI Gateway** integration which auto-injects `AI_GATEWAY_API_KEY` and routes OpenAI / Anthropic without per-provider keys. The AI SDK v6 picks up the gateway automatically.

## Run

```
pnpm install
pnpm dev          # http://localhost:3000
pnpm typecheck
pnpm build
```

## Deploy

```
vercel --prod
# Then `vercel env add` for each variable above.
```

## Smoke test

Shared-secret mode:

```bash
TOKEN="$(grep BACKEND_SECRET .env.local | cut -d= -f2)"
curl -X POST http://localhost:3000/api/lookup \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"text":"你好","provider":"anthropic","model":"claude-sonnet-4-6"}' | jq
```

Auth0 mode: mint a token in the Auth0 dashboard (APIs → your API → Test → copy `access_token` from the response body) and use it as `$TOKEN` above.
