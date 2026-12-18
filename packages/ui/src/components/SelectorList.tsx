import type { ComponentProps, ReactNode } from "react";
import { cn } from "cn";
import { Button } from "./ui/button";

export function selectedItemClass(selected: boolean): string {
  return selected ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground";
}

/** Sidebar chrome shared by the agent, view, and elevation lists. */
export function AsideFrame({
  title,
  description,
  children,
}: {
  title?: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <aside className="flex h-full flex-col">
      {(title || description) && (
        <div className="border-b p-2">
          {title && <h3 className="font-semibold">{title}</h3>}
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto p-2">{children}</div>
    </aside>
  );
}

export type SelectRowProps = {
  selected: boolean;
  onClick: () => void;
  title: string;
  subtitle?: string;
  trailing?: ReactNode;
  variant?: "outline" | "ghost";
} & Omit<ComponentProps<"button">, "onClick" | "title">;

/**
 * One selectable row: title, optional subtitle, optional trailing badge.
 *
 * Extra button props are forwarded so the row can host a right-click menu
 * (the trigger handlers land on the underlying <button>).
 */
export function SelectRow({ selected, onClick, title, subtitle, trailing, className, variant, ...rest }: SelectRowProps) {
  return (
    <Button
      variant={variant || "ghost"}
      className={cn(
        "h-auto w-full justify-between gap-2 py-1.5 whitespace-normal",
        selectedItemClass(selected),
        className,
      )}
      onClick={onClick}
      {...rest}
    >
      <span className="min-w-0 flex-1 text-left">
        <span className="line-clamp-1">{title}</span>
        {subtitle && <span className="line-clamp-1 text-xs font-normal opacity-70">{subtitle}</span>}
      </span>
      {trailing}
    </Button>
  );
}
