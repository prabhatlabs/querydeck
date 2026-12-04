import { useEffect, useState } from "react";
import { RefreshCw, LayoutGrid, List, PenLine } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useMongoBrowserStore } from "../../store/mongoBrowser";
import { useViewModeStore } from "../../store/viewMode";
import { useDialogStore } from "../../store/dialog";
import { api, exportMongoUrl } from "../../lib/api";
import { deepEqual, getAtPath } from "../../lib/valueUtils";
import { toast } from "sonner";
import { NoData, LimitSelect, ExportMenu } from "@querydeck/ui";
import { Skeleton } from "@querydeck/ui/components/ui/skeleton";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import DocumentCards from "./DocumentCard";
import { Button } from "@querydeck/ui/components/ui/button";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@querydeck/ui/components/ui/dropdown-menu";
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "@querydeck/ui/components/ui/pagination";
import type { MongoWriteOp } from "@querydeck/types";

export default function DocumentViewer({ workspaceId, dbName, collection }: { workspaceId: string; dbName: string; collection: string }) {
  const { describe, find, count, findParams, setFindParam, fetchDescribe, runFind, fetchCount, patchDocument } = useMongoBrowserStore(useShallow((s) => ({
    describe: s.describe, find: s.find, count: s.count, findParams: s.findParams,
    setFindParam: s.setFindParam, fetchDescribe: s.fetchDescribe, runFind: s.runFind, fetchCount: s.fetchCount, patchDocument: s.patchDocument,
  })));
  const { mode, setMode } = useViewModeStore(useShallow((s) => ({ mode: s.mode, setMode: s.setMode })));
  const open = useDialogStore((s) => s.open);
  const [filterText, setFilterText] = useState(findParams.filter);
  const [sortText, setSortText] = useState(findParams.sort || "{}");

  useEffect(() => {
    const p = useMongoBrowserStore.getState().findParams;
    setFilterText(p.filter);
    setSortText(p.sort || "{}");
    fetchDescribe(workspaceId, dbName, collection);
    runFind(workspaceId, dbName, collection);
    fetchCount(workspaceId, dbName, collection);
  }, [workspaceId, dbName, collection, fetchDescribe, runFind, fetchCount]);

  const data = find.result;
  const described = describe.item;
  const total = count.result?.count ?? data?.total ?? 0;
  const pageSize = findParams.limit || 100;
  const page = Math.floor((findParams.skip || 0) / pageSize) + 1;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const docs = data?.documents ?? [];
  const hasFilter = filterText.trim() !== "" && filterText.trim() !== "{}";
  const [selected, setSelected] = useState<Set<number>>(new Set());
  useEffect(() => { setSelected(new Set()); }, [data]);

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

  function setLimit(n: number) {
    setFindParam({ limit: n, skip: 0 });
    refresh();
  }

  // JSON parse errors are surfaced by the store (find.error / count.error).
  function applyJson() {
    setFindParam({ filter: filterText, sort: sortText, skip: 0 });
    refresh();
  }

  function goPage(next: number) {
    setFindParam({ skip: (next - 1) * pageSize });
    runFind(workspaceId, dbName, collection);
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

  return (
    <div className="flex h-full flex-col">
      <div className="sticky top-0 z-10 shrink-0 bg-background">
      <div className="flex flex-wrap items-center gap-2">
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

      <div className="mt-3 grid shrink-0 grid-cols-2 gap-2">
        <div className="space-y-2">
          <Label htmlFor="dv-filter">Filter (JSON)</Label>
          <Input id="dv-filter" value={filterText} onChange={(e) => setFilterText(e.target.value)} placeholder='{"name":"user_1"}' className="font-mono text-xs" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="dv-sort">Sort (JSON)</Label>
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
                <PaginationPrevious size={'sm'} href="#" text="Prev" aria-disabled={page <= 1} className={page <= 1 ? "pointer-events-none opacity-50" : undefined}
                  onClick={(e) => { e.preventDefault(); if (page > 1) goPage(page - 1); }} />
              </PaginationItem>
              <PaginationItem>
                <PaginationLink href="#" size="sm" isActive onClick={(e) => e.preventDefault()}>Page {page} / {pageCount}</PaginationLink>
              </PaginationItem>
              <PaginationItem>
                <PaginationNext size={'sm'} href="#" text="Next" aria-disabled={page >= pageCount} className={page >= pageCount ? "pointer-events-none opacity-50" : undefined}
                  onClick={(e) => { e.preventDefault(); if (page < pageCount) goPage(page + 1); }} />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
          <Button variant="outline" size="icon-sm" className="px-2" aria-label="Refresh" onClick={refresh}><RefreshCw className="size-4" /></Button>
        </div>
      </div>

      {find.status === "error" && <p className="mt-4 bg-destructive/10 p-3 text-sm text-destructive">{find.error}</p>}
      {count.status === "error" && <p className="mt-2 text-xs text-destructive">Count failed: {count.error}</p>}
      {describe.status === "error" && <p className="mt-2 text-xs text-destructive">Describe failed: {describe.error}</p>}
      </div>

      <div className="mt-2 min-h-0 flex-1 overflow-auto">
        {find.status === "loading" ? (
          <div className="space-y-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>        ) : find.status !== "error" && (
          docs.length === 0 ? (
            <NoData message={hasFilter ? "No documents match." : "No documents."} />
          ) : mode === "grid" ? (
            <DocumentCards docs={docs} selected={selected} onToggle={(i, c) => setSelected((prev) => {
              const next = new Set(prev);
              if (c) next.add(i); else next.delete(i);
              return next;
            })} onUpdateField={updateField} />
          ) : (
            <div className="space-y-2">
              {docs.map((d, i) => (
                <div key={i} className="flex items-start gap-2">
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

      {described && (
        <div className="mt-4 shrink-0">
          <h3 className="text-sm font-medium">Indexes</h3>
          {described.indexes.length > 0 ? (
            <div className="mt-1 flex flex-wrap gap-1">{described.indexes.map((idx) => <Badge key={idx.name} variant="outline">{idx.name}</Badge>)}</div>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">No indexes.</p>
          )}
        </div>
      )}
    </div>
  );
}
