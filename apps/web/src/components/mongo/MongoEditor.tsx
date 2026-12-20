import { useRef, useState, useEffect } from "react";
import { ChevronDown, ChevronUp, Download } from "lucide-react";
import { useTheme } from "next-themes";
import { useShallow } from "zustand/react/shallow";
import type * as monaco from "monaco-editor";
import {
  isSqlSavedQueryDefinition,
  isSqlSavedViewDefinition,
  type FindResponse,
  type AggregateResponse,
  type MongoExplainResponse,
  type MongoHistoryEntry,
  type MongoSavedQueryDefinition,
  type SavedQueryDefinition,
} from "@querydeck/types";
import { MongoSavedQueryDefinitionSchema, MongoSavedViewDefinitionSchema } from "@querydeck/types/zod";
import { useMongoBrowserStore } from "../../store/mongoBrowser";
import { useDialogStore } from "../../store/dialog";
import { api } from "../../lib/api";
import { downloadResult } from "../../lib/resultExport";
import { mongoDocMenuItems } from "../../menus/rowMenu";
import { cellText, JsonViewer, SkeletonRows, StateMessage, TruncationNotice } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@querydeck/ui/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@querydeck/ui/components/ui/tabs";
import { ItemContextMenu } from "@querydeck/ui";
import MongoHistoryPanel from "./MongoHistoryPanel";
import { SavedQueriesPanel } from "../common/SavedQueriesPanel";
import ExplainPlan from "../common/ExplainPlan";

// Explicit guard: FindResponse is a structural subtype of AggregateResponse, so
// an inferred union would subtype-reduce and `in`-narrowing would lose `total`.
function isFindResponse(r: FindResponse | AggregateResponse): r is FindResponse {
  return "total" in r;
}

function text(value: unknown): string {
  return cellText(value, "—");
}

/** Mongo documents are schemaless: table columns are the union of top-level keys. */
function flattenDocuments(docs: Record<string, unknown>[]) {
  const columns = [...new Set(docs.flatMap((d) => Object.keys(d)))].sort((a, b) => a.localeCompare(b));
  const rows = docs.map((d) => Object.fromEntries(columns.map((c) => [c, d[c]])));
  return { columns, rows };
}

type MongoEditorBody = {
  db: string;
  collection: string;
  body: Record<string, unknown>;
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseMongoEditorBody(raw: string): { ok: true; value: MongoEditorBody } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { ok: false, error: `Invalid JSON: ${err instanceof Error ? err.message : "parse failed"}` };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: "JSON must be an object with db and collection" };
  }
  const body = parsed as Record<string, unknown>;
  if (typeof body.db !== "string" || typeof body.collection !== "string" || !body.db || !body.collection) {
    return { ok: false, error: "JSON must include db and collection" };
  }
  return { ok: true, value: { db: body.db, collection: body.collection, body } };
}

export default function MongoEditor({
  workspaceId,
  dbName,
  collection,
}: {
  workspaceId: string;
  dbName: string;
  collection: string;
}) {
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const pendingValueRef = useRef<string | null>(null);
  const runRef = useRef<() => void>(() => {});
  const [mode, setMode] = useState<"find" | "aggregate">("find");
  const [explainResult, setExplainResult] = useState<MongoExplainResponse | null>(null);
  const [explainError, setExplainError] = useState<string | null>(null);
  const [explaining, setExplaining] = useState(false);
  const [view, setView] = useState<"table" | "json">("table");
  const [sortCol, setSortCol] = useState<string | undefined>(undefined);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [inputError, setInputError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  const [savedNonce, setSavedNonce] = useState(0);
  // The value cell the pointer was over when the menu opened.
  const [contextColumn, setContextColumn] = useState<string | null>(null);
  const { find, aggregate, currentDb, currentCollection, setFindParam, runFind, runAggregate, cancelActive } =
    useMongoBrowserStore(
      useShallow((s) => ({
        find: s.find,
        aggregate: s.aggregate,
        currentDb: s.currentDb,
        currentCollection: s.currentCollection,
        setFindParam: s.setFindParam,
        runFind: s.runFind,
        runAggregate: s.runAggregate,
        cancelActive: s.cancelActive,
      })),
    );
  const openDialog = useDialogStore((s) => s.open);
  const { resolvedTheme } = useTheme();
  const monacoTheme = resolvedTheme === "light" ? "light" : "vs-dark";

  const result = mode === "aggregate" ? aggregate.result : find.result;
  const op = mode === "aggregate" ? aggregate : find;
  const running = op.status === "loading";

  useEffect(() => {
    setSortCol(undefined);
    setSortDir("asc");
    setExplainResult(null);
    setExplainError(null);
  }, [mode, result]);

  useEffect(() => {
    let disposed = false;
    (async () => {
      const monaco = await import("monaco-editor");
      if (disposed || !mountRef.current) return;
      const initial =
        mode === "aggregate"
          ? { db: dbName, collection, pipeline: [{ $match: {} }, { $count: "n" }] }
          : { db: dbName, collection, filter: {}, limit: 100 };
      const pendingValue = pendingValueRef.current;
      pendingValueRef.current = null;
      const editor = monaco.editor.create(mountRef.current, {
        value: pendingValue ?? JSON.stringify(initial, null, 2),
        language: "json",
        theme: monacoTheme,
        minimap: { enabled: false },
      });
      editorRef.current = editor;
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => runRef.current());
    })();
    return () => {
      disposed = true;
      editorRef.current?.dispose();
      editorRef.current = null;
    };
    // Theme changes are applied via setTheme below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, dbName, collection]);

  useEffect(() => {
    let live = true;
    import("monaco-editor").then((m) => {
      if (live) m.editor.setTheme(monacoTheme);
    });
    return () => {
      live = false;
    };
  }, [monacoTheme]);

  function run() {
    setInputError(null);
    const parsed = parseMongoEditorBody(editorRef.current?.getValue() ?? "{}");
    if (!parsed.ok) {
      setInputError(parsed.error);
      return;
    }
    const { db, collection: targetCollection, body } = parsed.value;
    if (mode === "aggregate") {
      if (!Array.isArray(body.pipeline)) {
        setInputError("aggregate needs db, collection, pipeline[]");
        return;
      }
      runAggregate(workspaceId, db, targetCollection, body.pipeline as Record<string, unknown>[]);
    } else {
      const filter = body.filter ?? {};
      if (!isPlainObject(filter)) {
        setInputError("filter must be a JSON object");
        return;
      }
      const projection = body.projection;
      if (projection !== undefined && !isPlainObject(projection)) {
        setInputError("projection must be a JSON object");
        return;
      }
      const sort = body.sort;
      if (sort !== undefined && !isPlainObject(sort)) {
        setInputError("sort must be a JSON object");
        return;
      }
      if (body.skip !== undefined && (typeof body.skip !== "number" || !Number.isInteger(body.skip) || body.skip < 0)) {
        setInputError("skip must be a non-negative integer");
        return;
      }
      // Overwrite every find param (not merge): editor runs must not inherit
      // projection/sort/skip left over from the browser view.
      setFindParam({
        filter: JSON.stringify(filter),
        projection: projection ? JSON.stringify(projection) : "",
        sort: sort ? JSON.stringify(sort) : "",
        limit: typeof body.limit === "number" ? body.limit : 100,
        skip: typeof body.skip === "number" ? body.skip : 0,
      });
      runFind(workspaceId, db, targetCollection);
    }
  }
  runRef.current = () => {
    if (!running) run();
  };

  async function explainRun() {
    setInputError(null);
    setExplainError(null);
    const parsed = parseMongoEditorBody(editorRef.current?.getValue() ?? "{}");
    if (!parsed.ok) {
      setInputError(parsed.error);
      return;
    }
    const { db, collection: targetCollection, body } = parsed.value;
    if (mode === "aggregate") {
      if (!Array.isArray(body.pipeline)) {
        setInputError("aggregate needs db, collection, pipeline[]");
        return;
      }
    } else {
      const filter = body.filter ?? {};
      if (!isPlainObject(filter)) {
        setInputError("filter must be a JSON object");
        return;
      }
      if (body.projection !== undefined && !isPlainObject(body.projection)) {
        setInputError("projection must be a JSON object");
        return;
      }
      if (body.sort !== undefined && !isPlainObject(body.sort)) {
        setInputError("sort must be a JSON object");
        return;
      }
    }
    setExplaining(true);
    setExplainResult(null);
    try {
      const result = await api.mongoExplain({
        workspace: workspaceId,
        db,
        collection: targetCollection,
        mode,
        filter: mode === "find" ? ((body.filter ?? {}) as Record<string, unknown>) : undefined,
        projection: mode === "find" ? (body.projection as Record<string, unknown> | undefined) : undefined,
        sort: mode === "find" ? (body.sort as Record<string, 1 | -1> | undefined) : undefined,
        pipeline: mode === "aggregate" ? (body.pipeline as Record<string, unknown>[]) : undefined,
      });
      setExplainResult(result);
    } catch (err) {
      setExplainError(err instanceof Error ? err.message : "Explain failed");
    } finally {
      setExplaining(false);
    }
  }

  function saveAsView() {
    if (mode !== "aggregate") return;
    setInputError(null);
    const parsed = parseMongoEditorBody(editorRef.current?.getValue() ?? "{}");
    if (!parsed.ok) {
      setInputError(parsed.error);
      return;
    }
    const { db, collection: targetCollection, body } = parsed.value;
    if (!Array.isArray(body.pipeline)) {
      setInputError("aggregate needs db, collection, pipeline[]");
      return;
    }
    const definition = MongoSavedViewDefinitionSchema.safeParse({
      db,
      collection: targetCollection,
      pipeline: body.pipeline,
    });
    if (!definition.success) {
      const issue = definition.error.issues[0];
      setInputError(
        issue ? `${issue.path.join(".") || "definition"}: ${issue.message}` : "Invalid aggregation view definition",
      );
      return;
    }
    openDialog("saveView", { workspaceId, definition: definition.data });
  }

  function openView() {
    openDialog("openView", {
      workspaceId,
      onSelect: (definition) => {
        if (isSqlSavedViewDefinition(definition)) return;
        const text = JSON.stringify(definition, null, 2);
        setInputError(null);
        if (mode === "aggregate" && editorRef.current) {
          pendingValueRef.current = null;
          editorRef.current.setValue(text);
          return;
        }
        pendingValueRef.current = text;
        if (mode !== "aggregate") setMode("aggregate");
      },
    });
  }

  // Replay a logged operation into the editor. Mode switches remount the Monaco
  // instance, so the payload is carried through pendingValueRef in that case.
  function loadHistory(entry: MongoHistoryEntry) {
    const { mode: entryMode, ...body } = entry.detail;
    if (entryMode !== "find" && entryMode !== "aggregate") return;
    const text = JSON.stringify(body, null, 2);
    setInputError(null);
    if (mode === entryMode && editorRef.current) {
      editorRef.current.setValue(text);
      return;
    }
    pendingValueRef.current = text;
    setMode(entryMode);
  }

  /** Clean find/aggregate definition from the editor body, or null after showing an error. */
  function currentDefinition(): MongoSavedQueryDefinition | null {
    const parsed = parseMongoEditorBody(editorRef.current?.getValue() ?? "{}");
    if (!parsed.ok) {
      setInputError(parsed.error);
      return null;
    }
    const { db, collection: targetCollection, body } = parsed.value;
    if (mode === "aggregate") {
      if (!Array.isArray(body.pipeline)) {
        setInputError("aggregate needs db, collection, pipeline[]");
        return null;
      }
      return {
        mode: "aggregate",
        db,
        collection: targetCollection,
        pipeline: body.pipeline as Record<string, unknown>[],
      };
    }
    const filter = body.filter ?? {};
    if (!isPlainObject(filter)) {
      setInputError("filter must be a JSON object");
      return null;
    }
    if (body.projection !== undefined && !isPlainObject(body.projection)) {
      setInputError("projection must be a JSON object");
      return null;
    }
    if (body.sort !== undefined && !isPlainObject(body.sort)) {
      setInputError("sort must be a JSON object");
      return null;
    }
    return {
      mode: "find",
      db,
      collection: targetCollection,
      filter,
      projection: isPlainObject(body.projection) ? body.projection : undefined,
      sort: isPlainObject(body.sort) ? body.sort : undefined,
      limit: typeof body.limit === "number" ? body.limit : undefined,
      skip: typeof body.skip === "number" ? body.skip : undefined,
    };
  }

  function saveQuery() {
    setInputError(null);
    const definition = currentDefinition();
    if (!definition) return;
    const checked = MongoSavedQueryDefinitionSchema.safeParse(definition);
    if (!checked.success) {
      const issue = checked.error.issues[0];
      setInputError(issue ? `${issue.path.join(".") || "definition"}: ${issue.message}` : "Invalid saved query");
      return;
    }
    openDialog("saveQuery", {
      workspaceId,
      definition,
      onSaved: () => setSavedNonce((n) => n + 1),
    });
  }

  function loadSavedQuery(definition: SavedQueryDefinition) {
    if (isSqlSavedQueryDefinition(definition)) return;
    const { mode: savedMode, ...body } = definition;
    const text = JSON.stringify(body, null, 2);
    setInputError(null);
    if (savedMode === mode && editorRef.current) {
      editorRef.current.setValue(text);
      return;
    }
    pendingValueRef.current = text;
    setMode(savedMode);
  }

  function toggleSort(col: string) {
    if (sortCol !== col) {
      setSortCol(col);
      setSortDir("asc");
    } else if (sortDir === "asc") setSortDir("desc");
    else {
      setSortCol(undefined);
      setSortDir("asc");
    }
  }

  const docCount: number = result === null ? 0 : isFindResponse(result) ? result.total : result.count;
  const docs = result?.documents ?? [];
  const { columns, rows } = flattenDocuments(docs);
  const sortedRows = [...rows].sort((a, b) => {
    if (!sortCol) return 0;
    const va = a[sortCol],
      vb = b[sortCol];
    const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : text(va).localeCompare(text(vb));
    return sortDir === "desc" ? -cmp : cmp;
  });

  // Result rows are read-only: the menu only copies, sorts, or re-runs.
  const resultMenu = (ctx: { row: Record<string, unknown>; index: number; column: string | null }) => ({
    label: "Query result",
    items: mongoDocMenuItems(ctx, {
      onSortBy: (column) => toggleSort(column),
      onRunAgain: () => run(),
    }),
  });

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Tabs
          value={mode}
          onValueChange={(v) => {
            if (v === "find" || v === "aggregate") {
              setMode(v);
              setInputError(null);
            }
          }}
        >
          <TabsList>
            <TabsTrigger value="find">Find</TabsTrigger>
            <TabsTrigger value="aggregate">Aggregate</TabsTrigger>
          </TabsList>
        </Tabs>
        <Button onClick={run} disabled={running} title="Run (Ctrl/Cmd+Enter)">
          {running ? "Running..." : "Run"}
        </Button>
        {running && (
          <Button variant="destructive" onClick={() => void cancelActive()}>
            Cancel
          </Button>
        )}
        <Button variant="outline" onClick={() => void explainRun()} disabled={explaining || running}>
          {explaining ? "Explaining..." : "Explain"}
        </Button>
        <Button variant="outline" onClick={openView}>
          Open view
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
        {mode === "aggregate" && (
          <Button variant="outline" onClick={saveAsView}>
            Save as view
          </Button>
        )}
        <span className="text-xs text-muted-foreground">
          Structured JSON only — banned: $out, $merge, $where, $function.
        </span>
      </div>

      <MongoHistoryPanel workspaceId={workspaceId} open={historyOpen} onLoad={loadHistory} />
      <SavedQueriesPanel
        workspaceId={workspaceId}
        engine="mongodb"
        open={savedOpen}
        refreshToken={savedNonce}
        onLoad={loadSavedQuery}
      />

      <div ref={mountRef} className="mt-3 h-65 overflow-hidden border" />

      {inputError && <StateMessage variant="error" title={inputError} className="mt-3" />}
      {op.status === "error" && <StateMessage variant="error" title={op.error} className="mt-3" />}
      {explainError && <StateMessage variant="error" title={explainError} className="mt-3" />}
      {running && <SkeletonRows rows={5} className="mt-3" />}
      {explainResult && (
        <div className="mt-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Badge variant="secondary">Explain · executionStats</Badge>
            <Badge variant="secondary">{explainResult.duration_ms}ms</Badge>
          </div>
          <ExplainPlan engine="mongo" plan={explainResult.plan} />
        </div>
      )}
      {result && (
        <div className="mt-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Badge variant="secondary">{result.duration_ms}ms</Badge>
            <Badge variant="secondary">{docCount} docs</Badge>
            {columns.length > 0 && <Badge variant="secondary">{columns.length} fields</Badge>}
            {columns.length > 0 && docs.length > 0 && (
              <span className="ml-auto flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => downloadResult(rows, columns, "csv", `${dbName}-${collection}`)}
                >
                  <Download className="size-3.5" /> CSV
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => downloadResult(rows, columns, "json", `${dbName}-${collection}`)}
                >
                  <Download className="size-3.5" /> JSON
                </Button>
              </span>
            )}
          </div>
          {isFindResponse(result) && result.truncated && (
            <TruncationNotice
              className="mt-2"
              noun="documents"
              loaded={result.documents.length}
              total={result.total}
              actionLabel="Next page"
              hasMore={result.next_offset !== null}
              onLoadMore={
                result.next_offset !== null
                  ? () => {
                      setFindParam({ skip: result.next_offset ?? 0 });
                      runFind(workspaceId, currentDb ?? dbName, currentCollection ?? collection);
                    }
                  : undefined
              }
            />
          )}
          {!isFindResponse(result) && result.truncated && (
            <TruncationNotice
              className="mt-2"
              noun="documents"
              loaded={result.count}
              hasMore={false}
              note="Reached the row cap — add a tighter $limit or filters to see the rest."
            />
          )}
          {docs.length === 0 ? (
            <div className="mt-2">
              <StateMessage variant="empty" bordered title="No documents." />
            </div>
          ) : (
            <Tabs value={view} onValueChange={(v) => setView(v as "table" | "json")} className="mt-2">
              <TabsList>
                <TabsTrigger value="table">Table</TabsTrigger>
                <TabsTrigger value="json">JSON</TabsTrigger>
              </TabsList>
              <TabsContent value="table">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {columns.map((col) => (
                        <TableHead key={col}>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-auto gap-1 p-0 font-semibold"
                            onClick={() => toggleSort(col)}
                          >
                            {col}
                            {sortCol === col &&
                              (sortDir === "asc" ? (
                                <ChevronUp className="size-3.5" />
                              ) : (
                                <ChevronDown className="size-3.5" />
                              ))}
                          </Button>
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sortedRows.map((row, i) => {
                      const menu = resultMenu({ row, index: i, column: contextColumn });
                      return (
                        <ItemContextMenu key={i} label={menu.label} items={menu.items}>
                          <TableRow
                            onContextMenu={(e) => {
                              // A right-click outside a value cell clears the remembered column.
                              if (!(e.target as HTMLElement).closest("td[data-col]")) setContextColumn(null);
                            }}
                          >
                            {columns.map((col) => (
                              <TableCell key={col} data-col={col} onContextMenu={() => setContextColumn(col)}>
                                {text(row[col])}
                              </TableCell>
                            ))}
                          </TableRow>
                        </ItemContextMenu>
                      );
                    })}
                  </TableBody>
                </Table>
              </TabsContent>
              <TabsContent value="json">
                <JsonViewer value={result.documents} bordered />
              </TabsContent>
            </Tabs>
          )}
        </div>
      )}
    </div>
  );
}
