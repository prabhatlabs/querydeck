import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { SchemaEngine } from "../lib/schemaScope";
import { errorMessage } from "../lib/valueUtils";

export interface SchemaScopesState {
  status: "loading" | "success" | "error";
  items: string[];
  error: string | null;
}

type KeyedState = SchemaScopesState & { key: string };

const LOADING: SchemaScopesState = { status: "loading", items: [], error: null };

/** Loads the selectable schema-canvas scopes for a workspace: schemas (Postgres) or databases (Mongo). */
export function useSchemaScopes(workspaceId: string, engine: SchemaEngine): SchemaScopesState {
  const key = `${workspaceId}:${engine}`;
  const [state, setState] = useState<KeyedState>({ ...LOADING, key });

  useEffect(() => {
    let cancelled = false;
    setState({ ...LOADING, key });

    const load =
      engine === "postgres"
        ? api.schemas(workspaceId).then((rows) => (rows ?? []).map((row) => row.schema_name))
        : api.mongoDatabases(workspaceId).then((rows) => (rows ?? []).map((row) => row.name));

    load
      .then((items) => {
        if (!cancelled) setState({ status: "success", items, error: null, key });
      })
      .catch((err) => {
        if (!cancelled) {
          setState({
            status: "error",
            items: [],
            error: errorMessage(err, engine === "postgres" ? "Failed to fetch schemas" : "Failed to fetch databases"),
            key,
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [workspaceId, engine, key]);

  // Workspace/engine switches must not expose the previous catalog for a frame.
  if (state.key !== key) return LOADING;
  return { status: state.status, items: state.items, error: state.error };
}
