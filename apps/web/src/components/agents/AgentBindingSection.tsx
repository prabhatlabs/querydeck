// Workspace binding for an agent. The checklist is a draft: it only reaches the
// server when "Save binding" is pressed, so the section tracks its own dirty state.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@querydeck/ui/components/ui/button";
import { useAgentsStore } from "../../store/agents";
import { errorMessage } from "../../lib/valueUtils";
import { WorkspaceCheckboxList } from "./WorkspaceCheckboxList";
import type { AgentPublic, WorkspacePublic } from "@querydeck/types";

/** Same set of ids, order-independent. */
function sameIds(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const other = new Set(b);
  return a.every((id) => other.has(id));
}

export function AgentBindingSection({ agent, workspaces }: { agent: AgentPublic; workspaces: WorkspacePublic[] }) {
  const setBinding = useAgentsStore((s) => s.setBinding);
  const loadPermissions = useAgentsStore((s) => s.loadPermissions);
  const [boundIds, setBoundIds] = useState<string[]>(agent.workspaceIds);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setBoundIds(agent.workspaceIds);
  }, [agent.workspaceIds]);

  const dirty = !sameIds(boundIds, agent.workspaceIds);

  async function save() {
    setSaving(true);
    try {
      await setBinding(agent.id, boundIds);
      await loadPermissions(agent.id);
      toast.success("Workspace binding updated");
    } catch (err) {
      toast.error(errorMessage(err, "Failed to update binding"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-3 border-t pt-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <h4 className="text-sm font-medium">Workspaces</h4>
          <p className="text-xs text-muted-foreground">Workspaces this profile is bound to.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {dirty && <span className="text-xs text-muted-foreground">Unsaved changes</span>}
          <Button size="sm" disabled={!dirty || saving} onClick={save}>
            {saving ? "Saving..." : "Save binding"}
          </Button>
        </div>
      </div>
      <WorkspaceCheckboxList
        workspaces={workspaces}
        selected={boundIds}
        onChange={setBoundIds}
        idPrefix="agent-binding"
      />
    </section>
  );
}
