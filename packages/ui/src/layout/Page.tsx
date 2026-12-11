import { cn } from "cn";
import type { ReactNode } from "react";

export function Page({ children }: { children: ReactNode }) {
  return (
    <div className="theme-surface h-full overflow-x-hidden overflow-y-auto p-2 md:p-4 text-foreground">{children}</div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{title}</h2>
        {actions && <div className="flex shrink-0 gap-2">{actions}</div>}
      </div>
      {description && <p className="max-w-3xl text-xs text-muted-foreground">{description}</p>}
    </div>
  );
}

export function PageBody({ children }: { children: ReactNode }) {
  return <div className="max-w-5xl mx-auto">{children}</div>;
}
