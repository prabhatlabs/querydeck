import { useState } from "react";
import { toast } from "sonner";
import type { AgentPublic, SavedViewPublic, WorkspacePublic } from "@querydeck/types";
import { CreateSavedViewSchema } from "@querydeck/types/zod";
import { Button } from "@querydeck/ui/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@querydeck/ui/components/ui/card";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { errorMessage } from "../../lib/valueUtils";
import { useViewsStore } from "../../store/views";
import { AgentCheckboxList } from "./AgentCheckboxList";
import { ViewDefinitionEditor } from "./ViewDefinitionEditor";
import { ViewFormIssues, ViewMetadataFields, ViewParamsField } from "./ViewFormFields";
import {
  defaultParams,
  defaultViewDraft,
  parseViewDraft,
  type ViewDefinitionDraft,
} from "./viewFormat";

export function ViewCreateForm({
  workspaces,
  agents,
  onCreated,
  onCancel,
}: {
  workspaces: WorkspacePublic[];
  agents: AgentPublic[];
  onCreated: (view: SavedViewPublic) => void;
  onCancel: () => void;
}) {
  const createView = useViewsStore((s) => s.create);
  const initial = workspaces[0];
  const [workspaceId, setWorkspaceId] = useState(initial?.id ?? "");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [draft, setDraft] = useState<ViewDefinitionDraft>(() => defaultViewDraft(initial?.engine ?? "postgres"));
  const [paramsText, setParamsText] = useState(JSON.stringify(defaultParams(), null, 2));
  const [shared, setShared] = useState<string[]>([]);
  const [issues, setIssues] = useState<string[] | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const selected = workspaces.find((item) => item.id === workspaceId);

  function updateDraft(patch: Partial<ViewDefinitionDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
  }

  function selectWorkspace(id: string) {
    const next = workspaces.find((workspace) => workspace.id === id);
    const prev = workspaces.find((workspace) => workspace.id === workspaceId);
    setWorkspaceId(id);
    if (next && next.engine !== prev?.engine) {
      setDraft(defaultViewDraft(next.engine));
    } else if (next?.engine === "mongodb") {
      setDraft((current) => ({ ...current, db: "", collection: "" }));
    }
  }

  async function submit() {
    const workspace = workspaces.find((item) => item.id === workspaceId);
    if (!workspace) return;

    const parsedDraft = parseViewDraft(workspace.engine, draft, paramsText);
    if ("issues" in parsedDraft) {
      setIssues(parsedDraft.issues);
      return;
    }

    const parsed = CreateSavedViewSchema.safeParse({
      workspaceId: workspace.id,
      name: name.trim(),
      description: description.trim() || undefined,
      definition: parsedDraft.definition,
      params: parsedDraft.params,
      sharedAgentIds: shared,
    });
    if (!parsed.success) {
      setIssues(parsed.error.issues.map((issue) => `${issue.path.join(".") || "view"}: ${issue.message}`));
      return;
    }

    setIssues(null);
    setSubmitting(true);
    try {
      const created = await createView(parsed.data);
      toast.success("Saved view created");
      onCreated(created);
    } catch (err) {
      toast.error(errorMessage(err, "Failed to create view"));
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create view</CardTitle>
        <CardDescription>
          Parameterized template. Agents can run it when you share it with them, or when they create their own.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="view-workspace">Workspace</Label>
              <Select value={workspaceId} onValueChange={selectWorkspace}>
                <SelectTrigger id="view-workspace" className="w-full">
                  <SelectValue placeholder="Workspace…" />
                </SelectTrigger>
                <SelectContent>
                  {workspaces.map((workspace) => (
                    <SelectItem key={workspace.id} value={workspace.id}>
                      {workspace.name} ({workspace.engine})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <ViewMetadataFields
              idPrefix="view"
              name={name}
              onNameChange={setName}
              description={description}
              onDescriptionChange={setDescription}
            />
          </div>
          <ViewDefinitionEditor
            idPrefix="view"
            workspaceId={workspaceId}
            engine={selected?.engine ?? "postgres"}
            draft={draft}
            onChange={updateDraft}
          />
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <ViewParamsField idPrefix="view" paramsText={paramsText} onParamsTextChange={setParamsText} />
            <div className="space-y-1">
              <Label>Share with agents</Label>
              <AgentCheckboxList agents={agents} selected={shared} onChange={setShared} idPrefix="create-view-agent" />
            </div>
          </div>
          <ViewFormIssues issues={issues} />
          <div className="flex gap-2">
            <Button type="submit" disabled={submitting || !name.trim() || !workspaceId}>
              {submitting ? "Creating..." : "Create"}
            </Button>
            <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
