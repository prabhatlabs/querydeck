import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { Button } from "@dbhub/ui/components/ui/button";

export default function MongoExplorer({ workspaceId, onSelect }: { workspaceId: string; onSelect: (db: string, collection: string) => void }) {
  const { data: dbs, isLoading, error } = useQuery({ queryKey: ["mongo-dbs", workspaceId], queryFn: () => api.mongoDatabases(workspaceId) });
  const [openDb, setOpenDb] = useState<string | null>(null);

  if (isLoading) return <p className="p-3 text-sm text-muted-foreground">Loading databases...</p>;
  if (error) return <p className="p-3 text-sm text-destructive">{String((error as Error).message)}</p>;
  if (!dbs?.length) return <p className="p-3 text-sm text-muted-foreground">No databases. Check the connection URI.</p>;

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
      <Button variant="ghost" className="w-full justify-start" onClick={onToggle}>
        {open ? "▾" : "▸"} {dbName}
      </Button>
      {open && (
        <div className="ml-4">
          {cols?.map((c) => (
            <Button key={c.name} variant="ghost" className="w-full justify-start pl-2 text-muted-foreground hover:text-foreground"
              onClick={() => onSelect(dbName, c.name)}>
              {c.name}
            </Button>
          ))}
          {cols?.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">No collections</p>}
        </div>
      )}
    </div>
  );
}
