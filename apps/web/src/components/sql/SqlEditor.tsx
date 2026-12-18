import { useRef, useState, useEffect } from "react";
import { TriangleAlert } from "lucide-react";
import { useTheme } from "next-themes";
import { useShallow } from "zustand/react/shallow";
import { toast } from "sonner";
import type * as monaco from "monaco-editor";
import {
  isSqlSavedViewDefinition,
  type AsyncStatus,
  type PageQuery,
  type PageResult,
  type ViewMode,
} from "@querydeck/types";
import { useSqlExplorerStore } from "../../store/sqlExplorer";
import { useDialogStore } from "../../store/dialog";
import { sortRows } from "../../lib/valueUtils";
import { sqlRowMenuItems } from "../../menus/rowMenu";
import { cellText, JsonViewer, SkeletonRows, StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@querydeck/ui/components/ui/tabs";
import TableDataBody from "./TableDataBody";

export default function SqlEditor({ workspaceId }: { workspaceId: string }) {
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const pendingSqlRef = useRef<string | null>(null);
  const [view, setView] = useState("table");
  const [explain, setExplain] = useState(false);
  const { query, runQuery } = useSqlExplorerStore(useShallow((s) => ({ query: s.query, runQuery: s.runQuery })));
  const openDialog = useDialogStore((s) => s.open);
  const { resolvedTheme } = useTheme();
  const monacoTheme = resolvedTheme === "light" ? "light" : "vs-dark";

  const result = query.result;
  const explainResult = result && "analyze_executes" in result ? result : null;
  const queryResult = result && "writes" in result ? result : null;
  const running = query.status === "loading";

  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<{ rowIndex: number; col: string } | null>(null);
  const [editValue, setEditValue] = useState("");
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);
  const [detailView, setDetailView] = useState<"json" | "form">("form");
  const [detailJson, setDetailJson] = useState("");
  const [detailFields, setDetailFields] = useState<Record<string, string>>({});
  const [detailPending, setDetailPending] = useState(false);
  const [sortCol, setSortCol] = useState<string | undefined>(undefined);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const cols = queryResult?.columns ?? [];
  const rawRows = (queryResult?.rows ?? []).map((r) =>
    typeof r === "object" && r !== null ? (r as Record<string, unknown>) : {},
  );
  const rows = sortRows(rawRows, sortCol, sortDir);
  const displayRows = rows.map((row, index) => ({ row, index }));
  const p: PageQuery = { page: 1, pageSize: rows.length || 100, sortBy: sortCol, sortDir };
  const data: { status: AsyncStatus; error: string | null; page: PageResult | null; params: PageQuery } = {
    status: running ? "loading" : query.status === "error" ? "error" : queryResult ? "success" : "idle",
    error: query.error ?? null,
    page: queryResult
      ? { rows, columns: cols, total: queryResult.row_count, page: 1, pageSize: rows.length || 100, pageCount: 1 }
      : null,
    params: p,
  };

  const toggleSort = (col: string) => {
    if (sortCol !== col) {
      setSortCol(col);
      setSortDir("asc");
    } else if (sortDir === "asc") setSortDir("desc");
    else setSortCol(undefined);
  };
  const toggleRow = (i: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  };
  const toggleAll = (checked: boolean) => {
    if (checked) setSelected(new Set(rows.map((_, i) => i)));
    else setSelected(new Set());
  };

  // Result rows are read-only: the menu only copies or re-sorts.
  const rowMenu = (ctx: { row: Record<string, unknown>; index: number; column: string | null }) => ({
    label: "Query result",
    items: sqlRowMenuItems(ctx, {
      onSortBy: (column) => toggleSort(column),
    }),
  });

  useEffect(() => {
    if (expandedIndex === null || expandedIndex < 0) return;
    const row = rows[expandedIndex];
    if (!row) return;
    setDetailJson(JSON.stringify(row, null, 2));
    const fields: Record<string, string> = {};
    for (const c of cols) {
      const v = row[c];
      fields[c] = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    }
    setDetailFields(fields);
  }, [expandedIndex, rows, cols]);

  useEffect(() => {
    let disposed = false;
    (async () => {
      const monaco = await import("monaco-editor");
      if (disposed || !mountRef.current) return;
      const pendingSql = pendingSqlRef.current;
      pendingSqlRef.current = null;
      editorRef.current = monaco.editor.create(mountRef.current, {
        value: pendingSql ?? "SELECT * FROM information_schema.tables LIMIT 10;",
        language: "sql",
        theme: monacoTheme,
        minimap: { enabled: false },
      });
    })();
    return () => {
      disposed = true;
      editorRef.current?.dispose();
      editorRef.current = null;
    };
    // Mount once; theme changes are applied via setTheme below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let live = true;
    import("monaco-editor").then((m) => {
      if (live) m.editor.setTheme(monacoTheme);
    });
    return () => {
      live = false;
    };
  }, [monacoTheme]);

  const run = () => runQuery(workspaceId, editorRef.current?.getValue() ?? "", explain);

  function saveAsView() {
    const sql = editorRef.current?.getValue() ?? "";
    if (!sql.trim()) {
      toast.error("Enter a SQL query before saving a view.");
      return;
    }
    openDialog("saveView", { workspaceId, definition: { sql } });
  }

  function openView() {
    openDialog("openView", {
      workspaceId,
      onSelect: (definition) => {
        if (!isSqlSavedViewDefinition(definition)) return;
        if (editorRef.current) editorRef.current.setValue(definition.sql);
        else pendingSqlRef.current = definition.sql;
      },
    });
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={run} disabled={running}>
          {running ? "Running..." : "Run"}
        </Button>
        <Button variant={explain ? "default" : "outline"} onClick={() => setExplain(!explain)}>
          EXPLAIN
        </Button>
        <Button variant="outline" onClick={openView}>
          Open view
        </Button>
        <Button variant="outline" onClick={saveAsView}>
          Save as view
        </Button>
        <span className="text-xs text-muted-foreground">Cancel via 30s timeout.</span>
        {queryResult?.writes && (
          <Badge variant="destructive" className="ml-auto gap-1">
            <TriangleAlert className="size-3.5" /> Destructive statement — server-confirmed write
          </Badge>
        )}
        {explainResult?.analyze_executes && (
          <Badge variant="destructive" className="ml-auto gap-1">
            <TriangleAlert className="size-3.5" /> EXPLAIN ANALYZE executes the query!
          </Badge>
        )}
      </div>

      <div ref={mountRef} className="mt-3 h-75 overflow-hidden border" />

      {query.status === "error" && <StateMessage variant="error" title={query.error} className="mt-3" />}

      {running && <SkeletonRows rows={5} className="mt-3" />}

      {explainResult && (
        <div className="mt-4">
          {explainResult.warning && <p className="text-sm text-destructive">{explainResult.warning}</p>}
          <JsonViewer value={explainResult.rows} bordered className="mt-2" />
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
                <StateMessage variant="empty" bordered title="No rows" />
              ) : queryResult.columns.length > 0 ? (
                <TableDataBody
                  data={data}
                  mode="grid"
                  cols={cols}
                  rows={rows}
                  displayRows={displayRows}
                  selected={selected}
                  toggleRow={toggleRow}
                  toggleAll={toggleAll}
                  editing={null}
                  setEditing={() => {}}
                  onBeginEdit={() => {}}
                  editValue=""
                  setEditValue={() => {}}
                  saveCell={async () => {}}
                  colType={() => "text"}
                  expandedIndex={expandedIndex}
                  setExpandedIndex={setExpandedIndex}
                  openEditColumn={() => {}}
                  openAddColumn={() => {}}
                  p={p}
                  toggleSort={toggleSort}
                  detailView={detailView}
                  setDetailView={setDetailView}
                  detailJson={detailJson}
                  setDetailJson={setDetailJson}
                  detailFields={detailFields}
                  setDetailFields={setDetailFields}
                  detailPending={detailPending}
                  saveDetailJson={async () => {}}
                  saveDetailForm={async () => {}}
                  rowMenu={rowMenu}
                  containerClassName="mt-2 min-h-96"
                />
              ) : (
                <JsonViewer value={queryResult.rows} bordered />
              )}
            </TabsContent>
            <TabsContent value="json">
              {queryResult.rows.length === 0 ? (
                <StateMessage variant="empty" bordered title="No rows" />
              ) : (
                <JsonViewer value={queryResult.rows} bordered />
              )}
            </TabsContent>
          </Tabs>
        </div>
      )}
    </div>
  );
}
