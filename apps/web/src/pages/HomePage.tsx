import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";

export default function HomePage() {
  const qc = useQueryClient();
  const { data: workspaces } = useQuery({ queryKey: ["workspaces"], queryFn: api.workspaces });
  const [showNew, setShowNew] = useState(false);
  const createWs = useMutation({
    mutationFn: api.createWorkspace,
    onSuccess: () => { setShowNew(false); qc.invalidateQueries({ queryKey: ["workspaces"] }); },
  });

  return (
    <div className="overflow-auto p-6">
      <div className="flex items-center">
        <h2 className="text-xl font-bold">Workspaces</h2>
        <button onClick={() => setShowNew(true)} className="ml-auto rounded bg-emerald-600 px-3 py-1.5 text-sm hover:bg-emerald-500">+ New workspace</button>
      </div>
      {showNew && (
        <NewWorkspaceDialog
          onClose={() => setShowNew(false)}
          onCreate={(name, engine, connectionUri) => createWs.mutate({ name, engine, connectionUri })}
          pending={createWs.isPending}
          error={createWs.error as Error | null}
        />
      )}
      <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {workspaces?.map((w) => (
          <Link key={w.id} to={`/workspaces/${w.id}`} className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 hover:border-emerald-700">
            <p className="font-medium">{w.name}</p>
            <p className="mt-1 text-xs text-zinc-500">{w.engine} · created {new Date(w.created_at).toLocaleDateString()}</p>
          </Link>
        ))}
      </div>
      {!workspaces?.length && (
        <p className="mt-8 text-center text-zinc-500">No workspaces yet. Create one to start querying.</p>
      )}
    </div>
  );
}

function NewWorkspaceDialog({ onClose, onCreate, pending, error }: { onClose: () => void; onCreate: (n: string, e: string, u: string) => void; pending: boolean; error: Error | null }) {
  const [name, setName] = useState("");
  const [engine, setEngine] = useState("postgres");
  const [uri, setUri] = useState("postgres://dbhub:dbhub@127.0.0.1:5432/dbhub");
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70">
      <div className="w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-900 p-5">
        <h2 className="text-lg font-bold">New workspace</h2>
        <p className="mt-1 text-xs text-zinc-400">The URI is encrypted at rest and never logged. Agents never see it — they get a DBHub token only.</p>
        <div className="mt-4 space-y-3">
          <label className="block">
            <span className="text-sm text-zinc-300">Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Local Postgres" className="mt-1 w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5" />
          </label>
          <label className="block">
            <span className="text-sm text-zinc-300">Engine</span>
            <select value={engine} onChange={(e) => setEngine(e.target.value)} className="mt-1 w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5">
              <option value="postgres">PostgreSQL</option>
              <option value="mongodb">MongoDB</option>
            </select>
          </label>
          <label className="block">
            <span className="text-sm text-zinc-300">Connection URI</span>
            <input value={uri} onChange={(e) => setUri(e.target.value)} className="mt-1 w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 font-mono text-xs" />
          </label>
          {error && <p className="text-sm text-red-400">{error.message}</p>}
          <div className="flex gap-2">
            <button disabled={pending || !name || !uri} onClick={() => onCreate(name, engine, uri)}
              className="rounded bg-emerald-600 px-4 py-2 text-sm disabled:opacity-50 hover:bg-emerald-500">{pending ? "Saving..." : "Save"}</button>
            <button onClick={onClose} className="rounded border border-zinc-700 px-4 py-2 text-sm hover:bg-zinc-800">Cancel</button>
          </div>
        </div>
      </div>
    </div>
  );
}
