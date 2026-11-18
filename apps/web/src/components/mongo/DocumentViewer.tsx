import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useMongoBrowserStore } from "../../store/mongoBrowser";
import { exportMongoUrl } from "../../lib/api";
import { NoData, LimitSelect, SkeletonRows, ExportMenu } from "@dbhub/ui";
import DocumentCards from "./DocumentCard";
import { Button } from "@dbhub/ui/components/ui/button";
import { Input } from "@dbhub/ui/components/ui/input";
import { Label } from "@dbhub/ui/components/ui/label";
import { Badge } from "@dbhub/ui/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@dbhub/ui/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dbhub/ui/components/ui/table";

export default function DocumentViewer({ workspaceId, dbName, collection }: { workspaceId: string; dbName: string; collection: string }) {
  const store = useMongoBrowserStore();
  const [filterText, setFilterText] = useState("{}");
  const [sortText, setSortText] = useState("{}");
  const [view, setView] = useState("docs");

  useEffect(() => {
    store.fetchDescribe(workspaceId, dbName, collection);
    store.runFind(workspaceId, dbName, collection);
    store.fetchCount(workspaceId, dbName, collection);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, dbName, collection]);

  const data = store.findResult;
  const described = store.describe;
  const total = store.countResult ?? data?.total ?? 0;
  const pageSize = store.findParams.limit || 100;
  const page = Math.floor((store.findParams.skip || 0) / pageSize) + 1;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const docs: Record<string, unknown>[] = data?.documents ?? [];
  const hasFilter = filterText.trim() !== "" && filterText.trim() !== "{}";

  function setLimit(n: number) {
    store.setFindParam({ limit: n, skip: 0 });
    store.runFind(workspaceId, dbName, collection);
    store.fetchCount(workspaceId, dbName, collection);
  }

  function applyJson() {
    try {
      store.setFindParam({ filter: filterText, sort: sortText, skip: 0 });
      store.runFind(workspaceId, dbName, collection);
      store.fetchCount(workspaceId, dbName, collection);
    } catch (e: any) { alert(`Invalid JSON: ${e.message}`); }
  }

  const cols = docs.length ? Object.keys(docs[0]!).slice(0, 12) : [];

  return (
    <div className="flex h-full flex-col">
      <div className="sticky top-0 z-10 shrink-0 bg-background">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold">{dbName}.{collection}</h2>
        <Badge variant="secondary">{total} docs</Badge>
        {described?.indexes && described.indexes.length > 0 && <Badge variant="outline">{described.indexes.length} indexes</Badge>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <ExportMenu csvUrl={exportMongoUrl(workspaceId, dbName, collection, "csv")} jsonUrl={exportMongoUrl(workspaceId, dbName, collection, "json")} />
          <Tabs value={view} onValueChange={setView}>
            <TabsList>
              <TabsTrigger value="docs">Docs</TabsTrigger>
              <TabsTrigger value="json">JSON</TabsTrigger>
              <TabsTrigger value="table">Table</TabsTrigger>
            </TabsList>
          </Tabs>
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
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => { store.setFindParam({ skip: (page - 2) * pageSize }); store.runFind(workspaceId, dbName, collection); }}>Prev</Button>
          <span>Page {page} / {pageCount}</span>
          <Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => { store.setFindParam({ skip: page * pageSize }); store.runFind(workspaceId, dbName, collection); }}>Next</Button>
          <Button variant="outline" size="sm" className="px-2" aria-label="Refresh" onClick={() => { store.runFind(workspaceId, dbName, collection); store.fetchCount(workspaceId, dbName, collection); }}><RefreshCw className="size-4" /></Button>
        </div>
      </div>

      {store.status === "error" && <p className="mt-4 bg-destructive/10 p-3 text-sm text-destructive">{store.error}</p>}
      </div>

      <Tabs value={view} onValueChange={setView} className="mt-3 min-h-0 flex-1">
        <TabsContent value="docs" className="min-h-0 overflow-auto">
          {store.status === "loading" ? (
            <SkeletonRows rows={4} className="space-y-3" />
          ) : store.status !== "error" && (
            docs.length === 0
              ? <NoData message={hasFilter ? "No documents match." : "No documents."} />
              : <DocumentCards docs={docs} />
          )}
        </TabsContent>
        <TabsContent value="json" className="min-h-0 overflow-auto">
          {store.status === "loading" ? (
            <SkeletonRows rows={4} className="space-y-3" />
          ) : store.status !== "error" && (
            <div className="space-y-2">
              {docs.map((d, i) => <pre key={i} className="max-h-64 overflow-auto border bg-muted p-3 text-xs">{JSON.stringify(d, null, 2)}</pre>)}
              {docs.length === 0 && <NoData message={hasFilter ? "No documents match." : "No documents."} />}
            </div>
          )}
        </TabsContent>
        <TabsContent value="table" className="flex min-h-0 flex-col">
          {store.status === "loading" ? (
            <SkeletonRows rows={4} className="space-y-3" />
          ) : store.status !== "error" && (
            <>
              {docs.length === 0 && <NoData message="No documents." />}
              {docs.length > 0 && (
                <div className="min-h-0 flex-1 overflow-auto border [&_[data-slot=table-container]]:overflow-visible">
                  <Table>
                    <TableHeader className="sticky top-0 z-10 bg-muted/50"><TableRow>{cols.map((c) => <TableHead key={c}>{c}</TableHead>)}</TableRow></TableHeader>
                    <TableBody>
                      {docs.map((d, i) => <TableRow key={i}>{cols.map((c) => <TableCell key={c} className="max-w-xs truncate font-mono text-xs">{String((d as any)[c] ?? "NULL").slice(0, 120)}</TableCell>)}</TableRow>)}
                    </TableBody>
                  </Table>
                  <p className="p-2 text-xs text-muted-foreground">Columns inferred from the first document in this page — best-effort for schemaless data.</p>
                </div>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>

      {described && (
        <div className="mt-4 shrink-0">
          <h3 className="text-sm font-medium">Indexes</h3>
          {described.indexes.length > 0 ? (
            <div className="mt-1 flex flex-wrap gap-1">{described.indexes.map((idx: any) => <Badge key={idx.name} variant="outline">{idx.name}</Badge>)}</div>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">No indexes.</p>
          )}
        </div>
      )}
    </div>
  );
}
