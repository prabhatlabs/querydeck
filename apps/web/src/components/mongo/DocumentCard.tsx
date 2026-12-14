import { useState } from "react";
import { ChevronDown, ChevronRight, Check, X } from "lucide-react";
import { Button } from "@querydeck/ui/components/ui/button";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { Input } from "@querydeck/ui/components/ui/input";
import { ItemContextMenu, type ContextMenuEntry } from "@querydeck/ui";

const KEY = "text-doc-key";
const STRING = "text-doc-string";
const NUMBER = "text-doc-number";
const BOOLEAN = "text-doc-boolean";
const NULL = "text-doc-null";

function valueClass(v: unknown): string {
  if (v === null) return NULL;
  if (typeof v === "string") return STRING;
  if (typeof v === "number") return NUMBER;
  if (typeof v === "boolean") return BOOLEAN;
  return "";
}

function valueText(v: unknown): string {
  if (v === null) return "null";
  if (typeof v === "string") return `"${v}"`;
  return String(v);
}

function coerce(text: string): unknown {
  const t = text.trim();
  if (t.toLowerCase() === "null") return null;
  try {
    return JSON.parse(t);
  } catch {
    return t;
  }
}

function FieldNode({
  name,
  value,
  path,
  onUpdate,
}: {
  name?: string;
  value: unknown;
  path: string;
  onUpdate?: (path: string, value: unknown) => void;
}) {
  const isArray = Array.isArray(value);
  const expandable = isArray || (typeof value === "object" && value !== null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState("");
  const [originalText, setOriginalText] = useState("");
  const entries: [string, unknown][] = expandable
    ? isArray
      ? (value as unknown[]).map((v, i) => [String(i), v])
      : Object.entries(value as Record<string, unknown>)
    : [];

  const leaf = !expandable;

  const save = () => {
    if (editValue !== originalText) onUpdate?.(path, coerce(editValue));
    setEditing(false);
  };

  return (
    <div className="min-w-0">
      {expandable && entries.length > 0 ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setOpen(!open)}
          aria-label={open ? "Collapse" : "Expand"}
          className="h-auto w-full items-start justify-start gap-1 whitespace-normal rounded p-0 text-left font-mono text-xs leading-5 hover:bg-muted/60"
        >
          <span className="mt-0.5 shrink-0 text-muted-foreground">
            {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          </span>
          <span className="min-w-0 wrap-break-word">
            {name !== undefined && <span className={KEY}>{name}: </span>}
            <span className="text-muted-foreground">
              {isArray ? `[] ${entries.length} items` : `{} ${entries.length} fields`}
            </span>
          </span>
        </Button>
      ) : (
        <div className="group flex items-start gap-1 font-mono text-xs leading-5">
          <span className="mt-0.5 size-3.5 shrink-0" />
          <div className="min-w-0 wrap-break-word">
            {name !== undefined && <span className={KEY}>{name}: </span>}
            {editing ? (
              <span className="inline-flex items-center gap-1">
                <Input
                  className="h-6 text-xs"
                  value={editValue}
                  autoFocus
                  onChange={(e) => setEditValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") save();
                    if (e.key === "Escape") setEditing(false);
                  }}
                />
                <Button variant="ghost" size="icon-sm" className="h-5 w-5 p-0" onClick={save}>
                  <Check className="size-3" />
                </Button>
                <Button variant="ghost" size="icon-sm" className="h-5 w-5 p-0" onClick={() => setEditing(false)}>
                  <X className="size-3" />
                </Button>
              </span>
            ) : (
              <span
                className={`${expandable ? "text-muted-foreground" : valueClass(value)} ${leaf && onUpdate ? "cursor-pointer hover:underline" : ""}`}
                onClick={() => {
                  if (leaf && onUpdate) {
                    const text =
                      value === null ? "null" : typeof value === "object" ? JSON.stringify(value) : String(value);
                    setOriginalText(text);
                    setEditValue(text);
                    setEditing(true);
                  }
                }}
              >
                {expandable ? (isArray ? "[]" : "{}") : valueText(value)}
              </span>
            )}
          </div>
        </div>
      )}
      {open && entries.length > 0 && (
        <div className="ml-[7px] space-y-0.5 border-l pl-2">
          {entries.map(([k, v]) => {
            const childPath = `${path}.${k}`;
            return <FieldNode key={k} name={k} value={v} path={childPath} onUpdate={onUpdate} />;
          })}
        </div>
      )}
    </div>
  );
}

export function DocumentCard({
  doc,
  index,
  selected = false,
  highlighted = false,
  onSelect,
  onUpdateField,
  onHover,
  onHoverEnd,
  menuLabel,
  menuItems,
}: {
  doc: Record<string, unknown>;
  index: number;
  selected?: boolean;
  highlighted?: boolean;
  onSelect?: (checked: boolean) => void;
  onUpdateField?: (path: string, value: unknown) => void;
  onHover?: (element: HTMLElement) => void;
  onHoverEnd?: () => void;
  menuLabel?: string;
  menuItems?: ContextMenuEntry[];
}) {
  const [open, setOpen] = useState(true);
  return (
    <ItemContextMenu label={menuLabel} items={menuItems ?? []}>
      <div
        className={`border ${highlighted ? "border-primary bg-primary/10 dark:bg-primary/10" : "border-b-0"}`}
        onMouseEnter={(e) => onHover?.(e.currentTarget)}
        onMouseLeave={onHoverEnd}
      >
        <div
          className={`flex items-center gap-2 border-b ${highlighted ? "border-primary bg-primary/10 dark:bg-primary/10" : ""} bg-muted/40 px-2 py-1`}
        >
          {onSelect && <Checkbox checked={selected} onCheckedChange={(c) => onSelect(c === true)} />}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setOpen(!open)}
            className="h-auto gap-1 p-0 font-mono text-xs text-muted-foreground hover:text-foreground"
          >
            {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />} #{index}
          </Button>
          <span className="text-xs text-muted-foreground">{Object.keys(doc).length} fields</span>
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-6 px-2 text-xs"
            onClick={() => navigator.clipboard.writeText(JSON.stringify(doc, null, 2))}
          >
            Copy JSON
          </Button>
        </div>
        {open && (
          <div className="space-y-0.5 p-2 border-b">
            {Object.entries(doc).map(([k, v]) => (
              <FieldNode key={k} name={k} value={v} path={k} onUpdate={onUpdateField} />
            ))}
          </div>
        )}
      </div>
    </ItemContextMenu>
  );
}

export default function DocumentCards({
  docs,
  selected,
  highlightedIndex = null,
  onToggle,
  onUpdateField,
  onHover,
  onHoverEnd,
  docMenu,
}: {
  docs: Record<string, unknown>[];
  selected?: Set<number>;
  highlightedIndex?: number | null;
  onToggle?: (i: number, checked: boolean) => void;
  onUpdateField?: (index: number, path: string, value: unknown) => void;
  onHover?: (index: number, element: HTMLElement) => void;
  onHoverEnd?: () => void;
  docMenu?: (ctx: { doc: Record<string, unknown>; index: number }) => { label?: string; items: ContextMenuEntry[] };
}) {
  return (
    <div className="space-y-2">
      {docs.map((d, i) => {
        const menu = docMenu?.({ doc: d, index: i });
        return (
          <DocumentCard
            key={i}
            doc={d}
            index={i}
            selected={selected?.has(i)}
            highlighted={highlightedIndex === i}
            onSelect={onToggle ? (c) => onToggle(i, c) : undefined}
            onUpdateField={onUpdateField ? (path, value) => onUpdateField(i, path, value) : undefined}
            onHover={onHover ? (element) => onHover(i, element) : undefined}
            onHoverEnd={onHoverEnd}
            menuLabel={menu?.label}
            menuItems={menu?.items}
          />
        );
      })}
    </div>
  );
}
