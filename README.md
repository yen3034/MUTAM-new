# MUTAM

An early-stage AI assistant with a distinct Core and a modular HARNESS provider layer.

## Current implementation

- Responsive chat interface built with Next.js and React.
- Server-side chat endpoint; provider credentials stay on the server.
- MUTAM Core prompt and deterministic request-policy checks.
- HARNESS provider registry, currently using Gemini.
- Basic intent routing for conversation, analysis and modification requests.
- Initial Modification Engine for two interface files: `app/page.tsx` and `app/globals.css`.
- Modification previews require owner access and explicit approval.
- Approved changes are written to a new Git branch and opened as a draft pull request against this testing repository's `main` branch. They are never deployed automatically.
- GitHub Actions runs a production build on feature-branch pushes.

## Run locally

1. Install Node.js 20 or later.
2. Run `npm install`.
3. Copy `.env.example` to `.env.local`.
4. Add the required environment values (see below).
5. Run `npm run dev` and open http://localhost:3000.

## Environment settings

- `GEMINI_API_KEY`: required for Gemini chat and modification proposals.
- `GEMINI_MODEL`: optional text model; defaults to `gemini-3.5-flash-lite`.
- `MUTAM_MODIFICATIONS_ENABLED`: must be exactly `true` to enable repository modifications. It is false by default.
- `MUTAM_OWNER_PASSWORD`: a private owner access code of at least 16 characters. Do not share it.
- `MUTAM_MODIFICATION_SECRET`: a separate random secret of at least 32 characters used to sign owner sessions and approval tokens.
- `GITHUB_TOKEN`: a fine-grained token restricted to this repository, with Contents read/write and Pull requests read/write permissions.

Do not enable repository writes on a public deployment until you have reviewed the access controls. The owner-code protection is an initial safeguard, not a substitute for full account authentication and durable rate limiting. Keep all secrets in Vercel environment variables or `.env.local`; never commit them.

## Deployment

Import the repository as a Next.js project. Add the server-side environment variables in Vercel, then deploy only after reviewing the changes and access configuration. The Modification Engine creates draft pull requests on a separate branch; it does not merge or deploy them.

## Structure

- `app/`: web interface and API routes.
- `lib/core/`: MUTAM identity, routing, policy and modification controls.
- `lib/harness/`: provider coordination and model adapters.

## Current limits

This is a prototype, not a production-ready autonomous coding agent. Only Gemini is connected. The first Modification Engine can propose changes to the main chat page and global CSS, one file per request. It allows a normal link to `chatgpt.com` when explicitly requested, but rejects other external links. It does not yet modify API routes, dependencies, deployment settings or its own safety controls. Its code checks are basic and require human review. Image generation is not currently available through the configured free Gemini API quota.

Never expose provider keys or GitHub tokens in client-side code or commit real secrets.
