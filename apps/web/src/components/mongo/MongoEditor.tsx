import { useRef, useState, useEffect } from "react";
import { useMongoBrowserStore } from "../../store/mongoBrowser";
import { NoData, SkeletonRows } from "@dbhub/ui";
import { Button } from "@dbhub/ui/components/ui/button";
import { Badge } from "@dbhub/ui/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@dbhub/ui/components/ui/tabs";

export default function MongoEditor({ workspaceId, dbName, collection }: { workspaceId: string; dbName: string; collection: string }) {
  const store = useMongoBrowserStore();
  const editorRef = useRef<any>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"find" | "aggregate">("find");
  const result = mode === "aggregate" ? store.aggregateResult : store.findResult;
  const running = store.status === "loading";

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
        theme: "vs-dark",
        minimap: { enabled: false },
      });
    })();
    return () => { disposed = true; editorRef.current?.dispose?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, dbName, collection]);

  function run() {
    let parsed: any;
    try { parsed = JSON.parse(editorRef.current?.getValue() ?? "{}"); }
    catch (e: any) { alert(`Invalid JSON: ${e.message}`); return; }
    if (!parsed.db || !parsed.collection) { alert("JSON must include db and collection"); return; }
    if (mode === "aggregate") {
      if (!Array.isArray(parsed.pipeline)) { alert("aggregate needs db, collection, pipeline[]"); return; }
      store.runAggregate(workspaceId, parsed.db, parsed.collection, parsed.pipeline);
    } else {
      store.setFindParam({ filter: JSON.stringify(parsed.filter ?? {}), limit: parsed.limit ?? 100, skip: 0 });
      store.runFind(workspaceId, parsed.db, parsed.collection);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Tabs value={mode} onValueChange={(v) => { setMode(v as "find" | "aggregate"); }}>
          <TabsList>
            <TabsTrigger value="find">Find</TabsTrigger>
            <TabsTrigger value="aggregate">Aggregate</TabsTrigger>
          </TabsList>
        </Tabs>
        <Button onClick={run} disabled={running}>{running ? "Running..." : "Run"}</Button>
        <span className="text-xs text-muted-foreground">Structured JSON only — banned: $out, $merge, $where, $function.</span>
      </div>

      <div ref={mountRef} className="mt-3 overflow-hidden rounded-md border" style={{ height: 260 }} />

      {store.status === "error" && <p className="mt-3 rounded-md bg-destructive/10 p-3 text-sm text-destructive">{store.error}</p>}
      {running && !result && <SkeletonRows rows={5} className="mt-3" />}
      {result && (
        <div className="mt-4">
          <p className="text-sm text-muted-foreground">{result.duration_ms}ms · {result.total ?? result.count} docs</p>
          <Badge variant="secondary" className="mt-1">{result.total ?? result.count} docs</Badge>
          {result.documents.length === 0 ? (
            <div className="mt-2"><NoData message="No documents." /></div>
          ) : (
            <pre className="mt-2 max-h-96 overflow-auto rounded-md border bg-muted p-3 text-xs">{JSON.stringify(result.documents ?? result, null, 2)}</pre>
          )}
        </div>
      )}
    </div>
  );
}
