import { useState, useEffect, useRef } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useMongoBrowserStore } from "../../store/mongoBrowser";
import { SkeletonTree, StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";

export default function MongoExplorer({
  workspaceId,
  selectedDb = null,
  selectedCollection = null,
  onSelect,
  onDeselect,
}: {
  workspaceId: string;
  selectedDb?: string | null;
  selectedCollection?: string | null;
  onSelect: (db: string, collection: string) => void;
  onDeselect?: () => void;
}) {
  const { databases, fetchDatabases } = useMongoBrowserStore(
    useShallow((s) => ({ databases: s.databases, fetchDatabases: s.fetchDatabases })),
  );
  const [openDb, setOpenDb] = useState<string | null>(null);
  const defaultAppliedRef = useRef(false);
  const prevWorkspaceRef = useRef(workspaceId);

  useEffect(() => {
    if (prevWorkspaceRef.current !== workspaceId) {
      prevWorkspaceRef.current = workspaceId;
      defaultAppliedRef.current = false;
      setOpenDb(null);
    }
    fetchDatabases(workspaceId);
  }, [workspaceId, fetchDatabases]);

  // Default open the first database once per workspace load, applied only once
  // so the user can still collapse every section (mirrors the SQL explorer).
  useEffect(() => {
    if (defaultAppliedRef.current || openDb !== null || databases.items.length === 0) return;
    defaultAppliedRef.current = true;
    setOpenDb(databases.items[0]?.name ?? null);
  }, [databases.items, openDb]);

  // Keep the database that owns the selected collection expanded.
  useEffect(() => {
    if (selectedDb) setOpenDb(selectedDb);
  }, [selectedDb]);

  if (databases.status === "loading" && !databases.items.length) return <SkeletonTree rows={6} className="p-3" />;
  if (databases.status === "error")
    return <StateMessage variant="error" boxed={false} title={databases.error} className="p-3" />;
  if (!databases.items.length)
    return <StateMessage variant="info" title="No databases. Check the connection URI." className="p-3" />;

  return (
    <div className="overflow-y-auto h-full">
      {databases.items.map((d) => (
        <DbNode
          key={d.name}
          workspaceId={workspaceId}
          dbName={d.name}
          open={openDb === d.name}
          selectedDb={selectedDb}
          selectedCollection={selectedCollection}
          onToggle={() => setOpenDb(openDb === d.name ? null : d.name)}
          onSelect={onSelect}
          onDeselect={onDeselect}
        />
      ))}
    </div>
  );
}

function DbNode({
  workspaceId,
  dbName,
  open,
  selectedDb,
  selectedCollection,
  onToggle,
  onSelect,
  onDeselect,
}: {
  workspaceId: string;
  dbName: string;
  open: boolean;
  selectedDb?: string | null;
  selectedCollection?: string | null;
  onToggle: () => void;
  onSelect: (db: string, c: string) => void;
  onDeselect?: () => void;
}) {
  const { entry, fetchCollections } = useMongoBrowserStore(
    useShallow((s) => ({ entry: s.collectionsByDb[dbName], fetchCollections: s.fetchCollections })),
  );

  useEffect(() => {
    if (open && (!entry || entry.status === "idle")) fetchCollections(workspaceId, dbName);
  }, [open, dbName, workspaceId, entry, fetchCollections]);

  return (
    <div>
      <Button variant="ghost" className="w-full justify-start" onClick={onToggle}>
        {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />} {dbName}
      </Button>
      {open && (
        <div className="ml-4">
          {entry?.status === "error" && (
            <StateMessage variant="error" boxed={false} title={entry.error} className="px-2 py-1 text-xs" />
          )}
          {entry?.items.map((c) => {
            const isSelected = selectedDb === dbName && selectedCollection === c.name;
            return (
              <Button
                key={c.name}
                variant="ghost"
                className={`w-full justify-start pl-2 ${isSelected ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"}`}
                onClick={() => {
                  if (isSelected) onDeselect?.();
                  else onSelect(dbName, c.name);
                }}
              >
                {c.name}
              </Button>
            );
          })}
          {entry?.status === "success" && entry.items.length === 0 && (
            <StateMessage variant="info" title="No collections" className="px-2 py-1 text-xs" />
          )}
          {(!entry || entry.status === "loading") && <SkeletonTree rows={3} nested />}
        </div>
      )}
    </div>
  );
}
