import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  cellText,
  DataDetailSplit,
  DetailPanel,
  ItemContextMenu,
  JsonViewer,
  SkeletonTable,
  StateMessage,
  useHoverExpand,
} from "@querydeck/ui";
import type { ContextMenuEntry } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { Input } from "@querydeck/ui/components/ui/input";
import { Skeleton } from "@querydeck/ui/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@querydeck/ui/components/ui/table";
import { Check, ChevronDown, ChevronUp, ChevronsUpDown, Plus, X } from "lucide-react";
import type { AsyncStatus, PageQuery, PageResult, ViewMode } from "@querydeck/types";
import { useShallow } from "zustand/react/shallow";
import {
  DETAIL_MAX_WIDTH,
  DETAIL_MIN_WIDTH,
  detailSnapSizes,
  useWorkspaceLayoutStore,
} from "../../store/workspaceLayout";
import JsonEditor from "../common/JsonEditor";
import {
  DEFAULT_COLUMN_WIDTH,
  parseColumnWidths,
  serializeColumnWidths,
  withColumnWidth,
} from "../../lib/columnWidths";

interface TableDataBodyProps {
  data: { status: AsyncStatus; error: string | null; page: PageResult | null; params: PageQuery };
  mode: ViewMode;
  cols: string[];
  rows: Record<string, unknown>[];
  displayRows: { row: Record<string, unknown>; index: number }[];
  selected: Set<number>;
  toggleRow: (i: number) => void;
  toggleAll: (checked: boolean) => void;
  editing: { rowIndex: number; col: string } | null;
  setEditing: (v: { rowIndex: number; col: string } | null) => void;
  onBeginEdit: (rowIndex: number, col: string, text: string) => void;
  editValue: string;
  setEditValue: (v: string) => void;
  saveCell: (rowIndex: number, col: string) => Promise<void>;
  colType: (col: string) => string;
  expandedIndex: number | null;
  setExpandedIndex: (v: number | null) => void;
  openEditColumn: (col: string) => void;
  openAddColumn: () => void;
  p: PageQuery;
  toggleSort: (col: string) => void;
  /** When provided with onColumnFilterChange, each header gets a filter input. */
  columnFilters?: Record<string, string>;
  onColumnFilterChange?: (column: string, value: string) => void;
  /** Columns that are FK sources on this page (rendered as links). */
  foreignKeyColumns?: Set<string>;
  /** Open the referenced row's table; the parent builds the target filters. */
  onOpenForeignKey?: (column: string, row: Record<string, unknown>) => void;
  detailView: "json" | "form";
  setDetailView: (v: "json" | "form") => void;
  detailJson: string;
  setDetailJson: (v: string) => void;
  detailFields: Record<string, string>;
  setDetailFields: (v: Record<string, string>) => void;
  detailPending: boolean;
  saveDetailJson: () => Promise<void>;
  saveDetailForm: () => Promise<void>;
  /**
   * Right-click menu for a data row. `column` is the value cell the pointer
   * was over, or null when the row was hit outside a cell.
   */
  rowMenu?: (ctx: { row: Record<string, unknown>; index: number; column: string | null }) => {
    label?: string;
    items: ContextMenuEntry[];
  };
  /** Lets the editor bound the result area height while the data page stretches to fill. */
  containerClassName?: string;
  /**
   * localStorage key for remembered column widths. When omitted the grid keeps
   * its fixed-width columns and renders no resize handles.
   */
  widthsKey?: string;
}

export default function TableDataBody({
  data,
  mode,
  cols,
  rows,
  displayRows,
  selected,
  toggleRow,
  toggleAll,
  editing,
  setEditing,
  onBeginEdit,
  editValue,
  setEditValue,
  saveCell,
  colType,
  expandedIndex,
  setExpandedIndex,
  openEditColumn,
  openAddColumn,
  p,
  toggleSort,
  columnFilters,
  onColumnFilterChange,
  foreignKeyColumns,
  onOpenForeignKey,
  detailView,
  setDetailView,
  detailJson,
  setDetailJson,
  detailFields,
  setDetailFields,
  detailPending,
  saveDetailJson,
  saveDetailForm,
  rowMenu,
  containerClassName = "mt-2 min-h-0 min-w-0 flex-1",
  widthsKey,
}: TableDataBodyProps) {
  const { startHover, endHover, expandButton } = useHoverExpand(setExpandedIndex);
  const { detailWidth, setDetailWidth } = useWorkspaceLayoutStore(
    useShallow((s) => ({ detailWidth: s.detailWidth, setDetailWidth: s.setDetailWidth })),
  );
  // The value cell the pointer was over when the menu opened.
  const [contextColumn, setContextColumn] = useState<string | null>(null);

  // Remembered column widths (per table) and the in-flight drag, if any.
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>({});
  const columnWidthsRef = useRef(columnWidths);
  columnWidthsRef.current = columnWidths;
  const resizeRef = useRef<{ column: string; startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    if (!widthsKey) return;
    try {
      setColumnWidths(parseColumnWidths(window.localStorage.getItem(widthsKey)));
    } catch {
      setColumnWidths({});
    }
  }, [widthsKey]);

  function persistWidths(next: Record<string, number>) {
    if (!widthsKey) return;
    try {
      window.localStorage.setItem(widthsKey, serializeColumnWidths(next));
    } catch {
      // Storage may be unavailable (private mode); resizing still works in memory.
    }
  }

  function beginResize(event: ReactPointerEvent<HTMLDivElement>, column: string) {
    event.preventDefault();
    event.stopPropagation();
    resizeRef.current = {
      column,
      startX: event.clientX,
      startWidth: columnWidthsRef.current[column] ?? DEFAULT_COLUMN_WIDTH,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveResize(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = resizeRef.current;
    if (!drag) return;
    setColumnWidths((prev) => withColumnWidth(prev, drag.column, drag.startWidth + event.clientX - drag.startX));
  }

  function endResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (!resizeRef.current) return;
    resizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    persistWidths(columnWidthsRef.current);
  }

  /** Double-click a handle to forget the custom width for that column. */
  function resetWidth(column: string) {
    setColumnWidths((prev) => {
      const next = { ...prev };
      delete next[column];
      persistWidths(next);
      return next;
    });
  }

  // Every row of the current page is selected — the header column toggles it.
  const allSelected = rows.length > 0 && selected.size === rows.length;

  if (data.status === "loading" && (mode !== "grid" || cols.length === 0)) {
    return (
      <div className="mt-2 min-h-0 min-w-0 flex-1 overflow-auto">
        <SkeletonTable rows={3} cols={cols.length || 5} />
      </div>
    );
  }
  if (rows.length === 0 && data.status !== "loading" && mode === "list") {
    return (
      <div className="mt-2 min-h-0 min-w-0 flex-1">
        <StateMessage variant="empty" bordered title="No rows" />
      </div>
    );
  }
  if (mode === "list") {
    return (
      <div className="mt-2 min-h-0 min-w-0 flex-1 space-y-2 overflow-auto">
        {rows.map((row, i) => {
          const menu = rowMenu?.({ row, index: i, column: contextColumn });
          return (
            <ItemContextMenu key={i} label={menu?.label} items={menu?.items ?? []}>
              <div className="flex items-start gap-2">
                <Checkbox className="mt-2" checked={selected.has(i)} onCheckedChange={() => toggleRow(i)} />
                <JsonViewer value={row} bordered maxHeight="max-h-64" className="flex-1" />
              </div>
            </ItemContextMenu>
          );
        })}
      </div>
    );
  }

  return (
    <>
      <DataDetailSplit
        open={expandedIndex !== null}
        className={containerClassName}
        viewer={
          <div className="h-full w-full min-h-0 min-w-0 border overflow-auto **:data-[slot=table-container]:overflow-visible">
            <Table className="w-fit border-b">
              <TableHeader className="sticky top-0 z-10 bg-card">
                <TableRow>
                  <TableHead className="min-w-7.5">
                    <Checkbox
                      checked={allSelected}
                      onCheckedChange={(c) => toggleAll(c === true)}
                      aria-label={allSelected ? "Deselect all rows" : "Select all rows"}
                    />
                  </TableHead>
                  {cols.map((c) => {
                    const width = columnWidths[c] ?? DEFAULT_COLUMN_WIDTH;
                    return (
                      <TableHead
                        key={c}
                        className={widthsKey ? "group relative" : "group w-50 min-w-50 max-w-50 truncate"}
                        style={widthsKey ? { width, minWidth: width, maxWidth: width } : undefined}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <div className="text-foreground font-semibold truncate text-ellipsis">
                            <span
                              className="cursor-text hover:underline"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditColumn(c);
                              }}
                            >
                              {c}
                            </span>
                            <span className="ml-1 opacity-40">{colType(c)}</span>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="h-5 w-5 p-0"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSort(c);
                            }}
                          >
                            {p.sortBy === c ? (
                              p.sortDir === "desc" ? (
                                <ChevronDown className="size-3.5" />
                              ) : (
                                <ChevronUp className="size-3.5" />
                              )
                            ) : (
                              <ChevronsUpDown className="size-3.5 text-muted-foreground" />
                            )}
                          </Button>
                        </div>
                        {columnFilters && onColumnFilterChange && (
                          <Input
                            className="mt-1 h-6 text-xs"
                            value={columnFilters[c] ?? ""}
                            placeholder="Filter…"
                            aria-label={`Filter ${c}`}
                            onChange={(e) => onColumnFilterChange(c, e.target.value)}
                          />
                        )}
                        {widthsKey && (
                          <div
                            role="separator"
                            aria-orientation="vertical"
                            aria-label={`Resize ${c}`}
                            title="Drag to resize · double-click to reset"
                            className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none select-none hover:bg-primary/40"
                            onPointerDown={(e) => beginResize(e, c)}
                            onPointerMove={moveResize}
                            onPointerUp={endResize}
                            onPointerCancel={endResize}
                            onDoubleClick={() => resetWidth(c)}
                          />
                        )}
                      </TableHead>
                    );
                  })}
                  <TableHead className="flex items-center justify-center w-full">
                    <Button variant="ghost" size="icon-xs" className="p-0" onClick={openAddColumn}>
                      <Plus className="size-3.5" />
                    </Button>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.status === "loading" ? (
                  Array.from({ length: 3 }).map((_, r) => (
                    <TableRow key={r}>
                      <TableCell className="w-8">
                        <Skeleton className="h-4 w-4" />
                      </TableCell>
                      {cols.map((c) => (
                        <TableCell key={c} className="w-50 min-w-50 max-w-50 truncate text-xs font-normal">
                          <Skeleton className="h-4 w-full" />
                        </TableCell>
                      ))}
                      <TableCell className="w-10">
                        <Skeleton className="h-4 w-4" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : displayRows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={cols.length + 2}>
                      <StateMessage variant="info" title="No rows" className="text-center" />
                    </TableCell>
                  </TableRow>
                ) : (
                  displayRows.map(({ row, index: originalIndex }) => {
                    const menu = rowMenu?.({ row, index: originalIndex, column: contextColumn });
                    return (
                      <ItemContextMenu key={originalIndex} label={menu?.label} items={menu?.items ?? []}>
                        <TableRow
                          className={
                            expandedIndex === originalIndex
                              ? "bg-primary/10 dark:bg-primary/20 border-2 border-primary"
                              : ""
                          }
                          onMouseEnter={(e) => startHover(originalIndex, e.currentTarget)}
                          onMouseLeave={endHover}
                          onContextMenu={(e) => {
                            // A right-click outside a value cell clears the remembered column.
                            if (!(e.target as HTMLElement).closest("td[data-col]")) setContextColumn(null);
                          }}
                        >
                          <TableCell className="w-8">
                            <Checkbox
                              checked={selected.has(originalIndex)}
                              onCheckedChange={() => toggleRow(originalIndex)}
                            />
                          </TableCell>
                          {cols.map((c) => {
                            const v = row[c];
                            const isEditing = editing?.rowIndex === originalIndex && editing?.col === c;
                            return (
                              <TableCell
                                key={c}
                                data-col={c}
                                onContextMenu={() => setContextColumn(c)}
                                className={
                                  widthsKey
                                    ? "truncate text-xs font-normal"
                                    : "w-50 min-w-50 max-w-50 truncate text-xs font-normal"
                                }
                                style={
                                  widthsKey
                                    ? {
                                        width: columnWidths[c] ?? DEFAULT_COLUMN_WIDTH,
                                        maxWidth: columnWidths[c] ?? DEFAULT_COLUMN_WIDTH,
                                      }
                                    : undefined
                                }
                              >
                                {isEditing ? (
                                  <div className="flex items-center gap-1">
                                    <Input
                                      className="h-7 text-xs"
                                      value={editValue}
                                      autoFocus
                                      onChange={(e) => setEditValue(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") saveCell(originalIndex, c);
                                        if (e.key === "Escape") setEditing(null);
                                      }}
                                    />
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      className="h-6 w-6 p-0"
                                      onClick={() => saveCell(originalIndex, c)}
                                    >
                                      <Check className="size-3.5" />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      className="h-6 w-6 p-0"
                                      onClick={() => setEditing(null)}
                                    >
                                      <X className="size-3.5" />
                                    </Button>
                                  </div>
                                ) : onOpenForeignKey && foreignKeyColumns?.has(c) && v !== null && v !== undefined ? (
                                  <button
                                    type="button"
                                    className="max-w-full cursor-pointer truncate text-left underline-offset-2 hover:underline"
                                    title={`Open referenced row in ${c}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenForeignKey(c, row);
                                    }}
                                  >
                                    {cellText(v).slice(0, 200)}
                                  </button>
                                ) : (
                                  <span
                                    className="cursor-text"
                                    onClick={() =>
                                      onBeginEdit(
                                        originalIndex,
                                        c,
                                        v === null || v === undefined
                                          ? ""
                                          : typeof v === "object"
                                            ? JSON.stringify(v)
                                            : String(v),
                                      )
                                    }
                                  >
                                    {v === null || v === undefined ? (
                                      <span className="text-muted-foreground">NULL</span>
                                    ) : (
                                      cellText(v).slice(0, 200)
                                    )}
                                  </span>
                                )}
                              </TableCell>
                            );
                          })}
                          <TableCell className="" />
                        </TableRow>
                      </ItemContextMenu>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        }
        detail={
          <DetailPanel
            hasSelection={expandedIndex !== -1}
            cols={cols}
            colType={colType}
            detailView={detailView}
            setDetailView={setDetailView}
            detailJson={detailJson}
            setDetailJson={setDetailJson}
            detailFields={detailFields}
            setDetailFields={setDetailFields}
            detailPending={detailPending}
            onClose={() => setExpandedIndex(null)}
            onSaveJson={saveDetailJson}
            onSaveForm={saveDetailForm}
            labelClassName="text-xs"
            jsonEditor={
              <JsonEditor className="font-mono text-xs" rows={20} value={detailJson} onChange={setDetailJson} />
            }
          />
        }
        detailSize={detailWidth}
        detailMinSize={DETAIL_MIN_WIDTH}
        detailMaxSize={DETAIL_MAX_WIDTH}
        detailSnapSizes={detailSnapSizes}
        onDetailSizeChange={setDetailWidth}
      />
      {expandButton}
    </>
  );
}
