import { cn } from "cn";
import type { ReactNode } from "react";

export function Page({ children }: { children: ReactNode }) {
  return <div className="theme-surface h-full overflow-x-hidden overflow-y-auto p-2 md:p-4 text-foreground">{children}</div>;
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
    <div className={cn("flex flex-wrap items-center gap-3", className)}>
      <div>
        <h2 className="text-xl font-bold">{title}</h2>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="ml-auto flex gap-2">{actions}</div>}
    </div>
  );
}

export function PageBody({ children }: { children: ReactNode }) {
  return <div className="max-w-5xl mx-auto">{children}</div>;
}
