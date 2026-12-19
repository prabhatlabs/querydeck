import type { ReactNode } from "react";
import { Button } from "./ui/button";

interface TruncationNoticeProps {
  /** Rows/documents currently shown in the viewer. */
  loaded: number;
  /** Total available on the server, when known. */
  total?: number | null;
  /** True while the next page is being fetched. */
  loading?: boolean;
  /** Error from the last load-more attempt. */
  error?: string | null;
  /** Called when the user asks for the next page. Omit to hide the button. */
  onLoadMore?: () => void;
  /** Overrides the load-more button label ("Load more", "Next page", ...). */
  actionLabel?: string;
  /** False when every stored row has been loaded. */
  hasMore?: boolean;
  /** Right-side hint shown when there is nothing to load (e.g. a hard row cap). */
  note?: ReactNode;
  /** "rows" for SQL, "documents" for Mongo. */
  noun?: string;
  className?: string;
}

/**
 * One shared banner for results cut by a row/size limit. It tells the user the
 * result is incomplete and (when resume is available) lets them page in the rest
 * from the server-side spool without re-running the query.
 */
export function TruncationNotice({
  loaded,
  total = null,
  loading = false,
  error = null,
  onLoadMore,
  actionLabel = "Load more",
  hasMore = true,
  note,
  noun = "rows",
  className,
}: TruncationNoticeProps) {
  return (
    <div className={`flex flex-wrap items-center gap-2 border bg-muted/40 px-3 py-2 text-sm ${className ?? ""}`}>
      <span className="text-foreground">
        Showing {loaded}
        {total !== null ? ` of ${total}` : ""} {noun} — the result was truncated by a limit.
      </span>
      {error && <span className="text-destructive">{error}</span>}
      <span className="ml-auto flex items-center gap-2">
        {hasMore && onLoadMore ? (
          <Button variant="outline" size="sm" onClick={onLoadMore} disabled={loading}>
            {loading ? "Loading..." : actionLabel}
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">
            {note ?? (hasMore ? null : `All available ${noun} loaded.`)}
          </span>
        )}
      </span>
    </div>
  );
}

export default TruncationNotice;
