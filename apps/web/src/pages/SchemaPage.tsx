import { useEffect } from "react";
import { useNavigate, useOutletContext, useParams } from "react-router-dom";
import { StateMessage } from "@querydeck/ui";
import SchemaCanvas from "../components/common/SchemaCanvas";
import { SchemaCanvasSkeleton } from "../components/common/SchemaCanvasSkeleton";
import { useSchemaScopes } from "../hooks/use-schema-scopes";
import { resolveSchemaScope, type SchemaEngine } from "../lib/schemaScope";
import type { Workspace } from "../lib/api";

interface Ctx {
  workspace: Workspace;
}

export function SchemaPage() {
  const { workspace } = useOutletContext<Ctx>();
  const { scope: rawScope } = useParams<{ scope?: string }>();
  const navigate = useNavigate();
  const engine: SchemaEngine = workspace.engine === "postgres" ? "postgres" : "mongodb";
  const catalog = useSchemaScopes(workspace.id, engine);
  const requested = rawScope ? decodeURIComponent(rawScope) : null;
  const scope = resolveSchemaScope(engine, requested, catalog.items);

  // An old or unknown scope in the URL falls back to the readable default.
  useEffect(() => {
    if (catalog.status !== "success" || !requested || catalog.items.includes(requested)) return;
    const fallback = resolveSchemaScope(engine, null, catalog.items);
    navigate(
      fallback
        ? `/workspaces/${workspace.id}/schema/${encodeURIComponent(fallback)}`
        : `/workspaces/${workspace.id}/schema`,
      { replace: true },
    );
  }, [catalog.status, catalog.items, requested, engine, workspace.id, navigate]);

  if (catalog.status === "loading") return <SchemaCanvasSkeleton />;
  if (catalog.status === "error")
    return (
      <StateMessage variant="error" boxed={false} title={catalog.error ?? "Failed to load scopes"} className="p-4" />
    );
  if (!scope)
    return (
      <StateMessage variant="info" title={engine === "postgres" ? "No schemas." : "No databases."} className="p-4" />
    );

  const handleScopeChange = (next: string) => {
    navigate(`/workspaces/${workspace.id}/schema/${encodeURIComponent(next)}`);
  };

  return (
    <div className="h-full w-full">
      <SchemaCanvas
        workspaceId={workspace.id}
        engine={engine}
        scope={scope}
        scopes={catalog.items}
        onScopeChange={handleScopeChange}
      />
    </div>
  );
}
