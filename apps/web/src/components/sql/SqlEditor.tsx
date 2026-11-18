import { useRef, useState, useEffect } from "react";
import { TriangleAlert } from "lucide-react";
import { useSqlExplorerStore } from "../../store/sqlExplorer";
import { NoData, SkeletonRows } from "@dbhub/ui";
import { Button } from "@dbhub/ui/components/ui/button";
import { Badge } from "@dbhub/ui/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@dbhub/ui/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dbhub/ui/components/ui/table";

export default function SqlEditor({ workspaceId }: { workspaceId: string }) {
  const editorRef = useRef<any>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState("table");
  const [explain, setExplain] = useState(false);
  const store = useSqlExplorerStore();
  const result = store.queryResult;
  const running = store.status === "loading";

  useEffect(() => {
    let disposed = false;
    (async () => {
      const monaco = await import("monaco-editor");
      if (disposed || !mountRef.current) return;
      editorRef.current = monaco.editor.create(mountRef.current, {
        value: "SELECT * FROM information_schema.tables LIMIT 10;",
        language: "sql",
        theme: "vs-dark",
        minimap: { enabled: false },
      });
    })();
    return () => { disposed = true; editorRef.current?.dispose?.(); };
  }, []);

  const runQuery = () => store.runQuery(workspaceId, editorRef.current?.getValue() ?? "", explain);

  const mutating = result && (result.writes || /^\s*(insert|update|delete|drop|truncate|alter)/i.test(editorRef.current?.getValue() ?? ""));
  const explainAnalyze = /^\s*explain\s+analyze/i.test(editorRef.current?.getValue() ?? "");

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => runQuery()} disabled={running}>
          {running ? "Running..." : "Run"}
        </Button>
        <Button variant={explain ? "default" : "outline"} onClick={() => setExplain(!explain)}>
          EXPLAIN
        </Button>
        <span className="text-xs text-muted-foreground">Cancel via 30s timeout.</span>
        {mutating && <Badge variant="destructive" className="ml-auto gap-1"><TriangleAlert className="size-3.5" /> Destructive statement — best-effort warning</Badge>}
        {explainAnalyze && <Badge variant="destructive">EXPLAIN ANALYZE executes the query!</Badge>}
      </div>

      <div ref={mountRef} className="mt-3 overflow-hidden rounded-md border" style={{ height: 300 }} />

      {store.status === "error" && <p className="mt-3 rounded-md bg-destructive/10 p-3 text-sm text-destructive">{store.error}</p>}

      {running && !result && <SkeletonRows rows={5} className="mt-3" />}

      {result && (
        <div className="mt-4">
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <Badge variant="secondary">{result.duration_ms}ms</Badge>
            <Badge variant="secondary">{result.row_count} rows</Badge>
            <span>types: [{(result.types ?? []).join(", ")}]</span>
            {result.tables?.length > 0 && <span>tables: [{result.tables.join(", ")}]</span>}
            {result.warning && <span className="text-destructive">{result.warning}</span>}
          </div>
          <Tabs value={view} onValueChange={setView} className="mt-2">
            <TabsList>
              <TabsTrigger value="table">Table</TabsTrigger>
              <TabsTrigger value="json">JSON</TabsTrigger>
            </TabsList>
            <TabsContent value="table">
              {result.rows.length === 0 ? (
                <NoData message="No rows" />
              ) : result.columns?.length ? (
                <div className="overflow-auto rounded-md border">
                  <Table>
                    <TableHeader><TableRow>{result.columns.map((c: string) => <TableHead key={c}>{c}</TableHead>)}</TableRow></TableHeader>
                    <TableBody>
                      {result.rows.map((r: any, i: number) => (
                        <TableRow key={i}>{result.columns.map((c: string) => <TableCell key={c} className="max-w-xs truncate font-mono text-xs">{String(r[c] ?? "NULL").slice(0, 200)}</TableCell>)}</TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <pre className="max-h-96 overflow-auto rounded-md border bg-muted p-3 text-xs">{JSON.stringify(result.rows ?? result, null, 2)}</pre>
              )}
            </TabsContent>
            <TabsContent value="json">
              {result.rows.length === 0 ? (
                <NoData message="No rows" />
              ) : (
                <pre className="max-h-96 overflow-auto rounded-md border bg-muted p-3 text-xs">{JSON.stringify(result.rows ?? result, null, 2)}</pre>
              )}
            </TabsContent>
          </Tabs>
        </div>
      )}
    </div>
  );
}
