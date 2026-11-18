import { useState, useEffect } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useMongoBrowserStore } from "../../store/mongoBrowser";
import { SkeletonTree } from "@dbhub/ui";
import { Button } from "@dbhub/ui/components/ui/button";

export default function MongoExplorer({ workspaceId, onSelect }: { workspaceId: string; onSelect: (db: string, collection: string) => void }) {
  const store = useMongoBrowserStore();
  const dbs = store.databases;
  const [openDb, setOpenDb] = useState<string | null>(null);

  useEffect(() => {
    store.fetchDatabases(workspaceId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId]);

  if (store.status === "loading" && !dbs.length) return <SkeletonTree rows={6} className="p-3" />;
  if (store.status === "error") return <p className="p-3 text-sm text-destructive">{store.error}</p>;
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
  const store = useMongoBrowserStore();
  const cols = store.currentDb === dbName ? store.collections : undefined;

  useEffect(() => {
    if (open && store.currentDb !== dbName) store.fetchCollections(workspaceId, dbName);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, dbName, workspaceId]);

  return (
    <div>
      <Button variant="ghost" className="w-full justify-start" onClick={onToggle}>
        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />} {dbName}
      </Button>
      {open && (
        <div className="ml-4">
          {cols?.map((c) => (
            <Button key={c.name} variant="ghost" className="w-full justify-start pl-2 text-muted-foreground hover:text-foreground"
              onClick={() => onSelect(dbName, c.name)}>
              {c.name}
            </Button>
          ))}
          {cols && cols.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">No collections</p>}
          {!cols && <SkeletonTree rows={3} nested />}
        </div>
      )}
    </div>
  );
}
