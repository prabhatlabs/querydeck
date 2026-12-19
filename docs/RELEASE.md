# Release

Current release: 1.0.0 (root and all workspace packages). Policy v2 work is listed under "Unreleased" in `CHANGELOG.md` and is not yet released.

## Build locally

```bash
bun install
bun run typecheck
bun run build:web
bun run build:app   # build UI into apps/backend/public (single-server mode)
```

## npm publishing (maintainer)

Publishable entry points:

- `apps/backend` is the `querydeck` server binary (`bun run src/index.ts` / `node dist`).
- `packages/mcp` is the `querydeck-mcp` shim binary (bin: `querydeck-mcp`).

Publish with provenance (requires npm 2FA + provenance token):

```bash
cd apps/backend && npm publish --provenance
cd ../../packages/mcp && npm publish --provenance
```

After publishing, verify `docs/SETUP.md` snipets (`npx -y querydeck-mcp`) work from a clean directory.

## Checklist

- [ ] `bun run typecheck` green
- [ ] `bun run build:web` green
- [ ] `bun run build:app` green
- [ ] Docker PG + Mongo smoke (create workspace → query → log attribution)
- [ ] MCP Inspector round-trip (stdio + HTTP)
- [ ] Windows/macOS CI green (see `.github/workflows/ci.yml`)

## Known limits

- Single-instance auto-start verified on Linux; Windows/macOS detached behaviour is CI-asserted but not manually QA'd by the maintainer.
- Idle shutdown for agent-started backends is documented but not yet implemented (backends stay up until manually stopped).
- No second SQL engine yet (MySQL/SQLite adapter boundary test is post-1.0).
