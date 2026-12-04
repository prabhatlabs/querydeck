import { useState } from "react";
import { ChevronDown, ChevronUp, Filter, Plus, X } from "lucide-react";
import type { FilterOperator } from "@querydeck/types";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Button } from "@querydeck/ui/components/ui/button";
import { Input } from "@querydeck/ui/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import {
  MONGO_FILTER_OPERATORS, activeMongoFilters,
  hasMongoFilterDraft, mongoFilterNeedsValue, type MongoFilterRow,
} from "./mongoFilterUtils";

interface MongoFilterBuilderProps {
  fields: string[];
  filters: MongoFilterRow[];
  onAddFilter: () => void;
  onRemoveFilter: (index: number) => void;
  onUpdateFilter: (index: number, patch: Partial<MongoFilterRow>) => void;
  onClearFilters: () => void;
}

export default function MongoFilterBuilder({
  fields, filters, onAddFilter, onRemoveFilter, onUpdateFilter, onClearFilters,
}: MongoFilterBuilderProps) {
  const [open, setOpen] = useState(false);
  const activeCount = activeMongoFilters(filters).length;

  return (
    <>
      <Button variant="outline" size="sm" className="gap-1" onClick={() => setOpen((v) => !v)}>
        <Filter className="size-3.5" />
        Filters
        {activeCount > 0 && <Badge variant="secondary" className="h-4 px-1 text-[10px]">{activeCount}</Badge>}
        {open ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
      </Button>
      {open && (
        <div className="mt-2 space-y-2">
          {filters.map((filter, index) => (
            <div key={index} className="flex flex-wrap items-center gap-2">
              <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label="Remove filter" onClick={() => onRemoveFilter(index)}>
                <X className="size-3.5" />
              </Button>
              <span className="w-10 text-sm text-muted-foreground">{index === 0 ? "match" : "and"}</span>
              <Select value={filter.field || "none"} onValueChange={(v) => onUpdateFilter(index, { field: v === "none" ? "" : v })}>
                <SelectTrigger className="w-44"><SelectValue placeholder="Field..." /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Field...</SelectItem>
                  {fields.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={filter.operator} onValueChange={(v) => onUpdateFilter(index, { operator: v as FilterOperator })}>
                <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MONGO_FILTER_OPERATORS.map((op) => <SelectItem key={op.value} value={op.value}>{op.label}</SelectItem>)}
                </SelectContent>
              </Select>
              {mongoFilterNeedsValue(filter.operator) && (
                <Input
                  value={filter.value}
                  onChange={(e) => onUpdateFilter(index, { value: e.target.value })}
                  placeholder="value..."
                  className="w-48"
                />
              )}
              {index === filters.length - 1 && (
                <>
                  <Button variant="outline" size="sm" className="gap-1" onClick={onAddFilter} disabled={fields.length === 0}>
                    <Plus className="size-3.5" /> Add filter
                  </Button>
                  <Button variant="ghost" size="sm" onClick={onClearFilters} disabled={!hasMongoFilterDraft(filters)}>Clear filters</Button>
                </>
              )}
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            Values are parsed as JSON when possible (numbers, booleans, objects); otherwise used as strings. Nested fields use dot notation.
          </p>
        </div>
      )}
    </>
  );
}
