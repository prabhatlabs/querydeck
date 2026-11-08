import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";

// Document viewer (spec §8.1): JSON/tree + optional inferred-column table view.
export default function DocumentViewer({ workspaceId, dbName, collection }: { workspaceId: string; dbName: string; collection: string }) {
  const [page, setPage] = useState(1);
  const [filterText, setFilterText] = useState("{}");
  const [sortText, setSortText] = useState("{}");
  const [view, setView] = useState<"json" | "table">("json");
  const [filter, setFilter] = useState<Record<string, unknown>>({});
  const [sort, setSort] = useState<Record<string, 1 | -1>>({});
  const pageSize = 20;

  const { data: described } = useQuery({
    queryKey: ["mongo-desc", workspaceId, dbName, collection],
    queryFn: () => api.mongoDescribe(workspaceId, dbName, collection),
  });

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["mongo-find", workspaceId, dbName, collection, page, filter, sort],
    queryFn: () => api.mongoFind({ workspace: workspaceId, db: dbName, collection, filter, sort, limit: pageSize, skip: (page - 1) * pageSize }),
  });

  const { data: counted } = useQuery({
    queryKey: ["mongo-count", workspaceId, dbName, collection, filter],
    queryFn: () => api.mongoCount({ workspace: workspaceId, db: dbName, collection, filter }),
  });

  const total = counted?.count ?? data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const docs: Record<string, unknown>[] = data?.documents ?? [];

  function applyJson() {
    try {
      setFilter(JSON.parse(filterText || "{}"));
      setSort(JSON.parse(sortText || "{}"));
      setPage(1);
      refetch();
    } catch (e: any) {
      alert(`Invalid JSON: ${e.message}`);
    }
  }

  // Infer columns from first doc sample (spec: optional, no spreadsheet promise).
  const cols = docs.length ? Object.keys(docs[0]!).slice(0, 12) : [];

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold">{dbName}.{collection}</h2>
        <span className="text-sm text-zinc-500">{total} docs</span>
        {described?.indexes?.length > 0 && <span className="text-xs text-zinc-500">{described.indexes.length} indexes</span>}
        <div className="ml-auto flex gap-1">
          <button onClick={() => setView("json")} className={view === "json" ? "rounded bg-zinc-800 px-2 py-1 text-sm" : "px-2 py-1 text-sm hover:bg-zinc-800"}>JSON</button>
          <button onClick={() => setView("table")} className={view === "table" ? "rounded bg-zinc-800 px-2 py-1 text-sm" : "px-2 py-1 text-sm hover:bg-zinc-800"}>Table</button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="block">
          <span className="text-xs text-zinc-400">Filter (JSON)</span>
          <input value={filterText} onChange={(e) => setFilterText(e.target.value)} placeholder='{"name":"user_1"}' className="mt-1 w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-xs" />
        </label>
        <label className="block">
          <span className="text-xs text-zinc-400">Sort (JSON)</span>
          <input value={sortText} onChange={(e) => setSortText(e.target.value)} placeholder='{"created_at":-1}' className="mt-1 w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-xs" />
        </label>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button onClick={applyJson} className="rounded bg-emerald-600 px-3 py-1 text-sm hover:bg-emerald-500">Apply</button>
        <div className="ml-auto flex items-center gap-2 text-sm">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded border border-zinc-700 px-2 py-1 disabled:opacity-40">Prev</button>
          <span>Page {page} / {pageCount}</span>
          <button disabled={page >= pageCount} onClick={() => setPage(page + 1)} className="rounded border border-zinc-700 px-2 py-1 disabled:opacity-40">Next</button>
        </div>
      </div>

      {isLoading && <p className="mt-4 text-sm text-zinc-500">Loading documents...</p>}
      {error && <p className="mt-4 rounded bg-red-950 p-3 text-sm text-red-300">{String((error as Error).message)}</p>}

      {!isLoading && !error && view === "json" && (
        <div className="mt-3 space-y-2">
          {docs.map((d, i) => (
            <pre key={i} className="max-h-64 overflow-auto rounded border border-zinc-800 bg-zinc-900 p-3 text-xs">{JSON.stringify(d, null, 2)}</pre>
          ))}
          {docs.length === 0 && <p className="text-sm text-zinc-500">No documents match.</p>}
        </div>
      )}

      {!isLoading && !error && view === "table" && (
        <div className="mt-3 overflow-auto rounded border border-zinc-800">
          <table className="min-w-full text-sm">
            <thead className="bg-zinc-900"><tr>{cols.map((c) => <th key={c} className="px-3 py-2 text-left font-medium">{c}</th>)}</tr></thead>
            <tbody>
              {docs.map((d, i) => (
                <tr key={i} className="border-t border-zinc-800">
                  {cols.map((c) => <td key={c} className="max-w-xs truncate px-3 py-1.5 font-mono text-xs">{String((d as any)[c] ?? "NULL").slice(0, 120)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="p-2 text-xs text-zinc-500">Columns inferred from the first document in this page — view is best-effort for schemaless data.</p>
        </div>
      )}

      {described?.indexes && (
        <div className="mt-4">
          <h3 className="text-sm font-medium text-zinc-300">Indexes</h3>
          <div className="mt-1 flex flex-wrap gap-1">{described.indexes.map((idx: any) => <code key={idx.name} className="rounded bg-zinc-900 px-2 py-1 text-xs">{idx.name}</code>)}</div>
        </div>
      )}
    </div>
  );
}
