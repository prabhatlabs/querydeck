import { useRef, useState, useEffect } from "react";
import { useTheme } from "next-themes";
import { useShallow } from "zustand/react/shallow";
import type * as monaco from "monaco-editor";
import type { FindResponse, AggregateResponse } from "@querydeck/types";
import { useMongoBrowserStore } from "../../store/mongoBrowser";
import { NoData, SkeletonRows } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@querydeck/ui/components/ui/tabs";

// Explicit guard: FindResponse is a structural subtype of AggregateResponse, so
// an inferred union would subtype-reduce and `in`-narrowing would lose `total`.
function isFindResponse(r: FindResponse | AggregateResponse): r is FindResponse {
  return "total" in r;
}

export default function MongoEditor({ workspaceId, dbName, collection }: { workspaceId: string; dbName: string; collection: string }) {
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"find" | "aggregate">("find");
  const [inputError, setInputError] = useState<string | null>(null);
  const { find, aggregate, setFindParam, runFind, runAggregate } = useMongoBrowserStore(useShallow((s) => ({
    find: s.find, aggregate: s.aggregate, setFindParam: s.setFindParam, runFind: s.runFind, runAggregate: s.runAggregate,
  })));
  const { resolvedTheme } = useTheme();
  const monacoTheme = resolvedTheme === "light" ? "light" : "vs-dark";

  const result = mode === "aggregate" ? aggregate.result : find.result;
  const op = mode === "aggregate" ? aggregate : find;
  const running = op.status === "loading";

  useEffect(() => {
    let disposed = false;
    (async () => {
      const monaco = await import("monaco-editor");
      if (disposed || !mountRef.current) return;
      const initial = mode === "aggregate"
        ? { db: dbName, collection, pipeline: [{ $match: {} }, { $count: "n" }] }
        : { db: dbName, collection, filter: {}, limit: 100 };
      editorRef.current = monaco.editor.create(mountRef.current, {
        value: JSON.stringify(initial, null, 2),
        language: "json",
        theme: monacoTheme,
        minimap: { enabled: false },
      });
    })();
    return () => { disposed = true; editorRef.current?.dispose(); editorRef.current = null; };
    // Theme changes are applied via setTheme below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, dbName, collection]);

  useEffect(() => {
    let live = true;
    import("monaco-editor").then((m) => { if (live) m.editor.setTheme(monacoTheme); });
    return () => { live = false; };
  }, [monacoTheme]);

  function run() {
    setInputError(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(editorRef.current?.getValue() ?? "{}");
    } catch (err) {
      setInputError(`Invalid JSON: ${err instanceof Error ? err.message : "parse failed"}`);
      return;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      setInputError("JSON must be an object with db and collection");
      return;
    }
    const body = parsed as Record<string, unknown>;
    if (typeof body.db !== "string" || typeof body.collection !== "string" || !body.db || !body.collection) {
      setInputError("JSON must include db and collection");
      return;
    }
    if (mode === "aggregate") {
      if (!Array.isArray(body.pipeline)) {
        setInputError("aggregate needs db, collection, pipeline[]");
        return;
      }
      runAggregate(workspaceId, body.db, body.collection, body.pipeline as Record<string, unknown>[]);
    } else {
      setFindParam({ filter: JSON.stringify(body.filter ?? {}), limit: typeof body.limit === "number" ? body.limit : 100, skip: 0 });
      runFind(workspaceId, body.db, body.collection);
    }
  }

  const docCount: number = result === null ? 0 : isFindResponse(result) ? result.total : result.count;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={mode} onValueChange={(v) => { if (v === "find" || v === "aggregate") { setMode(v); setInputError(null); } }}>
          <TabsList>
            <TabsTrigger value="find">Find</TabsTrigger>
            <TabsTrigger value="aggregate">Aggregate</TabsTrigger>
          </TabsList>
        </Tabs>
        <Button onClick={run} disabled={running}>{running ? "Running..." : "Run"}</Button>
        <span className="text-xs text-muted-foreground">Structured JSON only — banned: $out, $merge, $where, $function.</span>
      </div>

      <div ref={mountRef} className="mt-3 h-[260px] overflow-hidden rounded-md border" />

      {inputError && <p className="mt-3 rounded-md bg-destructive/10 p-3 text-sm text-destructive">{inputError}</p>}
      {op.status === "error" && <p className="mt-3 rounded-md bg-destructive/10 p-3 text-sm text-destructive">{op.error}</p>}
      {running && <SkeletonRows rows={5} className="mt-3" />}
      {result && (
        <div className="mt-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Badge variant="secondary">{result.duration_ms}ms</Badge>
            <Badge variant="secondary">{docCount} docs</Badge>
          </div>
          {result.documents.length === 0 ? (
            <div className="mt-2"><NoData message="No documents." /></div>
          ) : (
            <pre className="mt-2 max-h-96 overflow-auto rounded-md border bg-muted p-3 font-mono text-xs">{JSON.stringify(result.documents, null, 2)}</pre>
          )}
        </div>
      )}
    </div>
  );
}