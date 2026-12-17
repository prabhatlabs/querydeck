import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@querydeck/ui/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@querydeck/ui/components/ui/card";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { StateMessage } from "@querydeck/ui";
import type { AgentPublic, WorkspacePublic } from "@querydeck/types";
import { CopyButton } from "../common/CopyButton";
import { WorkspaceCheckboxList } from "./WorkspaceCheckboxList";
import { useAgentsStore } from "../../store/agents";
import { errorMessage } from "../../lib/valueUtils";

/**
 * Create an agent profile.
 *
 * The form shows the issued token until the user confirms; the same token can be
 * revealed or copied later from the agent page (stored encrypted for the local user).
 */
export function AgentCreateForm({
  workspaces,
  onCreated,
  onCancel,
}: {
  workspaces: WorkspacePublic[];
  /** Called with the created profile once the user is done with the token. */
  onCreated: (agent: AgentPublic) => void;
  onCancel: () => void;
}) {
  const create = useAgentsStore((s) => s.create);
  const [name, setName] = useState("");
  const [bound, setBound] = useState<string[]>([]);
  const [issued, setIssued] = useState<{ agent: AgentPublic; token: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setCreating(true);
    setError(null);
    try {
      const res = await create(name.trim(), bound);
      setIssued({ agent: res.agent, token: res.token });
    } catch (err) {
      const message = errorMessage(err, "Failed to create agent");
      setError(message);
      toast.error(message);
    } finally {
      setCreating(false);
    }
  }

  if (issued) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Agent created</CardTitle>
          <CardDescription className="flex items-center gap-1.5 text-destructive">
            <TriangleAlert className="size-4 shrink-0" /> Copy this token now, or reveal it later from the agent page.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center gap-2 border border-destructive p-3">
            <code className="h-7 w-60 truncate border bg-muted p-2 text-xs">{issued.token}</code>
            <CopyButton value={issued.token} />
          </div>
          <div className="flex gap-2">
            <Button onClick={() => onCreated(issued.agent)}>Done</Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>New agent</CardTitle>
        <CardDescription>
          Named profile bound to workspaces. The token can be revealed again from the agent page. Read-only by default;
          writes require an explicit grant. Policy is per workspace.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="agent-name">Name</Label>
            <Input
              id="agent-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="claude-code-main"
            />
          </div>
          <div className="space-y-2">
            <Label>Bound workspaces</Label>
            <div className="max-h-80 overflow-auto">
              <WorkspaceCheckboxList
                workspaces={workspaces}
                selected={bound}
                onChange={setBound}
                idPrefix="new-agent-ws"
              />
            </div>
          </div>
          {error && <StateMessage variant="error" boxed={false} title={error} />}
          <div className="flex gap-2">
            <Button type="submit" disabled={creating || !name.trim()}>
              {creating ? "Creating..." : "Create + issue token"}
            </Button>
            <Button type="button" variant="outline" onClick={onCancel} disabled={creating}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export default AgentCreateForm;
