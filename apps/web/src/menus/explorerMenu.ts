// Canonical actions for SQL/Mongo explorer rows. Declared once so every explorer
// right-click menu follows the same entry ids and labels as the other entity menus.
import { Eye, PenLine, Plus, Table, Upload } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import type { ContextMenuEntry } from "@querydeck/ui";
import { useConfirmDelete } from "../hooks/use-confirm-delete";
import { api } from "../lib/api";
import { useDialogStore } from "../store/dialog";
import { useMongoBrowserStore } from "../store/mongoBrowser";
import { useSqlExplorerStore } from "../store/sqlExplorer";
import { copyTextEntry, deleteEntry } from "./entries";
import { applyMenuOptions, type MenuOptions } from "./types";

/** Entry ids of the explorer menus. */
export const EXPLORER_MENU = {
  sqlNewTable: "explorer.sql.newTable",
  sqlNewView: "explorer.sql.newView",
  sqlDeleteSchema: "explorer.sql.deleteSchema",
  sqlAddColumn: "explorer.sql.addColumn",
  sqlEditColumn: "explorer.sql.editColumn",
  sqlImport: "explorer.sql.import",
  sqlRenameTable: "explorer.sql.renameTable",
  sqlTruncateTable: "explorer.sql.truncateTable",
  sqlDeleteTable: "explorer.sql.deleteTable",
  mongoNewCollection: "explorer.mongo.newCollection",
  mongoDropDatabase: "explorer.mongo.dropDatabase",
  mongoCopyName: "explorer.mongo.copyName",
  mongoInsertDocument: "explorer.mongo.insertDocument",
  mongoImport: "explorer.mongo.import",
  mongoRenameCollection: "explorer.mongo.renameCollection",
  mongoDeleteCollection: "explorer.mongo.deleteCollection",
} as const;

export type SqlSchemaMenuActions = {
  onNewTable: () => void;
  onNewView: () => void;
  onDeleteSchema: () => void;
};

/** Canonical menu for a SQL schema header. */
export function sqlSchemaMenuItems(actions: SqlSchemaMenuActions, options?: MenuOptions): ContextMenuEntry[] {
  return applyMenuOptions(
    [
      { key: EXPLORER_MENU.sqlNewTable, label: "New table…", icon: Table, onSelect: actions.onNewTable },
      { key: EXPLORER_MENU.sqlNewView, label: "New view…", icon: Eye, onSelect: actions.onNewView },
      deleteEntry({
        key: EXPLORER_MENU.sqlDeleteSchema,
        label: "Delete schema…",
        onSelect: actions.onDeleteSchema,
      }),
    ],
    options,
  );
}

export type SqlTableMenuActions = {
  onAddColumn: () => void;
  onEditColumn: () => void;
  onDelete: () => void;
  onImport?: () => void;
  onRename?: () => void;
  onTruncate?: () => void;
  /** "Delete table…" by default; views use "Delete view…". */
  deleteLabel?: string;
};

/** Canonical menu for a SQL table row. */
export function sqlTableMenuItems(actions: SqlTableMenuActions, options?: MenuOptions): ContextMenuEntry[] {
  const entries: ContextMenuEntry[] = [
    { key: EXPLORER_MENU.sqlAddColumn, label: "Add column…", icon: Plus, onSelect: actions.onAddColumn },
    { key: EXPLORER_MENU.sqlEditColumn, label: "Edit column…", icon: PenLine, onSelect: actions.onEditColumn },
  ];
  if (actions.onImport) {
    entries.push({
      key: EXPLORER_MENU.sqlImport,
      label: "Import data…",
      icon: Upload,
      onSelect: actions.onImport,
    });
  }
  if (actions.onRename) {
    entries.push({
      key: EXPLORER_MENU.sqlRenameTable,
      label: "Rename table…",
      icon: PenLine,
      onSelect: actions.onRename,
    });
  }
  if (actions.onTruncate) {
    entries.push(deleteEntry({
      key: EXPLORER_MENU.sqlTruncateTable,
      label: "Truncate table…",
      onSelect: actions.onTruncate,
    }));
  }
  entries.push(
    deleteEntry({
      key: EXPLORER_MENU.sqlDeleteTable,
      label: actions.deleteLabel ?? "Delete table…",
      onSelect: actions.onDelete,
    }),
  );
  return applyMenuOptions(entries, options);
}

export type MongoDatabaseMenuActions = {
  onNewCollection: () => void;
  onDropDatabase?: () => void;
};

/** Canonical menu for a Mongo database header. */
export function mongoDatabaseMenuItems(actions: MongoDatabaseMenuActions, options?: MenuOptions): ContextMenuEntry[] {
  const entries: ContextMenuEntry[] = [
    {
      key: EXPLORER_MENU.mongoNewCollection,
      label: "New collection…",
      icon: Plus,
      onSelect: actions.onNewCollection,
    },
  ];
  if (actions.onDropDatabase) {
    entries.push(
      deleteEntry({
        key: EXPLORER_MENU.mongoDropDatabase,
        label: "Drop database…",
        onSelect: actions.onDropDatabase,
      }),
    );
  }
  return applyMenuOptions(entries, options);
}

export type MongoCollectionMenuActions = {
  onInsertDocument: () => void;
  onDelete: () => void;
  onImport?: () => void;
  onRename?: () => void;
};

/** Canonical menu for a Mongo collection row. */
export function mongoCollectionMenuItems(
  collection: string,
  actions: MongoCollectionMenuActions,
  options?: MenuOptions,
): ContextMenuEntry[] {
  const entries: ContextMenuEntry[] = [
    copyTextEntry({
      key: EXPLORER_MENU.mongoCopyName,
      label: "Copy name",
      value: collection,
      message: "Collection name copied",
    }),
    {
      key: EXPLORER_MENU.mongoInsertDocument,
      label: "Insert document…",
      icon: Plus,
      separatorBefore: true,
      onSelect: actions.onInsertDocument,
    },
  ];
  if (actions.onImport) {
    entries.push({
      key: EXPLORER_MENU.mongoImport,
      label: "Import documents…",
      icon: Upload,
      onSelect: actions.onImport,
    });
  }
  if (actions.onRename) {
    entries.push({
      key: EXPLORER_MENU.mongoRenameCollection,
      label: "Rename collection…",
      icon: PenLine,
      onSelect: actions.onRename,
    });
  }
  entries.push(
    deleteEntry({
      key: EXPLORER_MENU.mongoDeleteCollection,
      label: "Delete collection…",
      onSelect: actions.onDelete,
    }),
  );
  return applyMenuOptions(entries, options);
}

/** Schema header menu wired to the dialog store and explorer refresh. */
export function useSqlSchemaMenuItems(
  workspaceId: string,
  schema: string,
  onCreated?: (table: string) => void,
): ContextMenuEntry[] {
  const open = useDialogStore((s) => s.open);
  const navigate = useNavigate();
  const confirm = useConfirmDelete();
  const fetchSchemas = useSqlExplorerStore((s) => s.fetchSchemas);
  const fetchTablesFor = useSqlExplorerStore((s) => s.fetchTablesFor);
  const currentSchema = useSqlExplorerStore((s) => s.currentSchema);
  return sqlSchemaMenuItems({
    onNewTable: () =>
      open("sqlCreateTable", {
        workspaceId,
        schema,
        onSuccess: (table) => {
          void fetchTablesFor(workspaceId, schema);
          onCreated?.(table);
        },
      }),
    onNewView: () =>
      open("sqlCreateView", {
        workspaceId,
        schema,
        onSuccess: (view) => {
          void fetchTablesFor(workspaceId, schema);
          onCreated?.(view);
        },
      }),
    onDeleteSchema: () =>
      confirm({
        title: `Delete schema "${schema}"?`,
        description: `Drops the schema only if it is empty. Drop or move its tables first.`,
        onConfirm: async () => {
          await api.sqlDropSchema({ workspace: workspaceId, schema });
          toast.success(`Deleted schema ${schema}`);
          if (currentSchema === schema) useSqlExplorerStore.setState({ currentSchema: null, currentTable: null });
          void fetchSchemas(workspaceId);
          navigate(`/workspaces/${encodeURIComponent(workspaceId)}/data`);
        },
      }),
  });
}

/** Builds the table row menus for one schema, sharing one set of store actions. */
export function useSqlTableMenuBuilder(
  workspaceId: string,
  schema: string,
): (table: string, isView?: boolean) => ContextMenuEntry[] {
  const navigate = useNavigate();
  const confirmDelete = useConfirmDelete();
  const open = useDialogStore((s) => s.open);
  const fetchTablesFor = useSqlExplorerStore((s) => s.fetchTablesFor);
  const fetchDescribe = useSqlExplorerStore((s) => s.fetchDescribe);
  const fetchData = useSqlExplorerStore((s) => s.fetchData);
  const currentSchema = useSqlExplorerStore((s) => s.currentSchema);
  const currentTable = useSqlExplorerStore((s) => s.currentTable);

  return (table, isView = false) => {
    const kind = isView ? "view" : "table";
    const refreshTable = () => {
      void fetchTablesFor(workspaceId, schema);
      if (currentSchema === schema && currentTable === table) {
        void fetchDescribe(workspaceId, schema, table);
        void fetchData(workspaceId, schema, table);
      }
    };
    return sqlTableMenuItems({
      onAddColumn: () => open("sqlAddColumn", { workspaceId, schema, table, onSuccess: refreshTable }),
      onEditColumn: () => open("sqlEditColumn", { workspaceId, schema, table, onSuccess: refreshTable }),
      onImport: isView
        ? undefined
        : () => open("sqlImport", { workspaceId, schema, table, onSuccess: refreshTable }),
      onRename: isView
        ? undefined
        : () =>
            open("sqlRenameTable", {
              workspaceId,
              schema,
              table,
              onSuccess: (newName) => {
                void fetchTablesFor(workspaceId, schema);
                if (currentSchema === schema && currentTable === table) {
                  navigate(
                    `/workspaces/${encodeURIComponent(workspaceId)}/table/${encodeURIComponent(schema)}/${encodeURIComponent(newName)}`,
                  );
                }
              },
            }),
      onTruncate: isView
        ? undefined
        : () =>
            confirmDelete({
              title: `Truncate table "${schema}.${table}"?`,
              description: `Removes all rows from ${schema}.${table}. This cannot be undone.`,
              confirmLabel: "Truncate",
              onConfirm: async () => {
                await api.sqlTruncate({ workspace: workspaceId, schema, table });
                toast.success(`Truncated ${schema}.${table}`);
                refreshTable();
              },
            }),
      onDelete: () =>
        confirmDelete({
          title: `Delete ${kind} "${schema}.${table}"?`,
          description: `This permanently removes ${schema}.${table}. Dependencies may block the operation.`,
          onConfirm: async () => {
            await api.sqlDropTable({ workspace: workspaceId, schema, table, kind });
            toast.success(`Deleted ${kind} ${schema}.${table}`);
            void fetchTablesFor(workspaceId, schema);
            if (currentSchema === schema && currentTable === table) {
              useSqlExplorerStore.setState({ currentSchema: null, currentTable: null });
              navigate(`/workspaces/${encodeURIComponent(workspaceId)}/data`);
            }
          },
        }),
      deleteLabel: isView ? "Delete view…" : "Delete table…",
    });
  };
}

/** Database header menu wired to the dialog store and explorer refresh. */
export function useMongoDatabaseMenuItems(
  workspaceId: string,
  dbName: string,
  onCreated?: (collection: string) => void,
): ContextMenuEntry[] {
  const open = useDialogStore((s) => s.open);
  const navigate = useNavigate();
  const confirmDelete = useConfirmDelete();
  const fetchDatabases = useMongoBrowserStore((s) => s.fetchDatabases);
  const fetchCollections = useMongoBrowserStore((s) => s.fetchCollections);
  const currentDb = useMongoBrowserStore((s) => s.currentDb);
  return mongoDatabaseMenuItems({
    onNewCollection: () =>
      open("mongoCreateCollection", {
        workspaceId,
        db: dbName,
        onSuccess: (collection) => {
          void fetchCollections(workspaceId, dbName);
          onCreated?.(collection);
        },
      }),
    onDropDatabase: () =>
      confirmDelete({
        title: `Drop database "${dbName}"?`,
        description: `Permanently deletes ${dbName} and every collection in it. This cannot be undone.`,
        confirmLabel: "Drop database",
        onConfirm: async () => {
          await api.mongoDropDatabase({ workspace: workspaceId, db: dbName });
          toast.success(`Dropped database ${dbName}`);
          if (currentDb === dbName) {
            useMongoBrowserStore.setState({ currentDb: null, currentCollection: null });
            navigate(`/workspaces/${encodeURIComponent(workspaceId)}/data`);
          }
          void fetchDatabases(workspaceId);
        },
      }),
  });
}

/** Builds the collection row menus for one database, sharing one set of store actions. */
export function useMongoCollectionMenuBuilder(
  workspaceId: string,
  dbName: string,
): (collection: string) => ContextMenuEntry[] {
  const navigate = useNavigate();
  const confirmDelete = useConfirmDelete();
  const open = useDialogStore((s) => s.open);
  const fetchCollections = useMongoBrowserStore((s) => s.fetchCollections);
  const runFind = useMongoBrowserStore((s) => s.runFind);
  const fetchCount = useMongoBrowserStore((s) => s.fetchCount);
  const fetchDescribe = useMongoBrowserStore((s) => s.fetchDescribe);
  const currentDb = useMongoBrowserStore((s) => s.currentDb);
  const currentCollection = useMongoBrowserStore((s) => s.currentCollection);
  const refreshCollection = (collection: string) => {
    if (currentDb === dbName && currentCollection === collection) {
      void runFind(workspaceId, dbName, collection);
      void fetchCount(workspaceId, dbName, collection);
      void fetchDescribe(workspaceId, dbName, collection);
    }
  };

  return (collection) =>
    mongoCollectionMenuItems(collection, {
      onInsertDocument: () =>
        open("mongoWrite", {
          workspaceId,
          db: dbName,
          collection,
          op: "insert",
          onSuccess: () => refreshCollection(collection),
        }),
      onImport: () =>
        open("mongoImport", {
          workspaceId,
          db: dbName,
          collection,
          onSuccess: () => refreshCollection(collection),
        }),
      onRename: () =>
        open("mongoRenameCollection", {
          workspaceId,
          db: dbName,
          collection,
          onSuccess: (newName) => {
            void fetchCollections(workspaceId, dbName);
            if (currentDb === dbName && currentCollection === collection) {
              navigate(
                `/workspaces/${encodeURIComponent(workspaceId)}/docs/${encodeURIComponent(dbName)}/${encodeURIComponent(newName)}`,
              );
            }
          },
        }),
      onDelete: () =>
        confirmDelete({
          title: `Delete collection "${dbName}.${collection}"?`,
          description: `This permanently removes ${dbName}.${collection} and all its documents.`,
          onConfirm: async () => {
            await api.mongoDropCollection({ workspace: workspaceId, db: dbName, collection });
            toast.success(`Deleted collection ${dbName}.${collection}`);
            void fetchCollections(workspaceId, dbName);
            if (currentDb === dbName && currentCollection === collection) {
              useMongoBrowserStore.setState({ currentDb: null, currentCollection: null });
              navigate(`/workspaces/${encodeURIComponent(workspaceId)}/data`);
            }
          },
        }),
    });
}
