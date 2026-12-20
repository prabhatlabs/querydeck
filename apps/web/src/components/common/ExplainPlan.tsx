// Shared EXPLAIN viewer: a plan tree when the output can be structured, with the
// raw payload always one tab away. Engine-specific parsing lives in lib/explainPlan.
import { useEffect, useState } from "react";
import { JsonViewer } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@querydeck/ui/components/ui/tabs";
import { parseExplainPlan, type ExplainNode } from "../../lib/explainPlan";

function PlanNode({ node }: { node: ExplainNode }) {
  return (
    <div className="border-l py-0.5 pl-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-sm font-medium">{node.label}</span>
        {node.metrics.map((m) => (
          <Badge key={m} variant="secondary" className="text-[10px]">
            {m}
          </Badge>
        ))}
      </div>
      {node.details.map((d) => (
        <div key={d} className="break-all font-mono text-xs text-muted-foreground">
          {d}
        </div>
      ))}
      {node.children.length > 0 && (
        <div className="mt-1">
          {node.children.map((child, i) => (
            <PlanNode key={`${child.label}-${i}`} node={child} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function ExplainPlan({ engine, plan }: { engine: "postgres" | "mongo"; plan: unknown }) {
  const tree = parseExplainPlan(engine, plan);
  const [view, setView] = useState<"plan" | "raw">("plan");
  // A new result starts on the tree again (the tab choice is per result, not global).
  useEffect(() => {
    setView(parseExplainPlan(engine, plan) ? "plan" : "raw");
  }, [engine, plan]);
  if (!tree) return <JsonViewer value={plan} bordered className="mt-2" />;
  return (
    <Tabs value={view} onValueChange={(v) => setView(v as "plan" | "raw")} className="mt-2">
      <TabsList>
        <TabsTrigger value="plan">Plan</TabsTrigger>
        <TabsTrigger value="raw">Raw JSON</TabsTrigger>
      </TabsList>
      <TabsContent value="plan">
        <div className="max-h-96 overflow-auto border p-3">
          <PlanNode node={tree} />
        </div>
      </TabsContent>
      <TabsContent value="raw">
        <JsonViewer value={plan} bordered maxHeight="max-h-96" />
      </TabsContent>
    </Tabs>
  );
}
