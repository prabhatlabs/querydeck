import type { HelpHeading } from "../../lib/helpMarkdown";
import { useHelpChrome } from "./HelpContext";

function rowClass(active: boolean): string {
  return active
    ? "bg-accent text-accent-foreground"
    : "text-muted-foreground hover:bg-accent/50 hover:text-foreground";
}

function headingIndent(depth: number): string {
  return depth >= 4 ? "pl-4" : depth === 3 ? "pl-3" : "pl-2";
}

/** Jump to a heading inside the article column and mark it active. */
function scrollToHeading(id: string, onActive: (id: string) => void): void {
  const target = document.getElementById(id);
  if (!target) return;
  target.scrollIntoView({ behavior: "smooth", block: "start" });
  onActive(id);
}

/** Right-hand "on this page" list of the current topic's headings. */
export function HelpTopicToc({ headings }: { headings: HelpHeading[] }) {
  const { activeHeadingId, setActiveHeadingId } = useHelpChrome();
  if (headings.length === 0) return null;

  return (
    <aside aria-label="On this page" className="sticky top-2 hidden w-52 shrink-0 lg:block">
      <p className="mb-1 border-b pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        On this page
      </p>
      <nav className="space-y-0.5">
        {headings.map((heading) => (
          <button
            key={heading.id}
            type="button"
            onClick={() => scrollToHeading(heading.id, setActiveHeadingId)}
            className={`block w-full rounded-none py-0.5 text-left text-xs whitespace-normal ${headingIndent(
              heading.depth,
            )} ${rowClass(activeHeadingId === heading.id)}`}
          >
            {heading.text}
          </button>
        ))}
      </nav>
    </aside>
  );
}
