import { useRef, type ReactNode } from "react";
import { cn } from "cn";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "./ui/resizable";

export interface DataDetailSplitProps {
  open: boolean;
  viewer: ReactNode;
  detail: ReactNode;
  detailSize: number;
  detailMinSize: number;
  detailMaxSize: number;
  detailSnapSizes: number[];
  onDetailSizeChange?: (px: number) => void;
  className?: string;
}

const VIEWER_PANEL_ID = "data-viewer";
const DETAIL_PANEL_ID = "data-detail";

// One standard layout for "data viewer + expanded row/document detail".
// SQL rows and Mongo documents share this so the split behaves identically.
export function DataDetailSplit({
  open,
  viewer,
  detail,
  detailSize,
  detailMinSize,
  detailMaxSize,
  detailSnapSizes,
  onDetailSizeChange,
  className,
}: DataDetailSplitProps) {
  const groupRef = useRef<HTMLDivElement | null>(null);

  // The viewer panel stays mounted in both states so opening/closing the
  // detail pane never resets the viewer's scroll position or inline edits.
  return (
    <ResizablePanelGroup
      orientation="horizontal"
      className={cn("min-h-0 min-w-0", className)}
      elementRef={groupRef}
      snapBehavior="on-release"
      onLayoutChanged={(layout, meta) => {
        const groupWidth = groupRef.current?.clientWidth;
        const percent = layout[DETAIL_PANEL_ID];
        if (meta.isUserInteraction && groupWidth && percent !== undefined) {
          onDetailSizeChange?.((percent / 100) * groupWidth);
        }
      }}
    >
      <ResizablePanel id={VIEWER_PANEL_ID} className="min-w-0">
        {viewer}
      </ResizablePanel>
      {open && (
        <>
          <ResizableHandle className="w-2 shrink-0 bg-transparent after:hidden hover:bg-border/40 focus-visible:bg-border/40" />
          <ResizablePanel
            id={DETAIL_PANEL_ID}
            className="min-w-0"
            defaultSize={detailSize}
            minSize={detailMinSize}
            maxSize={detailMaxSize}
            snapSizes={detailSnapSizes}
          >
            {detail}
          </ResizablePanel>
        </>
      )}
    </ResizablePanelGroup>
  );
}

export default DataDetailSplit;
