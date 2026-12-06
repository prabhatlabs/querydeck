# QueryDeck

> Your databases. Your agents. Your rules.

Local-first web database client (PostgreSQL + MongoDB) with a policy-enforcing MCP gateway for AI agents. See `QueryDeck-Specification.md` for the full spec and `docs/SECURITY.md` for the security model.

## v2 highlights

- **Policy depth** — object/field/row/result controls, rate + concurrency ceilings, engine-specific statement/stage allowlists, structured write caps and soft-delete.
- **Agent output masking** — secret patterns, per-object allow/deny, `redact|hash|partial`, per-operation profiles. Human UI keeps full fidelity.
- **Approvals** — prod bindings, TTL elevation grants and single-use write confirmations, decided by the local human.
- **Saved approved views** — parameterized templates shared per agent; every run still passes the policy pipeline.
- **Policy simulator + version history** — run the real decision code without executing a query; diff previous saves.
- **Audit** — deny reason/rule, filter hash, cost, break-glass tag, hash chain, alerts, query-text retention (`full|hash|redact`).
- **Read replicas** — per-binding primary/replica target; reads use the replica URI, writes stay on the primary.

Bun workspaces monorepo:

- `apps/backend` — Hono server (`src/index.ts` mounts `src/routes/*`; logic in `src/controllers/*.controller.ts`, shared helpers in `src/ctx.ts` + `src/middleware.ts`)
- `apps/web` — React + Vite + Tailwind frontend, browser router (`src/App.tsx` routes → `src/pages/*`, shared layout in `src/layout/RootLayout.tsx`)
- `packages/core` — SQLite (`node:sqlite`), workspaces, crypto, limits, logging
- `packages/sql` — PostgreSQL slice (explorer, data viewer, query, parser)
- `packages/mongo` — MongoDB slice (explorer, document viewer, JSON editor)
- `packages/mcp` — Streamable HTTP + stdio shim (Phase 3)

## Quick start

```bash
bun install
bun run dev        # backend :3101
bun run dev:web    # frontend :5173 (second terminal)
```

Single-server mode (backend serves the built UI on one port):

```bash
bun run build:app
bun run start:app
# http://127.0.0.1:3101

# Optional port/host overrides:
bun run start:app -p 3200 -h 0.0.0.0
```

First login: password is `admin@123` (shown on the login page until you change it). Change it in-app via the **Password** button — the default hint disappears after the first change.

Try it: New workspace → `postgres://querydeck:querydeck@127.0.0.1:5432/querydeck` → browse `public.users` → run `SELECT * FROM public.users LIMIT 5;` → check Query Log.

DB containers:

```bash
docker run -d --name querydeck-pg -e POSTGRES_USER=querydeck -e POSTGRES_PASSWORD=querydeck -e POSTGRES_DB=querydeck -p 5432:5432 postgres:16
docker run -d --name querydeck-mongo -p 27017:27017 mongo:7
```

Spikes (Phase 0): `bun run spike:sql-parser`, `spike:crypto`, `spike:postgres`, `spike:mongo`, `spike:detached`
Checks: `bun run typecheck`, `bun run build:web`
