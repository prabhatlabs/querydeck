import { useRef, useState, useEffect } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "../api";

// Structured-JSON query editor (spec §8.2): filter/projection/sort + aggregation pipeline.
// No shell-style JS — shell syntax would execute arbitrary code and defeat the policy layer.
export default function MongoEditor({ workspaceId, dbName, collection }: { workspaceId: string; dbName: string; collection: string }) {
  const editorRef = useRef<any>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"find" | "aggregate" | "write">("find");
  const [findJson, setFindJson] = useState<any>({ db: dbName, collection, filter: {}, limit: 20 });
  const [aggJson, setAggJson] = useState<any>({ db: dbName, collection, pipeline: [{ $match: {} }, { $count: "n" }] });
  const [result, setResult] = useState<any>(null);

  useEffect(() => { setFindJson({ db: dbName, collection, filter: {}, limit: 20 }); }, [dbName, collection]);
  useEffect(() => { setAggJson({ db: dbName, collection, pipeline: [{ $match: {} }, { $count: "n" }] }); }, [dbName, collection]);

  useEffect(() => {
    let disposed = false;
    (async () => {
      const monaco = await import("monaco-editor");
      if (disposed || !mountRef.current) return;
      editorRef.current = monaco.editor.create(mountRef.current, {
        value: JSON.stringify(mode === "aggregate" ? aggJson : findJson, null, 2),
        language: "json",
        theme: "vs-dark",
        minimap: { enabled: false },
      });
    })();
    return () => { disposed = true; editorRef.current?.dispose?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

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
        <div className="flex gap-1">
          {(["find", "aggregate"] as const).map((m) => (
            <button key={m} onClick={() => { setMode(m); setResult(null); }} className={`rounded px-3 py-1.5 text-sm capitalize ${mode === m ? "bg-zinc-700" : "border border-zinc-700"}`}>{m}</button>
          ))}
        </div>
        <button onClick={() => mut.mutate()} disabled={running} className="rounded bg-emerald-600 px-4 py-1.5 text-sm font-medium disabled:opacity-50 hover:bg-emerald-500">
          {running ? "Running..." : "Run"}
        </button>
        <span className="text-xs text-zinc-500">Structured JSON only — banned: $out, $merge, $where, $function.</span>
      </div>

      <div ref={mountRef} className="mt-3 overflow-hidden rounded border border-zinc-800" style={{ height: 260 }} />

      {error && <p className="mt-3 rounded bg-red-950 p-3 text-sm text-red-300">{String((error as Error).message)}</p>}
      {result && (
        <div className="mt-4">
          <p className="text-sm text-zinc-400">{result.duration_ms}ms · {result.total ?? result.count} docs</p>
          <pre className="mt-2 max-h-96 overflow-auto rounded border border-zinc-800 bg-zinc-900 p-3 text-xs">{JSON.stringify(result.documents ?? result, null, 2)}</pre>
        </div>
      )}
    </div>
  );
}
