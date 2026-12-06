import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { useAgentsStore } from "../store/agents";
import { useDialogStore } from "../store/dialog";
import { useWorkspacesStore } from "../store/workspaces";
import { errorMessage } from "../lib/valueUtils";
import { CopyButton } from "../components/common/CopyButton";
import { Button } from "@querydeck/ui/components/ui/button";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { StateMessage } from "@querydeck/ui";

export function NewAgentDialog({ id }: { id: string }) {
  const close = useDialogStore((s) => s.close);
  const { create, error } = useAgentsStore(useShallow((s) => ({ create: s.create, error: s.error })));
  const { workspaces, wsStatus, fetchWorkspaces } = useWorkspacesStore(
    useShallow((s) => ({ workspaces: s.items, wsStatus: s.status, fetchWorkspaces: s.fetch })),
  );
  const [name, setName] = useState("");
  const [bound, setBound] = useState<string[]>([]);
  const [token, setToken] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (wsStatus === "idle") fetchWorkspaces();
  }, [wsStatus, fetchWorkspaces]);

  async function createAgent() {
    setCreating(true);
    try {
      const res = await create(name, bound);
      setToken(res.token);
      setName("");
      setBound([]);
    } catch (err) {
      toast.error(errorMessage(err, "Failed to create agent"));
    } finally {
      setCreating(false);
    }
  }

  if (token) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Agent created</DialogTitle>
          <DialogDescription className="flex items-center gap-1.5 text-destructive">
            <TriangleAlert className="size-4 shrink-0" /> Copy this token now — it will never be shown again.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 border border-destructive p-3">
          <code className="w-60 truncate bg-muted p-2 h-7 border text-xs">{token}</code>
          <CopyButton value={token} />
        </div>
        <DialogFooter>
          <Button onClick={() => close(id)}>Done</Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>New agent</DialogTitle>
        <DialogDescription>
          Named profile bound to workspaces. Tokens are shown once. Read-only by default; writes require an explicit
          grant. Policy is per workspace.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-2">
          <Label htmlFor="agent-name">Name</Label>
          <Input
            id="agent-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="claude-code-main"
          />
        </div>
        <div className="space-y-2 h-full">
          <Label>Bound workspaces</Label>
          <div className="h-full max-h-80 space-y-1 overflow-auto">
            {workspaces.map((w) => (
              <div key={w.id} className="flex items-center gap-2 text-sm">
                <Checkbox
                  id={`ws-${w.id}`}
                  checked={bound.includes(w.id)}
                  onCheckedChange={(c) => setBound(c === true ? [...bound, w.id] : bound.filter((x) => x !== w.id))}
                />
                <Label htmlFor={`ws-${w.id}`}>
                  {w.name} ({w.engine})
                </Label>
              </div>
            ))}
            {workspaces.length === 0 && <span className="text-xs text-muted-foreground">No workspaces saved.</span>}
          </div>
        </div>
        {error && <StateMessage variant="error" boxed={false} title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)}>
          Cancel
        </Button>
        <Button disabled={creating || !name} onClick={createAgent}>
          {creating ? "Creating..." : "Create + issue token"}
        </Button>
      </DialogFooter>
    </>
  );
}
