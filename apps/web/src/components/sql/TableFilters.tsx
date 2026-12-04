import { LimitSelect } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Button } from "@querydeck/ui/components/ui/button";
import { Input } from "@querydeck/ui/components/ui/input";
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "@querydeck/ui/components/ui/pagination";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@querydeck/ui/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@querydeck/ui/components/ui/tabs";
import { ArrowUpDown, ChevronDown, ChevronUp, Columns3, Filter, GripVertical, LayoutGrid, List, Plus, RefreshCw, X } from "lucide-react";
import { useRef, useState } from "react";
import type { FilterOperator, PageQuery, TableFilter, ViewMode } from "@querydeck/types";
import { FILTER_OPERATORS, activeFilters, filterNeedsValue, hasFilterDraft } from "./tableFilterUtils";

interface TableFiltersProps {
  cols: string[];
  filters: TableFilter[];
  onAddFilter: () => void;
  onRemoveFilter: (index: number) => void;
  onUpdateFilter: (index: number, patch: Partial<TableFilter>) => void;
  onClearFilters: () => void;
  mode: ViewMode;
  setMode: (m: ViewMode) => void;
  pageSize: number;
  setLimit: (n: number) => void;
  currPage: number;
  pageCount: number;
  goPage: (n: number) => void;
  onRefresh: () => void;
  p: PageQuery;
  columnOrder: string[];
  hiddenCols: Set<string>;
  onToggleColumn: (col: string) => void;
  onReorderColumn: (from: number, to: number) => void;
  onSort: (col: string) => void;
  onClearSort: () => void;
}

export default function TableFilters({
  cols, filters, onAddFilter, onRemoveFilter, onUpdateFilter, onClearFilters,
  mode, setMode, pageSize, setLimit, currPage, pageCount, goPage, onRefresh,
  p, columnOrder, hiddenCols, onToggleColumn, onReorderColumn, onSort, onClearSort,
}: TableFiltersProps) {
  const [open, setOpen] = useState(false);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const draggingRef = useRef(false);
  const activeCount = activeFilters(filters).length;

  return (
    <>
      <div className="mt-2 flex shrink-0 flex-wrap items-center gap-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <Tabs value={mode} onValueChange={(v) => setMode(v as ViewMode)} className="w-fit">
            <TabsList>
              <TabsTrigger value="grid" aria-label="Grid view" className="px-2"><LayoutGrid className="size-4" /></TabsTrigger>
              <TabsTrigger value="list" aria-label="List view" className="px-2"><List className="size-4" /></TabsTrigger>
            </TabsList>
          </Tabs>
          <Button variant="outline" size="sm" className="gap-1" onClick={() => setOpen((v) => !v)}>
            <Filter className="size-3.5" />
            Filters
            {activeCount > 0 && <Badge variant="secondary" className="h-4 px-1 text-[10px]">{activeCount}</Badge>}
            {open ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          </Button>

          <DropdownMenu
            modal={false}
            open={columnsOpen}
            onOpenChange={(nextOpen) => {
              // A drop produces synthetic outside/focus events; ignore the
              // resulting close so the panel stays up after reordering.
              if (!nextOpen && draggingRef.current) return;
              setColumnsOpen(nextOpen);
            }}
          >
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1">
                <Columns3 className="size-3.5" /> Columns
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="w-64 bg-popover before:backdrop-blur-none"
              onInteractOutside={(e) => { if (draggingRef.current) e.preventDefault(); }}
            >
              <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                Visible columns <span className="font-normal opacity-70">— drag to reorder</span>
              </div>
              {columnOrder.map((col, idx) => (
                <div
                  key={col}
                  tabIndex={0}
                  draggable
                  aria-label={`${col} — drag to reorder, or use arrow keys`}
                  onDragStart={(e) => {
                    draggingRef.current = true;
                    setDragIndex(idx);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", col);
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setOverIndex(null);
                    // Re-enable normal dismissal on the next deliberate click or
                    // Escape, from a capture handler that runs before Radix.
                    const release = () => {
                      draggingRef.current = false;
                      document.removeEventListener("pointerdown", release, true);
                      document.removeEventListener("keydown", onKey, true);
                    };
                    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") release(); };
                    document.addEventListener("pointerdown", release, true);
                    document.addEventListener("keydown", onKey, true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowUp" && idx > 0) { e.preventDefault(); onReorderColumn(idx, idx - 1); }
                    else if (e.key === "ArrowDown" && idx < columnOrder.length - 1) { e.preventDefault(); onReorderColumn(idx, idx + 1); }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (overIndex !== idx) setOverIndex(idx);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIndex !== null && dragIndex !== idx) onReorderColumn(dragIndex, idx);
                    setDragIndex(null);
                    setOverIndex(null);
                  }}
                  className={`flex cursor-grab items-center gap-2 px-2 py-1 outline-none active:cursor-grabbing ${dragIndex === idx ? "opacity-60" : ""} ${overIndex === idx && dragIndex !== null && dragIndex !== idx ? "bg-accent" : "bg-popover"}`}
                >
                  <GripVertical className="size-3.5 shrink-0 text-muted-foreground" />
                  <span draggable={false} onDragStart={(e) => e.preventDefault()}>
                    <Checkbox checked={!hiddenCols.has(col)} onCheckedChange={() => onToggleColumn(col)} />
                  </span>
                  <span className="flex-1 truncate text-sm">{col}</span>
                </div>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1">
                <ArrowUpDown className="size-3.5" /> Sort {p.sortBy ? `(${p.sortBy} ${p.sortDir})` : ""}
                <ChevronDown className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-64 overflow-auto bg-popover before:backdrop-blur-none">
              <DropdownMenuItem onClick={onClearSort}>Clear sort</DropdownMenuItem>
              {cols.map((col) => (
                <DropdownMenuItem key={col} onClick={() => onSort(col)} className="flex items-center justify-between gap-2">
                  <span>{col}</span>
                  {p.sortBy === col && (p.sortDir === "asc"
                    ? <ChevronUp className="size-3.5" />
                    : <ChevronDown className="size-3.5" />)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="ml-auto flex items-center gap-2 text-sm">
          <LimitSelect value={pageSize} onValueChange={setLimit} />
          <Pagination className="mx-0 w-auto justify-end">
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious size={"sm"} href="#" text="Prev" aria-disabled={currPage <= 1} className={currPage <= 1 ? "pointer-events-none opacity-50" : undefined}
                  onClick={(e) => { e.preventDefault(); if (currPage > 1) goPage(currPage - 1); }} />
              </PaginationItem>
              <PaginationItem>
                <PaginationLink href="#" size="sm" isActive onClick={(e) => e.preventDefault()}>Page {currPage} / {pageCount}</PaginationLink>
              </PaginationItem>
              <PaginationItem>
                <PaginationNext size={"sm"} href="#" text="Next" aria-disabled={currPage >= pageCount} className={currPage >= pageCount ? "pointer-events-none opacity-50" : undefined}
                  onClick={(e) => { e.preventDefault(); if (currPage < pageCount) goPage(currPage + 1); }} />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
          <Button variant="outline" size="icon-sm" className="px-2" aria-label="Refresh" onClick={onRefresh}><RefreshCw className="size-4" /></Button>
        </div>
      </div>

      {/* Rows combine with AND. A row only applies once it has a column (and a value
          for operators that need one); incomplete drafts are ignored by the parent. */}
      {open && (
      <div className="mt-2 space-y-2">
        {filters.map((filter, index) => (
          <div key={index} className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label="Remove filter" onClick={() => onRemoveFilter(index)}>
              <X className="size-3.5" />
            </Button>
            <span className="w-10 text-sm text-muted-foreground">{index === 0 ? "where" : "and"}</span>
            <Select value={filter.column || "none"} onValueChange={(v) => onUpdateFilter(index, { column: v === "none" ? "" : v })}>
              <SelectTrigger className="w-44"><SelectValue placeholder="Column..." /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Column...</SelectItem>
                {cols.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={filter.operator} onValueChange={(v) => onUpdateFilter(index, { operator: v as FilterOperator })}>
              <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                {FILTER_OPERATORS.map((op) => <SelectItem key={op.value} value={op.value}>{op.label}</SelectItem>)}
              </SelectContent>
            </Select>
            {filterNeedsValue(filter.operator) && (
              <Input
                value={filter.value ?? ""}
                onChange={(e) => onUpdateFilter(index, { value: e.target.value })}
                placeholder="value..."
                className="w-48"
              />
            )}
            {index === filters.length - 1 && (
              <>
                <Button variant="outline" size="sm" className="gap-1" onClick={onAddFilter} disabled={cols.length === 0}>
                  <Plus className="size-3.5" /> Add filter
                </Button>
                <Button variant="ghost" size="sm" onClick={onClearFilters} disabled={!hasFilterDraft(filters)}>Clear filters</Button>
              </>
            )}
          </div>
        ))}
      </div>
      )}
    </>
  );
}
