import { Columns3 } from "lucide-react";
import { DataPagination } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@querydeck/ui/components/ui/dropdown-menu";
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
          <DropdownMenuContent align="start" className="w-56">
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
        <DataPagination
          page={page}
          pageCount={pageCount}
          pageSize={pageSize}
          onLimitChange={onLimitChange}
          onPageChange={onGoPage}
          onRefresh={onRefresh}
        />
      </div>
    </>
  );
}
