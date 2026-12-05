import type { ReactNode } from "react";
import { cn } from "cn";

export type StateMessageVariant = "empty" | "info" | "loading" | "error";

export interface StateMessageProps {
  variant?: StateMessageVariant;
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Render the centered bordered frame used by data grids. */
  bordered?: boolean;
  /** Render the destructive filled box; set false for inline error text. */
  boxed?: boolean;
  className?: string;
}

/** One shared look for empty/info/loading/error states across the app. */
export function StateMessage({
  variant = "empty",
  title,
  description,
  actions,
  bordered = false,
  boxed = true,
  className,
}: StateMessageProps) {
  if (variant === "loading") {
    return <p className={cn("text-sm text-muted-foreground", className)}>{title ?? "Loading..."}</p>;
  }

  if (variant === "error") {
    const message = title ?? description;
    return boxed ? (
      <p className={cn("rounded-md bg-destructive/10 p-3 text-sm text-destructive", className)}>{message}</p>
    ) : (
      <p className={cn("text-sm text-destructive", className)}>{message}</p>
    );
  }

  if (variant === "info") {
    return (
      <div className={cn("text-sm text-muted-foreground", className)}>
        <p>{title ?? description}</p>
        {actions && <div className="mt-3 flex gap-2">{actions}</div>}
      </div>
    );
  }

  if (bordered) {
    return (
      <div className={cn("flex h-24 items-center justify-center border text-sm text-muted-foreground", className)}>
        {title ?? description}
      </div>
    );
  }

  return (
    <div className={cn("mt-8 text-center", className)}>
      {title && <p className="font-medium">{title}</p>}
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      {actions && <div className="mt-4 flex justify-center gap-2">{actions}</div>}
    </div>
  );
}

export default StateMessage;
