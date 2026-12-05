import { useRef, useState } from "react";
import { ChevronDown, ChevronUp, Columns3, GripVertical, LayoutGrid, List, RefreshCw } from "lucide-react";
import type { FilterOperator, PageQuery, TableFilter, ViewMode } from "@querydeck/types";
import { FilterBuilder, LimitSelect, SortMenu, type FilterBuilderRow, type SortOption } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@querydeck/ui/components/ui/pagination";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@querydeck/ui/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@querydeck/ui/components/ui/tabs";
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
  cols,
  filters,
  onAddFilter,
  onRemoveFilter,
  onUpdateFilter,
  onClearFilters,
  mode,
  setMode,
  pageSize,
  setLimit,
  currPage,
  pageCount,
  goPage,
  onRefresh,
  p,
  columnOrder,
  hiddenCols,
  onToggleColumn,
  onReorderColumn,
  onSort,
  onClearSort,
}: TableFiltersProps) {
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const draggingRef = useRef(false);

  const filterRows: FilterBuilderRow[] = filters.map((f) => ({
    field: f.column,
    operator: f.operator,
    value: f.value ?? "",
  }));
  const sortOptions: SortOption[] = [
    { id: "clear", label: "Clear sort", active: !p.sortBy, onClick: onClearSort },
    ...cols.map((col) => ({
      id: col,
      label: (
        <span className="flex items-center justify-between gap-2">
          {col}
          {p.sortBy === col &&
            (p.sortDir === "desc" ? <ChevronDown className="size-3.5" /> : <ChevronUp className="size-3.5" />)}
        </span>
      ),
      active: p.sortBy === col,
      onClick: () => onSort(col),
    })),
  ];

  return (
    <>
      <div className="mt-2 flex shrink-0 flex-wrap items-center gap-2 min-w-0">
        <Tabs value={mode} onValueChange={(v) => setMode(v as ViewMode)} className="w-fit">
          <TabsList>
            <TabsTrigger value="grid" aria-label="Grid view" className="px-2">
              <LayoutGrid className="size-4" />
            </TabsTrigger>
            <TabsTrigger value="list" aria-label="List view" className="px-2">
              <List className="size-4" />
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <FilterBuilder
          fields={cols}
          rows={filterRows}
          operators={FILTER_OPERATORS}
          activeCount={activeFilters(filters).length}
          hasDraft={hasFilterDraft(filters)}
          needsValue={(op) => filterNeedsValue(op as FilterOperator)}
          fieldLabel="Column..."
          conjunctionLabels={["where", "and"]}
          operatorWidth="w-36"
          onAdd={onAddFilter}
          onRemove={onRemoveFilter}
          onUpdate={(index, patch) =>
            onUpdateFilter(index, {
              ...(patch.field !== undefined ? { column: patch.field } : {}),
              ...(patch.operator !== undefined ? { operator: patch.operator as FilterOperator } : {}),
              ...(patch.value !== undefined ? { value: patch.value } : {}),
            })
          }
          onClear={onClearFilters}
        />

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
            onInteractOutside={(e) => {
              if (draggingRef.current) e.preventDefault();
            }}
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
                  const release = () => {
                    draggingRef.current = false;
                    document.removeEventListener("pointerdown", release, true);
                    document.removeEventListener("keydown", onKey, true);
                  };
                  const onKey = (e: KeyboardEvent) => {
                    if (e.key === "Escape") release();
                  };
                  document.addEventListener("pointerdown", release, true);
                  document.addEventListener("keydown", onKey, true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowUp" && idx > 0) {
                    e.preventDefault();
                    onReorderColumn(idx, idx - 1);
                  } else if (e.key === "ArrowDown" && idx < columnOrder.length - 1) {
                    e.preventDefault();
                    onReorderColumn(idx, idx + 1);
                  }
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

        <SortMenu label={`Sort${p.sortBy ? ` (${p.sortBy} ${p.sortDir})` : ""}`} options={sortOptions} />
        <div className="ml-auto flex items-center gap-2 text-sm">
          <LimitSelect value={pageSize} onValueChange={setLimit} />
          <Pagination className="mx-0 w-auto justify-end">
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious
                  size={"sm"}
                  href="#"
                  text="Prev"
                  aria-disabled={currPage <= 1}
                  className={currPage <= 1 ? "pointer-events-none opacity-50" : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    if (currPage > 1) goPage(currPage - 1);
                  }}
                />
              </PaginationItem>
              <PaginationItem>
                <PaginationLink href="#" size="sm" isActive onClick={(e) => e.preventDefault()}>
                  Page {currPage} / {pageCount}
                </PaginationLink>
              </PaginationItem>
              <PaginationItem>
                <PaginationNext
                  size={"sm"}
                  href="#"
                  text="Next"
                  aria-disabled={currPage >= pageCount}
                  className={currPage >= pageCount ? "pointer-events-none opacity-50" : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    if (currPage < pageCount) goPage(currPage + 1);
                  }}
                />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
          <Button variant="outline" size="icon-sm" className="px-2" aria-label="Refresh" onClick={onRefresh}>
            <RefreshCw className="size-4" />
          </Button>
        </div>
      </div>
    </>
  );
}
