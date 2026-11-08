import { useState, useEffect } from "react";
import { api } from "../lib/api";
import { useDialogStore } from "../store/dialog";
import { useWorkspacesStore } from "../store/workspaces";
import { Button } from "@dbhub/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@dbhub/ui/components/ui/dialog";
import { Input } from "@dbhub/ui/components/ui/input";
import { Label } from "@dbhub/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@dbhub/ui/components/ui/select";
import type { DialogPayloadMap } from "./types";
import type { SslMode } from "@dbhub/types";

// Use shared types instead of local interfaces.
import type { WorkspaceDetail } from "@dbhub/types";

export function WorkspaceDialog({ id, payload }: { id: string; payload?: DialogPayloadMap["newWorkspace"] | DialogPayloadMap["editWorkspace"] }) {
  const close = useDialogStore((s) => s.close);
  const wsStore = useWorkspacesStore();
  if (wsStore.status === "idle") wsStore.fetch();
  const [name, setName] = useState("");
  const [engine, setEngine] = useState("postgres");
  const [uri, setUri] = useState("");
  const [ssl, setSsl] = useState<SslMode>("prefer");
  const [loaded, setLoaded] = useState(false);

  const isEdit = !!(payload && "workspaceId" in payload);
  const workspaceId = isEdit ? (payload as DialogPayloadMap["editWorkspace"]).workspaceId : null;

  const current = wsStore.items.find((w) => w.id === workspaceId) ?? null;

  // Detail (decrypted URI) fetched once for edits.
  const [detail, setDetail] = useState<WorkspaceDetail | null>(null);
  useEffect(() => {
    if (isEdit && workspaceId && !loaded) {
      api.workspace(workspaceId).then((d) => {
        setDetail(d);
        setName(d.name);
        setEngine(d.engine);
        if (d.connection_uri) setUri(d.connection_uri);
        setLoaded(true);
      }).catch(() => setLoaded(true));
    } else if (!isEdit && !loaded) {
      setUri("postgres://dbhub:dbhub@127.0.0.1:5432/dbhub");
      setLoaded(true);
    }
  }, [isEdit, workspaceId, loaded]);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const save = async () => {
    setSaving(true); setSaveError(null);
    try {
      if (isEdit && workspaceId) await wsStore.update(workspaceId, { name, connectionUri: uri, ssl });
      else await wsStore.create({ name, engine: engine as any, connectionUri: uri, ssl });
      close(id);
    } catch (e) { setSaveError(String((e as Error).message)); }
    finally { setSaving(false); }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{isEdit ? "Edit workspace" : "New workspace"}</DialogTitle>
        <DialogDescription>The URI is encrypted at rest and never logged. Agents never see it — they get a DBHub token only.</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-2">
          <Label htmlFor="ws-name">Name</Label>
          <Input id="ws-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Local Postgres" />
        </div>
        {!isEdit && (
          <div className="space-y-2">
            <Label htmlFor="ws-engine">Engine</Label>
            <Select value={engine} onValueChange={setEngine}>
              <SelectTrigger id="ws-engine"><SelectValue /></SelectTrigger>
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
          <Label htmlFor="ws-ssl">SSL / TLS</Label>
          <Select value={ssl} onValueChange={(v) => setSsl(v as SslMode)}>
            <SelectTrigger id="ws-ssl"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="disable">Disable (local)</SelectItem>
              <SelectItem value="prefer">Prefer (auto)</SelectItem>
              <SelectItem value="require">Require (cloud)</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">Cloud databases (Neon/Atlas/RDS) need "Require". Local Postgres works with "Disable".</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="ws-uri">Connection URI</Label>
          {isEdit && !detail ? (
            <p className="text-xs text-muted-foreground">Loading current values…</p>
          ) : (
            <Input id="ws-uri" value={uri} onChange={(e) => setUri(e.target.value)} className="font-mono text-xs" />
          )}
        </div>
        {saveError && <p className="text-sm text-destructive">{saveError}</p>}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)}>Cancel</Button>
        <Button disabled={saving || !name || !uri} onClick={save}>
          {saving ? "Saving..." : (isEdit ? "Save" : "Create")}
        </Button>
      </DialogFooter>
    </>
  );
}

