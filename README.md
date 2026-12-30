# MUTAM

An early-stage AI assistant with a distinct Core and a modular HARNESS provider layer.

## Current implementation
- Responsive chat interface built with Next.js and React.
- Server-side chat endpoint; provider credentials stay on the server.
- MUTAM Core system prompt defining its identity and intellectual-honesty behaviour.
- HARNESS provider registry, with Gemini as the first provider adapter.
- Basic request validation and bounded conversation context.
- Environment-based configuration. No real API keys are stored in Git.

## Run locally
1. Install Node.js 20 or later.
2. Run `npm install`.
3. Copy `.env.example` to `.env.local`.
4. Add a Gemini API key to `.env.local`.
5. Run `npm run dev` and open http://localhost:3000.

## Deploy on Vercel
Import this repository as a Next.js project. Add `GEMINI_API_KEY` under Project Settings → Environment Variables, then redeploy. `GEMINI_MODEL` is optional and defaults to `gemini-2.5-flash`.

## Structure
- `app/`: web interface and API routes.
- `lib/core/`: MUTAM identity and behavioural instructions.
- `lib/harness/`: provider coordination and model adapters.

## Not implemented yet
This is a first runnable foundation, not the finished multi-model system. Only Gemini is wired in. HARNESS does not yet distribute tasks across multiple providers. Automated frontend modification, durable memory, authentication, accounts, voice, and unrestricted self-editing are not implemented. Before public launch, add authentication, rate limiting, abuse protection, and usage controls.

Never expose provider keys in client-side code or commit real secrets.
