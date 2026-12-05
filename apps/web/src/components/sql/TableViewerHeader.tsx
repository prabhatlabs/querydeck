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
import { PenLine, Plus } from "lucide-react";

export type TableViewerView = "data" | "structure";

interface TableViewerHeaderProps {
  schema: string;
  table: string;
  rowCount: number;
  view: TableViewerView;
  openWrite: (op: "insert" | "update" | "delete") => void;
  openAddColumn: () => void;
  exportUrl: string;
  exportJson: string;
}

export default function TableViewerHeader({
  schema,
  table,
  rowCount,
  view,
  openWrite,
  openAddColumn,
  exportUrl,
  exportJson,
}: TableViewerHeaderProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <TabsList>
        <TabsTrigger value="data">Data</TabsTrigger>
        <TabsTrigger value="structure">Structure</TabsTrigger>
      </TabsList>
      <h2 className="text-lg font-bold">
        {schema}.{table}
      </h2>
      <Badge variant="secondary">{rowCount} rows</Badge>
      <div className="ml-auto flex gap-2">
        {view === "data" && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1">
                <PenLine className="size-3.5" /> Write
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => openWrite("insert")}>Insert row</DropdownMenuItem>
              <DropdownMenuItem onClick={() => openWrite("update")}>Update rows</DropdownMenuItem>
              <DropdownMenuItem className="text-destructive" onClick={() => openWrite("delete")}>
                Delete rows
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button variant="outline" size="sm" className="gap-1" onClick={openAddColumn}>
          <Plus className="size-3.5" /> Column
        </Button>
        {view === "data" && <ExportMenu csvUrl={exportUrl} jsonUrl={exportJson} />}
      </div>
    </div>
  );
}
