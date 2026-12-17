# AGENTS.md — Build Agent Rules for QueryDeck

> These are **hard rules**, not guidelines. **MUST / MUST NOT / ALWAYS / NEVER** means every agent MUST follow them without exception. If a rule conflicts with a quick fix, follow the rule or stop and ask. Do not bypass, reinterpret, or silently skip a rule.

---

## 1. Modular Package Approach

**MUST** follow a modular package architecture at all times.

- `apps/*` = runnable applications only (e.g. `apps/backend`, `apps/web`).
- `packages/*` = reusable libraries only (e.g. `packages/core`, `packages/sql`, `packages/mongo`, `packages/mcp`, `packages/types`, `packages/ui`).
- Keep concerns separated:
  - **UI** only in `apps/web` + `packages/ui`. Never put DB logic, SQL/Mongo queries, or policy enforcement in UI code.
  - **API / services / policy** only in `apps/backend` + `packages/core`. Never put UI components in backend/core packages.
  - **Engine-specific** logic (SQL vs Mongo) stays in `packages/sql` / `packages/mongo` respectively. Do not force a uniform abstraction where engines differ.
  - **MCP** tools only in `packages/mcp`. Never duplicate MCP logic in UI or backend.
- **NEVER** create a new top-level folder outside `apps/*` or `packages/*`, and **NEVER** move/rename existing top-level folders without asking.
- **NEVER** put runnable app code (server entrypoints, Vite UI entry) inside `packages/*`.

## 2. Shared Packages / Workspaces — No Duplication

**MUST** reuse before you write. **NEVER** duplicate code across apps or packages.

- Before creating any utility, hook, type, service, or component, **search `packages/*` first** (especially `packages/core`, `packages/types`, `packages/ui`).
- If logic is needed in 2+ places, it **MUST** live in a shared package:
  - Shared types → `packages/types` (`@querydeck/types`)
  - Shared core logic (connections, identity, logging, limits, policy) → `packages/core` (`@querydeck/core`)
  - Shared UI primitives/components/hooks → `packages/ui` (`@querydeck/ui`)
- **NEVER** copy-paste a file, function, or component into `apps/web` and `apps/backend` separately. Extract it to the correct shared package and import via the workspace dependency (`workspace:*`).
- **NEVER** fork a shared component into a local one-off variant (e.g. `MyButton`) when `packages/ui` already has one.

## 3. Follow Current Structure & Architecture

**MUST** preserve the existing project structure, architecture, and conventions.

- Long-term architecture boundaries (see `QueryDeck-Specification.md`):
  - Human (UI) and Agent (MCP) paths MUST pass through the same services and same policy pipeline (**human/agent parity**).
  - SQL and MongoDB remain separate slices (separate endpoints/tools/schemas). Only core concerns are shared.
  - Access is **safe by default** — denied unless explicitly allowed, enforced server-side.
- Keep existing naming, folder layout, import style, and `package.json` script conventions (e.g. `bun run --filter <package> <script>`).
- **NEVER** introduce a new layer, framework, or architectural pattern (e.g. MVC, microservices, Redux, Zustand, custom router) without asking first.
- **NEVER** change `workspaces` in the root `package.json` or rename workspace packages (`@querydeck/*`) without asking.

## 4. UI — TailwindCSS ONLY

**MUST** use **TailwindCSS only** for all UI styling.

- All styling is Tailwind utility classes. No other CSS system is allowed: **NO** Bootstrap, MUI, Ant Design, Chakra, styled-components, CSS Modules, SCSS, or `styled()`/`emotion`.
- **NEVER** create a new global `.css` file. The only global stylesheet is `apps/web/src/index.css`.
- **NEVER** use inline `style={{ ... }}` for static colors, spacing, or layout — express it as Tailwind classes. Inline style is only allowed for truly dynamic computed values.
- Reuse existing `@layer base` patterns in `index.css` — do not duplicate them in components.

## 5. Component Discovery → shadcn

**MUST** check for an existing component before building or adding one.

- **Step 1 — Check:** Look in this order:
  1. `packages/ui/src/components/ui/` (shadcn primitives — e.g. `button.tsx`, `dialog.tsx`, `table.tsx`)
  2. `packages/ui/src/components/` (shared custom components)
  3. `apps/web/src/components/` (app-specific components)
- If it exists there, **MUST reuse it** via import. **NEVER** rebuild it.
- **Step 2 — If missing:** Load the component via **shadcn** (`components.json` in `apps/web`) into `packages/ui/src/components/ui/`, then import from `@querydeck/ui`. **NEVER** hand-roll a custom replacement for a shadcn primitive.
- **NEVER** install a new UI library to get one component — prefer shadcn first.

## 6. Colors & Design Tokens — From `index.css` Only

**MUST NOT** use raw Tailwind palette colors. Colors/tokens are defined centrally in `apps/web/src/index.css`.

- **NEVER** use palette classes like `text-blue-500`, `bg-red-100`, `border-gray-300`, `text-green-600`, `bg-black`, `text-white`, etc.
- **MUST** use semantic tokens mapped in `@theme inline`:
  - `bg-background`, `text-foreground`, `bg-card`, `text-card-foreground`
  - `bg-popover`, `text-popover-foreground`
  - `bg-primary`, `text-primary-foreground`, `bg-secondary`, `text-secondary-foreground`
  - `bg-muted`, `text-muted-foreground`, `bg-accent`, `text-accent-foreground`
  - `bg-destructive`, `border-border`, `border-input`, `ring-ring`
  - `bg-sidebar`, `text-sidebar-foreground`, `border-sidebar-border`, etc.
- This is how light/dark mode works (`:root` + `.dark`). If a new color is needed, **MUST** add CSS variables in `index.css` (both `:root` and `.dark`) + a `@theme inline` mapping first. **NEVER** hardcode a hex/rgb/oklch value inside a component.
- **NEVER** invent a new token name in a component without defining it in `index.css`.

## 7. Bun ONLY

**MUST** use `bun` for all package management, workspaces, and scripts. **NEVER** use any other tool.

- Install: `bun install` / `bun add` — **NEVER** `npm install`, `yarn`, or `pnpm`.
- Create packages/workspaces: register them under `apps/*` or `packages/*` and use `bun install` from the repo root so `bun.lock` stays the single lockfile.
- Run scripts: `bun run` / `bun run --filter <package> <script>` — **NEVER** `npm run` or invoke `node`/`tsc` directly.
- **NEVER** add a `package-lock.json` or `yarn.lock`. Keep `bun.lock` only.

## 8. Git — No Auto Commit / Pull / Push

**MUST NOT** commit, pull, push, branch, or merge unless the user explicitly asks for it in that same turn.

- **NEVER** run `git commit`, `git push`, `git pull`, `git merge`, `git rebase`, or create a branch on your own initiative.
- Leave all changes in the working tree and report a `git status` / diff summary instead.
- The only exception is when the user explicitly says “commit”, “push”, “pull”, etc. in that turn.
- When the user explicitly asks to **commit** in that turn, **MUST** run the full build (`bun run build`) and test suite (`bun run test`) before committing, and report the commands + results. If either fails, **MUST NOT** commit; report the failures.
- Outside an explicit commit request, **NEVER** run the full build or full test suite just to finish a task — run only task-appropriate tests and type checking (see Sections 9 and 13).

---

## Additional Strict Rules

### 9. TypeScript Strict & Verification

- **MUST** run type checking before finishing any code change: `bun run typecheck` (root) or `bun run --filter <package> typecheck`.
- **MUST** run only the tests relevant to the changed behavior when completing a task (e.g. `bun test <test-file-or-path>` or the package’s relevant test script). **NEVER** run a build or the full test suite merely to finish a task.
- The full build and full test suite are deferred until the user explicitly asks to commit (see Sections 8 and 13).
- Fix all type errors you introduce. **NEVER** suppress with `any`, `// @ts-ignore`, or `// @ts-expect-error` without a documented reason and asking first.
- Keep strictness enabled (`tsconfig.json`). Do not loosen types to make a build pass.

### 10. Code Organization (Lean Components)

- **MUST** keep component files (`.tsx`) lean. If a component needs large helper functions, complex handlers, or sizable logic, **extract them to top-level functions or shared modules** (in the same file above the component, or a separate helper file) and call them from the component.
- **NEVER** inline large functions, multi-step handlers, or bulky business logic inside JSX or inside the component body when it can be a named top-level function.
- Prefer small, named functions over anonymous inline blocks; reuse them instead of duplicating.

### 11. Security & Policy

- **NEVER** hardcode secrets, tokens, passwords, or connection strings. **NEVER** log them.
- All DB access and policy enforcement MUST be server-side (`apps/backend` / `packages/core`). **NEVER** trust client-side checks.
- Agent access starts denied. Do not add an allow-rule without explicit policy code + tests.

### 12. Dependencies

- Before adding any dependency, check existing `package.json` files and `bun.lock` — if it already exists in the workspace, reuse it.
- **NEVER** add a new UI, state, or DB library without asking. Prefer what’s already installed.
- New exact versions only via `bun add` from the root.

### 13. Done Means Verified

- When completing a task, run **only** the task-appropriate tests and `typecheck`, then report the commands + results. Do **NOT** run `build`, the full test suite, or other extra verification commands.
- **NEVER** claim “done” without verification output.
- When the user explicitly asks to commit, **MUST** run `bun run build` and `bun run test` before committing and report the commands + results (see Section 8).
- Keep changes minimal and scoped — do not refactor unrelated files.

---

## Project Map (for reference)

```
apps/backend      → API server, REST endpoints, services, policy enforcement
apps/web          → Vite + React 19 UI (imports from @querydeck/ui, @querydeck/types)
packages/core     → shared connections, identity, logging, crypto, limits
packages/sql      → PostgreSQL/SQL adapter (schema explorer, query exec)
packages/mongo    → MongoDB adapter (explorer, query exec)
packages/mcp      → MCP server (HTTP/SSE + stdio), per-agent tools & tokens
packages/types    → shared TypeScript types for all workspaces
packages/ui       → shared shadcn primitives + layout/hooks (exports via src/index.ts + components/ui/*)
```

## Verification Checklist (run before finishing any task)

- [ ] Did I search `packages/*` before writing new code? No duplication?
- [ ] Did I reuse the existing component in `components/` or shadcn instead of hand-rolling?
- [ ] Did I use Tailwind only + semantic tokens from `index.css` (no raw palette, no new global CSS)?
- [ ] Did I use **bun only** for install/scripts?
- [ ] Did I run **only** task-appropriate tests + `typecheck` and fix errors (no `build` or full test suite)?
- [ ] If asked to commit, did I run `bun run build` + `bun run test` first and report results?
- [ ] Did I avoid `git commit/pull/push` without being asked?
