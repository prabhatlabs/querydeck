import type { AgentPublic } from "@querydeck/types";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { CheckboxList } from "@querydeck/ui";

/** Agent sharing checklist for saved views. Active profiles first. */
export function AgentCheckboxList({
  agents,
  selected,
  onChange,
  idPrefix,
  columns = 1,
}: {
  agents: AgentPublic[];
  selected: string[];
  onChange: (agentIds: string[]) => void;
  idPrefix: string;
  /** 2 lays agents out in two columns (for dialogs, where the dialog scrolls); names truncate instead of overflowing horizontally. */
  columns?: 1 | 2;
}) {
  const ordered = [...agents].sort((a, b) => Number(a.revoked) - Number(b.revoked) || a.name.localeCompare(b.name));

  return (
    <CheckboxList
      idPrefix={idPrefix}
      selected={selected}
      onChange={onChange}
      emptyLabel="No agents yet."
      className={
        columns === 2 ? "grid grid-cols-2 gap-x-4 gap-y-2 overflow-x-hidden" : "max-h-48 flex-col gap-2 overflow-auto"
      }
      items={ordered.map((agent) => ({
        id: agent.id,
        label: (
          <>
            <span className="min-w-0 truncate" title={agent.name}>
              {agent.name}
            </span>
            {agent.revoked && <Badge variant="destructive">revoked</Badge>}
          </>
        ),
      }))}
    />
  );
}
