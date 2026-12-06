import { LayoutGrid, List } from "lucide-react";
import type { ViewMode } from "@querydeck/types";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";

/** Grid/list switch shared by the SQL data toolbar and the Mongo viewer header. */
export function ViewModeToggle({ mode, onChange }: { mode: ViewMode; onChange: (mode: ViewMode) => void }) {
  return (
    <Tabs value={mode} onValueChange={(value) => onChange(value as ViewMode)} className="w-fit">
      <TabsList>
        <TabsTrigger value="grid" aria-label="Grid view" className="px-2">
          <LayoutGrid className="size-4" />
        </TabsTrigger>
        <TabsTrigger value="list" aria-label="List view" className="px-2">
          <List className="size-4" />
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}

export default ViewModeToggle;
