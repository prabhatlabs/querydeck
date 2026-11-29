import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, RefreshCw, LayoutGrid, List, PenLine } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useSqlExplorerStore } from "../../store/sqlExplorer";
import { useViewModeStore } from "../../store/viewMode";
import { useDialogStore } from "../../store/dialog";
import { NoData, LimitSelect, SkeletonTable, ExportMenu } from "@dbhub/ui";
import { Button } from "@dbhub/ui/components/ui/button";
import { Checkbox } from "@dbhub/ui/components/ui/checkbox";
import { Input } from "@dbhub/ui/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@dbhub/ui/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dbhub/ui/components/ui/table";
import { Badge } from "@dbhub/ui/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@dbhub/ui/components/ui/dropdown-menu";
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "@dbhub/ui/components/ui/pagination";
import type { SortDir } from "@dbhub/types";

function cellText(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export default function DataViewer({ workspaceId, schema, table, exportUrl, exportJson }: { workspaceId: string; schema: string; table: string; exportUrl: string; exportJson: string }) {
  const { data, setPageParam, fetchData } = useSqlExplorerStore(useShallow((s) => ({ data: s.data, setPageParam: s.setPageParam, fetchData: s.fetchData })));
  const { mode, setMode } = useViewModeStore(useShallow((s) => ({ mode: s.mode, setMode: s.setMode })));
  const open = useDialogStore((s) => s.open);
  const p = data.params;
  const page = data.page;
  const cols = page?.columns ?? [];
  const rows = page?.rows ?? [];
  const [selected, setSelected] = useState<Set<number>>(new Set());
  useEffect(() => { setSelected(new Set()); }, [page]);
  const [filterText, setFilterText] = useState(p.filterVal ?? "");

  useEffect(() => {
    setPageParam({ page: 1, sortBy: undefined, sortDir: "asc", filterCol: undefined, filterVal: undefined });
    setFilterText("");
    fetchData(workspaceId, schema, table);
  }, [workspaceId, schema, table, setPageParam, fetchData]);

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
    const sortDir: SortDir = p.sortBy === col && p.sortDir === "asc" ? "desc" : "asc";
    setPageParam({ sortBy: col, sortDir, page: 1 });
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

      {data.status === "loading" ? (
        <div className="mt-3 min-h-0 flex-1 overflow-auto border">
          <SkeletonTable rows={3} cols={cols.length || 6} />        </div>
      ) : rows.length === 0 ? (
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
        <div className="mt-3 min-h-0 flex-1 overflow-auto [&_[data-slot=table-container]]:overflow-visible">
          <Table className="border">
            <TableHeader className="sticky top-0 z-10 bg-muted/50">
              <TableRow>
                <TableHead className="w-8">
                  <Checkbox checked={rows.length > 0 && selected.size === rows.length} onCheckedChange={(c) => toggleAll(c === true)} />
                </TableHead>
                {cols.map((c) => (
                  <TableHead key={c} className="cursor-pointer" onClick={() => toggleSort(c)}>
                    <span className="inline-flex items-center gap-1">{c}{p.sortBy === c && (p.sortDir === "desc" ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />)}</span>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row, i) => (
                <TableRow key={i}>
                  <TableCell className="w-8">
                    <Checkbox checked={selected.has(i)} onCheckedChange={() => toggleRow(i)} />
                  </TableCell>
                  {cols.map((c) => {
                    const v = row[c];
                    return (
                      <TableCell key={c} className="max-w-xs truncate font-mono text-xs">
                        {v === null || v === undefined ? <span className="text-muted-foreground">NULL</span> : cellText(v).slice(0, 200)}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
