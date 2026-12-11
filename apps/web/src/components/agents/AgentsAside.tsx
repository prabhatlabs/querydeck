import type { AgentPublic } from "@querydeck/types";
import { AsideFrame, SelectRow, StateMessage } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";

/** Selector list for agent profiles — name and status only. */
export function AgentsAside({
  agents,
  selected,
  onSelect,
}: {
  agents: AgentPublic[];
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <AsideFrame title="Profiles" description="Select an agent to view permissions.">
      <div className="space-y-1">
        {agents.length === 0 && <StateMessage variant="empty" title="No agents yet." />}
        {agents.map((agent) => (
          <SelectRow
            key={agent.id}
            selected={selected === agent.id}
            onClick={() => onSelect(agent.id)}
            title={agent.name}
            trailing={
              <Badge variant={agent.revoked ? "destructive" : "secondary"} className="shrink-0">
                {agent.revoked ? "revoked" : "active"}
              </Badge>
            }
          />
        ))}
      </div>
    </AsideFrame>
  );
}
