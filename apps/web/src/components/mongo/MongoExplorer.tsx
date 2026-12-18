import { useState, useEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { useMongoCollectionMenuBuilder, useMongoDatabaseMenuItems } from "../../menus/explorerMenu";
import { useMongoBrowserStore } from "../../store/mongoBrowser";
import { SkeletonTree, StateMessage } from "@querydeck/ui";
import { ExplorerSection, matchesExplorerQuery } from "../common/ExplorerSection";

export default function MongoExplorer({
  workspaceId,
  searchQuery,
  selectedDb = null,
  selectedCollection = null,
  onSelect,
  onDeselect,
}: {
  workspaceId: string;
  searchQuery: string;
  selectedDb?: string | null;
  selectedCollection?: string | null;
  onSelect: (db: string, collection: string) => void;
  onDeselect?: () => void;
}) {
  const { databases, collectionsByDb, fetchDatabases } = useMongoBrowserStore(
    useShallow((s) => ({
      databases: s.databases,
      collectionsByDb: s.collectionsByDb,
      fetchDatabases: s.fetchDatabases,
    })),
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

  const searchActive = searchQuery.trim().length > 0;
  const visibleDatabases = databases.items.filter((database) => {
    if (!searchActive || matchesExplorerQuery(database.name, searchQuery)) return true;
    const entry = collectionsByDb[database.name];
    if (!entry || entry.status === "idle" || entry.status === "loading") return true;
    return (
      entry.status === "success" && entry.items.some((collection) => matchesExplorerQuery(collection.name, searchQuery))
    );
  });

  if (databases.status === "loading" && !databases.items.length) return <SkeletonTree rows={6} className="p-3" />;
  if (databases.status === "error")
    return <StateMessage variant="error" boxed={false} title={databases.error} className="p-3" />;
  if (!databases.items.length)
    return <StateMessage variant="info" title="No databases. Check the connection URI." className="p-3" />;

  return (
    <div className="overflow-y-auto h-full">
      {visibleDatabases.map((d) => (
        <DbNode
          key={d.name}
          workspaceId={workspaceId}
          dbName={d.name}
          open={openDb === d.name || searchActive}
          searchQuery={searchQuery}
          selectedDb={selectedDb}
          selectedCollection={selectedCollection}
          onToggle={() => setOpenDb(openDb === d.name ? null : d.name)}
          onSelect={onSelect}
          onDeselect={onDeselect}
        />
      ))}
      {searchActive && visibleDatabases.length === 0 && (
        <StateMessage variant="info" title="No matching databases or collections" className="p-3" />
      )}
    </div>
  );
}

function DbNode({
  workspaceId,
  dbName,
  open,
  searchQuery,
  selectedDb,
  selectedCollection,
  onToggle,
  onSelect,
  onDeselect,
}: {
  workspaceId: string;
  dbName: string;
  open: boolean;
  searchQuery: string;
  selectedDb?: string | null;
  selectedCollection?: string | null;
  onToggle: () => void;
  onSelect: (db: string, c: string) => void;
  onDeselect?: () => void;
}) {
  const { entry, fetchCollections } = useMongoBrowserStore(
    useShallow((s) => ({ entry: s.collectionsByDb[dbName], fetchCollections: s.fetchCollections })),
  );
  const databaseMenu = useMongoDatabaseMenuItems(workspaceId, dbName, (collection) => onSelect(dbName, collection));
  const collectionMenu = useMongoCollectionMenuBuilder(workspaceId, dbName);

  useEffect(() => {
    if (open && (!entry || entry.status === "idle")) fetchCollections(workspaceId, dbName);
  }, [open, dbName, workspaceId, entry, fetchCollections]);

  const isSelected = selectedDb === dbName;
  return (
    <ExplorerSection
      label={dbName}
      open={open}
      onToggle={onToggle}
      menu={databaseMenu}
      entry={
        entry && {
          status: entry.status,
          error: entry.error,
          items: entry.items.map((c) => ({
            key: c.name,
            label: c.name,
            menu: collectionMenu(c.name),
          })),
        }
      }
      selectedKey={isSelected ? (selectedCollection ?? null) : null}
      searchQuery={searchQuery}
      onSelect={(key) => {
        if (isSelected && selectedCollection === key) onDeselect?.();
        else onSelect(dbName, key);
      }}
      emptyLabel="No collections"
    />
  );
}
