import { Columns3, RefreshCw } from "lucide-react";
import { LimitSelect } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@querydeck/ui/components/ui/dropdown-menu";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@querydeck/ui/components/ui/pagination";
import MongoAdvancedJson from "./MongoAdvancedJson";
import MongoFilterBuilder from "./MongoFilterBuilder";
import MongoSortSelect from "./MongoSortSelect";
import type { MongoFilterRow } from "./mongoFilterUtils";

interface DocumentFiltersProps {
  fields: string[];
  filters: MongoFilterRow[];
  filterText: string;
  sortText: string;
  hiddenFields: Set<string>;
  pageSize: number;
  page: number;
  pageCount: number;
  onAddFilter: () => void;
  onRemoveFilter: (index: number) => void;
  onUpdateFilter: (index: number, patch: Partial<MongoFilterRow>) => void;
  onClearFilters: () => void;
  onFilterTextChange: (value: string) => void;
  onSortTextChange: (value: string) => void;
  onApplySort: (text: string) => void;
  onToggleField: (field: string) => void;
  onApply: () => void;
  onLimitChange: (limit: number) => void;
  onGoPage: (page: number) => void;
  onRefresh: () => void;
}

export default function DocumentFilters({
  fields,
  filters,
  filterText,
  sortText,
  hiddenFields,
  pageSize,
  page,
  pageCount,
  onAddFilter,
  onRemoveFilter,
  onUpdateFilter,
  onClearFilters,
  onFilterTextChange,
  onSortTextChange,
  onApplySort,
  onToggleField,
  onApply,
  onLimitChange,
  onGoPage,
  onRefresh,
}: DocumentFiltersProps) {
  return (
    <>
      <div className="mt-2 flex shrink-0 flex-wrap items-center gap-2">
        <MongoFilterBuilder
          fields={fields}
          filters={filters}
          onAddFilter={onAddFilter}
          onRemoveFilter={onRemoveFilter}
          onUpdateFilter={onUpdateFilter}
          onClearFilters={onClearFilters}
        />
        <MongoAdvancedJson
          filterValue={filterText}
          onFilterChange={onFilterTextChange}
          sortValue={sortText}
          onSortChange={onSortTextChange}
        />
        <MongoSortSelect fields={fields} sortText={sortText} onSort={onApplySort} onClear={() => onApplySort("{}")} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="gap-1">
              <Columns3 className="size-3.5" /> Fields
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56 bg-popover before:backdrop-blur-none">
            <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">Visible fields</div>
            {fields.map((field) => (
              <div key={field} className="flex items-center gap-2 px-2 py-1">
                <Checkbox
                  checked={field === "_id" || !hiddenFields.has(field)}
                  disabled={field === "_id"}
                  onCheckedChange={() => onToggleField(field)}
                />
                <span className="flex-1 truncate font-mono text-xs">{field}</span>
              </div>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="mt-2 flex shrink-0 flex-wrap items-center gap-2">
        <Button size="sm" onClick={onApply}>
          Apply
        </Button>
        <div className="ml-auto flex items-center gap-2 text-sm">
          <LimitSelect value={pageSize} onValueChange={onLimitChange} />
          <Pagination className="mx-0 w-auto justify-end">
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious
                  size="sm"
                  href="#"
                  text="Prev"
                  aria-disabled={page <= 1}
                  className={page <= 1 ? "pointer-events-none opacity-50" : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    if (page > 1) onGoPage(page - 1);
                  }}
                />
              </PaginationItem>
              <PaginationItem>
                <PaginationLink href="#" size="sm" isActive onClick={(e) => e.preventDefault()}>
                  Page {page} / {pageCount}
                </PaginationLink>
              </PaginationItem>
              <PaginationItem>
                <PaginationNext
                  size="sm"
                  href="#"
                  text="Next"
                  aria-disabled={page >= pageCount}
                  className={page >= pageCount ? "pointer-events-none opacity-50" : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    if (page < pageCount) onGoPage(page + 1);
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
