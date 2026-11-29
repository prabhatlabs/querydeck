import { ExportMenu, LimitSelect, NoData, SkeletonTable } from "@dbhub/ui";
import { Skeleton } from "@dbhub/ui/components/ui/skeleton";
import { Badge } from "@dbhub/ui/components/ui/badge";
import { Button } from "@dbhub/ui/components/ui/button";
import { Checkbox } from "@dbhub/ui/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@dbhub/ui/components/ui/dropdown-menu";
import { Input } from "@dbhub/ui/components/ui/input";
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "@dbhub/ui/components/ui/pagination";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@dbhub/ui/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dbhub/ui/components/ui/table";
import { Check, ChevronDown, ChevronUp, ChevronsUpDown, LayoutGrid, List, PenLine, Plus, RefreshCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { api } from "../../lib/api";
import { useDialogStore } from "../../store/dialog";
import { useSqlExplorerStore } from "../../store/sqlExplorer";
import { useViewModeStore } from "../../store/viewMode";

function cellText(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export default function DataViewer({ workspaceId, schema, table, exportUrl, exportJson }: { workspaceId: string; schema: string; table: string; exportUrl: string; exportJson: string }) {
  const { data, setPageParam, fetchData, describe, fetchDescribe } = useSqlExplorerStore(useShallow((s) => ({ data: s.data, setPageParam: s.setPageParam, fetchData: s.fetchData, describe: s.describe, fetchDescribe: s.fetchDescribe })));
  const { mode, setMode } = useViewModeStore(useShallow((s) => ({ mode: s.mode, setMode: s.setMode })));
  const open = useDialogStore((s) => s.open);
  const p = data.params;
  const page = data.page;
  const cols = (page?.columns && page.columns.length > 0) ? page.columns : (describe.item?.columns.map((c) => c.column_name) ?? []);
  const rows = page?.rows ?? [];
  const displayRows = rows.map((row, index) => ({ row, index }));
  if (p.sortBy) {
    const col = p.sortBy;
    displayRows.sort((a, b) => {
      const va = (a.row as Record<string, unknown>)[col];
      const vb = (b.row as Record<string, unknown>)[col];
      let cmp = 0;
      if (va === null || va === undefined) cmp = (vb === null || vb === undefined) ? 0 : -1;
      else if (vb === null || vb === undefined) cmp = 1;
      else if (typeof va === "number" && typeof vb === "number") cmp = va - vb;
      else cmp = String(va).localeCompare(String(vb));
      return p.sortDir === "desc" ? -cmp : cmp;
    });
  }
  const [selected, setSelected] = useState<Set<number>>(new Set());
  useEffect(() => { setSelected(new Set()); }, [page]);
  const [editing, setEditing] = useState<{ rowIndex: number; col: string } | null>(null);
  const [editValue, setEditValue] = useState("");

  const colType = (col: string) => {
    const c = describe.item?.columns.find((x) => x.column_name === col);
    if (!c) return "text";
    if (c.data_type === "USER-DEFINED" && c.udt_name) return c.udt_name;
    return c.data_type;
  };
  const pkCols = (describe.item?.constraints ?? []).filter((c) => c.constraint_type === "PRIMARY KEY").map((c) => c.column_name).filter(Boolean) as string[];

  function coerceValue(text: string, dataType: string): unknown {
    const t = text.trim();
    if (t === "") return null;
    if (t.toLowerCase() === "null") return null;
    if (/int|numeric|decimal|real|double|float|serial/i.test(dataType)) {
      const n = Number(t); if (!Number.isNaN(n)) return n;
    }
    if (/bool/i.test(dataType)) {
      if (t === "true") return true; if (t === "false") return false;
    }
    if (/json/i.test(dataType)) { try { return JSON.parse(t); } catch { /* fallthrough */ } }
    return t;
  }

  async function saveCell(rowIndex: number, col: string) {
    const row = rows[rowIndex] as Record<string, unknown>;
    const whereCols = pkCols.length ? pkCols : Object.keys(row);
    const where = Object.fromEntries(whereCols.map((c) => [c, row[c]]));
    const value = coerceValue(editValue, colType(col));
    try {
      await api.sqlWrite({ workspace: workspaceId, op: "update", schema, table, set: { [col]: value }, where });
      toast.success("Updated");
      setEditing(null);
      fetchData(workspaceId, schema, table);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    }
  }
  const [filterText, setFilterText] = useState(p.filterVal ?? "");

  useEffect(() => {
    setPageParam({ page: 1, sortBy: undefined, sortDir: "asc", filterCol: undefined, filterVal: undefined });
    setFilterText("");
    fetchDescribe(workspaceId, schema, table);
    fetchData(workspaceId, schema, table);
  }, [workspaceId, schema, table, setPageParam, fetchData, fetchDescribe]);

  // Debounced filter input: local state → store param + fetch after 300ms.
  useEffect(() => {
    const t = setTimeout(() => {
      if ((p.filterVal ?? "") !== filterText) {
        setPageParam({ filterVal: filterText || undefined, page: 1 });
        fetchData(workspaceId, schema, table);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [filterText, p.filterVal, workspaceId, schema, table, setPageParam, fetchData]);

  function toggleSort(col: string) {
    if (p.sortBy !== col) {
      setPageParam({ sortBy: col, sortDir: "asc", page: 1 });
    } else if (p.sortDir === "asc") {
      setPageParam({ sortBy: col, sortDir: "desc", page: 1 });
    } else {
      setPageParam({ sortBy: undefined, sortDir: "asc", page: 1 });
    }
    fetchData(workspaceId, schema, table);
  }

  function setFilterCol(v: string) {
    setPageParam({ filterCol: v === "none" ? undefined : v, page: 1 });
    fetchData(workspaceId, schema, table);
  }
  function clearFilter() {
    setFilterText("");
    setPageParam({ filterVal: undefined, filterCol: undefined, page: 1 });
    fetchData(workspaceId, schema, table);
  }
  function setLimit(n: number) {
    setPageParam({ pageSize: n, page: 1 });
    fetchData(workspaceId, schema, table);
  }
  function goPage(next: number) {
    setPageParam({ page: next });
    fetchData(workspaceId, schema, table);
  }

  const selectedRows = [...selected].map((i) => rows[i]).filter(Boolean) as Record<string, unknown>[];
  function toggleRow(i: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i); else next.add(i);
      return next;
    });
  }
  function toggleAll(checked: boolean) {
    if (checked) setSelected(new Set(rows.map((_, i) => i)));
    else setSelected(new Set());
  }
  function openWrite(op: "insert" | "update" | "delete") {
    const where = selectedRows.length > 0 ? (selectedRows[0] as Record<string, unknown>) : undefined;
    open("sqlWrite", {
      workspaceId, schema, table, op,
      initialWhere: where,
      onSuccess: () => { setSelected(new Set()); fetchData(workspaceId, schema, table); },
    });
  }
  function openAddColumn() {
    open("sqlAddColumn", { workspaceId, schema, table, onSuccess: () => { fetchDescribe(workspaceId, schema, table); fetchData(workspaceId, schema, table); } });
  }
  function openRenameColumn(col: string) {
    open("sqlRenameColumn", { workspaceId, schema, table, from: col, onSuccess: () => { fetchDescribe(workspaceId, schema, table); fetchData(workspaceId, schema, table); } });
  }

  if (data.status === "error") return <p className="text-sm text-destructive">{data.error}</p>;

  const currPage = page?.page ?? p.page ?? 1;
  const pageCount = page?.pageCount ?? 1;

  return (
    <div className="flex h-full flex-col">
      <div className="sticky top-0 z-10 shrink-0 bg-background">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold">{schema}.{table}</h2>
        <Badge variant="secondary">{page?.total ?? 0} rows</Badge>
        <div className="ml-auto flex gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1"><PenLine className="size-3.5" /> Write</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => openWrite("insert")}>Insert row</DropdownMenuItem>
              <DropdownMenuItem onClick={() => openWrite("update")}>Update rows</DropdownMenuItem>
              <DropdownMenuItem className="text-destructive" onClick={() => openWrite("delete")}>Delete rows</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" size="sm" className="gap-1" onClick={openAddColumn}><Plus className="size-3.5" /> Column</Button>
          <ExportMenu csvUrl={exportUrl} jsonUrl={exportJson} />
        </div>
      </div>

      <div className="mt-3 flex shrink-0 flex-wrap items-center gap-2">
        <Select value={p.filterCol || "none"} onValueChange={setFilterCol}>
          <SelectTrigger className="w-44"><SelectValue placeholder="Filter column..." /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Filter column...</SelectItem>
            {cols.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
        <Input value={filterText} onChange={(e) => setFilterText(e.target.value)} placeholder="contains..." className="w-40" />
        {(filterText || p.filterCol) && <Button variant="ghost" size="sm" onClick={clearFilter}>Clear</Button>}
        <div className="ml-auto flex items-center gap-2 text-sm">
          <div className="flex items-center gap-1">
            <Button variant={mode === "grid" ? "default" : "outline"} size="icon-sm" className="px-2" aria-label="Grid view" onClick={() => setMode("grid")}><LayoutGrid className="size-4" /></Button>
            <Button variant={mode === "list" ? "default" : "outline"} size="icon-sm" className="px-2" aria-label="List view" onClick={() => setMode("list")}><List className="size-4" /></Button>
          </div>
          <LimitSelect value={p.pageSize ?? 100} onValueChange={setLimit} />
          <Pagination className="mx-0 w-auto justify-end">
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious href="#" text="Prev" aria-disabled={currPage <= 1} className={currPage <= 1 ? "pointer-events-none opacity-50" : undefined}
                  onClick={(e) => { e.preventDefault(); if (currPage > 1) goPage(currPage - 1); }} />
              </PaginationItem>
              <PaginationItem>
                <PaginationLink href="#" size="default" isActive onClick={(e) => e.preventDefault()}>Page {currPage} / {pageCount}</PaginationLink>
              </PaginationItem>
              <PaginationItem>
                <PaginationNext href="#" text="Next" aria-disabled={currPage >= pageCount} className={currPage >= pageCount ? "pointer-events-none opacity-50" : undefined}
                  onClick={(e) => { e.preventDefault(); if (currPage < pageCount) goPage(currPage + 1); }} />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
          <Button variant="outline" size="icon-sm" className="px-2" aria-label="Refresh" onClick={() => fetchData(workspaceId, schema, table)}><RefreshCw className="size-4" /></Button>
        </div>
      </div>
      </div>

      {data.status === "loading" && (mode !== "grid" || cols.length === 0) ? (
        <div className="mt-2 min-h-0 flex-1 overflow-auto">
          <SkeletonTable rows={3} cols={cols.length || 5} />        </div>
      ) : rows.length === 0 && data.status !== "loading" && mode === "list" ? (
        <div className="mt-3 min-h-0 flex-1"><NoData message="No rows" /></div>
      ) : mode === "list" ? (
        <div className="mt-3 min-h-0 flex-1 space-y-2 overflow-auto">
          {rows.map((row, i) => (
            <div key={i} className="flex items-start gap-2">
              <Checkbox className="mt-3" checked={selected.has(i)} onCheckedChange={() => toggleRow(i)} />
              <pre className="max-h-64 flex-1 overflow-auto border bg-muted p-3 font-mono text-xs">{JSON.stringify(row, null, 2)}</pre>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-2 min-h-0 flex-1 overflow-auto [&_[data-slot=table-container]]:overflow-visible">
          <Table className="border w-fit">
            <TableHeader className="sticky top-0 z-10 bg-muted/50">
              <TableRow>
                <TableHead className="min-w-8.5">
                  <Checkbox checked={rows.length > 0 && selected.size === rows.length} onCheckedChange={(c) => toggleAll(c === true)} />
                </TableHead>
                {cols.map((c) => (
                  <TableHead key={c} className="group w-50 min-w-50 max-w-50 truncate">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-muted-foreground font-normal truncate max-w-47 text-ellipsis">
                        <span className="cursor-text hover:underline" onClick={(e) => { e.stopPropagation(); openRenameColumn(c); }}>{c}</span>
                        <span className="ml-1 opacity-40">{colType(c)}</span>
                      </div>
                      <Button variant="ghost" size="icon-sm" className="h-5 w-5 p-0" onClick={(e) => { e.stopPropagation(); toggleSort(c); }}>
                        {p.sortBy === c ? (p.sortDir === "desc" ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />) : <ChevronsUpDown className="size-3.5 text-muted-foreground" />}
                      </Button>
                    </div>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.status === "loading" ? (
                Array.from({ length: 3 }).map((_, r) => (
                  <TableRow key={r}>
                    <TableCell className="w-8"><Skeleton className="h-4 w-4" /></TableCell>
                    {cols.map((c) => (
                      <TableCell key={c} className="w-50 min-w-50 max-w-50 truncate text-xs font-normal">
                        <Skeleton className="h-4 w-full" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              ) : displayRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={cols.length + 1} className="text-center text-muted-foreground">No rows</TableCell>
                </TableRow>
              ) : (
                displayRows.map(({ row, index: originalIndex }) => (
                <TableRow key={originalIndex}>
                  <TableCell className="w-8">
                    <Checkbox checked={selected.has(originalIndex)} onCheckedChange={() => toggleRow(originalIndex)} />
                  </TableCell>
                  {cols.map((c) => {
                    const v = row[c];
                    const isEditing = editing?.rowIndex === originalIndex && editing?.col === c;
                    return (
                      <TableCell key={c} className="w-50 min-w-50 max-w-50 truncate text-xs font-normal">
                        {isEditing ? (
                          <div className="flex items-center gap-1">
                            <Input className="h-7 text-xs" value={editValue} autoFocus
                              onChange={(e) => setEditValue(e.target.value)}
                              onKeyDown={(e) => { if (e.key === "Enter") saveCell(originalIndex, c); if (e.key === "Escape") setEditing(null); }} />
                            <Button variant="ghost" size="icon-sm" className="h-6 w-6 p-0" onClick={() => saveCell(originalIndex, c)}><Check className="size-3.5" /></Button>
                            <Button variant="ghost" size="icon-sm" className="h-6 w-6 p-0" onClick={() => setEditing(null)}><X className="size-3.5" /></Button>
                          </div>
                        ) : (
                          <span className="cursor-text" onClick={() => { setEditing({ rowIndex: originalIndex, col: c }); setEditValue(v === null || v === undefined ? "" : (typeof v === "object" ? JSON.stringify(v) : String(v))); }}>
                            {v === null || v === undefined ? <span className="text-muted-foreground">NULL</span> : cellText(v).slice(0, 200)}
                          </span>
                        )}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))
            )}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
