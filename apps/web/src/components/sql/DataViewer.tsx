import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { Button } from "@dbhub/ui/components/ui/button";
import { Input } from "@dbhub/ui/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@dbhub/ui/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dbhub/ui/components/ui/table";
import { Badge } from "@dbhub/ui/components/ui/badge";

export default function DataViewer({ workspaceId, schema, table, exportUrl, exportJson }: { workspaceId: string; schema: string; table: string; exportUrl: string; exportJson: string }) {
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<{ id: string; desc: boolean } | undefined>();
  const [filterCol, setFilterCol] = useState("");
  const [filterVal, setFilterVal] = useState("");
  const pageSize = 50;

  const { data, isLoading, error } = useQuery({
    queryKey: ["data", workspaceId, schema, table, page, sort, filterCol, filterVal],
    queryFn: () => api.data(workspaceId, schema, table, page, pageSize, sort?.id, sort?.desc ? "desc" : "asc", filterCol || undefined, filterVal || undefined),
  });

  const cols = data?.columns ?? [];
  const rows = data?.rows ?? [];

  function toggleSort(col: string) {
    if (sort?.id === col) setSort({ id: col, desc: !sort.desc });
    else setSort({ id: col, desc: false });
    setPage(1);
  }

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading {schema}.{table}...</p>;
  if (error) return <p className="text-sm text-destructive">{String((error as Error).message)}</p>;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold">{schema}.{table}</h2>
        <Badge variant="secondary">{data?.total ?? 0} rows</Badge>
        <div className="ml-auto flex gap-2">
          <Button asChild variant="outline" size="sm"><a href={exportUrl} download>CSV</a></Button>
          <Button asChild variant="outline" size="sm"><a href={exportJson} download>JSON</a></Button>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <Select value={filterCol || "none"} onValueChange={(v) => { setFilterCol(v === "none" ? "" : v); setPage(1); }}>
          <SelectTrigger className="w-44"><SelectValue placeholder="Filter column..." /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Filter column...</SelectItem>
            {cols.map((c: string) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
        <Input value={filterVal} onChange={(e) => { setFilterVal(e.target.value); setPage(1); }} placeholder="contains..." className="w-40" />
        {filterVal && <Button variant="ghost" size="sm" onClick={() => { setFilterVal(""); setFilterCol(""); }}>Clear</Button>}
        <div className="ml-auto flex items-center gap-2 text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</Button>
          <span>Page {data?.page ?? 1} / {data?.pageCount ?? 1}</span>
          <Button variant="outline" size="sm" disabled={page >= (data?.pageCount ?? 1)} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      </div>

      <div className="mt-3 overflow-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              {cols.map((c: string) => (
                <TableHead key={c} className="cursor-pointer" onClick={() => toggleSort(c)}>
                  {c}{sort?.id === c ? (sort.desc ? " ▼" : " ▲") : ""}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row: Record<string, unknown>, i: number) => (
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
      <p className="mt-2 text-xs text-muted-foreground">Click headers to sort. Server-side pagination ({pageSize}/page).</p>
    </div>
  );
}
