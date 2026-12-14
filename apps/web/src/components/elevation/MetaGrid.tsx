import type { ReactNode } from "react";

export function MetaGrid({ items }: { items: { label: string; value: ReactNode; warn?: boolean }[] }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{item.label}</dt>
          <dd className={`text-sm wrap-break-word ${item.warn ? "text-destructive" : ""}`}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
