import { NoData, SkeletonTable } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { Input } from "@querydeck/ui/components/ui/input";
import { Skeleton } from "@querydeck/ui/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@querydeck/ui/components/ui/table";
import { Check, ChevronDown, ChevronUp, ChevronsUpDown, Maximize2, Plus, X } from "lucide-react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { AsyncStatus, PageQuery, PageResult, ViewMode } from "@querydeck/types";
import RowDetailSidebar from "./RowDetailSidebar";

function cellText(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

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
  openRenameColumn: (col: string) => void;
  openAddColumn: () => void;
  p: PageQuery;
  toggleSort: (col: string) => void;
  detailView: "json" | "form";
  setDetailView: (v: "json" | "form") => void;
  detailJson: string;
  setDetailJson: (v: string) => void;
  detailFields: Record<string, string>;
  setDetailFields: (v: Record<string, string>) => void;
  detailPending: boolean;
  saveDetailJson: () => Promise<void>;
  saveDetailForm: () => Promise<void>;
}

export default function TableDataBody({
  data, mode, cols, rows, displayRows, selected, toggleRow, toggleAll,
  editing, setEditing, onBeginEdit, editValue, setEditValue, saveCell, colType,
  expandedIndex, setExpandedIndex, openRenameColumn, openAddColumn, p, toggleSort,
  detailView, setDetailView, detailJson, setDetailJson, detailFields, setDetailFields, detailPending, saveDetailJson, saveDetailForm,
}: TableDataBodyProps) {
  const buttonHoverRef = useRef(false);
  const hoverTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hovered, setHovered] = useState<{ index: number; top: number; left: number } | null>(null);

  if (data.status === "loading" && (mode !== "grid" || cols.length === 0)) {
    return (
      <div className="mt-2 min-h-0 min-w-0 flex-1 overflow-auto">
        <SkeletonTable rows={3} cols={cols.length || 5} />
      </div>
    );
  }
  if (rows.length === 0 && data.status !== "loading" && mode === "list") {
    return (
      <div className="mt-2 min-h-0 min-w-0 flex-1"><NoData message="No rows" /></div>
    );
  }
  if (mode === "list") {
    return (
      <div className="mt-2 min-h-0 min-w-0 flex-1 space-y-2 overflow-auto">
        {rows.map((row, i) => (
          <div key={i} className="flex items-start gap-2">
            <Checkbox className="mt-2" checked={selected.has(i)} onCheckedChange={() => toggleRow(i)} />
            <pre className="max-h-64 flex-1 overflow-auto border bg-muted p-3 font-mono text-xs">{JSON.stringify(row, null, 2)}</pre>
          </div>
        ))}
      </div>
    );
  }

  return (
    <>
      <div className="flex min-h-0 min-w-0 flex-1 gap-4 mt-2">
        <div className="min-h-0 min-w-0 flex-1 border overflow-auto [&_[data-slot=table-container]]:overflow-visible">
          <Table className="w-fit border-b">
            <TableHeader className="sticky top-0 z-10 bg-card">
              <TableRow>
                <TableHead className="min-w-7.5">
                  <Checkbox checked={rows.length > 0 && selected.size === rows.length} onCheckedChange={(c) => toggleAll(c === true)} />
                </TableHead>
                {cols.map((c) => (
                  <TableHead key={c} className="group w-50 min-w-50 max-w-50 truncate">
                    <div className="flex items-center justify-between gap-1">
                      <div className="text-foreground font-semibold truncate text-ellipsis">
                        <span className="cursor-text hover:underline" onClick={(e) => { e.stopPropagation(); openRenameColumn(c); }}>{c}</span>
                        <span className="ml-1 opacity-40">{colType(c)}</span>
                      </div>
                      <Button variant="ghost" size="icon-sm" className="h-5 w-5 p-0" onClick={(e) => { e.stopPropagation(); toggleSort(c); }}>
                        {p.sortBy === c ? (p.sortDir === "desc" ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />) : <ChevronsUpDown className="size-3.5 text-muted-foreground" />}
                      </Button>
                    </div>
                  </TableHead>
                ))}
                <TableHead className="min-w-7.5">
                  <Button variant="ghost" size="icon-sm" className="h-5 w-5 p-0" onClick={openAddColumn}><Plus className="size-3.5" /></Button>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.status === "loading" ? (
                Array.from({ length: 3 }).map((_, r) => (
                  <TableRow key={r}>
                    <TableCell className="w-8"><Skeleton className="h-4 w-4" /></TableCell>
                    {cols.map((c) => (
                      <TableCell key={c} className="w-50 min-w-50 max-w-50 truncate text-xs font-normal">
                        <Skeleton className="h-4 w-full" />
                      </TableCell>
                    ))}
                    <TableCell className="w-10"><Skeleton className="h-4 w-4" /></TableCell>
                  </TableRow>
                ))
              ) : displayRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={cols.length + 2} className="text-center text-muted-foreground">No rows</TableCell>
                </TableRow>
              ) : (
                displayRows.map(({ row, index: originalIndex }) => (
                <TableRow key={originalIndex} className={expandedIndex === originalIndex ? "bg-primary/10 dark:bg-primary/20 border-2 border-primary" : ""} onMouseEnter={(e) => {
                  if (hoverTimeoutRef.current) { clearTimeout(hoverTimeoutRef.current); hoverTimeoutRef.current = null; }
                  const tr = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  setHovered({ index: originalIndex, top: tr.top + tr.height / 2 - 14, left: tr.left - 32 });
                }} onMouseLeave={() => {
                  hoverTimeoutRef.current = setTimeout(() => {
                    if (!buttonHoverRef.current) setHovered(null);
                  }, 120);
                }}>
                  <TableCell className="w-8">
                    <Checkbox checked={selected.has(originalIndex)} onCheckedChange={() => toggleRow(originalIndex)} />
                  </TableCell>
                  {cols.map((c) => {
                    const v = row[c];
                    const isEditing = editing?.rowIndex === originalIndex && editing?.col === c;
                    return (
                      <TableCell key={c} className="w-50 min-w-50 max-w-50 truncate text-xs font-normal">
                        {isEditing ? (
                          <div className="flex items-center gap-1">
                            <Input className="h-7 text-xs" value={editValue} autoFocus
                              onChange={(e) => setEditValue(e.target.value)}
                              onKeyDown={(e) => { if (e.key === "Enter") saveCell(originalIndex, c); if (e.key === "Escape") setEditing(null); }} />
                            <Button variant="ghost" size="icon-sm" className="h-6 w-6 p-0" onClick={() => saveCell(originalIndex, c)}><Check className="size-3.5" /></Button>
                            <Button variant="ghost" size="icon-sm" className="h-6 w-6 p-0" onClick={() => setEditing(null)}><X className="size-3.5" /></Button>
                          </div>
                        ) : (
                          <span className="cursor-text" onClick={() => onBeginEdit(originalIndex, c, v === null || v === undefined ? "" : (typeof v === "object" ? JSON.stringify(v) : String(v)))}>
                            {v === null || v === undefined ? <span className="text-muted-foreground">NULL</span> : cellText(v).slice(0, 200)}
                          </span>
                        )}
                      </TableCell>
                    );
                  })}
                  <TableCell className="w-10" />
                </TableRow>
              ))
            )}
            </TableBody>
          </Table>
        </div>
        {expandedIndex !== null && (
          expandedIndex === -1 ? (
            <div className="w-100 shrink-0 min-h-0 border bg-background p-4 overflow-x-hidden overflow-y-auto">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">Row details</h3>
                <Button variant="ghost" size="sm" onClick={() => setExpandedIndex(null)}>Close</Button>
              </div>
              <div className="mt-4 flex items-center justify-center">
                <p className="text-sm text-muted-foreground">No record selected.</p>
              </div>
            </div>
          ) : (
            <RowDetailSidebar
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
            />
          )
        )}
      </div>
      {hovered && createPortal(
        <Button variant="secondary" size="icon-sm" className="z-[9999]" style={{ position: "fixed", top: hovered.top, left: hovered.left }}
          onMouseEnter={() => { buttonHoverRef.current = true; if (hoverTimeoutRef.current) { clearTimeout(hoverTimeoutRef.current); hoverTimeoutRef.current = null; } }}
          onMouseLeave={() => { buttonHoverRef.current = false; hoverTimeoutRef.current = setTimeout(() => { if (!buttonHoverRef.current) setHovered(null); }, 120); }}
          onClick={() => setExpandedIndex(hovered.index)}>
          <Maximize2 className="size-3.5" />
        </Button>,
        document.body
      )}
    </>
  );
}
