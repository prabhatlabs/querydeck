import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { useAgentsStore } from "../../store/agents";
import { api } from "../../lib/api";
import { deepEqual, errorMessage } from "../../lib/valueUtils";
import { StateMessage } from "@querydeck/ui";
import { EngineBadge } from "../EngineBadge";
import { Button } from "@querydeck/ui/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@querydeck/ui/components/ui/card";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import JsonEditor from "../common/JsonEditor";
import { PolicySimulator } from "./PolicySimulator";
import { WorkspaceCheckboxList } from "./WorkspaceCheckboxList";
import type {
  AgentPublic,
  AgentPolicy,
  Engine,
  MongoOperation,
  PolicyPreset,
  PolicyPresetName,
  SqlOperation,
  WorkspacePublic,
} from "@querydeck/types";
import { DEFAULT_SQL_POLICY, DEFAULT_MONGO_POLICY, POLICY_PRESET_LABELS, POLICY_PRESET_NAMES } from "@querydeck/types";
import { SqlPolicySchema, MongoPolicySchema } from "@querydeck/types/zod";

const SQL_OPS: SqlOperation[] = ["read", "insert", "update", "delete", "ddl"];
const MONGO_OPS: MongoOperation[] = [
  "find",
  "aggregate",
  "count",
  "estimatedCount",
  "distinct",
  "describe",
  "insert",
  "update",
  "delete",
];

function withOps(policy: AgentPolicy, ops: Record<string, boolean>): AgentPolicy {
  return { ...policy, operations: { ...policy.operations, ...ops } } as AgentPolicy;
}

/** Apply a preset client-side (the server stores exactly what it is sent). */
function applyPreset(base: AgentPolicy, preset: PolicyPresetName): AgentPolicy {
  const next = structuredClone(base);
  next.preset = preset as PolicyPreset;
  const readOnly = {
    read: true,
    find: true,
    aggregate: true,
    count: true,
    estimatedCount: true,
    distinct: true,
    describe: true,
    insert: false,
    update: false,
    delete: false,
    ddl: false,
  };
  if (preset === "read-analytics") return withOps(next, readOnly);
  if (preset === "support-lookup") {
    next.controls.rows.maxAgeDays = 90;
    next.controls.fields.mode = "partial";
    return withOps(next, readOnly);
  }
  if (preset === "ops-write") {
    next.controls.requireConfirm = true;
    return withOps(next, { ...readOnly, aggregate: false, insert: true, update: true });
  }
  next.environment = "prod";
  if ("sql" in next) {
    next.limits = { ...next.limits, maxRows: 500, maxPageSize: 100, timeoutMs: 15_000 };
  } else {
    next.limits = { ...next.limits, maxDocs: 500, maxPageSize: 100, timeoutMs: 15_000 };
  }
  next.controls.rate.perMinute = 60;
  return withOps(next, readOnly);
}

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

/** Effective permissions plus the workspace binding and per-workspace policy editors. */
export function AgentDetail({ agent, workspaces }: { agent: AgentPublic; workspaces: WorkspacePublic[] }) {
  const agentId = agent.id;
  const { perms, loadError, loadPermissions, setPolicy, setBinding } = useAgentsStore(
    useShallow((s) => ({
      perms: s.permissions[agentId],
      loadError: s.error,
      loadPermissions: s.loadPermissions,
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
      await loadPermissions(agentId);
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
  const [versions, setVersions] = useState<Array<{
    id: number;
    created_at: string;
    author: string;
    policy: unknown;
  }> | null>(null);
  const fromJson = useRef(false);
  const baseline = useRef<AgentPolicy | null>(null);

  // Store loading guards make these safe under concurrent renders / StrictMode.
  useEffect(() => {
    loadPermissions(agentId);
  }, [agentId, loadPermissions]);

  // Load the selected workspace's current policy into the form (defaults when unset).
  useEffect(() => {
    if (!wsId || !engine) {
      setPolicyState(null);
      baseline.current = null;
      return;
    }
    const current = perms?.workspaces.find((w) => w.workspace?.id === wsId)?.storedPolicy;
    const base = current ?? (engine === "postgres" ? DEFAULT_SQL_POLICY : DEFAULT_MONGO_POLICY);
    const clone = structuredClone(base);
    const schema = engine === "postgres" ? SqlPolicySchema : MongoPolicySchema;
    const normalized = schema.safeParse(clone);
    baseline.current = (normalized.success ? normalized.data : clone) as AgentPolicy;
    setPolicyState(clone);
    setJsonText(JSON.stringify(clone, null, 2));
    setJsonError(null);
    setIssues(null);
  }, [wsId, engine, perms]);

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
  function setPreset(preset: PolicyPresetName) {
    setPolicyState((prev) => (prev ? applyPreset(prev, preset) : prev));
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

  async function toggleVersions() {
    if (versions || !wsId) {
      setVersions(null);
      return;
    }
    try {
      setVersions(await api.policyVersions(agentId, wsId));
    } catch (err) {
      toast.error(errorMessage(err, "Failed to load history"));
    }
  }

  const boundCount = boundWorkspaces.length;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{agent.name}</CardTitle>
        <CardDescription>
          {agent.revoked
            ? "Revoked. Tokens for this profile no longer work."
            : `${boundCount} workspace${boundCount === 1 ? "" : "s"} bound`}
        </CardDescription>
        {!agent.revoked && (
          <CardAction>
            <RevokeButton id={agentId} />
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
      {loadError && <StateMessage variant="error" boxed={false} title={loadError} />}

      <div className="space-y-3">
        <div className="space-y-1">
          <Label>Access</Label>
          <p className="text-xs text-muted-foreground">What this agent can do on each bound workspace.</p>
        </div>
        {!perms && <StateMessage variant="loading" title="Loading permissions…" />}
        {perms && perms.workspaces.length === 0 && <StateMessage variant="info" title="No bound workspaces." />}
        {perms && perms.workspaces.length > 0 && (
          <div className="space-y-3">
            {perms.workspaces.map(({ workspace, policy: stored }, index) => (
              <div key={workspace?.id ?? index} className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{workspace?.name ?? "Deleted workspace"}</span>
                  {workspace && <EngineBadge engine={workspace.engine} />}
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
                {stored && <p className="text-xs text-muted-foreground">{limitText(stored)}</p>}
              </div>
            ))}
          </div>
        )}
        {perms && (
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">Raw JSON</summary>
            <pre className="mt-1 max-h-64 overflow-auto rounded-md bg-muted p-3 font-mono text-xs text-foreground">
              {JSON.stringify(perms, null, 2)}
            </pre>
          </details>
        )}
      </div>

      <div className="mt-4 space-y-2 border-t pt-4">
        <Label>Workspaces</Label>
        <WorkspaceCheckboxList
          workspaces={workspaces}
          selected={boundIds}
          onChange={setBoundIds}
          idPrefix="agent-binding"
        />
        <Button size="sm" disabled={savingBinding} onClick={saveBinding}>
          {savingBinding ? "Saving..." : "Save"}
        </Button>
      </div>

      <div className="mt-4 space-y-3 border-t pt-4">
        <div className="space-y-1">
          <Label>Policy</Label>
          <p className="text-xs text-muted-foreground">
            Pick a bound workspace. Table and collection scopes override these rules — edit those in JSON.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={wsId} onValueChange={setWsId}>
            <SelectTrigger className="w-56">
              <SelectValue placeholder="Workspace" />
            </SelectTrigger>
            <SelectContent>
              {boundWorkspaces.map((workspace) => (
                <SelectItem key={workspace.id} value={workspace.id}>
                  {workspace.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {selectedWs && <EngineBadge engine={selectedWs.engine} />}
          {wsId && selectedWs && policy && (
            <>
              <Select
                value={policy.preset ?? "read-analytics"}
                onValueChange={(value) => setPreset(value as PolicyPresetName)}
              >
                <SelectTrigger className="w-56">
                  <SelectValue placeholder="Preset" />
                </SelectTrigger>
                <SelectContent>
                  {POLICY_PRESET_NAMES.map((name) => (
                    <SelectItem key={name} value={name}>
                      {POLICY_PRESET_LABELS[name]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <PolicySimulator agentId={agentId} workspaceId={wsId} engine={selectedWs.engine} />
              <Button variant={advanced ? "default" : "outline"} size="sm" onClick={() => setAdvanced(!advanced)}>
                {advanced ? "Form" : "JSON"}
              </Button>
            </>
          )}
        </div>

        {policy && engine && !advanced && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {ops.map((op) => (
                <div key={op} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    id={`op-${op}`}
                    checked={operations?.[op] ?? false}
                    onCheckedChange={(checked) => setOperation(op, checked === true)}
                  />
                  <Label htmlFor={`op-${op}`}>{op}</Label>
                </div>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="lim-rows">{rowsKey}</Label>
                <Input
                  id="lim-rows"
                  type="number"
                  min={1}
                  value={limits?.[rowsKey] ?? 0}
                  onChange={(event) => setLimit(rowsKey, Number(event.target.value))}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="lim-bytes">maxBytes</Label>
                <Input
                  id="lim-bytes"
                  type="number"
                  min={1}
                  value={limits?.maxBytes ?? 0}
                  onChange={(event) => setLimit("maxBytes", Number(event.target.value))}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="lim-timeout">timeoutMs</Label>
                <Input
                  id="lim-timeout"
                  type="number"
                  min={1}
                  value={limits?.timeoutMs ?? 0}
                  onChange={(event) => setLimit("timeoutMs", Number(event.target.value))}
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
            {issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        )}

        {wsId && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={!policy || saving || !!jsonError} onClick={save}>
              {saving ? "Saving..." : "Save policy"}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void toggleVersions()}>
              {versions ? "Hide history" : "History"}
            </Button>
          </div>
        )}
        {versions && (
          <div className="max-h-56 space-y-1 overflow-auto rounded-md border p-2">
            {versions.length === 0 && <p className="text-xs text-muted-foreground">No versions yet.</p>}
            {versions.map((version) => (
              <details key={version.id} className="text-xs">
                <summary className="cursor-pointer">
                  #{version.id} · {version.created_at} · {version.author}
                </summary>
                <pre className="mt-1 max-h-40 overflow-auto rounded bg-muted p-2 font-mono">
                  {JSON.stringify(version.policy, null, 2)}
                </pre>
              </details>
            ))}
          </div>
        )}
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
