// Compass-style document cards for the Docs tab — renders serialized JSON with
// type-colored values and collapsible nested objects/arrays (like MongoDB Compass).
// Every row reserves the same chevron gutter (centered on its text line) so keys
// start at the same position for all fields in a level; nested objects/arrays
// start collapsed.
import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@dbhub/ui/components/ui/button";
import { Checkbox } from "@dbhub/ui/components/ui/checkbox";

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

/** One field row. Expandable values show a chevron in the shared gutter; leaf
 *  rows reserve the same gutter as an invisible spacer, keeping keys aligned. */
function FieldNode({ name, value }: { name?: string; value: unknown }) {
  const isArray = Array.isArray(value);
  const expandable = isArray || (typeof value === "object" && value !== null);
  const [open, setOpen] = useState(false);
  const entries: [string, unknown][] = expandable
    ? isArray
      ? (value as unknown[]).map((v, i) => [String(i), v])
      : Object.entries(value as Record<string, unknown>)
    : [];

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
        <div className="flex items-start gap-1 font-mono text-xs leading-5">
          <span className="mt-0.5 size-3.5 shrink-0" />
          <div className="min-w-0 wrap-break-word">
            {name !== undefined && <span className={KEY}>{name}: </span>}
            <span className={expandable ? "text-muted-foreground" : valueClass(value)}>
              {expandable ? (isArray ? "[]" : "{}") : valueText(value)}
            </span>
          </div>
        </div>
      )}
      {open && entries.length > 0 && (
        <div className="ml-[7px] space-y-0.5 border-l pl-2">
          {entries.map(([k, v]) => <FieldNode key={k} name={k} value={v} />)}
        </div>
      )}
    </div>
  );
}

/** One document: numbered header with expand/collapse + copy-JSON, field tree below. */
export function DocumentCard({ doc, index, selected = false, onSelect }: { doc: Record<string, unknown>; index: number; selected?: boolean; onSelect?: (checked: boolean) => void }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="border border-b-0">
      <div className="flex items-center gap-2 border-b bg-muted/40 px-2 py-1">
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
          {Object.entries(doc).map(([k, v]) => <FieldNode key={k} name={k} value={v} />)}
        </div>
      )}
    </div>
  );
}

/** List of document cards for the current page. */
export default function DocumentCards({ docs, selected, onToggle }: { docs: Record<string, unknown>[]; selected?: Set<number>; onToggle?: (i: number, checked: boolean) => void }) {
  return (
    <div className="space-y-2">
      {docs.map((d, i) => <DocumentCard key={i} doc={d} index={i} selected={selected?.has(i)} onSelect={onToggle ? (c) => onToggle(i, c) : undefined} />)}
    </div>
  );
}
