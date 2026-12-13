import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Label } from "@querydeck/ui/components/ui/label";
import { AgentCheckboxList } from "../components/views/AgentCheckboxList";
import { deepEqual, errorMessage } from "../lib/valueUtils";
import { useAgentsStore } from "../store/agents";
import { useDialogStore } from "../store/dialog";
import { useViewsStore } from "../store/views";
import type { DialogPayloadMap } from "./types";

function sameIds(left: string[], right: string[]): boolean {
  return deepEqual([...left].sort(), [...right].sort());
}

export function ShareViewDialog({ id, payload }: { id: string; payload: DialogPayloadMap["shareView"] }) {
  const close = useDialogStore((s) => s.close);
  const updateView = useViewsStore((s) => s.update);
  const view = useViewsStore((s) => s.items.find((item) => item.id === payload.viewId) ?? null);
  const { agents, agentsStatus, fetchAgents } = useAgentsStore(
    useShallow((s) => ({ agents: s.items, agentsStatus: s.status, fetchAgents: s.fetch })),
  );

  const sharedKey = view?.sharedAgentIds.join("\0") ?? "";
  const [shared, setShared] = useState<string[]>(view?.sharedAgentIds ?? []);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (agentsStatus === "idle") void fetchAgents();
  }, [agentsStatus, fetchAgents]);

  useEffect(() => {
    setShared(sharedKey ? sharedKey.split("\0") : []);
  }, [payload.viewId, sharedKey]);

  async function saveSharing() {
    if (!view) return;
    setSaving(true);
    try {
      await updateView(view.id, { sharedAgentIds: shared });
      toast.success("Agent access updated");
      close(id);
    } catch (err) {
      toast.error(errorMessage(err, "Failed to update agent access"));
    } finally {
      setSaving(false);
    }
  }

  const loadingAgents = (agentsStatus === "idle" || agentsStatus === "loading") && agents.length === 0;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{view ? `Agent access — "${view.name}"` : "Agent access"}</DialogTitle>
        <DialogDescription>Only these agents can run this view. Policy still applies.</DialogDescription>
      </DialogHeader>
      {!view ? (
        <StateMessage variant="error" title="Saved view not found" className="flex-1" />
      ) : loadingAgents ? (
        <StateMessage variant="loading" title="Loading agents…" className="flex-1" />
      ) : (
        <div className="flex-1 space-y-1">
          <Label>Shared with agents</Label>
          <AgentCheckboxList
            agents={agents}
            selected={shared}
            onChange={setShared}
            idPrefix={`share-${view.id}`}
            columns={2}
          />
        </div>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={saving}>
          Cancel
        </Button>
        <Button
          disabled={!view || saving || loadingAgents || sameIds(shared, view?.sharedAgentIds ?? [])}
          onClick={() => void saveSharing()}
        >
          {saving ? "Saving..." : "Save access"}
        </Button>
      </DialogFooter>
    </>
  );
}
