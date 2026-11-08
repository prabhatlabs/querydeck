import { useRef, useState, useEffect } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "../api";

export default function SqlEditor({ workspaceId }: { workspaceId: string }) {
  const editorRef = useRef<any>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<any>(null);
  const [view, setView] = useState<"table" | "json">("table");
  const [explain, setExplain] = useState(false);

  useEffect(() => {
    let disposed = false;
    (async () => {
      const monaco = await import("monaco-editor");
      if (disposed || !mountRef.current) return;
      editorRef.current = monaco.editor.create(mountRef.current, {
        value: "SELECT * FROM information_schema.tables LIMIT 10;",
        language: "sql",
        theme: "vs-dark",
        minimap: { enabled: false },
      });
    })();
    return () => { disposed = true; editorRef.current?.dispose?.(); };
  }, []);

  const run = useMutation({
    mutationFn: () => api.query({ workspace: workspaceId, sql: editorRef.current?.getValue() ?? "", explain }),
    onSuccess: (r) => setResult(r),
  });

  const mutating = result && (result.writes || /^\s*(insert|update|delete|drop|truncate|alter)/i.test(editorRef.current?.getValue() ?? ""));
  const explainAnalyze = /^\s*explain\s+analyze/i.test(editorRef.current?.getValue() ?? "");

  return (
    <div>
      <div className="flex items-center gap-2">
        <button onClick={() => run.mutate()} disabled={run.isPending}
          className="rounded bg-emerald-600 px-4 py-1.5 text-sm font-medium disabled:opacity-50 hover:bg-emerald-500">
          {run.isPending ? "Running..." : "Run"}
        </button>
        <button onClick={() => setExplain(!explain)} className={`rounded border px-3 py-1.5 text-sm ${explain ? "border-emerald-500 text-emerald-300" : "border-zinc-700 text-zinc-300"}`}>
          EXPLAIN
        </button>
        <span className="text-xs text-zinc-500">Cancel via 30s timeout (spec §9.4).</span>
        {mutating && <span className="ml-auto rounded bg-amber-900 px-2 py-1 text-xs text-amber-200">⚠ Destructive statement — best-effort warning, not a security boundary.</span>}
        {explainAnalyze && <span className="rounded bg-red-900 px-2 py-1 text-xs text-red-200">EXPLAIN ANALYZE executes the query!</span>}
      </div>

      <div ref={mountRef} className="mt-3 overflow-hidden rounded border border-zinc-800" style={{ height: 300 }} />

      {run.error && <p className="mt-3 rounded bg-red-950 p-3 text-sm text-red-300">{String((run.error as Error).message)}</p>}

      {result && (
        <div className="mt-4">
          <div className="flex items-center gap-3 text-sm text-zinc-400">
            <span>{result.duration_ms}ms</span>
            <span>{result.row_count} rows</span>
            <span>types: [{result.types?.join(", ")}]</span>
            {result.tables?.length > 0 && <span>tables: [{result.tables.join(", ")}]</span>}
            {result.warning && <span className="text-amber-300">{result.warning}</span>}
            <div className="ml-auto flex gap-1">
              <button onClick={() => setView("table")} className={view === "table" ? "rounded bg-zinc-800 px-2 py-1" : "px-2 py-1 hover:bg-zinc-800"}>Table</button>
              <button onClick={() => setView("json")} className={view === "json" ? "rounded bg-zinc-800 px-2 py-1" : "px-2 py-1 hover:bg-zinc-800"}>JSON</button>
            </div>
          </div>

          {view === "json" ? (
            <pre className="mt-2 max-h-96 overflow-auto rounded border border-zinc-800 bg-zinc-900 p-3 text-xs">{JSON.stringify(result.rows ?? result, null, 2)}</pre>
          ) : result.columns?.length ? (
            <div className="mt-2 overflow-auto rounded border border-zinc-800">
              <table className="min-w-full text-sm">
                <thead className="bg-zinc-900"><tr>{result.columns.map((c: string) => <th key={c} className="px-3 py-2 text-left font-medium">{c}</th>)}</tr></thead>
                <tbody>
                  {result.rows.map((r: any, i: number) => (
                    <tr key={i} className="border-t border-zinc-800">
                      {result.columns.map((c: string) => <td key={c} className="max-w-xs truncate px-3 py-1.5 font-mono text-xs">{String(r[c] ?? "NULL").slice(0, 200)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <pre className="mt-2 max-h-96 overflow-auto rounded border border-zinc-800 bg-zinc-900 p-3 text-xs">{JSON.stringify(result.rows ?? result, null, 2)}</pre>
          )}
        </div>
      )}
    </div>
  );
}
