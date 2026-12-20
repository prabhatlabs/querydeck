// SQL table workspace: Data (filter builder + grid/list) and Structure (columns,
// constraints, indexes). State and data fetching live here; each visual section
// is a focused component in this folder.
import type { TableFilter } from "@querydeck/types";
import { StateMessage, type ContextMenuEntry } from "@querydeck/ui";
import { Tabs, TabsContent } from "@querydeck/ui/components/ui/tabs";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { api, exportUrl } from "../../lib/api";
import { clampDetailIndex } from "../../lib/detail";
import { columnWidthsKey } from "../../lib/columnWidths";
import { coerceSqlValue, deepEqual, sortRows } from "../../lib/valueUtils";
import { sqlRowMenuItems } from "../../menus/rowMenu";
import { useDialogStore } from "../../store/dialog";
import { useSqlExplorerStore } from "../../store/sqlExplorer";
import { useConfirmDelete } from "../../hooks/use-confirm-delete";
import { useViewModeStore } from "../../store/viewMode";
import TableDataBody from "./TableDataBody";
import TableDdl from "./TableDdl";
import TableFilters from "./TableFilters";
import TableStructure from "./TableStructure";
import TableViewerHeader, { type TableViewerView } from "./TableViewerHeader";
import { activeFilters, createEmptyFilter, sameFilters } from "./tableFilterUtils";
import { fkFiltersForRow, fkGroupsForColumn, fkTarget, foreignKeyColumns } from "./fkNav";

interface SqlTableViewerProps {
  workspaceId: string;
  schema: string;
  table: string;
  /** Open a referenced table (foreign-key target) in the explorer. */
  onOpenTable?: (schema: string, table: string, initialFilters?: TableFilter[]) => void;
}

export default function SqlTableViewer({ workspaceId, schema, table, onOpenTable }: SqlTableViewerProps) {
  const { data, setPageParam, fetchData, patchRow, describe, fetchDescribe } = useSqlExplorerStore(
    useShallow((s) => ({
      data: s.data,
      setPageParam: s.setPageParam,
      fetchData: s.fetchData,
      patchRow: s.patchRow,
      describe: s.describe,
      fetchDescribe: s.fetchDescribe,
    })),
  );
  const { mode, setMode } = useViewModeStore(useShallow((s) => ({ mode: s.mode, setMode: s.setMode })));
  const open = useDialogStore((s) => s.open);
  const confirmDelete = useConfirmDelete();
  const location = useLocation();
  // FK navigation passes the target table's filters through the route state.
  const navFilters = (location.state as { filters?: TableFilter[] } | null)?.filters;

  const [view, setView] = useState<TableViewerView>("data");
  const [filters, setFilters] = useState<TableFilter[]>(() => [createEmptyFilter()]);
  const [columnOrder, setColumnOrder] = useState<string[]>([]);
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<{ rowIndex: number; col: string } | null>(null);
  const [editValue, setEditValue] = useState("");
  const [editOriginal, setEditOriginal] = useState("");
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);
  const [detailView, setDetailView] = useState<"json" | "form">("form");
  const [detailJson, setDetailJson] = useState("");
  const [detailFields, setDetailFields] = useState<Record<string, string>>({});
  const [detailPending, setDetailPending] = useState(false);

  const p = data.params;
  const page = data.page;
  const cols =
    page?.columns && page.columns.length > 0 ? page.columns : (describe.item?.columns.map((c) => c.column_name) ?? []);
  const rows = page?.rows ?? [];
  const sortedRows = sortRows(rows, p.sortBy, p.sortDir);
  const displayRows = sortedRows.map((row, index) => ({ row, index }));

  useEffect(() => {
    setSelected(new Set());
  }, [page]);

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

  // Keep an expanded sidebar usable across table changes: clamp to the nearest
  // row, or show a "no record selected" placeholder when the table is empty.
  useEffect(() => {
    const clamped = clampDetailIndex(expandedIndex, rows.length);
    if (clamped !== expandedIndex) setExpandedIndex(clamped);
  }, [rows, expandedIndex]);

  useEffect(() => {
    // A table opened from an FK link seeds its filters from the route state;
    // a plain explorer click starts empty. `location.key` re-runs this when the
    // same table is opened again with different filters.
    const seeded = navFilters ?? [];
    setPageParam({
      page: 1,
      sortBy: undefined,
      sortDir: "asc",
      filters: seeded.length > 0 ? seeded : undefined,
      filterCol: undefined,
      filterVal: undefined,
    });
    setFilters(seeded.length > 0 ? seeded : [createEmptyFilter()]);
    fetchDescribe(workspaceId, schema, table);
    fetchData(workspaceId, schema, table);
    // navFilters belongs to this location; location.key changes whenever it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, schema, table, location.key, setPageParam, fetchData, fetchDescribe]);

  // Debounced filter draft -> store params + fetch. Incomplete rows are ignored.
  useEffect(() => {
    const next = activeFilters(filters);
    const current = p.filters ?? [];
    const t = setTimeout(() => {
      if (!sameFilters(next, current)) {
        setPageParam({
          filters: next.length > 0 ? next : undefined,
          filterCol: undefined,
          filterVal: undefined,
          page: 1,
        });
        fetchData(workspaceId, schema, table);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [filters, p.filters, workspaceId, schema, table, setPageParam, fetchData]);

  const colsKey = cols.join("\u0000");
  useEffect(() => {
    setColumnOrder(cols);
    setHiddenCols(new Set());
  }, [colsKey]);
  const visibleCols = columnOrder.filter((c) => !hiddenCols.has(c));

  const colType = (col: string) => {
    const c = describe.item?.columns.find((x) => x.column_name === col);
    if (!c) return "text";
    if (c.data_type === "USER-DEFINED" && c.udt_name) return c.udt_name;
    return c.data_type;
  };
  const pkCols = (describe.item?.constraints ?? [])
    .filter((c) => c.constraint_type === "PRIMARY KEY")
    .map((c) => c.column_name)
    .filter(Boolean) as string[];

  function beginEdit(rowIndex: number, col: string, text: string) {
    setEditing({ rowIndex, col });
    setEditValue(text);
    setEditOriginal(text);
  }

  async function saveCell(rowIndex: number, col: string) {
    const row = rows[rowIndex];
    if (!row) return;
    const value = coerceSqlValue(editValue, colType(col));
    // Untouched editor (or a semantically equal retype) must not hit the API.
    if (editValue === editOriginal || deepEqual(value, row[col])) {
      setEditing(null);
      return;
    }
    const whereCols = pkCols.length ? pkCols : Object.keys(row);
    const where = Object.fromEntries(whereCols.map((c) => [c, row[c]]));
    try {
      await api.sqlWrite({ workspace: workspaceId, op: "update", schema, table, set: { [col]: value }, where });
      toast.success("Updated");
      patchRow(rowIndex, { [col]: value });
      setEditing(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    }
  }

  function toggleSort(col: string) {
    if (p.sortBy !== col) {
      setPageParam({ sortBy: col, sortDir: "asc", page: 1 });
    } else if (p.sortDir === "asc") {
      setPageParam({ sortBy: col, sortDir: "desc", page: 1 });
    } else {
      setPageParam({ sortBy: undefined, sortDir: "asc", page: 1 });
    }
    fetchData(workspaceId, schema, table);
  }

  function addFilter() {
    setFilters((prev) => [...prev, createEmptyFilter()]);
  }
  function removeFilter(index: number) {
    setFilters((prev) => {
      const next = prev.filter((_, i) => i !== index);
      return next.length > 0 ? next : [createEmptyFilter()];
    });
  }
  function updateFilter(index: number, patch: Partial<TableFilter>) {
    setFilters((prev) => prev.map((filter, i) => (i === index ? { ...filter, ...patch } : filter)));
  }
  function clearFilters() {
    setFilters([createEmptyFilter()]);
    setPageParam({ filters: undefined, filterCol: undefined, filterVal: undefined, page: 1 });
    fetchData(workspaceId, schema, table);
  }

  function toggleColumn(col: string) {
    setHiddenCols((prev) => {
      const next = new Set(prev);
      if (next.has(col)) next.delete(col);
      else next.add(col);
      return next;
    });
  }
  function reorderColumn(from: number, to: number) {
    setColumnOrder((prev) => {
      if (from === to || from < 0 || from >= prev.length || to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }
  function handleSort(col: string) {
    if (p.sortBy !== col) {
      setPageParam({ sortBy: col, sortDir: "asc", page: 1 });
    } else if (p.sortDir === "asc") {
      setPageParam({ sortBy: col, sortDir: "desc", page: 1 });
    } else {
      setPageParam({ sortBy: undefined, sortDir: "asc", page: 1 });
    }
    fetchData(workspaceId, schema, table);
  }
  function clearSort() {
    setPageParam({ sortBy: undefined, sortDir: "asc", page: 1 });
    fetchData(workspaceId, schema, table);
  }

  function setLimit(n: number) {
    setPageParam({ pageSize: n, page: 1 });
    fetchData(workspaceId, schema, table);
  }
  function goPage(next: number) {
    setPageParam({ page: next });
    fetchData(workspaceId, schema, table);
  }

  const selectedRows = [...selected].map((i) => rows[i]).filter(Boolean) as Record<string, unknown>[];
  function toggleRow(i: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  }
  function toggleAll(checked: boolean) {
    if (checked) setSelected(new Set(rows.map((_, i) => i)));
    else setSelected(new Set());
  }
  function openWrite(op: "insert" | "update" | "delete") {
    const where = selectedRows.length > 0 ? selectedRows[0] : undefined;
    open("sqlWrite", {
      workspaceId,
      schema,
      table,
      op,
      initialWhere: where,
      onSuccess: () => {
        setSelected(new Set());
        fetchData(workspaceId, schema, table);
      },
    });
  }
  function openAddColumn() {
    open("sqlAddColumn", {
      workspaceId,
      schema,
      table,
      onSuccess: () => {
        fetchDescribe(workspaceId, schema, table);
        fetchData(workspaceId, schema, table);
      },
    });
  }
  function openImport() {
    open("sqlImport", {
      workspaceId,
      schema,
      table,
      onSuccess: () => {
        fetchDescribe(workspaceId, schema, table);
        fetchData(workspaceId, schema, table);
      },
    });
  }
  function openRowWrite(op: "update" | "delete", row: Record<string, unknown>) {
    // Target exactly one row: primary key when known, every column otherwise.
    const whereCols = pkCols.length ? pkCols : Object.keys(row);
    const where = Object.fromEntries(whereCols.map((c) => [c, row[c]]));
    open("sqlWrite", {
      workspaceId,
      schema,
      table,
      op,
      initialWhere: where,
      onSuccess: () => {
        setSelected(new Set());
        fetchData(workspaceId, schema, table);
      },
    });
  }
  // Follow a FK cell: open the referenced table filtered to the referenced row(s).
  function openForeignKey(column: string, row: Record<string, unknown>) {
    if (!onOpenTable) return;
    const group = fkGroupsForColumn(describe.item?.foreignKeys, column)[0];
    if (!group) return;
    const filters = fkFiltersForRow(group, row);
    if (!filters) return;
    const target = fkTarget(group);
    onOpenTable(target.schema, target.table, filters);
  }

  function rowMenu(ctx: { row: Record<string, unknown>; index: number; column: string | null }) {    const { row, index } = ctx;
    return {
      label: `${schema}.${table}`,
      items: sqlRowMenuItems(ctx, {
        onViewDetails: () => setExpandedIndex(index),
        onEditRow: () => openRowWrite("update", row),
        onDeleteRow: () => openRowWrite("delete", row),
        onRefresh: () => fetchData(workspaceId, schema, table),
      }),
    };
  }
  function refreshStructure() {
    void fetchDescribe(workspaceId, schema, table);
  }

  function dropColumn(column: string) {
    confirmDelete({
      title: `Drop column "${column}"?`,
      description: `Permanently removes column ${column} and its data from ${schema}.${table}.`,
      confirmLabel: "Drop column",
      onConfirm: async () => {
        await api.sqlDropColumn({ workspace: workspaceId, schema, table, column });
        toast.success(`Dropped column ${column}`);
        refreshStructure();
        void fetchData(workspaceId, schema, table);
      },
    });
  }

  function createIndex() {
    open("sqlCreateIndex", {
      workspaceId,
      schema,
      table,
      columns: describe.item?.columns.map((c) => c.column_name) ?? cols,
      onSuccess: refreshStructure,
    });
  }

  function dropIndex(name: string) {
    confirmDelete({
      title: `Drop index "${name}"?`,
      description: `Drops index ${name} from ${schema}.${table}. Queries relying on it may slow down.`,
      confirmLabel: "Drop index",
      onConfirm: async () => {
        await api.sqlDropIndex({ workspace: workspaceId, schema, name });
        toast.success(`Dropped index ${name}`);
        refreshStructure();
      },
    });
  }

  function addForeignKey() {
    open("sqlAddForeignKey", {
      workspaceId,
      schema,
      table,
      columns: describe.item?.columns.map((c) => c.column_name) ?? cols,
      onSuccess: refreshStructure,
    });
  }

  function addConstraint() {
    open("sqlAddConstraint", {
      workspaceId,
      schema,
      table,
      columns: describe.item?.columns.map((c) => c.column_name) ?? cols,
      onSuccess: refreshStructure,
    });
  }

  function dropConstraint(name: string) {
    confirmDelete({
      title: `Drop constraint "${name}"?`,
      description: `Permanently removes constraint ${name} from ${schema}.${table}.`,
      confirmLabel: "Drop constraint",
      onConfirm: async () => {
        await api.sqlDropConstraint({ workspace: workspaceId, schema, table, name });
        toast.success(`Dropped constraint ${name}`);
        refreshStructure();
      },
    });
  }

  function openEditColumn(col: string) {
    const column = describe.item?.columns.find((candidate) => candidate.column_name === col);
    if (!column) {
      toast.error("Column details are not loaded yet. Refresh and try again.");
      return;
    }
    open("sqlEditColumn", {
      workspaceId,
      schema,
      table,
      from: col,
      dataType: colType(col),
      nullable: column.is_nullable === "YES",
      defaultValue: column.column_default,
      onSuccess: () => {
        fetchDescribe(workspaceId, schema, table);
        fetchData(workspaceId, schema, table);
      },
    });
  }

  async function saveDetailJson() {
    if (expandedIndex === null || expandedIndex < 0) return;
    const row = rows[expandedIndex];
    if (!row) return;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(detailJson);
    } catch {
      toast.error("Invalid JSON");
      return;
    }
    const changed: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (!deepEqual(value, row[key])) changed[key] = value;
    }
    if (Object.keys(changed).length === 0) {
      setExpandedIndex(null);
      return;
    }
    const whereCols = pkCols.length ? pkCols : Object.keys(row);
    const where = Object.fromEntries(whereCols.map((c) => [c, row[c]]));
    setDetailPending(true);
    try {
      await api.sqlWrite({ workspace: workspaceId, op: "update", schema, table, set: changed, where });
      toast.success("Updated");
      patchRow(expandedIndex, changed);
      setExpandedIndex(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setDetailPending(false);
    }
  }

  async function saveDetailForm() {
    if (expandedIndex === null || expandedIndex < 0) return;
    const row = rows[expandedIndex];
    if (!row) return;
    const setObj: Record<string, unknown> = {};
    for (const c of cols) {
      const v = coerceSqlValue(detailFields[c] ?? "", colType(c));
      if (v !== undefined && !deepEqual(v, row[c])) setObj[c] = v;
    }
    if (Object.keys(setObj).length === 0) {
      setExpandedIndex(null);
      return;
    }
    const whereCols = pkCols.length ? pkCols : Object.keys(row);
    const where = Object.fromEntries(whereCols.map((c) => [c, row[c]]));
    setDetailPending(true);
    try {
      await api.sqlWrite({ workspace: workspaceId, op: "update", schema, table, set: setObj, where });
      toast.success("Updated");
      patchRow(expandedIndex, setObj);
      setExpandedIndex(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setDetailPending(false);
    }
  }

  const currPage = page?.page ?? p.page ?? 1;
  const pageCount = page?.pageCount ?? 1;
  // Exports carry the viewer's active filters and sort so the file matches the grid.
  const exportOptions = { filters: p.filters, sortBy: p.sortBy, sortDir: p.sortDir };
  const exportCsvUrl = exportUrl(workspaceId, schema, table, "csv", exportOptions);
  const exportJsonUrl = exportUrl(workspaceId, schema, table, "json", exportOptions);

  return (
    <Tabs
      value={view}
      onValueChange={(v) => setView(v as TableViewerView)}
      className="relative flex min-h-0 h-full min-w-0 flex-1 flex-col gap-0 overflow-x-hidden"
    >
      <div className="sticky top-0 z-10 shrink-0 min-w-0 bg-background">
        <TableViewerHeader
          schema={schema}
          table={table}
          rowCount={page?.total ?? 0}
          selectedCount={selected.size}
          view={view}
          openWrite={openWrite}
          openAddColumn={openAddColumn}
          onImport={openImport}
          exportUrl={exportCsvUrl}
          exportJson={exportJsonUrl}
        />
        {view === "data" && (
          <TableFilters
            cols={cols}
            filters={filters}
            onAddFilter={addFilter}
            onRemoveFilter={removeFilter}
            onUpdateFilter={updateFilter}
            onClearFilters={clearFilters}
            mode={mode}
            setMode={setMode}
            pageSize={p.pageSize ?? 100}
            setLimit={setLimit}
            currPage={currPage}
            pageCount={pageCount}
            goPage={goPage}
            onRefresh={() => fetchData(workspaceId, schema, table)}
            p={p}
            columnOrder={columnOrder}
            hiddenCols={hiddenCols}
            onToggleColumn={toggleColumn}
            onReorderColumn={reorderColumn}
            onSort={handleSort}
            onClearSort={clearSort}
          />
        )}
      </div>
      <TabsContent value="data" className="mt-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {data.status === "error" ? (
          <StateMessage variant="error" boxed={false} title={data.error} className="mt-4" />
        ) : (
          <TableDataBody
            data={data}
            mode={mode}
            widthsKey={columnWidthsKey(workspaceId, schema, table)}
            cols={visibleCols}
            rows={rows}
            displayRows={displayRows}
            selected={selected}
            toggleRow={toggleRow}
            toggleAll={toggleAll}
            editing={editing}
            setEditing={setEditing}
            onBeginEdit={beginEdit}
            editValue={editValue}
            setEditValue={setEditValue}
            saveCell={saveCell}
            colType={colType}
            expandedIndex={expandedIndex}
            setExpandedIndex={setExpandedIndex}
            openEditColumn={openEditColumn}
            openAddColumn={openAddColumn}
            p={p}
            toggleSort={toggleSort}
            detailView={detailView}
            setDetailView={setDetailView}
            detailJson={detailJson}
            setDetailJson={setDetailJson}
            detailFields={detailFields}
            setDetailFields={setDetailFields}
            detailPending={detailPending}
            saveDetailJson={saveDetailJson}
            saveDetailForm={saveDetailForm}
            rowMenu={rowMenu}
            foreignKeyColumns={foreignKeyColumns(describe.item?.foreignKeys)}
            onOpenForeignKey={onOpenTable ? openForeignKey : undefined}
          />
        )}
      </TabsContent>
      <TabsContent value="structure" className="mt-0 min-h-0 min-w-0 flex-1 overflow-auto">
        <TableStructure
          schema={schema}
          table={table}
          describe={describe.item}
          status={describe.status}
          error={describe.error}
          onAddColumn={openAddColumn}
          onDropColumn={dropColumn}
          onCreateIndex={createIndex}
          onDropIndex={dropIndex}
          onAddForeignKey={addForeignKey}
          onAddConstraint={addConstraint}
          onDropConstraint={dropConstraint}
          onOpenTable={onOpenTable}
        />
      </TabsContent>
      <TabsContent value="ddl" className="mt-0 min-h-0 min-w-0 flex-1 overflow-auto">
        <TableDdl workspaceId={workspaceId} schema={schema} table={table} />
      </TabsContent>
    </Tabs>
  );
}
