import { useRef, type ReactNode } from "react";
import { cn } from "cn";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "./ui/resizable";

export interface AsideSplitProps {
  /** Stable id prefix. Panels are `${id}-explorer` and `${id}-main`. */
  id: string;
  aside: ReactNode;
  main: ReactNode;
  asideSize: number;
  minSize: number;
  maxSize: number;
  snapSizes: number[];
  onAsideSizeChange: (px: number) => void;
  className?: string;
}

// One standard layout for "resizable list + detail". Agents, saved views,
// approvals, and the workspace explorer share this so the split behaves identically.
export function AsideSplit({
  id,
  aside,
  main,
  asideSize,
  minSize,
  maxSize,
  snapSizes,
  onAsideSizeChange,
  className,
}: AsideSplitProps) {
  const groupRef = useRef<HTMLDivElement | null>(null);
  const asideId = `${id}-explorer`;

  return (
    <ResizablePanelGroup
      orientation="horizontal"
      className={cn("theme-surface h-full text-foreground", className)}
      elementRef={groupRef}
      snapBehavior="on-release"
      onLayoutChanged={(layout, meta) => {
        const groupWidth = groupRef.current?.clientWidth;
        const percent = layout[asideId];
        if (meta.isUserInteraction && groupWidth && percent !== undefined) {
          onAsideSizeChange((percent / 100) * groupWidth);
        }
      }}
    >
      <ResizablePanel
        id={asideId}
        className="min-w-0"
        defaultSize={asideSize}
        minSize={minSize}
        maxSize={maxSize}
        snapSizes={snapSizes}
      >
        {aside}
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel id={`${id}-main`} className="min-w-0">
        {main}
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}

/** Scrollable detail column used on the main side of AsideSplit. */
export function AsideMain({ children }: { children: ReactNode }) {
  return (
    <main className="flex h-full min-w-0 flex-col overflow-hidden">
      {/* `relative` makes this scroll area the containing block for absolutely positioned
          descendants (Radix hidden inputs, editor internals) so they cannot extend the page. */}
      <div className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-2">{children}</div>
    </main>
  );
}

export default AsideSplit;
