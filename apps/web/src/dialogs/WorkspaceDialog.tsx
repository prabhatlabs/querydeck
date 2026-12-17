import { useState, useEffect } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { useDialogStore } from "../store/dialog";
import { useWorkspacesStore } from "../store/workspaces";
import { api } from "../lib/api";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import type { DialogPayloadMap } from "./types";
import type { Engine, PolicyEnvironment, SslMode, UpdateWorkspaceInput } from "@querydeck/types";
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
  const [loaded, setLoaded] = useState(false);
  const [baseline, setBaseline] = useState<{
    name: string;
    ssl: SslMode;
    environment: PolicyEnvironment;
    uri: string;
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
          setBaseline({
            name: d.name,
            ssl: d.ssl_mode,
            environment: d.environment,
            uri: initial,
          });
          setLoaded(true);
        })
        .catch(() => setLoaded(true));
    } else if (!isEdit && !loaded) {
      setUri("postgres://querydeck:querydeck@127.0.0.1:5432/querydeck");
      setLoaded(true);
    }
  }, [isEdit, workspaceId, loaded, loadDetail]);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      if (isEdit && workspaceId) {
        const trimmed = uri.trim();
        const trimmedReplica = replicaUri.trim();
        const patch: UpdateWorkspaceInput = {};
        if (baseline) {
          if (name !== baseline.name) patch.name = name;
          if (ssl !== baseline.ssl) patch.ssl = ssl;
          if (environment !== baseline.environment) patch.environment = environment;
        } else {
          patch.name = name;
          patch.ssl = ssl;
          patch.environment = environment;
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
          The URI is encrypted at rest and never logged. Agents never see it — they get a QueryDeck token only.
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
