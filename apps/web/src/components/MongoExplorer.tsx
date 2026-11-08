import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";

export default function MongoExplorer({ workspaceId, onSelect }: { workspaceId: string; onSelect: (db: string, collection: string) => void }) {
  const { data: dbs, isLoading, error } = useQuery({ queryKey: ["mongo-dbs", workspaceId], queryFn: () => api.mongoDatabases(workspaceId) });
  const [openDb, setOpenDb] = useState<string | null>(null);

  if (isLoading) return <p className="p-3 text-sm text-zinc-500">Loading databases...</p>;
  if (error) return <p className="p-3 text-sm text-red-400">{String((error as Error).message)}</p>;
  if (!dbs?.length) return <p className="p-3 text-sm text-zinc-500">No databases. Check the connection URI.</p>;

  return (
    <div>
      {dbs.map((d) => (
        <DbNode key={d.name} workspaceId={workspaceId} dbName={d.name} open={openDb === d.name}
          onToggle={() => setOpenDb(openDb === d.name ? null : d.name)} onSelect={onSelect} />
      ))}
    </div>
  );
}

function DbNode({ workspaceId, dbName, open, onToggle, onSelect }: { workspaceId: string; dbName: string; open: boolean; onToggle: () => void; onSelect: (db: string, c: string) => void }) {
  const { data: cols } = useQuery({ queryKey: ["mongo-cols", workspaceId, dbName], queryFn: () => api.mongoCollections(workspaceId, dbName), enabled: open });
  return (
    <div>
      <button onClick={onToggle} className="w-full px-3 py-1.5 text-left text-sm font-medium hover:bg-zinc-900">
        {open ? "▾" : "▸"} {dbName}
      </button>
      {open && (
        <div className="ml-4">
          {cols?.map((c) => (
            <button key={c.name} onClick={() => onSelect(dbName, c.name)}
              className="block w-full px-2 py-1 text-left text-sm text-zinc-300 hover:bg-zinc-900 hover:text-white">
              {c.name}
            </button>
          ))}
          {cols?.length === 0 && <p className="px-2 py-1 text-xs text-zinc-600">No collections</p>}
        </div>
      )}
    </div>
  );
}
