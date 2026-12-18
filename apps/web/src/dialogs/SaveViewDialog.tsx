import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { CreateSavedViewSchema } from "@querydeck/types/zod";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Label } from "@querydeck/ui/components/ui/label";
import { AgentCheckboxList } from "../components/views/AgentCheckboxList";
import { ViewFormIssues, ViewMetadataFields, ViewParamsField } from "../components/views/ViewFormFields";
import { parseViewParams } from "../components/views/viewFormat";
import { errorMessage } from "../lib/valueUtils";
import { useAgentsStore } from "../store/agents";
import { useDialogStore } from "../store/dialog";
import { useViewsStore } from "../store/views";
import type { DialogPayloadMap } from "./types";

/** Create a saved view from an editor's current definition, asking only for the remaining metadata. */
export function SaveViewDialog({ id, payload }: { id: string; payload: DialogPayloadMap["saveView"] }) {
  const close = useDialogStore((s) => s.close);
  const createView = useViewsStore((s) => s.create);
  const { agents, agentsStatus, fetchAgents } = useAgentsStore(
    useShallow((s) => ({ agents: s.items, agentsStatus: s.status, fetchAgents: s.fetch })),
  );

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [paramsText, setParamsText] = useState("[]");
  const [shared, setShared] = useState<string[]>([]);
  const [issues, setIssues] = useState<string[] | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (agentsStatus === "idle") void fetchAgents();
  }, [agentsStatus, fetchAgents]);

  const idPrefix = `save-view-${id}`;
  const loadingAgents = (agentsStatus === "idle" || agentsStatus === "loading") && agents.length === 0;

  async function submit() {
    const parsedParams = parseViewParams(paramsText);
    if ("issues" in parsedParams) {
      setIssues(parsedParams.issues);
      return;
    }

    const parsed = CreateSavedViewSchema.safeParse({
      workspaceId: payload.workspaceId,
      name: name.trim(),
      description: description.trim() || undefined,
      definition: payload.definition,
      params: parsedParams.params,
      sharedAgentIds: shared,
    });
    if (!parsed.success) {
      setIssues(parsed.error.issues.map((issue) => `${issue.path.join(".") || "view"}: ${issue.message}`));
      return;
    }

    setIssues(null);
    setSubmitting(true);
    try {
      await createView(parsed.data);
      toast.success("Saved view created");
      close(id);
    } catch (err) {
      const message = errorMessage(err, "Failed to create view");
      setIssues([message]);
      toast.error(message);
      setSubmitting(false);
    }
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>Save as view</DialogTitle>
        <DialogDescription>
          Saves the current editor definition in this workspace as a reusable view. Agents can run it when shared;
          policy still applies.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-3">
        <ViewMetadataFields
          idPrefix={idPrefix}
          name={name}
          onNameChange={setName}
          description={description}
          onDescriptionChange={setDescription}
        />
        <ViewParamsField idPrefix={idPrefix} paramsText={paramsText} onParamsTextChange={setParamsText} />
        <div className="space-y-1">
          <Label>Share with agents</Label>
          {loadingAgents ? (
            <StateMessage variant="loading" title="Loading agents…" />
          ) : (
            <AgentCheckboxList
              agents={agents}
              selected={shared}
              onChange={setShared}
              idPrefix={`${idPrefix}-agent`}
              columns={2}
            />
          )}
        </div>
        <ViewFormIssues issues={issues} />
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => close(id)} disabled={submitting}>
          Cancel
        </Button>
        <Button type="submit" disabled={submitting || loadingAgents || !name.trim()}>
          {submitting ? "Saving..." : "Save view"}
        </Button>
      </DialogFooter>
    </form>
  );
}
