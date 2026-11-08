import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { Button } from "@dbhub/ui/components/ui/button";
import { Input } from "@dbhub/ui/components/ui/input";
import { Label } from "@dbhub/ui/components/ui/label";
import { Badge } from "@dbhub/ui/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@dbhub/ui/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dbhub/ui/components/ui/table";

export default function DocumentViewer({ workspaceId, dbName, collection }: { workspaceId: string; dbName: string; collection: string }) {
  const [page, setPage] = useState(1);
  const [filterText, setFilterText] = useState("{}");
  const [sortText, setSortText] = useState("{}");
  const [view, setView] = useState("json");
  const [filter, setFilter] = useState<Record<string, unknown>>({});
  const [sort, setSort] = useState<Record<string, 1 | -1>>({});
  const pageSize = 20;

  const { data: described } = useQuery({ queryKey: ["mongo-desc", workspaceId, dbName, collection], queryFn: () => api.mongoDescribe(workspaceId, dbName, collection) });
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["mongo-find", workspaceId, dbName, collection, page, filter, sort],
    queryFn: () => api.mongoFind({ workspace: workspaceId, db: dbName, collection, filter, sort, limit: pageSize, skip: (page - 1) * pageSize }),
  });
  const { data: counted } = useQuery({ queryKey: ["mongo-count", workspaceId, dbName, collection, filter], queryFn: () => api.mongoCount({ workspace: workspaceId, db: dbName, collection, filter }) });

  const total = counted?.count ?? data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const docs: Record<string, unknown>[] = data?.documents ?? [];

  function applyJson() {
    try { setFilter(JSON.parse(filterText || "{}")); setSort(JSON.parse(sortText || "{}")); setPage(1); refetch(); }
    catch (e: any) { alert(`Invalid JSON: ${e.message}`); }
  }

  const cols = docs.length ? Object.keys(docs[0]!).slice(0, 12) : [];

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold">{dbName}.{collection}</h2>
        <Badge variant="secondary">{total} docs</Badge>
        {described?.indexes?.length > 0 && <Badge variant="outline">{described.indexes.length} indexes</Badge>}
        <div className="ml-auto">
          <Tabs value={view} onValueChange={setView}>
            <TabsList>
              <TabsTrigger value="json">JSON</TabsTrigger>
              <TabsTrigger value="table">Table</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="space-y-2">
          <Label htmlFor="dv-filter">Filter (JSON)</Label>
          <Input id="dv-filter" value={filterText} onChange={(e) => setFilterText(e.target.value)} placeholder='{"name":"user_1"}' className="font-mono text-xs" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="dv-sort">Sort (JSON)</Label>
          <Input id="dv-sort" value={sortText} onChange={(e) => setSortText(e.target.value)} placeholder='{"created_at":-1}' className="font-mono text-xs" />
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <Button size="sm" onClick={applyJson}>Apply</Button>
        <div className="ml-auto flex items-center gap-2 text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</Button>
          <span>Page {page} / {pageCount}</span>
          <Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      </div>

      {isLoading && <p className="mt-4 text-sm text-muted-foreground">Loading documents...</p>}
      {error && <p className="mt-4 rounded-md bg-destructive/10 p-3 text-sm text-destructive">{String((error as Error).message)}</p>}

      <Tabs value={view} onValueChange={setView} className="mt-3">
        <TabsContent value="json">
          {!isLoading && !error && (
            <div className="space-y-2">
              {docs.map((d, i) => <pre key={i} className="max-h-64 overflow-auto rounded-md border bg-muted p-3 text-xs">{JSON.stringify(d, null, 2)}</pre>)}
              {docs.length === 0 && <p className="text-sm text-muted-foreground">No documents match.</p>}
            </div>
          )}
        </TabsContent>
        <TabsContent value="table">
          {docs.length > 0 && (
            <div className="overflow-auto rounded-md border">
              <Table>
                <TableHeader><TableRow>{cols.map((c) => <TableHead key={c}>{c}</TableHead>)}</TableRow></TableHeader>
                <TableBody>
                  {docs.map((d, i) => <TableRow key={i}>{cols.map((c) => <TableCell key={c} className="max-w-xs truncate font-mono text-xs">{String((d as any)[c] ?? "NULL").slice(0, 120)}</TableCell>)}</TableRow>)}
                </TableBody>
              </Table>
              <p className="p-2 text-xs text-muted-foreground">Columns inferred from the first document in this page — best-effort for schemaless data.</p>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {described?.indexes && (
        <div className="mt-4">
          <h3 className="text-sm font-medium">Indexes</h3>
          <div className="mt-1 flex flex-wrap gap-1">{described.indexes.map((idx: any) => <Badge key={idx.name} variant="outline">{idx.name}</Badge>)}</div>
        </div>
      )}
    </div>
  );
}
