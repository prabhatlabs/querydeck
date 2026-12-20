import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { useMongoBrowserStore } from "../../store/mongoBrowser";
import { useViewModeStore } from "../../store/viewMode";
import { useDialogStore } from "../../store/dialog";
import { api, exportMongoUrl } from "../../lib/api";
import { useConfirmDelete } from "../../hooks/use-confirm-delete";
import { deepEqual, getAtPath } from "../../lib/valueUtils";
import { mongoDocMenuItems } from "../../menus/rowMenu";
import { useHoverExpand } from "@querydeck/ui";
import { Tabs, TabsContent } from "@querydeck/ui/components/ui/tabs";
import type { MongoWriteOp } from "@querydeck/types";
import DocumentDataBody from "./DocumentDataBody";
import type { MongoDocumentUpdate } from "./DocumentDetailPanel";
import DocumentFilters from "./DocumentFilters";
import DocumentViewerHeader, { type DocumentView } from "./DocumentViewerHeader";
import MongoStructure from "./MongoStructure";
import { clampDetailIndex } from "../../lib/detail";
import { createEmptyMongoFilter, type MongoFilterRow } from "./mongoFilterUtils";
import {
  fieldNames,
  filterJsonFor,
  initialFilterForSelection,
  projectionForFields,
  viewerPagination,
} from "./mongoViewerActions";

export default function DocumentViewer({
  workspaceId,
  dbName,
  collection,
}: {
  workspaceId: string;
  dbName: string;
  collection: string;
}) {
  const { describe, find, count, findParams, setFindParam, fetchDescribe, runFind, fetchCount, patchDocument } =
    useMongoBrowserStore(
      useShallow((s) => ({
        describe: s.describe,
        find: s.find,
        count: s.count,
        findParams: s.findParams,
        setFindParam: s.setFindParam,
        fetchDescribe: s.fetchDescribe,
        runFind: s.runFind,
        fetchCount: s.fetchCount,
        patchDocument: s.patchDocument,
      })),
    );
  const { mode, setMode } = useViewModeStore(useShallow((s) => ({ mode: s.mode, setMode: s.setMode })));
  const open = useDialogStore((s) => s.open);
  const confirmDelete = useConfirmDelete();
  const [view, setView] = useState<DocumentView>("documents");
  const [filterText, setFilterText] = useState(findParams.filter);
  const [sortText, setSortText] = useState(findParams.sort || "{}");
  const [filters, setFilters] = useState<MongoFilterRow[]>(() => [createEmptyMongoFilter()]);
  const [filterSource, setFilterSource] = useState<"builder" | "json">("builder");
  const [hiddenFields, setHiddenFields] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [detailIndex, setDetailIndex] = useState<number | null>(null);
  const { startHover, endHover, clearHover, expandButton } = useHoverExpand(setDetailIndex);

  useEffect(() => {
    const p = useMongoBrowserStore.getState().findParams;
    setFilterText(p.filter);
    setSortText(p.sort || "{}");
    setFilterSource(p.filter === "{}" && (!p.sort || p.sort === "{}") ? "builder" : "json");
    setFilters([createEmptyMongoFilter()]);
    setHiddenFields(new Set());
    setSelected(new Set());
    setDetailIndex(null);
    clearHover();
    // A projection from another collection must not leak into this one.
    setFindParam({ projection: "" });
    fetchDescribe(workspaceId, dbName, collection);
    runFind(workspaceId, dbName, collection);
    fetchCount(workspaceId, dbName, collection);
    // clearHover is a stable interaction handler; including it would re-run on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, dbName, collection, setFindParam, fetchDescribe, runFind, fetchCount]);

  // Debounced builder draft -> filter document. Advanced JSON stays authoritative
  // after Apply until the builder is touched again.
  useEffect(() => {
    if (filterSource !== "builder") return;
    const next = filterJsonFor(filters);
    const timer = setTimeout(() => {
      if (next === (useMongoBrowserStore.getState().findParams.filter || "{}")) return;
      setFindParam({ filter: next, skip: 0 });
      setFilterText(next);
      runFind(workspaceId, dbName, collection);
      fetchCount(workspaceId, dbName, collection);
    }, 300);
    return () => clearTimeout(timer);
  }, [filters, filterSource, findParams.filter, workspaceId, dbName, collection, setFindParam, runFind, fetchCount]);

  const data = find.result;
  const described = describe.item;
  const total = count.result?.count ?? data?.total ?? 0;
  const docs = data?.documents ?? [];
  const { pageSize, page, pageCount } = viewerPagination(findParams.limit, findParams.skip, total);
  const detailDoc = detailIndex !== null && detailIndex >= 0 ? (docs[detailIndex] ?? null) : null;
  const hasFilter = filterText.trim() !== "" && filterText.trim() !== "{}";
  const fields = fieldNames(described?.sample ?? [], docs);

  useEffect(() => {
    setSelected(new Set());
  }, [data]);

  // Keep an open detail usable across result changes, like the SQL row detail.
  useEffect(() => {
    const next = clampDetailIndex(detailIndex, docs.length);
    if (next !== detailIndex) setDetailIndex(next);
  }, [docs, detailIndex]);

  function refresh() {
    runFind(workspaceId, dbName, collection);
    fetchCount(workspaceId, dbName, collection);
  }

  async function updateField(index: number, path: string, value: unknown) {
    const doc = docs[index];
    if (!doc) return;
    if (doc._id === undefined) {
      toast.error("Document has no _id");
      return;
    }
    if (deepEqual(value, getAtPath(doc, path))) return;
    try {
      await api.mongoWrite({
        workspace: workspaceId,
        op: "update",
        db: dbName,
        collection,
        filter: { _id: doc._id } as Record<string, unknown>,
        update: { $set: { [path]: value } },
      });
      toast.success("Updated");
      patchDocument(index, path, value);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    }
  }

  async function saveDetail(update: MongoDocumentUpdate) {
    if (detailIndex === null || detailIndex < 0) return;
    const doc = docs[detailIndex];
    if (!doc) return;
    if (doc._id === undefined) {
      toast.error("Document has no _id");
      return;
    }
    await api.mongoWrite({
      workspace: workspaceId,
      op: "update",
      db: dbName,
      collection,
      filter: { _id: doc._id } as Record<string, unknown>,
      update,
    });
    toast.success("Updated");
    refresh();
  }

  function setLimit(n: number) {
    setFindParam({ limit: n, skip: 0 });
    refresh();
  }

  // JSON parse errors are surfaced by the store (find.error / count.error).
  function applyJson() {
    setFilterSource("json");
    setFindParam({ filter: filterText, sort: sortText, skip: 0 });
    refresh();
  }

  function applySort(text: string) {
    setSortText(text);
    setFindParam({ sort: text, skip: 0 });
    refresh();
  }

  function goPage(next: number) {
    setFindParam({ skip: (next - 1) * pageSize });
    runFind(workspaceId, dbName, collection);
  }

  function toggleField(field: string) {
    const next = new Set(hiddenFields);
    if (next.has(field)) next.delete(field);
    else next.add(field);
    setHiddenFields(next);
    setFindParam({ projection: projectionForFields(fields, next), skip: 0 });
    refresh();
  }

  function toggleDoc(index: number, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(index);
      else next.delete(index);
      return next;
    });
  }

  function toggleAll(checked: boolean) {
    setSelected(checked ? new Set(docs.map((_, i) => i)) : new Set());
  }

  function openWrite(op: MongoWriteOp) {
    const initialFilter = initialFilterForSelection(docs, selected);
    open("mongoWrite", {
      workspaceId,
      db: dbName,
      collection,
      op,
      initialFilter,
      onSuccess: () => {
        setSelected(new Set());
        refresh();
      },
    });
  }

  function openDocWrite(op: "update" | "delete", doc: Record<string, unknown>) {
    if (doc._id === undefined) {
      toast.error("Document has no _id");
      return;
    }
    open("mongoWrite", {
      workspaceId,
      db: dbName,
      collection,
      op,
      initialFilter: { _id: doc._id } as Record<string, unknown>,
      onSuccess: () => {
        setSelected(new Set());
        refresh();
      },
    });
  }

  // Prefill the distinct dialog from the viewer: current filter when it parses.
  function openDistinct() {
    let filter: Record<string, unknown> | undefined;
    try {
      const parsed: unknown = JSON.parse(filterText);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        filter = parsed as Record<string, unknown>;
      }
    } catch {
      // An invalid draft filter is simply not prefilled.
    }
    open("mongoDistinct", { workspaceId, db: dbName, collection, filter });
  }

  function openImport() {
    open("mongoImport", {
      workspaceId,
      db: dbName,
      collection,
      onSuccess: () => {
        runFind(workspaceId, dbName, collection);
        fetchCount(workspaceId, dbName, collection);
        fetchDescribe(workspaceId, dbName, collection);
      },
    });
  }

  function docMenu(ctx: { doc: Record<string, unknown>; index: number }) {
    const { doc, index } = ctx;
    return {
      label: `${dbName}.${collection}`,
      items: mongoDocMenuItems(
        { row: doc, index, column: null },
        {
          onViewDetails: () => setDetailIndex(index),
          onUpdateDoc: () => openDocWrite("update", doc),
          onDeleteDoc: () => openDocWrite("delete", doc),
          onRefresh: () => refresh(),
        },
      ),
    };
  }

  function updateFilter(index: number, patch: Partial<MongoFilterRow>) {
    setFilterSource("builder");
    setFilters((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }
  function addFilter() {
    setFilterSource("builder");
    setFilters((prev) => [...prev, createEmptyMongoFilter()]);
  }
  function removeFilter(index: number) {
    setFilterSource("builder");
    setFilters((prev) => {
      const next = prev.filter((_, i) => i !== index);
      return next.length > 0 ? next : [createEmptyMongoFilter()];
    });
  }
  function clearFilters() {
    setFilterSource("builder");
    setFilters([createEmptyMongoFilter()]);
  }

  return (
    <Tabs
      value={view}
      onValueChange={(v) => setView(v as DocumentView)}
      className="flex h-full min-h-0 min-w-0 flex-col gap-0 overflow-x-hidden"
    >
      <div className="sticky top-0 z-10 shrink-0 min-w-0 bg-background">
        <DocumentViewerHeader
          dbName={dbName}
          collection={collection}
          total={total}
          selectedCount={selected.size}
          indexCount={described?.indexes.length ?? 0}
          mode={mode}
          onModeChange={setMode}
          onWrite={openWrite}
          onDistinct={openDistinct}
          onImport={openImport}
          exportCsvUrl={exportMongoUrl(workspaceId, dbName, collection, "csv", findParams)}
          exportJsonUrl={exportMongoUrl(workspaceId, dbName, collection, "json", findParams)}
        />
        {view === "documents" && (
          <DocumentFilters
            fields={fields}
            filters={filters}
            filterText={filterText}
            sortText={sortText}
            hiddenFields={hiddenFields}
            pageSize={pageSize}
            page={page}
            pageCount={pageCount}
            onAddFilter={addFilter}
            onRemoveFilter={removeFilter}
            onUpdateFilter={updateFilter}
            onClearFilters={clearFilters}
            onFilterTextChange={setFilterText}
            onSortTextChange={setSortText}
            onApplySort={applySort}
            onToggleField={toggleField}
            onApply={applyJson}
            onLimitChange={setLimit}
            onGoPage={goPage}
            onRefresh={refresh}
          />
        )}
      </div>

      <TabsContent value="documents" className="mt-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <DocumentDataBody
          find={find}
          count={count}
          describe={describe}
          docs={docs}
          mode={mode}
          selected={selected}
          detailIndex={detailIndex}
          detailDoc={detailDoc}
          hasFilter={hasFilter}
          expandButton={expandButton}
          onToggle={toggleDoc}
          onToggleAll={toggleAll}
          onUpdateField={updateField}
          onHover={startHover}
          onHoverEnd={endHover}
          onCloseDetail={() => setDetailIndex(null)}
          onSaveDetail={saveDetail}
          docMenu={docMenu}
        />
      </TabsContent>

      <TabsContent value="structure" className="mt-0 min-h-0 min-w-0 flex-1 overflow-auto">
        <MongoStructure
          dbName={dbName}
          collection={collection}
          describe={described}
          status={describe.status}
          error={describe.error}
          onCreateIndex={() =>
            open("mongoCreateIndex", {
              workspaceId,
              db: dbName,
              collection,
              onSuccess: () => void fetchDescribe(workspaceId, dbName, collection),
            })
          }
          onDropIndex={(name) =>
            confirmDelete({
              title: `Drop index "${name}"?`,
              description: `Drops index ${name} from ${dbName}.${collection}.`,
              confirmLabel: "Drop index",
              onConfirm: async () => {
                await api.mongoDropIndex({ workspace: workspaceId, db: dbName, collection, name });
                toast.success(`Dropped index ${name}`);
                void fetchDescribe(workspaceId, dbName, collection);
              },
            })
          }
        />
      </TabsContent>
    </Tabs>
  );
}
