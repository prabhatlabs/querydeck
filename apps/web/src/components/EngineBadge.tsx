import { Badge } from "@dbhub/ui/components/ui/badge";
import type { Engine } from "@dbhub/types";

export function EngineBadge({ engine, className }: { engine: Engine; className?: string }) {
  const colorClass =
    engine === "postgres"
      ? "bg-engine-postgres/15 text-engine-postgres border-engine-postgres/30"
      : "bg-engine-mongo/15 text-engine-mongo border-engine-mongo/30";
  return (
    <Badge variant="outline" className={`${colorClass} ${className ?? ""}`.trim()}>
      {engine}
    </Badge>
  );
}
