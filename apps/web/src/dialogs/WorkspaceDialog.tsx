import { useState, useEffect } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { useDialogStore } from "../store/dialog";
import { useWorkspacesStore } from "../store/workspaces";
import { api } from "../lib/api";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import type { DialogPayloadMap } from "./types";
import type { Engine, PolicyEnvironment, SslMode, UpdateWorkspaceInput, WorkspaceTestResult } from "@querydeck/types";
import { isEngine, isSslMode } from "@querydeck/types";

export function WorkspaceDialog({
  id,
  payload,
}: {
  id: string;
  payload?: DialogPayloadMap["newWorkspace"] | DialogPayloadMap["editWorkspace"];
}) {
  const close = useDialogStore((s) => s.close);
  const { status, fetch, items, detail, loadDetail, create, update } = useWorkspacesStore(
    useShallow((s) => ({
      status: s.status,
      fetch: s.fetch,
      items: s.items,
      detail: s.detail,
      loadDetail: s.loadDetail,
      create: s.create,
      update: s.update,
    })),
  );
  const [name, setName] = useState("");
  const [engine, setEngine] = useState<Engine>("postgres");
  const [environment, setEnvironment] = useState<PolicyEnvironment>("dev");
  const [uri, setUri] = useState("");
  const [uriRedacted, setUriRedacted] = useState(false);
  const [replicaUri, setReplicaUri] = useState("");
  const [ssl, setSsl] = useState<SslMode>("prefer");
  const [persistCredentials, setPersistCredentials] = useState(true);
  const [connectTimeoutMs, setConnectTimeoutMs] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<WorkspaceTestResult | null>(null);
  const [baseline, setBaseline] = useState<{
    name: string;
    ssl: SslMode;
    environment: PolicyEnvironment;
    uri: string;
    persistCredentials: boolean;
    connectTimeoutMs: string;
  } | null>(null);

  const isEdit = !!(payload && "workspaceId" in payload);
  const workspaceId = isEdit ? (payload as DialogPayloadMap["editWorkspace"]).workspaceId : null;

  const current = items.find((w) => w.id === workspaceId) ?? null;

  useEffect(() => {
    if (status === "idle") fetch();
  }, [status, fetch]);

  useEffect(() => {
    if (isEdit && workspaceId && !loaded) {
      Promise.all([loadDetail(workspaceId), api.workspaceConnection(workspaceId).catch(() => null)])
        .then(([d, secret]) => {
          const stored = secret?.connectionUri ?? "";
          const initial = stored || d.connection_uri_redacted || "";
          setName(d.name);
          setEngine(d.engine);
          setSsl(d.ssl_mode);
          setEnvironment(d.environment);
          setUri(initial);
          setUriRedacted(!stored && !!d.connection_uri_redacted);
          setPersistCredentials(!d.session_credentials);
          setConnectTimeoutMs(d.connect_timeout_ms ? String(d.connect_timeout_ms) : "");
          setBaseline({
            name: d.name,
            ssl: d.ssl_mode,
            environment: d.environment,
            uri: initial,
            persistCredentials: !d.session_credentials,
            connectTimeoutMs: d.connect_timeout_ms ? String(d.connect_timeout_ms) : "",
          });
          setLoaded(true);
        })
        .catch(() => setLoaded(true));
    } else if (!isEdit && !loaded) {
      setUri("postgres://querydeck:querydeck@127.0.0.1:5432/querydeck");
      setLoaded(true);
    }
  }, [isEdit, workspaceId, loaded, loadDetail]);

  function parsedTimeout(): number | null | "invalid" {
    const raw = connectTimeoutMs.trim();
    if (!raw) return null;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1000 || value > 120_000) return "invalid";
    return value;
  }

  async function testConnection() {
    const rawUri = uri.trim();
    if (!isEdit && !rawUri) {
      setTestResult({ ok: false, error: "Enter a connection string first" });
      return;
    }
    if (isEdit && uriRedacted && rawUri.includes("***")) {
      setTestResult({ ok: false, error: "Enter the full connection string including the password" });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const result =
        isEdit && workspaceId
          ? await api.testWorkspace(workspaceId, rawUri || undefined, ssl)
          : await api.testNewWorkspace({ engine, connectionUri: rawUri, ssl });
      setTestResult(result);
    } catch (e) {
      setTestResult({ ok: false, error: e instanceof Error ? e.message : "Test failed" });
    } finally {
      setTesting(false);
    }
  }

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const save = async () => {
    setSaveError(null);
    const timeout = parsedTimeout();
    if (timeout === "invalid") {
      setSaveError("Connect timeout must be between 1000 and 120000 milliseconds.");
      return;
    }
    setSaving(true);
    try {
      if (isEdit && workspaceId) {
        const trimmed = uri.trim();
        const trimmedReplica = replicaUri.trim();
        const patch: UpdateWorkspaceInput = {};
        if (baseline) {
          if (name !== baseline.name) patch.name = name;
          if (ssl !== baseline.ssl) patch.ssl = ssl;
          if (environment !== baseline.environment) patch.environment = environment;
          if (connectTimeoutMs.trim() !== baseline.connectTimeoutMs) patch.connectTimeoutMs = timeout;
          if (persistCredentials !== baseline.persistCredentials) patch.persistCredentials = persistCredentials;
        } else {
          patch.name = name;
          patch.ssl = ssl;
          patch.environment = environment;
          patch.connectTimeoutMs = timeout;
          patch.persistCredentials = persistCredentials;
        }
        if (trimmed && trimmed !== (baseline?.uri ?? "")) {
          if (uriRedacted && trimmed.includes("***")) {
            setSaveError("Enter the full connection string including the password.");
            return;
          }
          patch.connectionUri = trimmed;
        }
        if (trimmedReplica) patch.replicaUri = trimmedReplica;
        if (Object.keys(patch).length === 0) {
          close(id);
          return;
        }
        await update(workspaceId, patch);
        toast.success("Workspace updated");
      } else {
        await create({
          name,
          engine,
          environment,
          connectionUri: uri.trim(),
          replicaUri: replicaUri.trim() || undefined,
          ssl,
          persistCredentials,
          connectTimeoutMs: timeout,
        });
        toast.success("Workspace created");
      }
      close(id);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to save workspace";
      setSaveError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{isEdit ? "Edit workspace" : "New workspace"}</DialogTitle>
        <DialogDescription>
          The URI is never logged; it is encrypted at rest unless you turn off Save credentials (then it stays in server
          memory for this session only). Agents never see it — they get a QueryDeck token only.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-2">
          <Label htmlFor="ws-name">Name</Label>
          <Input id="ws-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Local Postgres" />
        </div>
        {!isEdit && (
          <div className="space-y-2">
            <Label htmlFor="ws-engine">Engine</Label>
            <Select
              value={engine}
              onValueChange={(v) => {
                if (isEngine(v)) setEngine(v);
              }}
            >
              <SelectTrigger id="ws-engine">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="postgres">PostgreSQL</SelectItem>
                <SelectItem value="mongodb">MongoDB</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}
        {isEdit && current && (
          <p className="text-xs text-muted-foreground">Engine: {current.engine} (immutable after creation)</p>
        )}
        <div className="space-y-2">
          <Label htmlFor="ws-env">Environment</Label>
          <Select value={environment} onValueChange={(v) => setEnvironment(v as PolicyEnvironment)}>
            <SelectTrigger id="ws-env">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="dev">Development</SelectItem>
              <SelectItem value="staging">Staging</SelectItem>
              <SelectItem value="prod">Production (agents get read-only access)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="ws-ssl">SSL / TLS</Label>
          <Select
            value={ssl}
            onValueChange={(v) => {
              if (isSslMode(v)) setSsl(v);
            }}
          >
            <SelectTrigger id="ws-ssl">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="disable">Disable (local)</SelectItem>
              <SelectItem value="prefer">Prefer (auto)</SelectItem>
              <SelectItem value="require">Require (cloud)</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Cloud databases (Neon/Atlas/RDS) need "Require". Local Postgres works with "Disable".
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="ws-uri">Connection string</Label>
          {isEdit && !loaded ? (
            <StateMessage variant="loading" title="Loading current values…" className="text-xs" />
          ) : (
            <>
              <Input
                id="ws-uri"
                value={uri}
                onChange={(e) => setUri(e.target.value)}
                className="font-mono text-xs"
                autoComplete="off"
                spellCheck={false}
                placeholder="postgres://user:password@host:5432/db"
              />
              {isEdit && (
                <p className="text-xs text-muted-foreground">
                  {uriRedacted
                    ? "Enter the full connection string including the password to replace it."
                    : "Leave the URI unchanged to keep the saved connection."}
                </p>
              )}
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void testConnection()} disabled={testing || !loaded}>
            {testing ? "Testing..." : "Test connection"}
          </Button>
          {testResult && (
            <span className={`text-xs ${testResult.ok ? "text-muted-foreground" : "text-destructive"}`}>
              {testResult.ok
                ? `Connected${testResult.host ? ` to ${testResult.host}` : ""}${testResult.version ? ` · ${testResult.version}` : ""}`
                : testResult.error}
            </span>
          )}
        </div>
        <div className="flex items-start gap-2">
          <Checkbox
            id="ws-persist"
            checked={persistCredentials}
            onCheckedChange={(checked) => setPersistCredentials(checked === true)}
          />
          <div className="space-y-0.5">
            <Label htmlFor="ws-persist">Save credentials (encrypted)</Label>
            <p className="text-xs text-muted-foreground">
              Unchecked keeps the connection string in server memory only for this session — never written to disk.
            </p>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="ws-timeout">Connect timeout (ms, optional)</Label>
          <Input
            id="ws-timeout"
            type="number"
            min={1000}
            max={120000}
            value={connectTimeoutMs}
            onChange={(e) => setConnectTimeoutMs(e.target.value)}
            placeholder="Default (PostgreSQL 10s, MongoDB 10s)"
          />
        </div>
        {saveError && <StateMessage variant="error" boxed={false} title={saveError} />}
        <div className="space-y-2 border-t pt-3">
          <Label htmlFor="ws-replica">Read replica URI (optional)</Label>
          <Input
            id="ws-replica"
            value={replicaUri}
            onChange={(e) => setReplicaUri(e.target.value)}
            className="font-mono text-xs"
            placeholder={isEdit && detail[workspaceId!]?.has_replica ? "Stored — leave blank to keep" : "postgres://…"}
          />
          <p className="text-xs text-muted-foreground">
            Agents bound with the replica target use this URI for reads when configured.
          </p>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)}>
          Cancel
        </Button>
        <Button disabled={saving || !name || (!isEdit && !uri.trim())} onClick={save}>
          {saving ? "Saving..." : isEdit ? "Save" : "Create"}
        </Button>
      </DialogFooter>
    </>
  );
}
