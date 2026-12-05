// Generates a least-privilege database role script for a workspace (read-only by
// default). QueryDeck never executes it — the admin runs it with their own credentials.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { useWorkspacesStore } from "../store/workspaces";
import { useDialogStore } from "../store/dialog";
import { api, type RoleScriptMode } from "../lib/api";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { SkeletonRows, StateMessage } from "@querydeck/ui";
import type { DialogPayloadMap } from "./types";
import type { AsyncStatus } from "@querydeck/types";

export function RoleScriptDialog({ id, payload }: { id: string; payload: DialogPayloadMap["roleScript"] }) {
  const close = useDialogStore((s) => s.close);
  const workspace = useWorkspacesStore((s) => s.items.find((w) => w.id === payload.workspaceId));
  const wsStatus = useWorkspacesStore((s) => s.status);
  const fetchWorkspaces = useWorkspacesStore((s) => s.fetch);
  const isPg = workspace?.engine !== "mongodb";
  const [mode, setMode] = useState<RoleScriptMode>("read");
  const [role, setRole] = useState("querydeck_agent_ro");
  const [schema, setSchema] = useState("public");
  const [script, setScript] = useState<string | null>(null);
  const [status, setStatus] = useState<AsyncStatus>("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (wsStatus === "idle") fetchWorkspaces();
  }, [wsStatus, fetchWorkspaces]);

  // Fetch on open / param change; role & schema typing is debounced.
  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    setError(null);
    const t = setTimeout(async () => {
      try {
        const r = isPg
          ? await api.sqlRoleScript(payload.workspaceId, mode, role, schema)
          : await api.mongoRoleScript(payload.workspaceId, mode, role);
        if (!cancelled) {
          setScript(r.script);
          setStatus("success");
        }
      } catch (err) {
        if (!cancelled) {
          setScript(null);
          setStatus("error");
          setError(err instanceof Error ? err.message : "Failed to generate script");
        }
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [payload.workspaceId, mode, role, schema, isPg]);

  const copy = async () => {
    if (!script) return;
    try {
      await navigator.clipboard.writeText(script);
      toast.success("Script copied to clipboard");
    } catch {
      toast.error("Clipboard unavailable — select and copy manually");
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Database role script{workspace ? ` — ${workspace.name}` : ""}</DialogTitle>
        <DialogDescription>
          Run this script with your admin credentials. QueryDeck never executes it — it only generates it. Point the
          workspace URI at the restricted role for database-native enforcement.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3 overflow-hidden">
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="rs-mode">Mode</Label>
            <Select
              value={mode}
              onValueChange={(v) => {
                if (v === "read" || v === "write") setMode(v);
              }}
            >
              <SelectTrigger id="rs-mode">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="read">read</SelectItem>
                <SelectItem value="write">write</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="rs-role">Role name</Label>
            <Input id="rs-role" value={role} onChange={(e) => setRole(e.target.value)} className="font-mono text-xs" />
          </div>
          {isPg && (
            <div className="space-y-1">
              <Label htmlFor="rs-schema">Schema</Label>
              <Input
                id="rs-schema"
                value={schema}
                onChange={(e) => setSchema(e.target.value)}
                className="font-mono text-xs"
              />
            </div>
          )}
        </div>
        <pre className="max-h-80 overflow-auto border bg-muted p-3 font-mono text-xs whitespace-pre-wrap">
          {status === "loading" && <SkeletonRows color="bg-background" rows={5} />}
          {status === "error" && <StateMessage variant="error" title={error} />}
          {status === "success" && script && <span>{script}</span>}
        </pre>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)}>
          Close
        </Button>
        <Button onClick={copy} disabled={!script} className="gap-1">
          <Copy className="size-3.5" /> Copy
        </Button>
      </DialogFooter>
    </>
  );
}
