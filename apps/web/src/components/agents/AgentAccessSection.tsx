// Effective access for an agent: what each bound workspace actually allows.
// With the policy as the only gate, this is the authoritative answer to
// "what can this agent do here?" — including the elevated envelope.
import { StateMessage } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { EngineBadge } from "../EngineBadge";
import type { AgentPolicy, EffectivePermissions } from "@querydeck/types";

function enabledOps(policy: AgentPolicy): string[] {
  return Object.entries(policy.operations)
    .filter(([, enabled]) => enabled)
    .map(([op]) => op);
}

function limitText(policy: AgentPolicy): string {
  const limits = policy.limits;
  const cap = "maxRows" in limits ? `${limits.maxRows} rows` : `${limits.maxDocs} docs`;
  return `${cap} · ${limits.maxBytes} bytes · ${limits.timeoutMs} ms`;
}

function envelopeText(policy: AgentPolicy): string {
  if (!policy.elevated.enabled) return "Off — the agent cannot exceed the rules above.";
  const ops = policy.elevated.ops.length > 0 ? policy.elevated.ops.join(", ") : "no operations listed";
  const scope = policy.elevated.scopes.length > 0 ? `${policy.elevated.scopes.length} object scope(s)` : "any object";
  return `May elevate to ${ops} · ${scope} · up to ${policy.elevated.ttlSeconds}s`;
}

export function AgentAccessSection({ perms, loadError }: { perms?: EffectivePermissions; loadError: string | null }) {
  return (
    <section className="space-y-3">
      <div className="space-y-0.5">
        <h4 className="text-sm font-medium">Access</h4>
        <p className="text-xs text-muted-foreground">
          What this agent can do on each bound workspace. The policy is the only gate — there is no approval step.
        </p>
      </div>

      {loadError && <StateMessage variant="error" boxed={false} title={loadError} />}

      {!perms && <StateMessage variant="loading" title="Loading permissions…" />}
      {perms && perms.workspaces.length === 0 && <StateMessage variant="info" title="No bound workspaces." />}
      {perms && perms.workspaces.length > 0 && (
        <div className="divide-y divide-border border">
          {perms.workspaces.map(({ workspace, policy: stored, binding }, index) => (
            <div key={workspace?.id ?? index} className="px-3 py-2">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{workspace?.name ?? "Deleted workspace"}</span>
                {workspace && <EngineBadge engine={workspace.engine} />}
                {stored?.environment === "prod" && <Badge variant="destructive">prod</Badge>}
                {binding?.target === "replica" && <Badge variant="outline">replica</Badge>}
                {stored ? (
                  enabledOps(stored).map((op) => (
                    <Badge key={op} variant="secondary">
                      {op}
                    </Badge>
                  ))
                ) : (
                  <Badge variant="outline">no access</Badge>
                )}
              </div>
              {stored && (
                <>
                  <p className="mt-1 text-xs text-muted-foreground">{limitText(stored)}</p>
                  <p className="text-xs text-muted-foreground">{envelopeText(stored)}</p>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {perms && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">Raw JSON</summary>
          <pre className="mt-1 max-h-64 overflow-auto bg-muted p-3 font-mono text-xs text-foreground">
            {JSON.stringify(perms, null, 2)}
          </pre>
        </details>
      )}
    </section>
  );
}
