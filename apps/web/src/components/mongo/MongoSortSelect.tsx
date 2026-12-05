import { ArrowDown, ArrowUp } from "lucide-react";
import { SortMenu, type SortOption } from "@querydeck/ui";

function activeSort(sortText: string): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(sortText || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, number>;
    }
  } catch {
    /* invalid drafts are surfaced by the store */
  }
  return {};
}

export default function MongoSortSelect({
  fields,
  sortText,
  onSort,
  onClear,
}: {
  fields: string[];
  sortText: string;
  onSort: (text: string) => void;
  onClear: () => void;
}) {
  const active = activeSort(sortText);
  const labels = Object.entries(active).map(([field, dir]) => `${field} ${dir === -1 ? "desc" : "asc"}`);
  const options: SortOption[] = [
    { id: "clear", label: "Clear sort", active: labels.length === 0, onClick: onClear },
    ...fields.flatMap((field) => [
      {
        id: `${field}-asc`,
        label: (
          <span className="flex items-center gap-1">
            <ArrowUp className="size-3.5" /> {field} asc
          </span>
        ),
        active: active[field] === 1,
        onClick: () => onSort(JSON.stringify({ [field]: 1 })),
      },
      {
        id: `${field}-desc`,
        label: (
          <span className="flex items-center gap-1">
            <ArrowDown className="size-3.5" /> {field} desc
          </span>
        ),
        active: active[field] === -1,
        onClick: () => onSort(JSON.stringify({ [field]: -1 })),
      },
    ]),
  ];

  return <SortMenu label={`Sort${labels.length > 0 ? ` (${labels.join(", ")})` : ""}`} options={options} />;
}
