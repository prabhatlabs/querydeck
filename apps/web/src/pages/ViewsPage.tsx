import { PageHeader } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { useCallback } from "react";
import { useMatch, useNavigate, useParams } from "react-router-dom";
import ViewsPanel from "../components/views/ViewsPanel";

/**
 * Saved views page.
 *
 * The route carries the whole state: `/views` (list), `/views/new` (create),
 * `/views/:viewId` (view mode) and `/views/:viewId/edit` (edit mode).
 */
export default function ViewsPage() {
  const { viewId, mode } = useParams<{ viewId?: string; mode?: string }>();
  const creating = useMatch({ path: "/views/new", end: true }) !== null;
  const editing = mode === "edit";
  const nav = useNavigate();

  const selectedId = creating ? null : (viewId ?? null);

  const onSelect = useCallback((id: string | null) => nav(id ? `/views/${id}` : "/views"), [nav]);
  const onEditingChange = useCallback(
    (id: string, next: boolean) => nav(next ? `/views/${id}/edit` : `/views/${id}`),
    [nav],
  );
  const onCreatingChange = useCallback((next: boolean) => nav(next ? "/views/new" : "/views"), [nav]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        className="p-2 border-b"
        title="Saved views"
        description="Parameterized, pre-approved query templates. Agents can run only the views explicitly shared with them."
        actions={<Button onClick={() => nav("/views/new")}>+ New view</Button>}
      />
      <div className="min-h-0 flex-1">
        <ViewsPanel
          viewId={selectedId}
          editing={editing}
          creating={creating}
          onSelect={onSelect}
          onEditingChange={onEditingChange}
          onCreatingChange={onCreatingChange}
        />
      </div>
    </div>
  );
}
