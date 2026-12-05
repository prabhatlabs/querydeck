import type { FilterOperator } from "@querydeck/types";
import { FilterBuilder } from "@querydeck/ui";
import {
  MONGO_FILTER_OPERATORS,
  activeMongoFilters,
  hasMongoFilterDraft,
  mongoFilterNeedsValue,
  type MongoFilterRow,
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
  fields,
  filters,
  onAddFilter,
  onRemoveFilter,
  onUpdateFilter,
  onClearFilters,
}: MongoFilterBuilderProps) {
  return (
    <FilterBuilder
      fields={fields}
      rows={filters}
      operators={MONGO_FILTER_OPERATORS}
      activeCount={activeMongoFilters(filters).length}
      hasDraft={hasMongoFilterDraft(filters)}
      needsValue={(op) => mongoFilterNeedsValue(op as FilterOperator)}
      fieldLabel="Field..."
      conjunctionLabels={["match", "and"]}
      helperText="Values are parsed as JSON when possible (numbers, booleans, objects); otherwise used as strings. Nested fields use dot notation."
      onAdd={onAddFilter}
      onRemove={onRemoveFilter}
      onUpdate={(index, patch) => onUpdateFilter(index, patch as Partial<MongoFilterRow>)}
      onClear={onClearFilters}
    />
  );
}
