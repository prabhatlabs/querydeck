import { Background, ReactFlowProvider } from "@xyflow/react";
import { LoaderCircle } from "lucide-react";

/** Loading placeholder for the schema canvas: the real dotted backdrop with fog drifting over it.
 *  The fog is built from long, soft banks (not round blobs) in the theme's muted tone, so it
 *  veils the grid lightly instead of darkening it. */
export function SchemaCanvasSkeleton({ className = "border" }: { className?: string }) {
  return (
    <ReactFlowProvider>
      {/* `react-flow` keeps the dot colors on the app theme; `isolate` keeps the dotted
          layer (z-index: -1) above the container background. */}
      <div className={`react-flow relative isolate h-full w-full overflow-hidden bg-background ${className}`.trim()}>
        <Background className="bg-background" />
        <div className="pointer-events-none absolute -inset-[35%] animate-fog-drift will-change-transform blur-3xl bg-[radial-gradient(ellipse_75%_28%_at_35%_45%,color-mix(in_oklab,var(--muted-foreground)_20%,transparent),transparent_72%)]" />
        <div className="pointer-events-none absolute -inset-[35%] animate-fog-drift-reverse will-change-transform blur-3xl bg-[radial-gradient(ellipse_26%_72%_at_65%_55%,color-mix(in_oklab,var(--muted-foreground)_15%,transparent),transparent_72%)]" />
        <div className="pointer-events-none absolute -inset-[35%] animate-fog-gust will-change-transform blur-3xl bg-[radial-gradient(ellipse_92%_12%_at_50%_62%,color-mix(in_oklab,var(--foreground)_10%,transparent),transparent_78%)]" />
        <div
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
          role="status"
          aria-label="Loading schema"
        >
          <span className="flex size-9 items-center justify-center rounded-full bg-background/70 backdrop-blur-sm">
            <LoaderCircle className="size-4 animate-spin text-muted-foreground" />
          </span>
        </div>
      </div>
    </ReactFlowProvider>
  );
}

export default SchemaCanvasSkeleton;
