import type { ReactNode } from "react";

export function Page({ children }: { children: ReactNode }) {
  return <div className="theme-surface h-full overflow-x-hidden overflow-y-auto p-6 text-foreground">{children}</div>;
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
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

export function EmptyState({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mt-8 text-center">
      <p className="font-medium">{title}</p>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      {actions && <div className="mt-4 flex justify-center gap-2">{actions}</div>}
    </div>
  );
}

/** Centered bordered "no data" message for data grids — one shared look across SQL and Mongo viewers. */
export function NoData({ message }: { message: string }) {
  return <div className="flex h-24 items-center justify-center border text-sm text-muted-foreground">{message}</div>;
}

export function LoadingState({ message = "Loading..." }: { message?: string }) {
  return <p className="text-sm text-muted-foreground">{message}</p>;
}

export function ErrorState({ error }: { error: unknown }) {
  return <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{String((error as Error)?.message ?? error)}</p>;
}
