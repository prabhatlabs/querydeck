// Data migrations for databases created by earlier builds. The schema is created
// with CREATE TABLE IF NOT EXISTS, which never changes an existing table, so
// shape changes are applied here as one-time data fixes on open.
import type { Db } from "./client.js";

/**
 * Remove policy keys that no longer exist from stored policy JSON.
 *
 * The policy schemas are .strict(), so a leftover key makes validation FAIL and
 * the agent silently falls back to the read-only default — a lockout, not a fix.
 */
export function stripRemovedPolicyKeys(db: Db, table: string, column: string): void {
  const rows = db.prepare(`SELECT rowid AS rowid, ${column} AS doc FROM ${table}`).all() as {
    rowid: number;
    doc: string;
  }[];
  for (const row of rows) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(row.doc) as Record<string, unknown>;
    } catch {
      continue; // A corrupt row already falls back to the read-only default.
    }
    const controls = parsed.controls as Record<string, unknown> | undefined;
    const elevated = parsed.elevated as Record<string, unknown> | undefined;
    const next = { ...parsed };
    if (controls && "requireConfirm" in controls) {
      const { requireConfirm: _dropped, ...rest } = controls;
      next.controls = rest;
    }
    if (elevated && ("requiresApproval" in elevated || "prodRequiresApproval" in elevated)) {
      const { requiresApproval: _a, prodRequiresApproval: _b, ...rest } = elevated;
      next.elevated = rest;
    }
    if (JSON.stringify(next) !== row.doc) {
      db.prepare(`UPDATE ${table} SET ${column} = ? WHERE rowid = ?`).run(JSON.stringify(next), row.rowid);
    }
  }
}

/**
 * v3: the approval gate is gone — the policy is the only gate.
 *
 * 1. Bindings that were pending human approval become effective immediately.
 * 2. Stored policies must not keep the removed v2 keys (see stripRemovedPolicyKeys).
 */
export function migrateToPolicyOnlyGate(db: Db): void {
  db.exec(`UPDATE agent_workspaces SET approval_status = 'approved' WHERE approval_status = 'pending'`);
  stripRemovedPolicyKeys(db, "agent_policies", "policy_json");
  stripRemovedPolicyKeys(db, "policy_versions", "policy_json");
}
