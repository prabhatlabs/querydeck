import type { MongoWriteOp, ViewMode } from "@querydeck/types";
import { ExportMenu, SelectionBadge, ViewModeToggle } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { TabsList, TabsTrigger } from "@querydeck/ui/components/ui/tabs";
import { WriteMenu } from "../common/WriteMenu";

export type DocumentView = "documents" | "structure";

interface DocumentViewerHeaderProps {
  dbName: string;
  collection: string;
  total: number;
  selectedCount: number;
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
  selectedCount,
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
      <SelectionBadge count={selectedCount} noun="docs" />
      {indexCount > 0 && <Badge variant="outline">{indexCount} indexes</Badge>}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <WriteMenu
          items={[
            { label: "Insert document", onClick: () => onWrite("insert") },
            { label: "Update documents", onClick: () => onWrite("update") },
            { label: "Delete documents", onClick: () => onWrite("delete"), destructive: true },
          ]}
        />
        <ExportMenu csvUrl={exportCsvUrl} jsonUrl={exportJsonUrl} />
        <ViewModeToggle mode={mode} onChange={onModeChange} />
      </div>
    </div>
  );
}
