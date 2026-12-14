// Edit form for a saved view. The draft lives here; "Save" is what reaches the server.
// The read-only view lives in ViewDetail — the route decides which one renders.
import { useState } from "react";
import { toast } from "sonner";
import type { SavedViewPublic } from "@querydeck/types";
import { UpdateSavedViewSchema } from "@querydeck/types/zod";
import { Button } from "@querydeck/ui/components/ui/button";
import { Card, CardAction, CardContent, CardHeader } from "@querydeck/ui/components/ui/card";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import JsonEditor from "../common/JsonEditor";
import { errorMessage } from "../../lib/valueUtils";
import { useViewsStore } from "../../store/views";
import { ViewFormIssues } from "./ViewFormFields";
import { kindMatchesEngine, parseViewDraft } from "./viewFormat";
import { ViewMeta } from "./ViewMeta";
import { ViewResult } from "./ViewResult";

/** The editable form of a saved view. */
export function ViewEditForm({
  view,
  workspaceName,
  onCancel,
  onSaved,
}: {
  view: SavedViewPublic;
  workspaceName: string;
  /** Leave edit mode without saving. */
  onCancel: () => void;
  /** Called after the view was saved. */
  onSaved: () => void;
}) {
  const updateView = useViewsStore((s) => s.update);
  const stored = useViewsStore((s) => s.results[view.id]);
  const [name, setName] = useState(view.name);
  const [description, setDescription] = useState(view.description ?? "");
  const [definitionText, setDefinitionText] = useState(() => JSON.stringify(view.definition, null, 2));
  const [paramsText, setParamsText] = useState(() => JSON.stringify(view.params, null, 2));
  const [issues, setIssues] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);

  async function saveEdit() {
    const draft = parseViewDraft(definitionText, paramsText);
    if ("issues" in draft) {
      setIssues(draft.issues);
      return;
    }

    const parsed = UpdateSavedViewSchema.safeParse({
      name: name.trim(),
      description: description.trim() || null,
      definition: draft.definition,
      params: draft.params,
    });
    if (!parsed.success) {
      setIssues(parsed.error.issues.map((issue) => `${issue.path.join(".") || "view"}: ${issue.message}`));
      return;
    }
    const kind = parsed.data.definition?.kind;
    if (kind && !kindMatchesEngine(view.engine, kind)) {
      setIssues([`Kind "${kind}" does not match this ${view.engine} workspace.`]);
      return;
    }

    setIssues(null);
    setSaving(true);
    try {
      await updateView(view.id, parsed.data);
      toast.success("Saved view updated");
      onSaved();
    } catch (err) {
      const message = errorMessage(err, "Failed to update view");
      setIssues([message]);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="h-full min-h-0">
      <CardHeader className="shrink-0">
        <Input
          aria-label="View name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="View name"
        />
        <Input
          aria-label="View description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Optional description"
        />
        <CardAction>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={onCancel} disabled={saving}>
              Cancel
            </Button>
            <Button size="sm" onClick={() => void saveEdit()} disabled={saving || !name.trim()}>
              {saving ? "Saving..." : "Save"}
            </Button>
          </div>
        </CardAction>
        <ViewMeta view={view} workspaceName={workspaceName} />
      </CardHeader>

      <CardContent className="flex min-h-0 flex-1 flex-col gap-4">
        <ViewFormIssues issues={issues} />
        <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-1 gap-4">
          <div className="flex min-h-0 min-w-0 flex-col gap-1">
            <div className="shrink-0 space-y-1">
              <Label htmlFor={`edit-${view.id}-params`}>Parameters</Label>
              <JsonEditor id={`edit-${view.id}-params`} value={paramsText} onChange={setParamsText} rows={6} />
              <p className="text-xs text-muted-foreground">
                JSON array of name, type (string, number, boolean), and required.
              </p>
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-1 border-t pt-3">
              <Label htmlFor={`edit-${view.id}-definition`}>Definition</Label>
              <JsonEditor
                id={`edit-${view.id}-definition`}
                value={definitionText}
                onChange={setDefinitionText}
                rows={12}
                className="min-h-0 flex-1"
              />
              <p className="text-xs text-muted-foreground">
                Postgres uses sql-table. MongoDB uses mongo-find or mongo-aggregate. Reference a parameter as
                &quot;:name&quot;.
              </p>
            </div>
          </div>

          <ViewResult result={stored?.result} summary={stored?.summary ?? null} error={null} running={false} />
        </div>
      </CardContent>
    </Card>
  );
}
