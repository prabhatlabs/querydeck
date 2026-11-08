import { useQuery } from "@tanstack/react-query";
import { api } from "../api";

export default function LogViewer() {
  const { data, isLoading } = useQuery({ queryKey: ["log"], queryFn: () => api.log(100) });
  if (isLoading) return <p className="text-sm text-zinc-500">Loading log...</p>;
  return (
    <div>
      <p className="text-xs text-zinc-500">Unified query log — {data?.scope}. Blocked attempts are logged; attribution shows human vs named agent.</p>
      <div className="mt-3 space-y-1">
        {data?.rows.map((r) => (
          <div key={r.id} className="flex gap-3 rounded border border-zinc-800 bg-zinc-900/50 p-2 text-sm">
            <span className="shrink-0 text-xs text-zinc-500">{new Date(r.ts).toLocaleTimeString()}</span>
            <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs ${r.status === "success" ? "bg-emerald-900 text-emerald-200" : r.status === "blocked" ? "bg-red-900 text-red-200" : "bg-amber-900 text-amber-200"}`}>{r.status}</span>
            <span className="shrink-0 text-xs text-zinc-400">{r.actor_type}:{r.actor_id}</span>
            <code className="truncate font-mono text-xs">{r.operation}</code>
            <span className="ml-auto shrink-0 text-xs text-zinc-500">{r.duration_ms != null ? `${r.duration_ms}ms` : ""} {r.summary ?? ""}</span>
          </div>
        ))}
        {data?.rows.length === 0 && <p className="text-sm text-zinc-500">No entries yet. Run a query to see attribution.</p>}
      </div>
    </div>
  );
}
