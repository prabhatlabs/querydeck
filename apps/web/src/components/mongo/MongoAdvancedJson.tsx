import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@querydeck/ui/components/ui/button";
import { Label } from "@querydeck/ui/components/ui/label";
import JsonEditor from "../common/JsonEditor";

/** One toggle for the advanced JSON filter and sort editors, shown side by side. */
export default function MongoAdvancedJson({
  filterValue,
  onFilterChange,
  sortValue,
  onSortChange,
}: {
  filterValue: string;
  onFilterChange: (value: string) => void;
  sortValue: string;
  onSortChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button variant="outline" size="sm" className="gap-1" onClick={() => setOpen((v) => !v)}>
        Advanced (JSON)
        {open ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
      </Button>
      {open && (
        <div className="order-last mt-2 grid w-full grid-cols-2 gap-2">
          <div className="space-y-2">
            <Label>Filter</Label>
            <JsonEditor
              rows={6}
              value={filterValue}
              onChange={onFilterChange}
              placeholder='{"name":"user_1"}'
              className="font-mono text-xs"
            />
          </div>
          <div className="space-y-2">
            <Label>Sort</Label>
            <JsonEditor
              rows={6}
              value={sortValue}
              onChange={onSortChange}
              placeholder='{"created_at":-1}'
              className="font-mono text-xs"
            />
          </div>
        </div>
      )}
    </>
  );
}
