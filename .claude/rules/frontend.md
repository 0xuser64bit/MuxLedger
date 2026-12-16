---
paths:
  - 'apps/web/**'
---

# Frontend Rules

- Use Next.js App Router with React Server Components by default. Add
  `'use client'` only to the smallest component that needs browser state or
  event handlers; keep secrets, database access, and Stellar signing logic out
  of client components.
- Validate server-side environment variables in `src/config/env.ts`. Only
  non-sensitive values explicitly intended for browsers may use the
  `NEXT_PUBLIC_` prefix. Never expose private keys, API secrets, tokens, or
  server-only URLs to client bundles.
- The web app never imports SQLite/Drizzle modules, server-side Stellar
  adapters, or contract tooling. It communicates with the backend through the
  API (using typed request/response validation and timeouts).
- Treat API/network responses as untrusted at the UI boundary. Validate response
  shapes, contain failures in typed results, and render a helpful state without
  leaking stack traces or raw internal errors.
- Preserve accessibility basics: semantic landmarks/headings, sufficient color
  contrast, keyboard-accessible controls, visible focus styles, and status
  messages conveyed by text as well as color.
- Do not add product workflows, auth screens, customer/invoice management, or
  payment actions during foundation work. Keep styling dependency-light unless
  a design requirement justifies a UI library.
- Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` for web
  changes. Tests for pure config/API-client logic use Vitest; no test should
  require a live backend.
