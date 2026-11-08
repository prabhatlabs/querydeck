import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";

// Server-side paginated + sortable grid (TanStack Table virtualization lands later for large results).
export default function DataViewer({ workspaceId, schema, table, exportUrl, exportJson }: { workspaceId: string; schema: string; table: string; exportUrl: string; exportJson: string }) {
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<{ id: string; desc: boolean } | undefined>();
  const [filterCol, setFilterCol] = useState("");
  const [filterVal, setFilterVal] = useState("");
  const pageSize = 50;

  const { data, isLoading, error } = useQuery({
    queryKey: ["data", workspaceId, schema, table, page, sort, filterCol, filterVal],
    queryFn: () => api.data(workspaceId, schema, table, page, pageSize, sort?.id, sort?.desc ? "desc" : "asc", filterCol || undefined, filterVal || undefined),
  });

  const cols = data?.columns ?? [];
  const rows = data?.rows ?? [];

  function toggleSort(col: string) {
    if (sort?.id === col) setSort({ id: col, desc: !sort.desc });
    else setSort({ id: col, desc: false });
    setPage(1);
  }

  if (isLoading) return <p className="text-sm text-zinc-500">Loading {schema}.{table}...</p>;
  if (error) return <p className="text-sm text-red-400">{String((error as Error).message)}</p>;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold">{schema}.{table}</h2>
        <span className="text-sm text-zinc-500">{data?.total ?? 0} rows</span>
        <div className="ml-auto flex gap-2">
          <a href={exportUrl} download className="rounded border border-zinc-700 px-2 py-1 text-sm hover:bg-zinc-800">CSV</a>
          <a href={exportJson} download className="rounded border border-zinc-700 px-2 py-1 text-sm hover:bg-zinc-800">JSON</a>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <select value={filterCol} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => { setFilterCol(e.target.value); setPage(1); }} className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm">
          <option value="">Filter column...</option>
          {cols.map((c: string) => <option key={c} value={c}>{c}</option>)}
        </select>
        <input value={filterVal} onChange={(e: React.ChangeEvent<HTMLInputElement>) => { setFilterVal(e.target.value); setPage(1); }} placeholder="contains..." className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm" />
        {filterVal && <button onClick={() => { setFilterVal(""); setFilterCol(""); }} className="text-sm text-zinc-400 hover:text-white">Clear</button>}
        <div className="ml-auto flex items-center gap-2 text-sm">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded border border-zinc-700 px-2 py-1 disabled:opacity-40">Prev</button>
          <span>Page {data?.page ?? 1} / {data?.pageCount ?? 1}</span>
          <button disabled={page >= (data?.pageCount ?? 1)} onClick={() => setPage(page + 1)} className="rounded border border-zinc-700 px-2 py-1 disabled:opacity-40">Next</button>
        </div>
      </div>

      <div className="mt-3 overflow-auto rounded border border-zinc-800">
        <table className="min-w-full text-sm">
          <thead className="bg-zinc-900">
            <tr>
              {cols.map((c: string) => (
                <th key={c} onClick={() => toggleSort(c)} className="cursor-pointer px-3 py-2 text-left font-medium hover:text-white">
                  {c}{sort?.id === c ? (sort.desc ? " ▼" : " ▲") : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row: Record<string, unknown>, i: number) => (
              <tr key={i} className="border-t border-zinc-800 hover:bg-zinc-900/50">
                {cols.map((c: string) => (
                  <td key={c} className="max-w-xs truncate px-3 py-1.5 font-mono text-xs">
                    {row[c] === null || row[c] === undefined ? <span className="text-zinc-600">NULL</span> : String(row[c]).slice(0, 200)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-zinc-500">Click headers to sort. Server-side pagination ({pageSize}/page).</p>
    </div>
  );
}
