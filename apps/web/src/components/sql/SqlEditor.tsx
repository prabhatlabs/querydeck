import { useRef, useState, useEffect } from "react";
import { AlignLeft, Download, Plus, TriangleAlert, X } from "lucide-react";
import { useTheme } from "next-themes";
import { useShallow } from "zustand/react/shallow";
import { toast } from "sonner";
import type * as monaco from "monaco-editor";
import {
  isSqlSavedQueryDefinition,
  isSqlSavedViewDefinition,
  type AsyncStatus,
  type PageQuery,
  type PageResult,
  type SavedQueryDefinition,
  type SqlClassifyResponse,
  type ViewMode,
} from "@querydeck/types";
import { useSqlExplorerStore } from "../../store/sqlExplorer";
import { useDialogStore } from "../../store/dialog";
import { api } from "../../lib/api";
import {
  activeTab,
  addTab as addTabState,
  closeTab as closeTabState,
  loadTabs,
  saveTabs,
  switchTo,
  withActiveSql,
  type SqlTabState,
} from "../../lib/sqlTabs";
import { sortRows } from "../../lib/valueUtils";
import { formatSql } from "../../lib/sqlFormat";
import { sqlCompletions, trailingQualifier } from "../../lib/sqlCompletion";
import { statementAtCursor } from "../../lib/sqlStatements";
import { activeColumnFilters, filterResultRows } from "../../lib/resultFilter";
import { downloadResult } from "../../lib/resultExport";
import { sqlRowMenuItems } from "../../menus/rowMenu";
import { cellText, JsonViewer, SkeletonRows, StateMessage, TruncationNotice } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@querydeck/ui/components/ui/tabs";
import TableDataBody from "./TableDataBody";
import SqlHistoryPanel from "./SqlHistoryPanel";
import { SavedQueriesPanel } from "../common/SavedQueriesPanel";
import ExplainPlan from "../common/ExplainPlan";

export default function SqlEditor({ workspaceId }: { workspaceId: string }) {
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const pendingSqlRef = useRef<string | null>(null);
  const runRef = useRef<() => void>(() => {});
  const completionRef = useRef<import("@querydeck/types").SqlCompletionResponse>([]);
  const [view, setView] = useState("table");
  const [explain, setExplain] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  const [savedNonce, setSavedNonce] = useState(0);
  const [tabState, setTabState] = useState<SqlTabState>(() => loadTabs(workspaceId));
  // Event handlers read the latest tabs without re-binding Monaco callbacks.
  const tabStateRef = useRef(tabState);
  useEffect(() => {
    tabStateRef.current = tabState;
  }, [tabState]);
  const { query, runQuery, runTransaction, cancelQuery, resumeQuery } = useSqlExplorerStore(
    useShallow((s) => ({
      query: s.query,
      runQuery: s.runQuery,
      runTransaction: s.runTransaction,
      cancelQuery: s.cancelQuery,
      resumeQuery: s.resumeQuery,
    })),
  );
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
  const [colFilters, setColFilters] = useState<Record<string, string>>({});

  // Column filters belong to one result set; a new run starts clean.
  useEffect(() => {
    setColFilters({});
  }, [result]);

  const cols = queryResult?.columns ?? [];
  const rawRows = (queryResult?.rows ?? []).map((r) =>
    typeof r === "object" && r !== null ? (r as Record<string, unknown>) : {},
  );
  const filteredRows = filterResultRows(rawRows, colFilters);
  const rows = sortRows(filteredRows, sortCol, sortDir);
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

  // Schema/table/column metadata for autocomplete; refreshed per workspace.
  useEffect(() => {
    let live = true;
    api
      .sqlCompletion(workspaceId)
      .then((data) => {
        if (live) completionRef.current = data ?? [];
      })
      .catch(() => {
        if (live) completionRef.current = [];
      });
    return () => {
      live = false;
    };
  }, [workspaceId]);

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let sub: monaco.IDisposable | null = null;
    let completionProvider: monaco.IDisposable | null = null;
    (async () => {
      const monaco = await import("monaco-editor");
      if (disposed || !mountRef.current) return;
      const pendingSql = pendingSqlRef.current;
      pendingSqlRef.current = null;
      const editor = monaco.editor.create(mountRef.current, {
        value: pendingSql ?? activeTab(tabState).sql,
        language: "sql",
        theme: monacoTheme,
        minimap: { enabled: false },
      });
      editorRef.current = editor;
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => runRef.current());
      // Debounced: keep the active tab's buffer (and its label) in sync while typing.
      sub = editor.onDidChangeModelContent(() => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          const value = editorRef.current?.getValue() ?? "";
          setTabState((prev) => withActiveSql(prev, value));
        }, 400);
      });
      completionProvider = monaco.languages.registerCompletionItemProvider("sql", {
        triggerCharacters: [".", " "],
        provideCompletionItems(model, position) {
          const textBefore = model.getValueInRange({
            startLineNumber: 1,
            startColumn: 1,
            endLineNumber: position.lineNumber,
            endColumn: position.column,
          });
          const word = model.getWordUntilPosition(position);
          const range = {
            startLineNumber: position.lineNumber,
            endLineNumber: position.lineNumber,
            startColumn: word.startColumn,
            endColumn: word.endColumn,
          };
          const kinds = {
            schema: monaco.languages.CompletionItemKind.Module,
            table: monaco.languages.CompletionItemKind.Struct,
            column: monaco.languages.CompletionItemKind.Field,
            keyword: monaco.languages.CompletionItemKind.Keyword,
            function: monaco.languages.CompletionItemKind.Function,
          };
          return {
            suggestions: sqlCompletions(completionRef.current, trailingQualifier(textBefore)).map((s) => ({
              label: s.label,
              kind: kinds[s.kind],
              detail: s.detail,
              insertText: s.label,
              range,
            })),
          };
        },
      });
    })();
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      sub?.dispose();
      completionProvider?.dispose();
      editorRef.current?.dispose();
      editorRef.current = null;
    };
    // Mount once; theme changes are applied via setTheme below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tabs are per workspace and persisted in the browser. The ref (not the
  // workspaceId prop) selects the key so a workspace switch can never write the
  // old workspace's tabs under the new one before the reload below runs.
  const tabsWorkspaceRef = useRef(workspaceId);
  useEffect(() => {
    saveTabs(tabsWorkspaceRef.current, tabState);
  }, [tabState]);

  // Workspace switch reuses this editor instance: flush the old workspace,
  // then load the new one's tabs into the same Monaco editor.
  useEffect(() => {
    if (tabsWorkspaceRef.current === workspaceId) return;
    const oldWorkspace = tabsWorkspaceRef.current;
    const oldValue = editorRef.current?.getValue();
    if (oldValue !== undefined) saveTabs(oldWorkspace, withActiveSql(tabStateRef.current, oldValue));
    tabsWorkspaceRef.current = workspaceId;
    const loaded = loadTabs(workspaceId);
    setTabState(loaded);
    const sql = activeTab(loaded).sql;
    if (editorRef.current) editorRef.current.setValue(sql);
    else pendingSqlRef.current = sql;
  }, [workspaceId]);

  function applyTabState(next: SqlTabState) {
    setTabState(next);
    const sql = activeTab(next).sql;
    if (editorRef.current) {
      if (editorRef.current.getValue() !== sql) editorRef.current.setValue(sql);
    } else {
      pendingSqlRef.current = sql;
    }
  }

  const currentSql = () => editorRef.current?.getValue() ?? activeTab(tabStateRef.current).sql;

  function switchTab(id: string) {
    const next = switchTo(tabStateRef.current, id, currentSql());
    if (next !== tabStateRef.current) applyTabState(next);
  }

  function addTab() {
    applyTabState(addTabState(tabStateRef.current, currentSql()));
  }

  function closeTab(id: string) {
    const saved = withActiveSql(tabStateRef.current, currentSql());
    const next = closeTabState(saved, id);
    if (next !== saved) applyTabState(next);
  }

  function loadSql(sql: string) {
    if (!editorRef.current) {
      pendingSqlRef.current = sql;
      return;
    }
    editorRef.current.setValue(sql);
    editorRef.current.focus();
    setTabState((prev) => withActiveSql(prev, sql));
  }

  // Run only the selected text when there is a selection.
  function selectedSql(): string | null {
    const editor = editorRef.current;
    if (!editor) return null;
    const selection = editor.getSelection();
    if (!selection || selection.isEmpty()) return null;
    const text = editor.getModel()?.getValueInRange(selection) ?? "";
    return text.trim() ? text : null;
  }

  // Otherwise run the statement the cursor is in (quote/comment aware).
  function statementUnderCursor(): string | null {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const position = editor?.getPosition();
    if (!editor || !model || !position) return null;
    return statementAtCursor(model.getValue(), model.getOffsetAt(position));
  }

  useEffect(() => {
    let live = true;
    import("monaco-editor").then((m) => {
      if (live) m.editor.setTheme(monacoTheme);
    });
    return () => {
      live = false;
    };
  }, [monacoTheme]);

  // Best-effort pre-run warning: classify first, confirm when the statement can
  // modify data (or executes via EXPLAIN ANALYZE). The server remains the gate.
  async function confirmAndRun(
    sql: string,
    shouldConfirm: (cls: SqlClassifyResponse) => boolean,
    action: () => Promise<void>,
  ) {
    try {
      const cls = await api.sqlClassify({ sql });
      if (shouldConfirm(cls)) {
        openDialog("confirm", {
          title: cls.explainAnalyze ? "EXPLAIN ANALYZE executes this statement" : "This statement modifies data",
          description: [
            `Types: ${cls.types.join(", ")}`,
            cls.tables.length > 0 ? `Tables: ${cls.tables.join(", ")}` : null,
          ]
            .filter(Boolean)
            .join(" · "),
          confirmLabel: "Run anyway",
          destructive: true,
          onConfirm: action,
        });
        return;
      }
    } catch {
      // Parse errors are reported by the server when the query runs.
    }
    await action();
  }

  const run = async () => {
    const sql = selectedSql() ?? statementUnderCursor() ?? editorRef.current?.getValue() ?? "";
    if (!sql.trim()) return;
    await confirmAndRun(sql, (cls) => cls.explainAnalyze || (!explain && cls.writes), () =>
      runQuery(workspaceId, sql, explain),
    );
  };
  runRef.current = () => {
    if (!running) void run();
  };

  // The whole script (or the selection) runs atomically on the server.
  const runInTransaction = async () => {
    const sql = selectedSql() ?? editorRef.current?.getValue() ?? "";
    if (!sql.trim()) return;
    await confirmAndRun(sql, (cls) => cls.writes, () => runTransaction(workspaceId, sql));
  };

  function formatEditorSql() {
    const editor = editorRef.current;
    if (!editor) return;
    const sql = editor.getValue();
    if (!sql.trim()) return;
    try {
      const formatted = formatSql(sql);
      editor.setValue(formatted);
      setTabState((prev) => withActiveSql(prev, formatted));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not format SQL");
    }
  }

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
        if (editorRef.current) {
          editorRef.current.setValue(definition.sql);
          setTabState((prev) => withActiveSql(prev, definition.sql));
        } else pendingSqlRef.current = definition.sql;
      },
    });
  }

  function saveQuery() {
    const sql = editorRef.current?.getValue() ?? "";
    if (!sql.trim()) {
      toast.error("Enter a SQL query before saving it.");
      return;
    }
    openDialog("saveQuery", {
      workspaceId,
      definition: { sql },
      onSaved: () => setSavedNonce((n) => n + 1),
    });
  }

  function loadSavedQuery(definition: SavedQueryDefinition) {
    if (!isSqlSavedQueryDefinition(definition)) return;
    if (editorRef.current) {
      editorRef.current.setValue(definition.sql);
      setTabState((prev) => withActiveSql(prev, definition.sql));
    } else {
      pendingSqlRef.current = definition.sql;
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={run} disabled={running} title="Run selection, statement under cursor, or all (Ctrl/Cmd+Enter)">
          {running ? "Running..." : "Run"}
        </Button>
        <Button
          variant="outline"
          onClick={() => void runInTransaction()}
          disabled={running}
          title="Run the selection or whole script in one transaction (all statements commit or roll back)"
        >
          Run in transaction
        </Button>
        {running && (
          <Button variant="destructive" onClick={() => void cancelQuery()}>
            Cancel
          </Button>
        )}
        <Button variant="outline" onClick={formatEditorSql} title="Format SQL">
          <AlignLeft className="size-3.5" /> Format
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
        <Button variant="outline" onClick={() => setHistoryOpen((open) => !open)}>
          History
        </Button>
        <Button variant={savedOpen ? "default" : "outline"} onClick={() => setSavedOpen((open) => !open)}>
          Saved
        </Button>
        <Button variant="outline" onClick={saveQuery}>
          Save query
        </Button>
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

      <SqlHistoryPanel workspaceId={workspaceId} open={historyOpen} onLoad={loadSql} />
      <SavedQueriesPanel
        workspaceId={workspaceId}
        engine="postgres"
        open={savedOpen}
        refreshToken={savedNonce}
        onLoad={loadSavedQuery}
      />

      <div className="mt-3 flex flex-wrap items-center gap-1">
        {tabState.tabs.map((tab) => (
          <div
            key={tab.id}
            className={`flex items-center gap-1 border px-2 py-1 text-xs ${
              tab.id === tabState.activeId
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-muted"
            }`}
          >
            <button
              type="button"
              className="max-w-40 truncate"
              title={tab.title}
              onClick={() => switchTab(tab.id)}
            >
              {tab.title}
            </button>
            <button
              type="button"
              aria-label={`Close ${tab.title}`}
              className="opacity-60 hover:opacity-100"
              onClick={() => closeTab(tab.id)}
            >
              <X className="size-3" />
            </button>
          </div>
        ))}
        <Button variant="ghost" size="icon-sm" aria-label="New tab" onClick={addTab}>
          <Plus className="size-3.5" />
        </Button>
      </div>

      <div ref={mountRef} className="mt-3 h-75 overflow-hidden border" />

      {query.status === "error" && <StateMessage variant="error" title={query.error} className="mt-3" />}

      {running && <SkeletonRows rows={5} className="mt-3" />}

      {explainResult && (
        <div className="mt-4">
          {explainResult.warning && <p className="text-sm text-destructive">{explainResult.warning}</p>}
          <ExplainPlan engine="postgres" plan={explainResult.rows} />
        </div>
      )}

      {queryResult && (
        <div className="mt-4">
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <Badge variant="secondary">{queryResult.duration_ms}ms</Badge>
            <Badge variant="secondary">{queryResult.row_count} rows</Badge>
            {activeColumnFilters(colFilters).length > 0 && (
              <Badge variant="outline">
                {rows.length}/{rawRows.length} shown
              </Badge>
            )}
            <span>types: [{queryResult.types.join(", ")}]</span>
            {queryResult.tables.length > 0 && <span>tables: [{queryResult.tables.join(", ")}]</span>}
            {queryResult.summary && <span>{queryResult.summary}</span>}
            {activeColumnFilters(colFilters).length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setColFilters({})}>
                Clear filters
              </Button>
            )}
            {cols.length > 0 && rawRows.length > 0 && (
              <span className="ml-auto flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => downloadResult(rows, cols, "csv", `${workspaceId}-query`)}
                >
                  <Download className="size-3.5" /> CSV
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => downloadResult(rows, cols, "json", `${workspaceId}-query`)}
                >
                  <Download className="size-3.5" /> JSON
                </Button>
              </span>
            )}
          </div>
          {queryResult.truncated && (
            <TruncationNotice
              className="mt-2"
              loaded={queryResult.rows.length}
              total={queryResult.row_count}
              loading={query.resuming}
              error={query.resumeError}
              hasMore={queryResult.next_offset !== null}
              onLoadMore={() =>
                resumeQuery(workspaceId, queryResult.query_id, queryResult.next_offset ?? 0)
              }
            />
          )}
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
                  columnFilters={colFilters}
                  onColumnFilterChange={(col, value) => setColFilters((prev) => ({ ...prev, [col]: value }))}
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
