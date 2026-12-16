---
paths:
  - 'apps/web/**'
---

# Frontend Rules

- `apps/web` is the authenticated operator console (ADR 0010). Use Next.js App
  Router with React Server Components by default; add `'use client'` only to the
  smallest component needing browser state, clipboard, or form interaction.
- Validate all server-only environment variables in `src/config/env.ts`:
  `API_BASE_URL`, `API_ACCESS_TOKEN`, `DASHBOARD_PASSWORD`, `SESSION_SECRET`, and
  optional paired display-only `ASSET_CODE`/`ASSET_DECIMALS`. Never use
  `NEXT_PUBLIC_*` for tokens, passwords, signing secrets, or private API URLs.
  Production rejects example secrets and non-loopback HTTP API URLs.
- The browser never receives the API bearer token, operator password, or
  session signing secret. All `/v1` calls run in server components or server
  actions through the typed API client. The browser holds only the HMAC-signed
  `muxledger_session` cookie (`HttpOnly`, `SameSite=Lax`, `Secure` in
  production, 12h expiry).
- Every console layout, page, and server action re-checks the session
  (`requireOperatorEnv`/`loadConsoleContext`). Login throttling, constant-time
  password comparison, safe next-path validation, and logout cookie clearing
  must remain covered by tests. Never echo raw API error bodies or secrets.
- The web app never imports SQLite/Drizzle modules, server-side Stellar
  adapters, or contract tooling. It communicates with the backend only over
  HTTP using Zod-validated response schemas, timeouts, and safe errors.
- Display formatting may use optional asset metadata, but only with exact
  string/`bigint` arithmetic. Never convert amounts or muxed IDs through floats.
  The API/storage values remain integer base units and canonical decimal strings.
- Preserve accessibility and responsiveness: semantic landmarks/headings, visible
  keyboard focus, labeled controls, text status plus color, reduced-motion
  support, semantic tables/cards on mobile, and loading/empty/error/not-found
  states. Keep styling dependency-light (CSS Modules + self-hosted Fontsource).
- Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` (or
  `pnpm verify`) for web changes. Tests for pure config/session/rate-limit/API
  client/formatting/console logic use Vitest; no test may require a live API.
