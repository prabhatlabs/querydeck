import { PageHeader } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import AgentsPanel from "../components/agents/AgentsPanel";
import { useDialogStore } from "../store/dialog";

export default function AgentsPage() {
  const open = useDialogStore((s) => s.open);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        className="p-2 border-b"
        title="Agents"
        description="Named profiles bound to workspaces. Tokens are shown once. Revocation is immediate. Read-only by default; writes require an explicit grant. Policy is per workspace."
        actions={<Button onClick={() => open("newAgent", undefined)}>+ New agent</Button>}
      />
      <div className="min-h-0 flex-1">
        <AgentsPanel />
      </div>
    </div>
  );
}
