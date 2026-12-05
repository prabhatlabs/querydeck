import { LayoutGrid, List, PenLine } from "lucide-react";
import type { MongoWriteOp, ViewMode } from "@querydeck/types";
import { ExportMenu } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Button } from "@querydeck/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@querydeck/ui/components/ui/dropdown-menu";
import { TabsList, TabsTrigger } from "@querydeck/ui/components/ui/tabs";

export type DocumentView = "documents" | "structure";

interface DocumentViewerHeaderProps {
  dbName: string;
  collection: string;
  total: number;
  indexCount: number;
  mode: ViewMode;
  onModeChange: (mode: ViewMode) => void;
  onWrite: (op: MongoWriteOp) => void;
  exportCsvUrl: string;
  exportJsonUrl: string;
}

export default function DocumentViewerHeader({
  dbName,
  collection,
  total,
  indexCount,
  mode,
  onModeChange,
  onWrite,
  exportCsvUrl,
  exportJsonUrl,
}: DocumentViewerHeaderProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <TabsList>
        <TabsTrigger value="documents">Documents</TabsTrigger>
        <TabsTrigger value="structure">Structure</TabsTrigger>
      </TabsList>
      <h2 className="text-lg font-bold">
        {dbName}.{collection}
      </h2>
      <Badge variant="secondary">{total} docs</Badge>
      {indexCount > 0 && <Badge variant="outline">{indexCount} indexes</Badge>}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="gap-1">
              <PenLine className="size-3.5" /> Write
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => onWrite("insert")}>Insert document</DropdownMenuItem>
            <DropdownMenuItem onClick={() => onWrite("update")}>Update documents</DropdownMenuItem>
            <DropdownMenuItem className="text-destructive" onClick={() => onWrite("delete")}>
              Delete documents
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <ExportMenu csvUrl={exportCsvUrl} jsonUrl={exportJsonUrl} />
        <div className="flex items-center gap-1">
          <Button
            variant={mode === "grid" ? "default" : "outline"}
            size="icon-sm"
            className="px-2"
            aria-label="Grid view"
            onClick={() => onModeChange("grid")}
          >
            <LayoutGrid className="size-4" />
          </Button>
          <Button
            variant={mode === "list" ? "default" : "outline"}
            size="icon-sm"
            className="px-2"
            aria-label="List view"
            onClick={() => onModeChange("list")}
          >
            <List className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
