import { StateMessage } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Button } from "@querydeck/ui/components/ui/button";
import type { AgentPublic } from "@querydeck/types";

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
    <aside className="flex h-full flex-col">
      <div className="border-b p-2">
        <h3 className="font-semibold">Profiles</h3>
        <p className="text-xs text-muted-foreground">Select an agent to view permissions.</p>
      </div>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {agents.length === 0 && <StateMessage variant="empty" title="No agents yet." />}
        {agents.map((agent) => {
          const isSelected = selected === agent.id;
          return (
            <Button
              key={agent.id}
              variant="ghost"
              className={`w-full justify-between gap-2 ${
                isSelected ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
              onClick={() => onSelect(agent.id)}
            >
              <span className="min-w-0 truncate">{agent.name}</span>
              <Badge variant={agent.revoked ? "destructive" : "secondary"} className="shrink-0">
                {agent.revoked ? "revoked" : "active"}
              </Badge>
            </Button>
          );
        })}
      </div>
    </aside>
  );
}
