// Shared connection cache (spec §4.2 — connections are a CORE concern).
// Both engine slices used to duplicate a lifecycle-less get-or-create Map keyed only
// by workspaceId: URI/SSL changes were silently ignored and deleted workspaces leaked
// their pools. This cache detects configuration changes via `key`, closes stale
// clients, and supports explicit invalidation wired into workspace update/delete.
import type { Engine } from "@querydeck/types";

export class ConnectionCache<T> {
  private entries = new Map<string, { key: string; client: T }>();

  constructor(private readonly close: (client: T) => void | Promise<void>) {}

  /** Get-or-create. `key` encodes the connection config (URI + SSL); a changed key replaces the client. */
  get(workspaceId: string, key: string, factory: () => T): T {
    const existing = this.entries.get(workspaceId);
    if (existing && existing.key === key) return existing.client;
    if (existing) {
      this.entries.delete(workspaceId);
      void Promise.resolve(this.close(existing.client)).catch(() => {});
    }
    const client = factory();
    this.entries.set(workspaceId, { key, client });
    return client;
  }

  invalidate(workspaceId: string): void {
    const existing = this.entries.get(workspaceId);
    if (!existing) return;
    this.entries.delete(workspaceId);
    void Promise.resolve(this.close(existing.client)).catch(() => {});
  }

  async closeAll(): Promise<void> {
    const all = [...this.entries.values()];
    this.entries.clear();
    await Promise.allSettled(all.map((e) => this.close(e.client)));
  }
}

// Registry: core must not import engine slices (dependency direction), so slices
// register their invalidators at module load and the workspace service calls them.
type Invalidator = (workspaceId: string) => void;
const invalidators = new Map<Engine, Invalidator>();

export function registerConnectionInvalidator(engine: Engine, fn: Invalidator): void {
  invalidators.set(engine, fn);
}

export function invalidateWorkspaceConnections(workspaceId: string): void {
  for (const fn of invalidators.values()) fn(workspaceId);
}
