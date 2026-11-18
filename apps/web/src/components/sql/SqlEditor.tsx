import { useRef, useState, useEffect } from "react";
import { TriangleAlert } from "lucide-react";
import { useTheme } from "next-themes";
import { useShallow } from "zustand/react/shallow";
import type * as monaco from "monaco-editor";
import { useSqlExplorerStore } from "../../store/sqlExplorer";
import { NoData, SkeletonRows } from "@dbhub/ui";
import { Button } from "@dbhub/ui/components/ui/button";
import { Badge } from "@dbhub/ui/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@dbhub/ui/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dbhub/ui/components/ui/table";

function cellText(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export default function SqlEditor({ workspaceId }: { workspaceId: string }) {
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState("table");
  const [explain, setExplain] = useState(false);
  const { query, runQuery } = useSqlExplorerStore(useShallow((s) => ({ query: s.query, runQuery: s.runQuery })));
  const { resolvedTheme } = useTheme();
  const monacoTheme = resolvedTheme === "light" ? "light" : "vs-dark";

  const result = query.result;
  const explainResult = result && "analyze_executes" in result ? result : null;
  const queryResult = result && "writes" in result ? result : null;
  const running = query.status === "loading";

  useEffect(() => {
    let disposed = false;
    (async () => {
      const monaco = await import("monaco-editor");
      if (disposed || !mountRef.current) return;
      editorRef.current = monaco.editor.create(mountRef.current, {
        value: "SELECT * FROM information_schema.tables LIMIT 10;",
        language: "sql",
        theme: monacoTheme,
        minimap: { enabled: false },
      });
    })();
    return () => { disposed = true; editorRef.current?.dispose(); editorRef.current = null; };
    // Mount once; theme changes are applied via setTheme below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let live = true;
    import("monaco-editor").then((m) => { if (live) m.editor.setTheme(monacoTheme); });
    return () => { live = false; };
  }, [monacoTheme]);

  const run = () => runQuery(workspaceId, editorRef.current?.getValue() ?? "", explain);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={run} disabled={running}>
          {running ? "Running..." : "Run"}
        </Button>
        <Button variant={explain ? "default" : "outline"} onClick={() => setExplain(!explain)}>
          EXPLAIN
        </Button>
        <span className="text-xs text-muted-foreground">Cancel via 30s timeout.</span>
        {queryResult?.writes && <Badge variant="destructive" className="ml-auto gap-1"><TriangleAlert className="size-3.5" /> Destructive statement — server-confirmed write</Badge>}
        {explainResult?.analyze_executes && <Badge variant="destructive" className="ml-auto gap-1"><TriangleAlert className="size-3.5" /> EXPLAIN ANALYZE executes the query!</Badge>}
      </div>

      <div ref={mountRef} className="mt-3 h-[300px] overflow-hidden rounded-md border" />

      {query.status === "error" && <p className="mt-3 rounded-md bg-destructive/10 p-3 text-sm text-destructive">{query.error}</p>}

      {running && <SkeletonRows rows={5} className="mt-3" />}

      {explainResult && (
        <div className="mt-4">
          {explainResult.warning && <p className="text-sm text-destructive">{explainResult.warning}</p>}
          <pre className="mt-2 max-h-96 overflow-auto rounded-md border bg-muted p-3 font-mono text-xs">{JSON.stringify(explainResult.rows, null, 2)}</pre>
        </div>
      )}

      {queryResult && (
        <div className="mt-4">
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <Badge variant="secondary">{queryResult.duration_ms}ms</Badge>
            <Badge variant="secondary">{queryResult.row_count} rows</Badge>
            <span>types: [{queryResult.types.join(", ")}]</span>
            {queryResult.tables.length > 0 && <span>tables: [{queryResult.tables.join(", ")}]</span>}
            {queryResult.summary && <span>{queryResult.summary}</span>}
          </div>
          <Tabs value={view} onValueChange={setView} className="mt-2">
            <TabsList>
              <TabsTrigger value="table">Table</TabsTrigger>
              <TabsTrigger value="json">JSON</TabsTrigger>
            </TabsList>
            <TabsContent value="table">
              {queryResult.rows.length === 0 ? (
                <NoData message="No rows" />
              ) : queryResult.columns.length > 0 ? (
                <div className="overflow-auto rounded-md border">
                  <Table>
                    <TableHeader><TableRow>{queryResult.columns.map((c) => <TableHead key={c}>{c}</TableHead>)}</TableRow></TableHeader>
                    <TableBody>
                      {queryResult.rows.map((r, i) => {
                        const row = (typeof r === "object" && r !== null ? r : {}) as Record<string, unknown>;
                        return (
                          <TableRow key={i}>{queryResult.columns.map((c) => <TableCell key={c} className="max-w-xs truncate font-mono text-xs">{cellText(row[c]).slice(0, 200)}</TableCell>)}</TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <pre className="max-h-96 overflow-auto rounded-md border bg-muted p-3 font-mono text-xs">{JSON.stringify(queryResult.rows, null, 2)}</pre>
              )}
            </TabsContent>
            <TabsContent value="json">
              {queryResult.rows.length === 0 ? (
                <NoData message="No rows" />
              ) : (
                <pre className="max-h-96 overflow-auto rounded-md border bg-muted p-3 font-mono text-xs">{JSON.stringify(queryResult.rows, null, 2)}</pre>
              )}
            </TabsContent>
          </Tabs>
        </div>
      )}
    </div>
  );
}