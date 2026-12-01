import { LimitSelect } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Button } from "@querydeck/ui/components/ui/button";
import { Input } from "@querydeck/ui/components/ui/input";
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "@querydeck/ui/components/ui/pagination";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@querydeck/ui/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@querydeck/ui/components/ui/tabs";
import { ArrowUpDown, ChevronDown, ChevronUp, Columns3, Filter, LayoutGrid, List, Plus, RefreshCw, X } from "lucide-react";
import { useState } from "react";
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
  onMoveColumn: (col: string, dir: -1 | 1) => void;
  onSort: (col: string) => void;
  onClearSort: () => void;
}

export default function TableFilters({
  cols, filters, onAddFilter, onRemoveFilter, onUpdateFilter, onClearFilters,
  mode, setMode, pageSize, setLimit, currPage, pageCount, goPage, onRefresh,
  p, columnOrder, hiddenCols, onToggleColumn, onMoveColumn, onSort, onClearSort,
}: TableFiltersProps) {
  const [open, setOpen] = useState(false);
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

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1">
                <Columns3 className="size-3.5" /> Columns
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64 bg-popover before:backdrop-blur-none">
              <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">Visible columns</div>
              {columnOrder.map((col, idx) => (
                <div key={col} className="flex items-center gap-2 px-2 py-1">
                  <Checkbox checked={!hiddenCols.has(col)} onCheckedChange={() => onToggleColumn(col)} />
                  <span className="flex-1 truncate text-sm">{col}</span>
                  <Button variant="ghost" size="icon-sm" className="h-6 w-6 p-0" disabled={idx === 0} onClick={() => onMoveColumn(col, -1)}>
                    <ChevronUp className="size-3.5" />
                  </Button>
                  <Button variant="ghost" size="icon-sm" className="h-6 w-6 p-0" disabled={idx === columnOrder.length - 1} onClick={() => onMoveColumn(col, 1)}>
                    <ChevronDown className="size-3.5" />
                  </Button>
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
