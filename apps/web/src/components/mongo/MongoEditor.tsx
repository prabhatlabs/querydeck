import { useRef, useState, useEffect } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { Button } from "@dbhub/ui/components/ui/button";
import { Badge } from "@dbhub/ui/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@dbhub/ui/components/ui/tabs";

export default function MongoEditor({ workspaceId, dbName, collection }: { workspaceId: string; dbName: string; collection: string }) {
  const editorRef = useRef<any>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"find" | "aggregate">("find");
  const [result, setResult] = useState<any>(null);

  useEffect(() => {
    let disposed = false;
    (async () => {
      const monaco = await import("monaco-editor");
      if (disposed || !mountRef.current) return;
      const initial = mode === "aggregate"
        ? { db: dbName, collection, pipeline: [{ $match: {} }, { $count: "n" }] }
        : { db: dbName, collection, filter: {}, limit: 20 };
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

  const findMut = useMutation({
    mutationFn: () => {
      const parsed = JSON.parse(editorRef.current?.getValue() ?? "{}");
      if (!parsed.db || !parsed.collection) throw new Error("JSON must include db and collection");
      return api.mongoFind({ workspace: workspaceId, ...parsed });
    },
    onSuccess: (r) => setResult(r),
  });
  const aggMut = useMutation({
    mutationFn: () => {
      const parsed = JSON.parse(editorRef.current?.getValue() ?? "{}");
      if (!parsed.db || !parsed.collection || !Array.isArray(parsed.pipeline)) throw new Error("aggregate needs db, collection, pipeline[]");
      return api.mongoAggregate({ workspace: workspaceId, ...parsed });
    },
    onSuccess: (r) => setResult(r),
  });

  const mut = mode === "aggregate" ? aggMut : findMut;
  const running = findMut.isPending || aggMut.isPending;
  const error = findMut.error ?? aggMut.error;

  return (
    <div>
      <div className="flex items-center gap-2">
        <Tabs value={mode} onValueChange={(v) => { setMode(v as "find" | "aggregate"); setResult(null); }}>
          <TabsList>
            <TabsTrigger value="find">Find</TabsTrigger>
            <TabsTrigger value="aggregate">Aggregate</TabsTrigger>
          </TabsList>
        </Tabs>
        <Button onClick={() => mut.mutate()} disabled={running}>{running ? "Running..." : "Run"}</Button>
        <span className="text-xs text-muted-foreground">Structured JSON only — banned: $out, $merge, $where, $function.</span>
      </div>

      <div ref={mountRef} className="mt-3 overflow-hidden rounded-md border" style={{ height: 260 }} />

      {error && <p className="mt-3 rounded-md bg-destructive/10 p-3 text-sm text-destructive">{String((error as Error).message)}</p>}
      {result && (
        <div className="mt-4">
          <p className="text-sm text-muted-foreground">{result.duration_ms}ms · {result.total ?? result.count} docs</p>
          <Badge variant="secondary" className="mt-1">{result.total ?? result.count} docs</Badge>
          <pre className="mt-2 max-h-96 overflow-auto rounded-md border bg-muted p-3 text-xs">{JSON.stringify(result.documents ?? result, null, 2)}</pre>
        </div>
      )}
    </div>
  );
}
