import { Button } from "@querydeck/ui/components/ui/button";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@querydeck/ui/components/ui/tabs";
import { Textarea } from "@querydeck/ui/components/ui/textarea";

export interface RowDetailSidebarProps {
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
  onSaveJson: () => void;
  onSaveForm: () => void;
}

export default function RowDetailSidebar({
  cols, colType, detailView, setDetailView, detailJson, setDetailJson, detailFields, setDetailFields, detailPending, onClose, onSaveJson, onSaveForm,
}: RowDetailSidebarProps) {
  return (
    <div className="w-100 shrink-0 min-h-0 border bg-background p-4 overflow-x-hidden overflow-y-auto">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Row details</h3>
        <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
      </div>
      <Tabs value={detailView} onValueChange={(v) => setDetailView(v as "json" | "form")} className="mt-2">
        <div className="flex items-center gap-2">
          <TabsList>
            <TabsTrigger value="form">Form</TabsTrigger>
            <TabsTrigger value="json">JSON</TabsTrigger>
          </TabsList>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
            <Button size="sm" disabled={detailPending} onClick={detailView === "json" ? onSaveJson : onSaveForm}>{detailPending ? "Saving..." : "Save"}</Button>
          </div>
        </div>
        <TabsContent value="json" className="mt-2">
          <Textarea className="font-mono text-xs" rows={20} value={detailJson} onChange={(e) => setDetailJson(e.target.value)} />
        </TabsContent>
        <TabsContent value="form" className="mt-2">
          <div className="space-y-2">
            {cols.map((c) => (
              <div key={c} className="grid items-center gap-0.5">
                <Label className="text-xs">{c} <span className="text-muted-foreground">({colType(c)})</span></Label>
                <Input className="col-span-2" value={detailFields[c] ?? ""} onChange={(e) => setDetailFields({ ...detailFields, [c]: e.target.value })} />
              </div>
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
