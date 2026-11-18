import { useEffect } from "react";
import { ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { useSqlExplorerStore } from "../../store/sqlExplorer";
import { NoData, LimitSelect, SkeletonTable, ExportMenu } from "@dbhub/ui";
import { Button } from "@dbhub/ui/components/ui/button";
import { Input } from "@dbhub/ui/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@dbhub/ui/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dbhub/ui/components/ui/table";
import { Badge } from "@dbhub/ui/components/ui/badge";

export default function DataViewer({ workspaceId, schema, table, exportUrl, exportJson }: { workspaceId: string; schema: string; table: string; exportUrl: string; exportJson: string }) {
  const store = useSqlExplorerStore();
  const data = store.page;
  const cols = data?.columns ?? [];
  const rows = data?.rows ?? [];
  const p = store.pageParams;

  useEffect(() => {
    store.setPageParam({ page: 1, sortBy: undefined, sortDir: "asc", filterCol: undefined, filterVal: undefined });
    store.fetchData(workspaceId, schema, table);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, schema, table]);

  function toggleSort(col: string) {
    const nextSortBy = p.sortBy === col ? col : col;
    const nextDesc = p.sortBy === col && p.sortDir === "asc" ? false : p.sortBy === col ? true : false;
    // simpler: toggle
    let sortDir: "asc" | "desc" = "asc";
    if (p.sortBy === col) sortDir = p.sortDir === "asc" ? "desc" : "asc";
    store.setPageParam({ sortBy: col, sortDir, page: 1 });
    store.fetchData(workspaceId, schema, table);
  }

  function setFilterCol(v: string) {
    store.setPageParam({ filterCol: v === "none" ? undefined : v, page: 1 });
    store.fetchData(workspaceId, schema, table);
  }
  function setFilterVal(v: string) {
    store.setPageParam({ filterVal: v || undefined, page: 1 });
    store.fetchData(workspaceId, schema, table);
  }
  function setLimit(n: number) {
    store.setPageParam({ pageSize: n, page: 1 });
    store.fetchData(workspaceId, schema, table);
  }
  function goPage(next: number) {
    store.setPageParam({ page: next });
    store.fetchData(workspaceId, schema, table);
  }

  if (store.status === "error") return <p className="text-sm text-destructive">{store.error}</p>;

  return (
    <div className="flex h-full flex-col">
      <div className="sticky top-0 z-10 shrink-0 bg-background">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold">{schema}.{table}</h2>
        <Badge variant="secondary">{data?.total ?? 0} rows</Badge>
        <div className="ml-auto flex gap-2">
          <ExportMenu csvUrl={exportUrl} jsonUrl={exportJson} />
        </div>
      </div>

      <div className="mt-3 flex shrink-0 flex-wrap items-center gap-2">
        <Select value={p.filterCol || "none"} onValueChange={setFilterCol}>
          <SelectTrigger className="w-44"><SelectValue placeholder="Filter column..." /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Filter column...</SelectItem>
            {cols.map((c: string) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
        <Input value={p.filterVal ?? ""} onChange={(e) => setFilterVal(e.target.value)} placeholder="contains..." className="w-40" />
        {p.filterVal && <Button variant="ghost" size="sm" onClick={() => { store.setPageParam({ filterVal: undefined, filterCol: undefined }); store.fetchData(workspaceId, schema, table); }}>Clear</Button>}
        <div className="ml-auto flex items-center gap-2 text-sm">
          <LimitSelect value={p.pageSize} onValueChange={setLimit} />
          <Button variant="outline" size="sm" disabled={(data?.page ?? 1) <= 1} onClick={() => goPage((data?.page ?? 1) - 1)}>Prev</Button>
          <span>Page {data?.page ?? 1} / {data?.pageCount ?? 1}</span>
          <Button variant="outline" size="sm" disabled={(data?.page ?? 1) >= (data?.pageCount ?? 1)} onClick={() => goPage((data?.page ?? 1) + 1)}>Next</Button>
          <Button variant="outline" size="sm" className="px-2" aria-label="Refresh" onClick={() => store.fetchData(workspaceId, schema, table)}><RefreshCw className="size-4" /></Button>
        </div>
      </div>
      </div>

      {store.status === "loading" ? (
        <div className="mt-3 min-h-0 flex-1 overflow-auto border">
          <SkeletonTable rows={8} cols={cols.length || 6} />
        </div>
      ) : rows.length === 0 ? (
        <div className="mt-3 min-h-0 flex-1"><NoData message="No rows" /></div>
      ) : (
        <div className="mt-3 min-h-0 flex-1 overflow-auto border [&_[data-slot=table-container]]:overflow-visible">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-muted/50">
              <TableRow>
                {cols.map((c: string) => (
                  <TableHead key={c} className="cursor-pointer" onClick={() => toggleSort(c)}>
                    <span className="inline-flex items-center gap-1">{c}{p.sortBy === c && (p.sortDir === "desc" ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />)}</span>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row: any, i: number) => (
                <TableRow key={i}>
                  {cols.map((c: string) => (
                    <TableCell key={c} className="max-w-xs truncate font-mono text-xs">
                      {row[c] === null || row[c] === undefined ? <span className="text-muted-foreground">NULL</span> : String(row[c]).slice(0, 200)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
