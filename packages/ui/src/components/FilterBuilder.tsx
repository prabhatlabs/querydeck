import { useState } from "react";
import { ChevronDown, ChevronUp, Filter, Plus, X } from "lucide-react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

// Shared filter-row chrome. SQL supplies columns + parameterised operators;
// Mongo supplies dotted fields + JSON operators. Compilation stays in each app.
export interface FilterBuilderRow {
  field: string;
  operator: string;
  value: string;
}

export interface FilterBuilderOption {
  value: string;
  label: string;
}

interface FilterBuilderProps {
  fields: string[];
  rows: FilterBuilderRow[];
  operators: FilterBuilderOption[];
  activeCount: number;
  hasDraft: boolean;
  needsValue: (operator: string) => boolean;
  fieldLabel: string;
  conjunctionLabels: [string, string];
  operatorWidth?: string;
  helperText?: string;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onUpdate: (index: number, patch: Partial<FilterBuilderRow>) => void;
  onClear: () => void;
}

export default function FilterBuilder({
  fields,
  rows,
  operators,
  activeCount,
  hasDraft,
  needsValue,
  fieldLabel,
  conjunctionLabels,
  operatorWidth = "w-40",
  helperText,
  onAdd,
  onRemove,
  onUpdate,
  onClear,
}: FilterBuilderProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button variant="outline" size="sm" className="gap-1" onClick={() => setOpen((v) => !v)}>
        <Filter className="size-3.5" />
        Filters
        {activeCount > 0 && (
          <Badge variant="secondary" className="h-4 px-1 text-[10px]">
            {activeCount}
          </Badge>
        )}
        {open ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
      </Button>
      {open && (
        // order-last keeps the rows on the row below every toolbar control;
        // w-full makes them span the whole toolbar instead of the button's width.
        <div className="order-last mt-2 w-full space-y-2">
          {rows.map((row, index) => (
            <div key={index} className="flex flex-wrap items-center gap-2">
              <Button
                variant="ghost"
                size="icon-sm"
                className="shrink-0"
                aria-label="Remove filter"
                onClick={() => onRemove(index)}
              >
                <X className="size-3.5" />
              </Button>
              <span className="w-10 text-sm text-muted-foreground">
                {index === 0 ? conjunctionLabels[0] : conjunctionLabels[1]}
              </span>
              <Select
                value={row.field || "none"}
                onValueChange={(v) => onUpdate(index, { field: v === "none" ? "" : v })}
              >
                <SelectTrigger className="w-44">
                  <SelectValue placeholder={fieldLabel} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{fieldLabel}</SelectItem>
                  {fields.map((f) => (
                    <SelectItem key={f} value={f}>
                      {f}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={row.operator} onValueChange={(v) => onUpdate(index, { operator: v })}>
                <SelectTrigger className={operatorWidth}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {operators.map((op) => (
                    <SelectItem key={op.value} value={op.value}>
                      {op.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {needsValue(row.operator) && (
                <Input
                  value={row.value}
                  onChange={(e) => onUpdate(index, { value: e.target.value })}
                  placeholder="value..."
                  className="w-48"
                />
              )}
              {index === rows.length - 1 && (
                <>
                  <Button variant="outline" size="sm" className="gap-1" onClick={onAdd} disabled={fields.length === 0}>
                    <Plus className="size-3.5" /> Add filter
                  </Button>
                  <Button variant="ghost" size="sm" onClick={onClear} disabled={!hasDraft}>
                    Clear filters
                  </Button>
                </>
              )}
            </div>
          ))}
          {helperText && <p className="text-xs text-muted-foreground">{helperText}</p>}
        </div>
      )}
    </>
  );
}
