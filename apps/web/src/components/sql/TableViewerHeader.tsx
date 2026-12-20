import { ExportMenu, SelectionBadge } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Button } from "@querydeck/ui/components/ui/button";
import { TabsList, TabsTrigger } from "@querydeck/ui/components/ui/tabs";
import { Plus, Upload } from "lucide-react";
import { WriteMenu } from "../common/WriteMenu";

export type TableViewerView = "data" | "structure" | "ddl";

interface TableViewerHeaderProps {
  schema: string;
  table: string;
  rowCount: number;
  selectedCount: number;
  view: TableViewerView;
  openWrite: (op: "insert" | "update" | "delete") => void;
  openAddColumn: () => void;
  onImport: () => void;
  exportUrl: string;
  exportJson: string;
}

export default function TableViewerHeader({
  schema,
  table,
  rowCount,
  selectedCount,
  view,
  openWrite,
  openAddColumn,
  onImport,
  exportUrl,
  exportJson,
}: TableViewerHeaderProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <TabsList>
        <TabsTrigger value="data">Data</TabsTrigger>
        <TabsTrigger value="structure">Structure</TabsTrigger>
        <TabsTrigger value="ddl">DDL</TabsTrigger>
      </TabsList>
      <h2 className="text-lg font-bold">
        {schema}.{table}
      </h2>
      <Badge variant="secondary">{rowCount} rows</Badge>
      <SelectionBadge count={selectedCount} noun="rows" />
      <div className="ml-auto flex gap-2">
        {view === "data" && (
          <WriteMenu
            items={[
              { label: "Insert row", onClick: () => openWrite("insert") },
              { label: "Update rows", onClick: () => openWrite("update") },
              { label: "Delete rows", onClick: () => openWrite("delete"), destructive: true },
            ]}
          />
        )}
        <Button variant="outline" size="sm" className="gap-1" onClick={openAddColumn}>
          <Plus className="size-3.5" /> Column
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="gap-1"
          onClick={onImport}
          title={`Import CSV or JSON into ${schema}.${table}`}
        >
          <Upload className="size-3.5" /> Import
        </Button>
        {view === "data" && <ExportMenu csvUrl={exportUrl} jsonUrl={exportJson} />}
      </div>
    </div>
  );
}
