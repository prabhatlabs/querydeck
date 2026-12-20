import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { AsyncStatus } from "@querydeck/types";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { api } from "../lib/api";
import { CopyButton } from "../components/common/CopyButton";
import { useDialogStore } from "../store/dialog";
import type { DialogPayloadMap } from "./types";

interface DefinitionState {
  status: AsyncStatus;
  error: string | null;
  definition: string;
}

/** Read-only catalog definition of one sequence/function/enum/trigger/extension. */
export function SqlObjectDefinitionDialog({
  id,
  payload,
}: {
  id: string;
  payload: DialogPayloadMap["sqlObjectDefinition"];
}) {
  const close = useDialogStore((s) => s.close);
  const [state, setState] = useState<DefinitionState>({ status: "idle", error: null, definition: "" });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, status: "loading", error: null }));
    api
      .sqlObjectDefinition(payload.workspaceId, {
        schema: payload.schema,
        kind: payload.kind,
        name: payload.name,
        identityArgs: payload.identityArgs,
        table: payload.table,
      })
      .then((res) => {
        if (live) setState({ status: "success", error: null, definition: res.definition });
      })
      .catch((err: unknown) => {
        if (live) {
          setState({
            status: "error",
            error: err instanceof Error ? err.message : "Failed to load definition",
            definition: "",
          });
        }
      });
    return () => {
      live = false;
    };
  }, [payload.workspaceId, payload.schema, payload.kind, payload.name, payload.identityArgs, payload.table, nonce]);

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {payload.kind} {payload.schema}.{payload.name}
        </DialogTitle>
        <DialogDescription>Generated from the catalog. Read-only: nothing is executed.</DialogDescription>
      </DialogHeader>
      <div className="min-w-0">
        {state.status === "loading" && <p className="text-sm text-muted-foreground">Loading definition…</p>}
        {state.status === "error" && <StateMessage variant="error" title={state.error} />}
        {state.status === "success" && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <CopyButton value={state.definition} label="Copy definition" />
              <Button variant="outline" size="sm" className="gap-1" onClick={() => setNonce((n) => n + 1)}>
                <RefreshCw className="size-3.5" /> Regenerate
              </Button>
            </div>
            <pre className="mt-3 max-h-[50dvh] overflow-auto border bg-muted/40 p-3 font-mono text-xs whitespace-pre">
              {state.definition}
            </pre>
          </>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)}>
          Close
        </Button>
      </DialogFooter>
    </>
  );
}
