import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { useAgentsStore } from "../../store/agents";
import { deepEqual, errorMessage } from "../../lib/valueUtils";
import { StateMessage } from "@querydeck/ui";
import { EngineBadge } from "../EngineBadge";
import { Button } from "@querydeck/ui/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@querydeck/ui/components/ui/card";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import JsonEditor from "../common/JsonEditor";
import type { AgentPublic, AgentPolicy, Engine, MongoOperation, SqlOperation, WorkspacePublic } from "@querydeck/types";
import { DEFAULT_SQL_POLICY, DEFAULT_MONGO_POLICY } from "@querydeck/types";
import { SqlPolicySchema, MongoPolicySchema } from "@querydeck/types/zod";

const SQL_OPS: SqlOperation[] = ["read", "insert", "update", "delete", "ddl"];
const MONGO_OPS: MongoOperation[] = ["find", "aggregate", "insert", "update", "delete"];

/** Effective permissions plus the workspace binding and per-workspace policy editors. */
export function AgentDetail({ agent, workspaces }: { agent: AgentPublic; workspaces: WorkspacePublic[] }) {
  const agentId = agent.id;
  const { perms, policies, loadError, loadPermissions, loadPolicies, setPolicy, setBinding } = useAgentsStore(
    useShallow((s) => ({
      perms: s.permissions[agentId],
      policies: s.policies[agentId],
      loadError: s.error,
      loadPermissions: s.loadPermissions,
      loadPolicies: s.loadPolicies,
      setPolicy: s.setPolicy,
      setBinding: s.setBinding,
    })),
  );

  const [boundIds, setBoundIds] = useState<string[]>(agent.workspaceIds);
  const [savingBinding, setSavingBinding] = useState(false);
  useEffect(() => {
    setBoundIds(agent.workspaceIds);
  }, [agent.workspaceIds]);

  async function saveBinding() {
    setSavingBinding(true);
    try {
      await setBinding(agentId, boundIds);
      await Promise.all([loadPermissions(agentId), loadPolicies(agentId)]);
      toast.success("Workspace binding updated");
    } catch (err) {
      toast.error(errorMessage(err, "Failed to update binding"));
    } finally {
      setSavingBinding(false);
    }
  }

  const boundWorkspaces = workspaces.filter((w) => agent.workspaceIds.includes(w.id));
  const [wsId, setWsId] = useState("");
  const selectedWs = boundWorkspaces.find((w) => w.id === wsId);
  const engine: Engine | null = selectedWs?.engine ?? null;

  const [policy, setPolicyState] = useState<AgentPolicy | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [issues, setIssues] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const fromJson = useRef(false);
  const baseline = useRef<AgentPolicy | null>(null);

  // Store loading guards make these safe under concurrent renders / StrictMode.
  useEffect(() => {
    loadPermissions(agentId);
    loadPolicies(agentId);
  }, [agentId, loadPermissions, loadPolicies]);

  // Load the selected workspace's current policy into the form (defaults when unset).
  useEffect(() => {
    if (!wsId || !engine) {
      setPolicyState(null);
      baseline.current = null;
      return;
    }
    const current = policies?.find((p) => p.workspaceId === wsId)?.policy;
    const base = current ?? (engine === "postgres" ? DEFAULT_SQL_POLICY : DEFAULT_MONGO_POLICY);
    const clone = structuredClone(base);
    const schema = engine === "postgres" ? SqlPolicySchema : MongoPolicySchema;
    const normalized = schema.safeParse(clone);
    baseline.current = (normalized.success ? normalized.data : clone) as AgentPolicy;
    setPolicyState(clone);
    setJsonText(JSON.stringify(clone, null, 2));
    setJsonError(null);
    setIssues(null);
  }, [wsId, engine, policies]);

  // Keep the Advanced JSON textarea in sync with form edits (but not while typing JSON).
  useEffect(() => {
    if (fromJson.current) {
      fromJson.current = false;
      return;
    }
    if (advanced && policy) setJsonText(JSON.stringify(policy, null, 2));
  }, [policy, advanced]);

  const ops: string[] = engine === "postgres" ? SQL_OPS : engine === "mongodb" ? MONGO_OPS : [];
  const operations = policy?.operations as Record<string, boolean> | undefined;
  const limits = policy?.limits as Record<string, number> | undefined;
  const rowsKey = engine === "postgres" ? "maxRows" : "maxDocs";

  function setOperation(op: string, value: boolean) {
    setPolicyState((prev) =>
      prev ? ({ ...prev, operations: { ...prev.operations, [op]: value } } as AgentPolicy) : prev,
    );
    setIssues(null);
  }
  function setLimit(key: string, value: number) {
    setPolicyState((prev) => (prev ? ({ ...prev, limits: { ...prev.limits, [key]: value } } as AgentPolicy) : prev));
    setIssues(null);
  }

  function onJsonChange(text: string) {
    setJsonText(text);
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        setJsonError("Policy must be a JSON object");
        return;
      }
      fromJson.current = true;
      setPolicyState(parsed as AgentPolicy);
      setJsonError(null);
      setIssues(null);
    } catch (err) {
      setJsonError(errorMessage(err, "Invalid JSON"));
    }
  }

  async function save() {
    if (!wsId || !engine || !policy) return;
    const schema = engine === "postgres" ? SqlPolicySchema : MongoPolicySchema;
    const parsed = schema.safeParse(policy);
    if (!parsed.success) {
      setIssues(parsed.error.issues.map((i) => `${i.path.join(".") || "policy"}: ${i.message}`));
      return;
    }
    if (baseline.current && deepEqual(parsed.data, baseline.current)) return;
    setSaving(true);
    try {
      await setPolicy(agentId, wsId, parsed.data);
      toast.success("Policy saved");
      setIssues(null);
    } catch (err) {
      toast.error(errorMessage(err, "Failed to save policy"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Effective permissions — {agent.name}</CardTitle>
        {!agent.revoked && (
          <CardAction>
            <RevokeButton id={agentId} />
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        {loadError && <StateMessage variant="error" boxed={false} title={loadError} className="mb-2" />}
        {perms ? (
          <div className="space-y-2">
            {perms.workspaces.map(({ workspace, policy: p }, i) => (
              <div key={workspace?.id ?? i} className="flex flex-wrap items-center gap-2 border p-2 text-sm">
                <span className="font-medium">{workspace?.name ?? "Deleted workspace"}</span>
                {workspace && <EngineBadge engine={workspace.engine} />}
                {p ? (
                  <>
                    {Object.entries(p.operations)
                      .filter(([, enabled]) => enabled)
                      .map(([op]) => (
                        <Badge key={op} variant="secondary">
                          {op}
                        </Badge>
                      ))}
                    <span className="text-xs text-muted-foreground">
                      limits: {"maxRows" in p.limits ? `maxRows ${p.limits.maxRows}` : `maxDocs ${p.limits.maxDocs}`} ·
                      maxBytes {p.limits.maxBytes} · timeout {p.limits.timeoutMs}ms
                    </span>
                  </>
                ) : (
                  <Badge variant="outline">workspace missing — no access</Badge>
                )}
              </div>
            ))}
            {perms.workspaces.length === 0 && <StateMessage variant="info" title="No bound workspaces." />}
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">Raw JSON</summary>
              <pre className="mt-1 max-h-64 overflow-auto rounded-md bg-muted p-3 font-mono text-xs">
                {JSON.stringify(perms, null, 2)}
              </pre>
            </details>
          </div>
        ) : (
          <StateMessage variant="loading" title="Loading permissions…" />
        )}

        <div className="mt-4 space-y-2 border-t pt-4">
          <Label>Bound workspaces</Label>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {workspaces.map((w) => (
              <div key={w.id} className="flex items-center gap-2 text-sm">
                <Checkbox
                  id={`bind-${w.id}`}
                  checked={boundIds.includes(w.id)}
                  onCheckedChange={(c) =>
                    setBoundIds(c === true ? [...boundIds, w.id] : boundIds.filter((x) => x !== w.id))
                  }
                />
                <Label htmlFor={`bind-${w.id}`}>
                  {w.name} ({w.engine})
                </Label>
              </div>
            ))}
            {workspaces.length === 0 && <span className="text-xs text-muted-foreground">No workspaces saved.</span>}
          </div>
          <Button size="sm" disabled={savingBinding} onClick={saveBinding}>
            {savingBinding ? "Saving..." : "Save binding"}
          </Button>
        </div>

        <div className="mt-4 space-y-3 border-t pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <Label className="shrink-0">Edit policy for</Label>
            <Select value={wsId} onValueChange={setWsId}>
              <SelectTrigger className="w-56">
                <SelectValue placeholder="Workspace..." />
              </SelectTrigger>
              <SelectContent>
                {boundWorkspaces.map((w) => (
                  <SelectItem key={w.id} value={w.id}>
                    {w.name} ({w.engine})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selectedWs && <EngineBadge engine={selectedWs.engine} />}
            <Button
              variant={advanced ? "default" : "outline"}
              size="sm"
              className="ml-auto"
              onClick={() => setAdvanced(!advanced)}
            >
              Advanced JSON
            </Button>
          </div>

          {policy && engine && !advanced && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-4">
                {ops.map((op) => (
                  <div key={op} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      id={`op-${op}`}
                      checked={operations?.[op] ?? false}
                      onCheckedChange={(c) => setOperation(op, c === true)}
                    />
                    <Label htmlFor={`op-${op}`}>{op}</Label>
                  </div>
                ))}
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="lim-rows">{rowsKey}</Label>
                  <Input
                    id="lim-rows"
                    type="number"
                    min={1}
                    value={limits?.[rowsKey] ?? 0}
                    onChange={(e) => setLimit(rowsKey, Number(e.target.value))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="lim-bytes">maxBytes</Label>
                  <Input
                    id="lim-bytes"
                    type="number"
                    min={1}
                    value={limits?.maxBytes ?? 0}
                    onChange={(e) => setLimit("maxBytes", Number(e.target.value))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="lim-timeout">timeoutMs</Label>
                  <Input
                    id="lim-timeout"
                    type="number"
                    min={1}
                    value={limits?.timeoutMs ?? 0}
                    onChange={(e) => setLimit("timeoutMs", Number(e.target.value))}
                  />
                </div>
              </div>
            </div>
          )}

          {policy && advanced && (
            <div className="space-y-1">
              <JsonEditor value={jsonText} onChange={onJsonChange} className="font-mono text-xs" rows={8} />
              {jsonError && <StateMessage variant="error" boxed={false} title={jsonError} className="text-xs" />}
            </div>
          )}

          {issues && issues.length > 0 && (
            <ul className="space-y-0.5 rounded-md bg-destructive/10 p-2 text-xs text-destructive">
              {issues.map((issue, i) => (
                <li key={i}>{issue}</li>
              ))}
            </ul>
          )}

          <Button disabled={!wsId || !policy || saving || !!jsonError} onClick={save}>
            {saving ? "Saving..." : "Save policy"}
          </Button>
          <p className="text-xs text-muted-foreground">
            More specific scopes (table/collection) override workspace rules — edit them via Advanced JSON. Validated
            server-side before storage.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

function RevokeButton({ id }: { id: string }) {
  const revoke = useAgentsStore((s) => s.revoke);
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          await revoke(id);
          toast.success("Agent revoked");
        } catch (err) {
          toast.error(errorMessage(err, "Failed to revoke agent"));
        } finally {
          setPending(false);
        }
      }}
    >
      Revoke
    </Button>
  );
}
