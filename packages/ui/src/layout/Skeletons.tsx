// Skeleton loading placeholders shared by SQL and Mongo views (grids, trees, editors).
import { cn } from "cn";
import { Skeleton } from "../components/ui/skeleton";

const BAR_WIDTHS = ["w-full", "w-11/12", "w-5/6", "w-3/4"];

/** Vertical stack of skeleton bars — sidebar trees, document lists, editor results. */
export function SkeletonRows({ rows = 4, className, color }: { rows?: number; className?: string; color?: string }) {
  return (
    <div className={cn("space-y-2.5", className)}>
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton
          key={i}
          className={
            color ? cn("h-4", color, BAR_WIDTHS[i % BAR_WIDTHS.length]) : cn("h-4", BAR_WIDTHS[i % BAR_WIDTHS.length])
          }
        />
      ))}
    </div>
  );
}

/** Skeleton data grid — header row plus body rows, mirrors the table frame. */
export function SkeletonTable({ rows = 6, cols = 5, className }: { rows?: number; cols?: number; className?: string }) {
  return (
    <div className={cn("w-full border", className)}>
      <div className="flex gap-2 border-b p-3">
        {Array.from({ length: cols }).map((_, i) => (
          <Skeleton key={i} className="h-4 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex gap-2 border-b p-3">
          {Array.from({ length: cols }).map((_, c) => (
            <Skeleton key={c} className="h-4 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Sidebar tree skeleton — rows shaped like the explorer's ghost tree buttons
 *  (chevron gutter + label bar). `nested` matches the indented table/collection rows. */
export function SkeletonTree({
  rows = 5,
  nested = false,
  className,
}: {
  rows?: number;
  nested?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("space-y-0.5", className)}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className={cn("flex h-9 w-full items-center gap-2 rounded-md", nested ? "pl-2 pr-4" : "px-4")}>
          <Skeleton className={cn("shrink-0", nested ? "size-3.5" : "size-4")} />
          <Skeleton className={cn("h-4", BAR_WIDTHS[i % BAR_WIDTHS.length])} />
        </div>
      ))}
    </div>
  );
}
