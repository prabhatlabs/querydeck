import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Maximize2 } from "lucide-react";
import { Button } from "../components/ui/button";

export interface HoverExpand {
  startHover: (index: number, element: HTMLElement) => void;
  endHover: () => void;
  clearHover: () => void;
  expandButton: ReactNode;
}

// Shared hover-to-expand interaction used by SQL rows and Mongo documents.
// The button is portaled so it can float at the hovered item's edge without
// being clipped by the data pane's scroll container.
export function useHoverExpand(onExpand: (index: number) => void): HoverExpand {
  const [hovered, setHovered] = useState<{ index: number; top: number; left: number } | null>(null);
  const buttonHoverRef = useRef(false);
  const hoverTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function startHover(index: number, element: HTMLElement) {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
    const rect = element.getBoundingClientRect();
    setHovered({ index, top: rect.top + rect.height / 2 - 14, left: rect.left - 32 });
  }

  function endHover() {
    hoverTimeoutRef.current = setTimeout(() => {
      if (!buttonHoverRef.current) setHovered(null);
    }, 120);
  }

  function clearHover() {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
    buttonHoverRef.current = false;
    setHovered(null);
  }

  const expandButton =
    hovered && typeof document !== "undefined"
      ? createPortal(
          <Button
            variant="secondary"
            size="icon-sm"
            className="z-[9999]"
            style={{ position: "fixed", top: hovered.top, left: hovered.left }}
            onMouseEnter={() => {
              buttonHoverRef.current = true;
              if (hoverTimeoutRef.current) {
                clearTimeout(hoverTimeoutRef.current);
                hoverTimeoutRef.current = null;
              }
            }}
            onMouseLeave={() => {
              buttonHoverRef.current = false;
              hoverTimeoutRef.current = setTimeout(() => {
                if (!buttonHoverRef.current) setHovered(null);
              }, 120);
            }}
            onClick={() => onExpand(hovered.index)}
          >
            <Maximize2 className="size-3.5" />
          </Button>,
          document.body,
        )
      : null;

  return { startHover, endHover, clearHover, expandButton };
}
