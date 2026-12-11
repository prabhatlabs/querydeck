import type { AgentPublic } from "@querydeck/types";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { CheckboxList } from "@querydeck/ui";

/** Agent sharing checklist for saved views. Active profiles first. */
export function AgentCheckboxList({
  agents,
  selected,
  onChange,
  idPrefix,
}: {
  agents: AgentPublic[];
  selected: string[];
  onChange: (agentIds: string[]) => void;
  idPrefix: string;
}) {
  const ordered = [...agents].sort((a, b) => Number(a.revoked) - Number(b.revoked) || a.name.localeCompare(b.name));

  return (
    <CheckboxList
      idPrefix={idPrefix}
      selected={selected}
      onChange={onChange}
      emptyLabel="No agents yet."
      className="max-h-48 flex-col gap-2 overflow-auto"
      items={ordered.map((agent) => ({
        id: agent.id,
        label: (
          <>
            {agent.name}
            {agent.revoked && <Badge variant="destructive">revoked</Badge>}
          </>
        ),
      }))}
    />
  );
}
