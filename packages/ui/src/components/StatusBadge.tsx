import { Badge } from "./ui/badge";
import type { RecordStatus } from "@querydeck/types";

const variant: Record<RecordStatus, "default" | "destructive" | "secondary" | "outline"> = {
  success: "default",
  blocked: "destructive",
  failure: "secondary",
};

export function StatusBadge({ status }: { status: RecordStatus | string }) {
  return <Badge variant={variant[status as RecordStatus] ?? "secondary"}>{String(status)}</Badge>;
}

export function PolicyBadge({ decision }: { decision: string }) {
  return (
    <Badge variant={decision === "allowed" ? "default" : decision === "blocked" ? "destructive" : "secondary"}>
      {decision}
    </Badge>
  );
}
