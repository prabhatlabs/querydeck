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
        description="Profiles bound to workspaces. Tokens are shown once, and writes need an explicit grant."
        actions={<Button onClick={() => open("newAgent", undefined)}>+ New agent</Button>}
      />
      <div className="min-h-0 flex-1">
        <AgentsPanel />
      </div>
    </div>
  );
}
