import { isSqlSavedViewDefinition, type SavedViewPublic } from "@querydeck/types";
import { formatTimestamp } from "@querydeck/ui";
import { Badge } from "@querydeck/ui/components/ui/badge";
import { EngineBadge } from "../EngineBadge";
import { viewTarget } from "./viewFormat";

/** The identity strip under a view's title — engine, definition format, target and workspace. */
export function ViewMeta({ view, workspaceName }: { view: SavedViewPublic; workspaceName: string }) {
  return (
    <div className="col-span-2 flex shrink-0 items-center justify-between gap-2">
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <EngineBadge engine={view.engine} />
        <Badge variant="outline">{isSqlSavedViewDefinition(view.definition) ? "SQL" : "Aggregation"}</Badge>
        {view.ownerAgentId && <Badge variant="outline">created by {view.ownerAgentId}</Badge>}
        <span className="font-mono text-xs">{viewTarget(view.definition)}</span>
        <span className="text-xs text-muted-foreground">{workspaceName}</span>
      </div>
      <p className="shrink-0 text-xs text-muted-foreground">Updated {formatTimestamp(view.updated_at)}</p>
    </div>
  );
}
