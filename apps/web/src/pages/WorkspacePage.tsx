import { useState } from "react";
import { NavLink, Outlet, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import Explorer from "../components/Explorer";
import MongoExplorer from "../components/MongoExplorer";
import { exportUrl } from "../api";

// Workspace layout: explorer sidebar + nested Data/Editor views. Engine drives the tree.
export default function WorkspacePage() {
  const { id } = useParams<{ id: string }>();
  const nav = useNavigate();
  const { data: workspaces } = useQuery({ queryKey: ["workspaces"], queryFn: api.workspaces });
  const ws = workspaces?.find((w) => w.id === id);
  const [sqlSel, setSqlSel] = useState<{ schema: string; table: string } | null>(null);
  const [mongoSel, setMongoSel] = useState<{ db: string; collection: string } | null>(null);

  if (!workspaces) return <p className="p-6 text-zinc-500">Loading...</p>;
  if (!ws) return (
    <div className="p-6">
      <p className="text-zinc-400">Workspace not found.</p>
      <button onClick={() => nav("/")} className="mt-3 rounded bg-zinc-800 px-3 py-1.5 text-sm">Back to workspaces</button>
    </div>
  );

  const isPg = ws.engine === "postgres";
  const tabCls = ({ isActive }: { isActive: boolean }) =>
    `px-3 py-2 text-sm ${isActive ? "border-b-2 border-emerald-500 text-white" : "text-zinc-400 hover:text-zinc-200"}`;

  return (
    <div className="flex h-full">
      <aside className="w-64 shrink-0 overflow-y-auto border-r border-zinc-800 p-2">
        <Link name={ws.name} engine={ws.engine} />
        <nav className="mb-2 flex gap-1">
          <NavLink end to={`/workspaces/${ws.id}`} className={tabCls}>{isPg ? "Data" : "Documents"}</NavLink>
          <NavLink to={`/workspaces/${ws.id}/editor`} className={tabCls}>{isPg ? "SQL Editor" : "JSON Editor"}</NavLink>
        </nav>
        <div className="overflow-auto">
          {isPg ? (
            <Explorer workspaceId={ws.id} onSelect={(s, t) => { setSqlSel({ schema: s, table: t }); nav(`/workspaces/${ws.id}/table/${encodeURIComponent(s)}/${encodeURIComponent(t)}`); }} />
          ) : (
            <MongoExplorer workspaceId={ws.id} onSelect={(d, c) => { setMongoSel({ db: d, collection: c }); nav(`/workspaces/${ws.id}/docs/${encodeURIComponent(d)}/${encodeURIComponent(c)}`); }} />
          )}
        </div>
      </aside>
      <main className="flex-1 overflow-auto p-4">
        <Outlet context={{ workspace: ws, sqlSel, mongoSel }} />
      </main>
    </div>
  );
}

function Link({ name, engine }: { name: string; engine: string }) {
  return (
    <div className="mb-2">
      <p className="font-medium">{name}</p>
      <p className="text-xs text-zinc-500">{engine}</p>
    </div>
  );
}
