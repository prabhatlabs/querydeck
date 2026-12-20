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
import { Tabs, TabsList, TabsTrigger } from "@querydeck/ui/components/ui/tabs";
import { ConnectionFieldsForm } from "../components/workspaces/ConnectionFieldsForm";
import { ConnectionTlsFields } from "../components/workspaces/ConnectionTlsFields";
import {
  EMPTY_TLS_DRAFT,
  buildTlsPatch,
  connectionDraftFromUri,
  connectionUriFromDraft,
  defaultConnectionDraft,
  storedConnectionState,
  switchConnectionEngine,
  type ConnectionDraft,
  type ConnectionMode,
  type StoredTlsFlags,
  type TlsDraft,
} from "../lib/workspaceForm";
import type { DialogPayloadMap } from "./types";
import type { Engine, PolicyEnvironment, SslMode, UpdateWorkspaceInput, WorkspaceTestResult } from "@querydeck/types";
import { isEngine } from "@querydeck/types";

interface WorkspaceBaseline {
  name: string;
  ssl: SslMode;
  environment: PolicyEnvironment;
  uri: string;
  persistCredentials: boolean;
  connectTimeoutMs: string;
}

function parseTimeoutMs(raw: string): number | null | "invalid" {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 1000 || value > 120_000) return "invalid";
  return value;
}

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
  const [connectionMode, setConnectionMode] = useState<ConnectionMode>("fields");
  const [fields, setFields] = useState<ConnectionDraft>(() => defaultConnectionDraft("postgres"));
  const [uri, setUri] = useState(() => connectionUriFromDraft(defaultConnectionDraft("postgres")).uri);
  const [uriRedacted, setUriRedacted] = useState(false);
  const [replicaUri, setReplicaUri] = useState("");
  const [ssl, setSsl] = useState<SslMode>("prefer");
  const [tlsDraft, setTlsDraft] = useState<TlsDraft>({ ...EMPTY_TLS_DRAFT });
  const [storedTls, setStoredTls] = useState<StoredTlsFlags>({ hasCaCert: false, hasClientCert: false });
  const [persistCredentials, setPersistCredentials] = useState(true);
  const [connectTimeoutMs, setConnectTimeoutMs] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<WorkspaceTestResult | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [baseline, setBaseline] = useState<WorkspaceBaseline | null>(null);

  const isEdit = !!(payload && "workspaceId" in payload);
  const workspaceId = isEdit ? (payload as DialogPayloadMap["editWorkspace"]).workspaceId : null;

  const current = items.find((w) => w.id === workspaceId) ?? null;

  useEffect(() => {
    if (status === "idle") fetch();
  }, [status, fetch]);

  useEffect(() => {
    if (isEdit && workspaceId && !loaded) {
      let cancelled = false;
      Promise.all([loadDetail(workspaceId), api.workspaceConnection(workspaceId).catch(() => null)])
        .then(([d, secret]) => {
          if (cancelled) return;
          const initial = storedConnectionState(d.engine, secret?.connectionUri ?? null, d.connection_uri_redacted);
          setStoredTls({ hasCaCert: d.has_ca_cert, hasClientCert: d.has_client_cert });
          setTlsDraft({ ...EMPTY_TLS_DRAFT });
          setName(d.name);
          setEngine(d.engine);
          setSsl(d.ssl_mode);
          setEnvironment(d.environment);
          setConnectionMode(initial.mode);
          setFields(initial.draft);
          setUri(initial.uri);
          setUriRedacted(initial.uriRedacted);
          setPersistCredentials(!d.session_credentials);
          setConnectTimeoutMs(d.connect_timeout_ms ? String(d.connect_timeout_ms) : "");
          setBaseline({
            name: d.name,
            ssl: d.ssl_mode,
            environment: d.environment,
            uri: initial.baselineUri,
            persistCredentials: !d.session_credentials,
            connectTimeoutMs: d.connect_timeout_ms ? String(d.connect_timeout_ms) : "",
          });
          setConnectionError(null);
          setTestResult(null);
          setLoaded(true);
        })
        .catch(() => {
          if (cancelled) return;
          setSaveError("Failed to load workspace settings.");
          setLoaded(true);
        });
      return () => {
        cancelled = true;
      };
    }
    if (!isEdit && !loaded) {
      const draft = defaultConnectionDraft("postgres");
      setFields(draft);
      setConnectionMode("fields");
      setUri(connectionUriFromDraft(draft).uri);
      setLoaded(true);
    }
  }, [isEdit, workspaceId, loaded, loadDetail]);

  const fieldResult = connectionMode === "fields" ? connectionUriFromDraft(fields) : null;
  const fieldError = fieldResult?.error ?? null;
  const displayedConnectionError = connectionError ?? fieldError;

  function handleEngineChange(value: string) {
    if (!isEngine(value)) return;
    setEngine(value);
    setFields((currentDraft) => switchConnectionEngine(currentDraft, value));
    setTestResult(null);
    setConnectionError(null);
  }

  function handleModeChange(value: string) {
    const next = value as ConnectionMode;
    if (next === connectionMode) return;
    setConnectionError(null);
    setTestResult(null);
    if (next === "fields") {
      if (uriRedacted && uri.includes("***")) {
        setConnectionError("Enter the full connection string including the password before switching to fields.");
        return;
      }
      const draft = connectionDraftFromUri(uri);
      if (!draft) {
        setConnectionError(
          "This connection string can't be converted to fields (it may be multi-host or incomplete). Edit it as a connection string instead.",
        );
        return;
      }
      setFields(draft);
      setConnectionMode("fields");
      return;
    }
    const built = connectionUriFromDraft(fields);
    if (built.error) {
      setConnectionError(built.error);
      return;
    }
    setUri(built.uri);
    setConnectionMode("uri");
  }

  async function testConnection() {
    setConnectionError(null);
    const draftUri = connectionMode === "fields" ? connectionUriFromDraft(fields) : null;
    if (draftUri?.error) {
      setTestResult({ ok: false, error: draftUri.error });
      return;
    }
    const rawUri = draftUri ? draftUri.uri : uri.trim();
    if (!isEdit && !rawUri) {
      setTestResult({ ok: false, error: "Enter a connection string first" });
      return;
    }
    if (connectionMode === "uri" && uriRedacted && rawUri.includes("***")) {
      setTestResult({ ok: false, error: "Enter the full connection string including the password" });
      return;
    }
    const tlsResult = buildTlsPatch(tlsDraft, storedTls);
    if (!tlsResult.ok) {
      setTestResult({ ok: false, error: tlsResult.error });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const override = isEdit && rawUri && rawUri !== baseline?.uri ? rawUri : undefined;
      const result =
        isEdit && workspaceId
          ? await api.testWorkspace(workspaceId, override, ssl, tlsResult.patch)
          : await api.testNewWorkspace({ engine, connectionUri: rawUri, ssl, tls: tlsResult.patch });
      setTestResult(result);
    } catch (e) {
      setTestResult({ ok: false, error: e instanceof Error ? e.message : "Test failed" });
    } finally {
      setTesting(false);
    }
  }

  const save = async () => {
    setSaveError(null);
    const timeout = parseTimeoutMs(connectTimeoutMs);
    if (timeout === "invalid") {
      setSaveError("Connect timeout must be between 1000 and 120000 milliseconds.");
      return;
    }
    const draftUri = connectionMode === "fields" ? connectionUriFromDraft(fields) : null;
    if (draftUri?.error) {
      setSaveError(draftUri.error);
      return;
    }
    const rawUri = draftUri ? draftUri.uri : uri.trim();
    if (!isEdit && !rawUri) {
      setSaveError("Enter a connection string.");
      return;
    }
    const tlsResult = buildTlsPatch(tlsDraft, storedTls);
    if (!tlsResult.ok) {
      setSaveError(tlsResult.error);
      return;
    }
    const baselineUri = baseline?.uri ?? "";
    const uriChanged = isEdit
      ? connectionMode === "fields"
        ? rawUri !== baselineUri
        : !!rawUri && rawUri !== baselineUri
      : false;
    if (uriChanged && uriRedacted && rawUri.includes("***")) {
      setSaveError("Enter the full connection string including the password.");
      return;
    }

    setSaving(true);
    try {
      if (isEdit && workspaceId) {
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
        if (uriChanged) patch.connectionUri = rawUri;
        const trimmedReplica = replicaUri.trim();
        if (trimmedReplica) patch.replicaUri = trimmedReplica;
        if (tlsResult.patch) patch.tls = tlsResult.patch;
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
          connectionUri: rawUri,
          replicaUri: replicaUri.trim() || undefined,
          ssl,
          tls: tlsResult.patch,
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

  const createConnectionInvalid =
    !isEdit &&
    (connectionMode === "fields" ? !!fieldError || !fieldResult?.uri : !uri.trim());
  const saveDisabled =
    saving ||
    !loaded ||
    !name.trim() ||
    createConnectionInvalid ||
    (connectionMode === "fields" && !!fieldError);

  return (
    <>
      <DialogHeader>
        <DialogTitle>{isEdit ? "Edit workspace" : "New workspace"}</DialogTitle>
        <DialogDescription>
          The connection string and TLS material are never logged; they are encrypted at rest unless you turn off Save
          credentials (then they stay in server memory for this session only). Saved TLS certificates are never shown
          again. Agents never see credentials — they get a QueryDeck token only.
        </DialogDescription>
      </DialogHeader>
      {isEdit && !loaded ? (
        <StateMessage variant="loading" title="Loading current values…" className="text-xs" />
      ) : (
        <div className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="ws-name">Name</Label>
            <Input id="ws-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Local Postgres" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {!isEdit ? (
              <div className="space-y-1">
                <Label htmlFor="ws-engine">Engine</Label>
                <Select value={engine} onValueChange={handleEngineChange}>
                  <SelectTrigger id="ws-engine">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="postgres">PostgreSQL</SelectItem>
                    <SelectItem value="mongodb">MongoDB</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="space-y-1">
                <Label>Engine</Label>
                <p className="flex h-8 items-center text-xs text-muted-foreground">
                  {current?.engine ?? engine} (immutable after creation)
                </p>
              </div>
            )}
            <div className="space-y-1">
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
          </div>

          <div className="space-y-2">
            <Label>{connectionMode === "fields" ? "Connection fields" : "Connection string"}</Label>
            <Tabs value={connectionMode} onValueChange={handleModeChange}>
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="fields">Fields</TabsTrigger>
                <TabsTrigger value="uri">Connection string</TabsTrigger>
              </TabsList>
            </Tabs>
            {connectionMode === "fields" ? (
              <ConnectionFieldsForm
                draft={fields}
                onChange={(next) => {
                  setFields(next);
                  setConnectionError(null);
                }}
              />
            ) : (
              <div className="space-y-1">
                <Input
                  id="ws-uri"
                  value={uri}
                  onChange={(e) => {
                    setUri(e.target.value);
                    setConnectionError(null);
                  }}
                  className="font-mono text-xs"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={
                    engine === "postgres"
                      ? "postgres://user:password@host:5432/db"
                      : "mongodb://user:password@host:27017/db"
                  }
                />
                {isEdit && (
                  <p className="text-xs text-muted-foreground">
                    {uriRedacted
                      ? "Enter the full connection string including the password to replace it."
                      : "Leave the connection string unchanged to keep the saved connection."}
                  </p>
                )}
              </div>
            )}
            {displayedConnectionError && (
              <StateMessage variant="error" boxed={false} title={displayedConnectionError} />
            )}
          </div>

          <ConnectionTlsFields
            engine={engine}
            ssl={ssl}
            onSslChange={(mode) => {
              setSsl(mode);
              setTestResult(null);
            }}
            draft={tlsDraft}
            onDraftChange={(next) => {
              setTlsDraft(next);
              setTestResult(null);
            }}
            stored={storedTls}
          />

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void testConnection()}
              disabled={testing || !loaded || (connectionMode === "fields" && !!fieldError)}
            >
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
                Unchecked keeps the connection string and TLS material in server memory only for this session — never
                written to disk.
              </p>
            </div>
          </div>

          <div className="space-y-1">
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

          <div className="space-y-1 border-t border-border pt-3">
            <Label htmlFor="ws-replica">Read replica URI (optional)</Label>
            <Input
              id="ws-replica"
              value={replicaUri}
              onChange={(e) => setReplicaUri(e.target.value)}
              className="font-mono text-xs"
              placeholder={
                isEdit && workspaceId && detail[workspaceId]?.has_replica
                  ? "Stored — leave blank to keep"
                  : "postgres://…"
              }
            />
            <p className="text-xs text-muted-foreground">
              Agents bound with the replica target use this URI for reads when configured.
            </p>
          </div>

          {saveError && <StateMessage variant="error" boxed={false} title={saveError} />}
        </div>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)}>
          Cancel
        </Button>
        <Button disabled={saveDisabled} onClick={() => void save()}>
          {saving ? "Saving..." : isEdit ? "Save" : "Create"}
        </Button>
      </DialogFooter>
    </>
  );
}
