import { useNavigate, useOutletContext, useParams } from "react-router-dom";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { ViewCreateForm } from "../components/views/ViewCreateForm";
import { ViewDetail } from "../components/views/ViewDetail";
import { ViewEditForm } from "../components/views/ViewEditForm";
import type { AgentPublic, SavedViewPublic, WorkspacePublic } from "@querydeck/types";

/** What the views layout hands down to every view element. */
export interface ViewsCtx {
  views: SavedViewPublic[];
  agents: AgentPublic[];
  workspaces: WorkspacePublic[];
}

/** `/views` — no view selected yet. */
export function ViewsIndexPage() {
  return (
    <StateMessage
      variant="empty"
      title="No view selected"
      description="Select a template in the sidebar, or create one agents can run."
    />
  );
}

/** `/views/new` — create a template. */
export function ViewCreatePage() {
  const { agents, workspaces } = useOutletContext<ViewsCtx>();
  const nav = useNavigate();

  return (
    <ViewCreateForm
      workspaces={workspaces}
      agents={agents}
      onCreated={(view) => nav(`/views/${view.id}`)}
      onCancel={() => nav("/views")}
    />
  );
}

/** `/views/:viewId` — one template, read only. */
export function ViewDetailPage() {
  const { viewId } = useParams<{ viewId: string }>();
  const { views, workspaces } = useOutletContext<ViewsCtx>();
  const nav = useNavigate();

  const view = views.find((v) => v.id === viewId) ?? null;

  if (!view) {
    return (
      <StateMessage
        variant="info"
        title="View not found."
        actions={
          <Button variant="outline" onClick={() => nav("/views")}>
            Back to views
          </Button>
        }
      />
    );
  }

  const workspaceName = workspaces.find((w) => w.id === view.workspaceId)?.name ?? "Unknown workspace";

  return (
    <ViewDetail
      key={view.id}
      view={view}
      workspaceName={workspaceName}
      onEdit={() => nav(`/views/${view.id}/edit`)}
      onDeleted={() => nav("/views")}
    />
  );
}

/** `/views/:viewId/edit` — the edit form of one template. */
export function ViewEditPage() {
  const { viewId } = useParams<{ viewId: string }>();
  const { views, workspaces } = useOutletContext<ViewsCtx>();
  const nav = useNavigate();

  const view = views.find((v) => v.id === viewId) ?? null;

  if (!view) {
    return (
      <StateMessage
        variant="info"
        title="View not found."
        actions={
          <Button variant="outline" onClick={() => nav("/views")}>
            Back to views
          </Button>
        }
      />
    );
  }

  const workspaceName = workspaces.find((w) => w.id === view.workspaceId)?.name ?? "Unknown workspace";

  return (
    <ViewEditForm
      key={view.id}
      view={view}
      workspaceName={workspaceName}
      onCancel={() => nav(`/views/${view.id}`)}
      onSaved={() => nav(`/views/${view.id}`)}
    />
  );
}
