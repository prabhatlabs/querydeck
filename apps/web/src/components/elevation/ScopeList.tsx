import { Badge } from "@querydeck/ui/components/ui/badge";
import { scopeLines } from "./elevationFormat";

export function OpsBadges({ ops }: { ops: string[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {(ops.length > 0 ? ops : ["*"]).map((op) => (
        <Badge key={op} variant="secondary">
          {op}
        </Badge>
      ))}
    </div>
  );
}

export function ScopeList({ scopes }: { scopes: unknown }) {
  const lines = scopeLines(scopes);
  if (lines.length === 0) return <p className="text-xs text-muted-foreground">Applies to the whole workspace.</p>;
  return (
    <ul className="space-y-1">
      {lines.map((line, index) => (
        <li key={`${line}-${index}`} className="font-mono text-xs">
          {line}
        </li>
      ))}
    </ul>
  );
}
