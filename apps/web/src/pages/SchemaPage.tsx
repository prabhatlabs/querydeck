import { useOutletContext, useParams } from "react-router-dom";
import SchemaCanvas from "../components/common/SchemaCanvas";
import type { Workspace } from "../lib/api";

interface Ctx {
  workspace: Workspace;
}

export function SchemaPage() {
  const { workspace } = useOutletContext<Ctx>();
  const { schema, db } = useParams<{ schema?: string; db?: string }>();
  const isPg = workspace.engine === "postgres";
  return (
    <div className="h-full w-full">
      <SchemaCanvas
        workspaceId={workspace.id}
        engine={isPg ? "postgres" : "mongodb"}
        schema={schema ?? null}
        db={db ?? null}
      />
    </div>
  );
}
