import type { AgentPublic } from "@querydeck/types";
import { AsideFrame, ItemContextMenu, SelectRow, StateMessage } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { useAgentMenuItems } from "../../menus/agentMenu";

/** One agent profile row, with its right-click menu. */
function AgentRow({
  agent,
  selected,
  onSelect,
  onDeleted,
}: {
  agent: AgentPublic;
  selected: boolean;
  onSelect: (id: string) => void;
  onDeleted: (id: string) => void;
}) {
  const items = useAgentMenuItems(agent, {
    onView: () => onSelect(agent.id),
    onDeleted: () => onDeleted(agent.id),
  });

  return (
    <ItemContextMenu label={agent.name} items={items}>
      <SelectRow
        selected={selected}
        onClick={() => onSelect(agent.id)}
        title={agent.name}
        trailing={
          <Badge variant={agent.revoked ? "destructive" : "secondary"} className="shrink-0">
            {agent.revoked ? "revoked" : "active"}
          </Badge>
        }
      />
    </ItemContextMenu>
  );
}

/** Selector list for agent profiles — name and status only. */
export function AgentsAside({
  agents,
  selected,
  onSelect,
  onDeleted,
}: {
  agents: AgentPublic[];
  selected: string | null;
  onSelect: (id: string) => void;
  /** Called after a profile was deleted. */
  onDeleted: (id: string) => void;
}) {
  return (
    <AsideFrame title="Profiles" description="Select an agent to view permissions.">
      <div className="space-y-1">
        {agents.length === 0 && <StateMessage variant="empty" title="No agents yet." />}
        {agents.map((agent) => (
          <AgentRow
            key={agent.id}
            agent={agent}
            selected={selected === agent.id}
            onSelect={onSelect}
            onDeleted={onDeleted}
          />
        ))}
      </div>
    </AsideFrame>
  );
}
