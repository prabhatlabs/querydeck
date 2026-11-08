import { useState, useEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useDialogStore } from "../store/dialog";
import { useWorkspaces } from "./useWorkspaces";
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
  const qc = useQueryClient();
  const close = useDialogStore((s) => s.close);
  const [name, setName] = useState("");
  const [engine, setEngine] = useState("postgres");
  const [uri, setUri] = useState("");
  const [ssl, setSsl] = useState<SslMode>("prefer");
  const [loaded, setLoaded] = useState(false);

  const isEdit = !!(payload && "workspaceId" in payload);
  const workspaceId = isEdit ? (payload as DialogPayloadMap["editWorkspace"]).workspaceId : null;

  // We already have the list of workspaces in the store; use it instead of refetching.
  const workspaces = useWorkspaces();
  const current = workspaces.find((w) => w.id === workspaceId) ?? null;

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

  const save = useMutation({
    mutationFn: () => isEdit && workspaceId
      ? api.updateWorkspace(workspaceId, { name, connectionUri: uri })
      : api.createWorkspace({ name, engine, connectionUri: uri, ssl }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["workspaces"] }); close(id); },
  });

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
        {save.error && <p className="text-sm text-destructive">{String((save.error as Error).message)}</p>}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)}>Cancel</Button>
        <Button disabled={save.isPending || !name || !uri} onClick={() => save.mutate()}>
          {save.isPending ? "Saving..." : (isEdit ? "Save" : "Create")}
        </Button>
      </DialogFooter>
    </>
  );
}

