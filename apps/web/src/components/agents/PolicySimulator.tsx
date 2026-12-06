import { useState } from "react";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { Button } from "@querydeck/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@querydeck/ui/components/ui/dialog";
import { Label } from "@querydeck/ui/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { Textarea } from "@querydeck/ui/components/ui/textarea";
import { StateMessage } from "@querydeck/ui";
import { api } from "../../lib/api";
import type { Engine, SimulationResult } from "@querydeck/types";
import { errorMessage } from "../../lib/valueUtils";

const SQL_EXAMPLE = "SELECT id, email FROM public.users WHERE id = 1";
const MONGO_FILTER_EXAMPLE = '{\n  "status": "active"\n}';
const MONGO_PIPELINE_EXAMPLE = '[\n  { "$match": { "status": "active" } },\n  { "$limit": 10 }\n]';

/** Runs the SAME decision code as the live pipeline; never executes the query. */
export function PolicySimulator({
  agentId,
  workspaceId,
  engine,
}: {
  agentId: string;
  workspaceId: string;
  engine: Engine;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"sql" | "mongo-find" | "mongo-aggregate">(
    engine === "postgres" ? "sql" : "mongo-find",
  );
  const [text, setText] = useState(engine === "postgres" ? SQL_EXAMPLE : MONGO_FILTER_EXAMPLE);
  const [db, setDb] = useState("");
  const [collection, setCollection] = useState("");
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      let body;
      if (kind === "sql") {
        body = { agentId, workspaceId, kind, sql: text };
      } else if (kind === "mongo-aggregate") {
        body = { agentId, workspaceId, kind, db, collection, pipeline: JSON.parse(text) as Record<string, unknown>[] };
      } else {
        body = { agentId, workspaceId, kind, db, collection, filter: JSON.parse(text) as Record<string, unknown> };
      }
      setResult(await api.simulate(body));
    } catch (err) {
      setResult(null);
      setError(errorMessage(err, "Simulation failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Simulate
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Policy simulator</DialogTitle>
          <DialogDescription>
            Paste a query and see the allow/deny decision before enabling it. Nothing is executed.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Label>Kind</Label>
            <Select
              value={kind}
              onValueChange={(v) => {
                const next = v as typeof kind;
                setKind(next);
                setResult(null);
                setText(
                  next === "sql" ? SQL_EXAMPLE : next === "mongo-find" ? MONGO_FILTER_EXAMPLE : MONGO_PIPELINE_EXAMPLE,
                );
              }}
            >
              <SelectTrigger className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {engine === "postgres" ? (
                  <SelectItem value="sql">SQL statement</SelectItem>
                ) : (
                  <>
                    <SelectItem value="mongo-find">Mongo find (filter)</SelectItem>
                    <SelectItem value="mongo-aggregate">Mongo aggregate (pipeline)</SelectItem>
                  </>
                )}
              </SelectContent>
            </Select>
            {kind !== "sql" && (
              <>
                <Label htmlFor="sim-db">db</Label>
                <input
                  id="sim-db"
                  className="h-8 w-28 rounded-md border bg-background px-2 text-sm"
                  value={db}
                  onChange={(e) => setDb(e.target.value)}
                />
                <Label htmlFor="sim-col">collection</Label>
                <input
                  id="sim-col"
                  className="h-8 w-32 rounded-md border bg-background px-2 text-sm"
                  value={collection}
                  onChange={(e) => setCollection(e.target.value)}
                />
              </>
            )}
          </div>
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="min-h-40 font-mono text-xs"
            spellCheck={false}
          />
          <Button disabled={busy} onClick={() => void run()}>
            {busy ? "Simulating…" : "Run simulation"}
          </Button>
          {error && <StateMessage variant="error" title={error} />}
          {result && (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Badge variant={result.allowed ? "default" : "destructive"}>
                  {result.allowed ? "allowed" : "blocked"}
                </Badge>
                <span className="text-sm">{result.reason}</span>
              </div>
              {result.warnings.length > 0 && (
                <ul className="rounded-md bg-muted p-2 text-xs">
                  {result.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
              <div className="space-y-1">
                {result.decisions.map((d, i) => (
                  <div key={i} className="flex items-center gap-2 text-xs">
                    <Badge variant={d.allowed ? "secondary" : "outline"}>{d.allowed ? "allow" : "deny"}</Badge>
                    <span className="font-mono">{d.operation}</span>
                    <span className="text-muted-foreground">{d.scope}</span>
                    <span className="ml-auto text-muted-foreground">{d.rule}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
