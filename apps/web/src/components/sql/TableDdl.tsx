import { useEffect, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import type { AsyncStatus } from "@querydeck/types";
import { StructureStatus } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { api } from "../../lib/api";
import { CopyButton } from "../common/CopyButton";

interface DdlState {
  status: AsyncStatus;
  error: string | null;
  sql: string;
}

/** Read-only DDL generated from the catalog, with copy and download. */
export default function TableDdl({
  workspaceId,
  schema,
  table,
}: {
  workspaceId: string;
  schema: string;
  table: string;
}) {
  const [state, setState] = useState<DdlState>({ status: "idle", error: null, sql: "" });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, status: "loading", error: null }));
    api
      .sqlDdl(workspaceId, schema, table)
      .then((res) => {
        if (live) setState({ status: "success", error: null, sql: res.sql });
      })
      .catch((err: unknown) => {
        if (live) {
          setState({ status: "error", error: err instanceof Error ? err.message : "Failed to load DDL", sql: "" });
        }
      });
    return () => {
      live = false;
    };
  }, [workspaceId, schema, table, nonce]);

  function download() {
    const blob = new Blob([state.sql], { type: "application/sql" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${schema}.${table}.sql`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <StructureStatus status={state.status} error={state.error} hasData={state.sql.length > 0}>
      <div className="mt-4 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="gap-1" onClick={() => setNonce((n) => n + 1)}>
            <RefreshCw className="size-3.5" /> Regenerate
          </Button>
          <CopyButton value={state.sql} label="Copy DDL" />
          <Button variant="outline" size="sm" className="gap-1" onClick={download} disabled={!state.sql}>
            <Download className="size-3.5" /> Download .sql
          </Button>
          <span className="text-xs text-muted-foreground">
            Read-only: generated from the catalog, nothing is executed.
          </span>
        </div>
        <pre className="mt-3 overflow-auto border bg-muted/40 p-3 font-mono text-xs whitespace-pre">{state.sql}</pre>
      </div>
    </StructureStatus>
  );
}
