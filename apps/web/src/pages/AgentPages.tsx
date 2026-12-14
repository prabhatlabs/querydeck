import { useNavigate, useOutletContext, useParams } from "react-router-dom";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { AgentCreateForm } from "../components/agents/AgentCreateForm";
import { AgentDetail } from "../components/agents/AgentDetail";
import type { AgentPublic, WorkspacePublic } from "@querydeck/types";

/** What the agent layout hands down to every agent element. */
export interface AgentsCtx {
  agents: AgentPublic[];
  workspaces: WorkspacePublic[];
}

/** `/agents` — no profile selected yet. */
export function AgentsIndexPage() {
  return (
    <StateMessage
      variant="empty"
      title="No agent selected"
      description="Select a profile in the sidebar to view its effective permissions."
    />
  );
}

/** `/agents/new` — create a profile and issue its token. */
export function AgentCreatePage() {
  const { workspaces } = useOutletContext<AgentsCtx>();
  const nav = useNavigate();

  return (
    <AgentCreateForm
      workspaces={workspaces}
      onCreated={(agent) => nav(`/agents/${agent.id}`)}
      onCancel={() => nav("/agents")}
    />
  );
}

/** `/agents/:agentId` — one profile: its access, its binding and its policy. */
export function AgentDetailPage() {
  const { agentId } = useParams<{ agentId: string }>();
  const { agents, workspaces } = useOutletContext<AgentsCtx>();
  const nav = useNavigate();

  const agent = agents.find((a) => a.id === agentId) ?? null;

  if (!agent) {
    return (
      <StateMessage
        variant="info"
        title="Agent not found."
        actions={
          <Button variant="outline" onClick={() => nav("/agents")}>
            Back to profiles
          </Button>
        }
      />
    );
  }

  return <AgentDetail agent={agent} workspaces={workspaces} onDeleted={() => nav("/agents")} />;
}
