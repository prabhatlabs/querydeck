import type { ReactNode } from "react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import { Textarea } from "./ui/textarea";

// Presentational shell shared by SQL row details and Mongo document details.
// State and diffing stay with each engine; the markup/chrome lives here once.
export interface DetailPanelProps {
  cols: string[];
  colType: (col: string) => string;
  detailView: "json" | "form";
  setDetailView: (v: "json" | "form") => void;
  detailJson: string;
  setDetailJson: (v: string) => void;
  detailFields: Record<string, string>;
  setDetailFields: (v: Record<string, string>) => void;
  detailPending: boolean;
  onClose: () => void;
  onSaveJson: () => void | Promise<void>;
  onSaveForm: () => void | Promise<void>;
  title?: string;
  description?: string;
  emptyMessage?: string;
  error?: string | null;
  labelClassName?: string;
  /** App-supplied Monaco editor; falls back to the shadcn Textarea. */
  jsonEditor?: ReactNode;
}

export default function DetailPanel({
  cols, colType, detailView, setDetailView, detailJson, setDetailJson,
  detailFields, setDetailFields, detailPending, onClose, onSaveJson, onSaveForm,
  title = "Row details", description, emptyMessage = "No fields.", error,
  labelClassName = "font-mono text-xs", jsonEditor,
}: DetailPanelProps) {
  return (
    <div className="w-100 shrink-0 min-h-0 border bg-background p-4 overflow-x-hidden overflow-y-auto">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">{title}</h3>
        <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
      </div>
      {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
      <Tabs value={detailView} onValueChange={(v) => setDetailView(v as "json" | "form")} className="mt-2">
        <div className="flex items-center gap-2">
          <TabsList>
            <TabsTrigger value="form">Form</TabsTrigger>
            <TabsTrigger value="json">JSON</TabsTrigger>
          </TabsList>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
            <Button size="sm" disabled={detailPending} onClick={detailView === "json" ? onSaveJson : onSaveForm}>
              {detailPending ? "Saving..." : "Save"}
            </Button>
          </div>
        </div>
        {error && <p className="mt-2 text-xs text-destructive">{error}</p>}
        <TabsContent value="json" className="mt-2">
          {jsonEditor ?? (
            <Textarea className="font-mono text-xs" rows={20} value={detailJson} onChange={(e) => setDetailJson(e.target.value)} />
          )}
        </TabsContent>
        <TabsContent value="form" className="mt-2 space-y-2">
          {cols.length === 0 ? (
            <p className="text-sm text-muted-foreground">{emptyMessage}</p>
          ) : cols.map((col) => (
            <div key={col} className="grid items-center gap-0.5">
              <Label className={labelClassName}>
                {col}{colType(col) && <span className="text-muted-foreground"> ({colType(col)})</span>}
              </Label>
              <Input className="col-span-2 font-mono text-xs" value={detailFields[col] ?? ""} onChange={(e) => setDetailFields({ ...detailFields, [col]: e.target.value })} />
            </div>
          ))}
        </TabsContent>
      </Tabs>
    </div>
  );
}
