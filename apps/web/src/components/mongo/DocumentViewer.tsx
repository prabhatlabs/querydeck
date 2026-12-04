import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Columns3, LayoutGrid, List, Maximize2, PenLine, RefreshCw } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useMongoBrowserStore } from "../../store/mongoBrowser";
import { useViewModeStore } from "../../store/viewMode";
import { useDialogStore } from "../../store/dialog";
import { api, exportMongoUrl } from "../../lib/api";
import { deepEqual, getAtPath } from "../../lib/valueUtils";
import { NoData, LimitSelect, ExportMenu } from "@querydeck/ui";
import { Skeleton } from "@querydeck/ui/components/ui/skeleton";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { Button } from "@querydeck/ui/components/ui/button";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@querydeck/ui/components/ui/dropdown-menu";
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "@querydeck/ui/components/ui/pagination";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@querydeck/ui/components/ui/tabs";
import type { MongoWriteOp } from "@querydeck/types";
import DocumentCards from "./DocumentCard";
import MongoFilterBuilder from "./MongoFilterBuilder";
import MongoSortSelect from "./MongoSortSelect";
import MongoStructure from "./MongoStructure";
import DocumentDetailPanel, { type MongoDocumentUpdate } from "./DocumentDetailPanel";
import {
  createEmptyMongoFilter, compileMongoFilters, type MongoFilterRow,
} from "./mongoFilterUtils";

type DocumentView = "documents" | "structure";

export default function DocumentViewer({ workspaceId, dbName, collection }: { workspaceId: string; dbName: string; collection: string }) {
  const {
    describe, find, count, findParams, setFindParam, fetchDescribe, runFind, fetchCount, patchDocument,
  } = useMongoBrowserStore(useShallow((s) => ({
    describe: s.describe, find: s.find, count: s.count, findParams: s.findParams,
    setFindParam: s.setFindParam, fetchDescribe: s.fetchDescribe, runFind: s.runFind, fetchCount: s.fetchCount, patchDocument: s.patchDocument,
  })));
  const { mode, setMode } = useViewModeStore(useShallow((s) => ({ mode: s.mode, setMode: s.setMode })));
  const open = useDialogStore((s) => s.open);
  const [view, setView] = useState<DocumentView>("documents");
  const [filterText, setFilterText] = useState(findParams.filter);
  const [sortText, setSortText] = useState(findParams.sort || "{}");
  const [filters, setFilters] = useState<MongoFilterRow[]>(() => [createEmptyMongoFilter()]);
  const [filterSource, setFilterSource] = useState<"builder" | "json">("builder");
  const [hiddenFields, setHiddenFields] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [detailIndex, setDetailIndex] = useState<number | null>(null);
  const [hovered, setHovered] = useState<{ index: number; top: number; left: number } | null>(null);
  const buttonHoverRef = useRef(false);
  const hoverTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const p = useMongoBrowserStore.getState().findParams;
    setFilterText(p.filter);
    setSortText(p.sort || "{}");
    setFilterSource(p.filter === "{}" && (!p.sort || p.sort === "{}") ? "builder" : "json");
    setFilters([createEmptyMongoFilter()]);
    setHiddenFields(new Set());
    setSelected(new Set());
    setDetailIndex(null);
    setHovered(null);
    // A projection from another collection must not leak into this one.
    setFindParam({ projection: "" });
    fetchDescribe(workspaceId, dbName, collection);
    runFind(workspaceId, dbName, collection);
    fetchCount(workspaceId, dbName, collection);
  }, [workspaceId, dbName, collection, setFindParam, fetchDescribe, runFind, fetchCount]);

  // Debounced builder draft -> filter document. Advanced JSON stays authoritative
  // after Apply until the builder is touched again.
  useEffect(() => {
    if (filterSource !== "builder") return;
    const compiled = compileMongoFilters(filters);
    const next = Object.keys(compiled).length > 0 ? JSON.stringify(compiled) : "{}";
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
  const pageSize = findParams.limit || 100;
  const page = Math.floor((findParams.skip || 0) / pageSize) + 1;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const docs = data?.documents ?? [];
  const hasFilter = filterText.trim() !== "" && filterText.trim() !== "{}";

  const fields = [...new Set([
    ...(described?.sample ?? []).flatMap((doc) => Object.keys(doc)),
    ...docs.flatMap((doc) => Object.keys(doc)),
  ])].sort((a, b) => a.localeCompare(b));

  const allSelected = docs.length > 0 && docs.every((_, i) => selected.has(i));

  useEffect(() => { setSelected(new Set()); }, [data]);

  // Keep an open detail usable across result changes, like the SQL row detail.
  useEffect(() => {
    if (detailIndex === null) return;
    if (docs.length === 0) { setDetailIndex(-1); return; }
    if (detailIndex === -1) { setDetailIndex(0); return; }
    if (detailIndex >= docs.length) setDetailIndex(docs.length - 1);
  }, [docs, detailIndex]);

  function startHover(index: number, element: HTMLElement) {
    if (hoverTimeoutRef.current) { clearTimeout(hoverTimeoutRef.current); hoverTimeoutRef.current = null; }
    const rect = element.getBoundingClientRect();
    setHovered({ index, top: rect.top + rect.height / 2 - 14, left: rect.left - 32 });
  }

  function endHover() {
    hoverTimeoutRef.current = setTimeout(() => { if (!buttonHoverRef.current) setHovered(null); }, 120);
  }

  function refresh() {
    runFind(workspaceId, dbName, collection);
    fetchCount(workspaceId, dbName, collection);
  }

  async function updateField(index: number, path: string, value: unknown) {
    const doc = docs[index];
    if (!doc) return;
    if (doc._id === undefined) { toast.error("Document has no _id"); return; }
    if (deepEqual(value, getAtPath(doc, path))) return;
    try {
      await api.mongoWrite({ workspace: workspaceId, op: "update", db: dbName, collection, filter: { _id: doc._id } as Record<string, unknown>, update: { $set: { [path]: value } } });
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
    if (doc._id === undefined) { toast.error("Document has no _id"); return; }
    await api.mongoWrite({
      workspace: workspaceId, op: "update", db: dbName, collection,
      filter: { _id: doc._id } as Record<string, unknown>, update,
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
    if (next.has(field)) next.delete(field); else next.add(field);
    setHiddenFields(next);
    const visible = [...new Set(["_id", ...fields.filter((f) => !next.has(f))])];
    const projection = next.size > 0 ? JSON.stringify(Object.fromEntries(visible.map((f) => [f, 1]))) : "";
    setFindParam({ projection, skip: 0 });
    refresh();
  }

  function toggleAll(checked: boolean) {
    setSelected(checked ? new Set(docs.map((_, i) => i)) : new Set());
  }

  function openWrite(op: MongoWriteOp) {
    const selectedDocs = [...selected].map((i) => docs[i]).filter(Boolean) as Record<string, unknown>[];
    let initialFilter: Record<string, unknown> | undefined;
    if (selectedDocs.length === 1 && selectedDocs[0]?._id !== undefined && (typeof selectedDocs[0]._id === "string" || typeof selectedDocs[0]._id === "number")) {
      initialFilter = { _id: selectedDocs[0]._id };
    } else if (selectedDocs.length > 1) {
      const ids = selectedDocs.map((d) => d._id).filter((v) => typeof v === "string" || typeof v === "number");
      if (ids.length === selectedDocs.length) initialFilter = { _id: { $in: ids } };
    }
    open("mongoWrite", { workspaceId, db: dbName, collection, op, initialFilter, onSuccess: () => { setSelected(new Set()); refresh(); } });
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
    <Tabs value={view} onValueChange={(v) => setView(v as DocumentView)} className="flex h-full min-h-0 min-w-0 flex-col gap-0 overflow-x-hidden">
      <div className="sticky top-0 z-10 shrink-0 min-w-0 bg-background">
        <div className="flex flex-wrap items-center gap-2">
          <TabsList>
            <TabsTrigger value="documents">Documents</TabsTrigger>
            <TabsTrigger value="structure">Structure</TabsTrigger>
          </TabsList>
          <h2 className="text-lg font-bold">{dbName}.{collection}</h2>
          <Badge variant="secondary">{total} docs</Badge>
          {described && described.indexes.length > 0 && <Badge variant="outline">{described.indexes.length} indexes</Badge>}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-1"><PenLine className="size-3.5" /> Write</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => openWrite("insert")}>Insert document</DropdownMenuItem>
                <DropdownMenuItem onClick={() => openWrite("update")}>Update documents</DropdownMenuItem>
                <DropdownMenuItem className="text-destructive" onClick={() => openWrite("delete")}>Delete documents</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <ExportMenu csvUrl={exportMongoUrl(workspaceId, dbName, collection, "csv")} jsonUrl={exportMongoUrl(workspaceId, dbName, collection, "json")} />
            <div className="flex items-center gap-1">
              <Button variant={mode === "grid" ? "default" : "outline"} size="icon-sm" className="px-2" aria-label="Grid view" onClick={() => setMode("grid")}><LayoutGrid className="size-4" /></Button>
              <Button variant={mode === "list" ? "default" : "outline"} size="icon-sm" className="px-2" aria-label="List view" onClick={() => setMode("list")}><List className="size-4" /></Button>
            </div>
          </div>
        </div>

        {view === "documents" && (
          <>
            <div className="mt-2 flex shrink-0 flex-wrap items-center gap-2">
              <MongoFilterBuilder
                fields={fields}
                filters={filters}
                onAddFilter={addFilter}
                onRemoveFilter={removeFilter}
                onUpdateFilter={updateFilter}
                onClearFilters={clearFilters}
              />
              <MongoSortSelect fields={fields} sortText={sortText} onSort={applySort} onClear={() => applySort("{}")} />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="gap-1"><Columns3 className="size-3.5" /> Fields</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-56 bg-popover before:backdrop-blur-none">
                  <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">Visible fields</div>
                  {fields.map((field) => (
                    <div key={field} className="flex items-center gap-2 px-2 py-1">
                      <Checkbox checked={field === "_id" || !hiddenFields.has(field)} disabled={field === "_id"} onCheckedChange={() => toggleField(field)} />
                      <span className="flex-1 truncate font-mono text-xs">{field}</span>
                    </div>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <div className="mt-2 grid shrink-0 grid-cols-2 gap-2">
              <div className="space-y-2">
                <Label htmlFor="dv-filter">Advanced filter (JSON)</Label>
                <Input id="dv-filter" value={filterText} onChange={(e) => setFilterText(e.target.value)} placeholder='{"name":"user_1"}' className="font-mono text-xs" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="dv-sort">Advanced sort (JSON)</Label>
                <Input id="dv-sort" value={sortText} onChange={(e) => setSortText(e.target.value)} placeholder='{"created_at":-1}' className="font-mono text-xs" />
              </div>
            </div>
            <div className="mt-2 flex shrink-0 flex-wrap items-center gap-2">
              <Button size="sm" onClick={applyJson}>Apply</Button>
              <div className="ml-auto flex items-center gap-2 text-sm">
                <LimitSelect value={pageSize} onValueChange={setLimit} />
                <Pagination className="mx-0 w-auto justify-end">
                  <PaginationContent>
                    <PaginationItem>
                      <PaginationPrevious size="sm" href="#" text="Prev" aria-disabled={page <= 1} className={page <= 1 ? "pointer-events-none opacity-50" : undefined}
                        onClick={(e) => { e.preventDefault(); if (page > 1) goPage(page - 1); }} />
                    </PaginationItem>
                    <PaginationItem>
                      <PaginationLink href="#" size="sm" isActive onClick={(e) => e.preventDefault()}>Page {page} / {pageCount}</PaginationLink>
                    </PaginationItem>
                    <PaginationItem>
                      <PaginationNext size="sm" href="#" text="Next" aria-disabled={page >= pageCount} className={page >= pageCount ? "pointer-events-none opacity-50" : undefined}
                        onClick={(e) => { e.preventDefault(); if (page < pageCount) goPage(page + 1); }} />
                    </PaginationItem>
                  </PaginationContent>
                </Pagination>
                <Button variant="outline" size="icon-sm" className="px-2" aria-label="Refresh" onClick={refresh}><RefreshCw className="size-4" /></Button>
              </div>
            </div>
          </>
        )}
      </div>

      <TabsContent value="documents" className="mt-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {find.status === "error" && <p className="mt-4 bg-destructive/10 p-3 text-sm text-destructive">{find.error}</p>}
        {count.status === "error" && <p className="mt-2 text-xs text-destructive">Count failed: {count.error}</p>}
        {describe.status === "error" && <p className="mt-2 text-xs text-destructive">Describe failed: {describe.error}</p>}
        <div className="mt-2 flex shrink-0 items-center gap-2">
          <Checkbox checked={allSelected} onCheckedChange={(c) => toggleAll(c === true)} aria-label="Select all documents" />
          <span className="text-xs text-muted-foreground">Select all</span>
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 gap-4">
          <div className="mt-2 min-h-0 min-w-0 flex-1 overflow-auto">
            {find.status === "loading" ? (
              <div className="space-y-3">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : find.status !== "error" && (
              docs.length === 0 ? (
                <NoData message={hasFilter ? "No documents match." : "No documents."} />
              ) : mode === "grid" ? (
                <DocumentCards
                  docs={docs}
                  selected={selected}
                  highlightedIndex={detailIndex}
                  onToggle={(i, checked) => setSelected((prev) => {
                    const next = new Set(prev);
                    if (checked) next.add(i); else next.delete(i);
                    return next;
                  })}
                  onUpdateField={updateField}
                  onHover={startHover}
                  onHoverEnd={endHover}
                />
              ) : (
                <div className="space-y-2">
                  {docs.map((d, i) => (
                    <div key={i} className={`flex items-start gap-2 border-2 border-transparent ${detailIndex === i ? "border-primary bg-primary/10 dark:bg-primary/20" : ""}`} onMouseEnter={(e) => startHover(i, e.currentTarget)} onMouseLeave={endHover}>
                      <Checkbox className="mt-3" checked={selected.has(i)} onCheckedChange={(c) => setSelected((prev) => {
                        const next = new Set(prev);
                        if (c === true) next.add(i); else next.delete(i);
                        return next;
                      })} />
                      <pre className="max-h-64 flex-1 overflow-auto border bg-muted p-3 font-mono text-xs">{JSON.stringify(d, null, 2)}</pre>
                    </div>
                  ))}
                </div>
              )
            )}
          </div>
          {detailIndex !== null && (
            detailIndex === -1 ? (
              <div className="mt-2 w-100 shrink-0 min-h-0 border bg-background p-4 overflow-x-hidden overflow-y-auto">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">Document details</h3>
                  <Button variant="ghost" size="sm" onClick={() => setDetailIndex(null)}>Close</Button>
                </div>
                <div className="mt-4 flex items-center justify-center">
                  <p className="text-sm text-muted-foreground">No document selected.</p>
                </div>
              </div>
            ) : (
              <DocumentDetailPanel doc={docs[detailIndex]} onClose={() => setDetailIndex(null)} onSave={saveDetail} />
            )
          )}
        </div>
        {hovered && createPortal(
          <Button variant="secondary" size="icon-sm" className="z-[9999]" style={{ position: "fixed", top: hovered.top, left: hovered.left }}
            onMouseEnter={() => { buttonHoverRef.current = true; if (hoverTimeoutRef.current) { clearTimeout(hoverTimeoutRef.current); hoverTimeoutRef.current = null; } }}
            onMouseLeave={() => { buttonHoverRef.current = false; hoverTimeoutRef.current = setTimeout(() => { if (!buttonHoverRef.current) setHovered(null); }, 120); }}
            onClick={() => setDetailIndex(hovered.index)}>
            <Maximize2 className="size-3.5" />
          </Button>,
          document.body
        )}
      </TabsContent>

      <TabsContent value="structure" className="mt-0 min-h-0 min-w-0 flex-1 overflow-auto">
        <MongoStructure dbName={dbName} collection={collection} describe={described} status={describe.status} error={describe.error} />
      </TabsContent>
    </Tabs>
  );
}
