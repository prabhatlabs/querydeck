import type { ReactNode } from "react";
import { StateMessage } from "./StateMessage";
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
  /** Set false when the underlying row/document no longer exists; renders only the chrome plus a placeholder. */
  hasSelection?: boolean;
  /** Placeholder text shown when hasSelection is false. */
  noSelectionMessage?: string;
  /** App-supplied Monaco editor; falls back to the shadcn Textarea. */
  jsonEditor?: ReactNode;
}

export default function DetailPanel({
  cols,
  colType,
  detailView,
  setDetailView,
  detailJson,
  setDetailJson,
  detailFields,
  setDetailFields,
  detailPending,
  onClose,
  onSaveJson,
  onSaveForm,
  title = "Row details",
  description,
  emptyMessage = "No fields.",
  error,
  labelClassName = "font-mono text-xs",
  hasSelection = true,
  noSelectionMessage = "No record selected.",
  jsonEditor,
}: DetailPanelProps) {
  return (
    <div className="h-full w-full min-h-0 border bg-background p-2 overflow-x-hidden overflow-y-auto">
      <div className="flex items-center justify-between mb-1">
        <div>
          <h3 className="font-semibold">{title}</h3>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>

      {!hasSelection ? (
        <StateMessage variant="info" title={noSelectionMessage} className="mt-4 text-center" />
      ) : (
        <Tabs value={detailView} onValueChange={(v) => setDetailView(v as "json" | "form")} className="">
          <div className="flex items-center gap-2">
            <TabsList>
              <TabsTrigger value="form">Form</TabsTrigger>
              <TabsTrigger value="json">JSON</TabsTrigger>
            </TabsList>
            <div className="ml-auto flex gap-2">
              <Button variant="outline" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button size="sm" disabled={detailPending} onClick={detailView === "json" ? onSaveJson : onSaveForm}>
                {detailPending ? "Saving..." : "Save"}
              </Button>
            </div>
          </div>
          {error && <StateMessage variant="error" boxed={false} title={error} className="mt-2 text-xs" />}
          <TabsContent value="json" className="mt-2 overflow-y-auto h-full">
            {jsonEditor ?? (
              <Textarea
                className="font-mono text-xs"
                rows={20}
                value={detailJson}
                onChange={(e) => setDetailJson(e.target.value)}
              />
            )}
          </TabsContent>
          <TabsContent value="form" className="mt-2 space-y-2 overflow-y-auto h-full">
            {cols.length === 0 ? (
              <StateMessage variant="info" title={emptyMessage} />
            ) : (
              cols.map((col) => (
                <div key={col} className="grid items-center gap-0.5">
                  <Label className={labelClassName}>
                    {col}
                    {colType(col) && <span className="text-muted-foreground"> ({colType(col)})</span>}
                  </Label>
                  <Input
                    className="col-span-2 font-mono text-xs"
                    value={detailFields[col] ?? ""}
                    onChange={(e) => setDetailFields({ ...detailFields, [col]: e.target.value })}
                  />
                </div>
              ))
            )}
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
