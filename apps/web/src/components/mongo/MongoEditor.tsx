import { useRef, useState, useEffect } from "react";
import { ArrowUpDown, Braces, ChevronDown, ChevronUp, Copy, RefreshCw } from "lucide-react";
import { useTheme } from "next-themes";
import { useShallow } from "zustand/react/shallow";
import type * as monaco from "monaco-editor";
import type { FindResponse, AggregateResponse } from "@querydeck/types";
import { useMongoBrowserStore } from "../../store/mongoBrowser";
import { clipboardValue, copyToClipboard } from "../../lib/clipboard";
import { cellText, SkeletonRows, StateMessage, type ContextMenuEntry } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@querydeck/ui/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@querydeck/ui/components/ui/tabs";
import { ItemContextMenu } from "@querydeck/ui";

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
  const [mode, setMode] = useState<"find" | "aggregate">("find");
  const [view, setView] = useState<"table" | "json">("table");
  const [sortCol, setSortCol] = useState<string | undefined>(undefined);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [inputError, setInputError] = useState<string | null>(null);
  // The value cell the pointer was over when the menu opened.
  const [contextColumn, setContextColumn] = useState<string | null>(null);
  const { find, aggregate, setFindParam, runFind, runAggregate } = useMongoBrowserStore(
    useShallow((s) => ({
      find: s.find,
      aggregate: s.aggregate,
      setFindParam: s.setFindParam,
      runFind: s.runFind,
      runAggregate: s.runAggregate,
    })),
  );
  const { resolvedTheme } = useTheme();
  const monacoTheme = resolvedTheme === "light" ? "light" : "vs-dark";

  const result = mode === "aggregate" ? aggregate.result : find.result;
  const op = mode === "aggregate" ? aggregate : find;
  const running = op.status === "loading";

  useEffect(() => {
    setSortCol(undefined);
    setSortDir("asc");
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
      editorRef.current = monaco.editor.create(mountRef.current, {
        value: JSON.stringify(initial, null, 2),
        language: "json",
        theme: monacoTheme,
        minimap: { enabled: false },
      });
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
    let parsed: unknown;
    try {
      parsed = JSON.parse(editorRef.current?.getValue() ?? "{}");
    } catch (err) {
      setInputError(`Invalid JSON: ${err instanceof Error ? err.message : "parse failed"}`);
      return;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      setInputError("JSON must be an object with db and collection");
      return;
    }
    const body = parsed as Record<string, unknown>;
    if (typeof body.db !== "string" || typeof body.collection !== "string" || !body.db || !body.collection) {
      setInputError("JSON must include db and collection");
      return;
    }
    if (mode === "aggregate") {
      if (!Array.isArray(body.pipeline)) {
        setInputError("aggregate needs db, collection, pipeline[]");
        return;
      }
      runAggregate(workspaceId, body.db, body.collection, body.pipeline as Record<string, unknown>[]);
    } else {
      setFindParam({
        filter: JSON.stringify(body.filter ?? {}),
        limit: typeof body.limit === "number" ? body.limit : 100,
        skip: 0,
      });
      runFind(workspaceId, body.db, body.collection);
    }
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
  const resultMenu = (ctx: { row: Record<string, unknown>; index: number; column: string | null }) => {
    const { row, column } = ctx;
    const items: ContextMenuEntry[] = [];
    if (column) {
      items.push(
        {
          label: `Copy "${column}"`,
          icon: Copy,
          onSelect: () => void copyToClipboard(clipboardValue(row[column]), "Cell copied"),
        },
        {
          label: `Sort by "${column}"`,
          icon: ArrowUpDown,
          onSelect: () => toggleSort(column),
        },
      );
    }
    items.push(
      {
        label: "Copy document as JSON",
        icon: Braces,
        onSelect: () => void copyToClipboard(JSON.stringify(row, null, 2), "Document copied as JSON"),
      },
      { label: "Run again", icon: RefreshCw, separatorBefore: true, onSelect: () => run() },
    );
    return { label: "Query result", items };
  };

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
        <Button onClick={run} disabled={running}>
          {running ? "Running..." : "Run"}
        </Button>
        <span className="text-xs text-muted-foreground">
          Structured JSON only — banned: $out, $merge, $where, $function.
        </span>
      </div>

      <div ref={mountRef} className="mt-3 h-[260px] overflow-hidden border" />

      {inputError && <StateMessage variant="error" title={inputError} className="mt-3" />}
      {op.status === "error" && <StateMessage variant="error" title={op.error} className="mt-3" />}
      {running && <SkeletonRows rows={5} className="mt-3" />}
      {result && (
        <div className="mt-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Badge variant="secondary">{result.duration_ms}ms</Badge>
            <Badge variant="secondary">{docCount} docs</Badge>
            {columns.length > 0 && <Badge variant="secondary">{columns.length} fields</Badge>}
          </div>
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
                <pre className="max-h-96 overflow-auto border bg-muted p-3 font-mono text-xs">
                  {JSON.stringify(result.documents, null, 2)}
                </pre>
              </TabsContent>
            </Tabs>
          )}
        </div>
      )}
    </div>
  );
}
