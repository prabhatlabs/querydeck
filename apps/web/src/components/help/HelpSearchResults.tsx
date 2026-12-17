import { StateMessage } from "@querydeck/ui";
import { Link } from "react-router-dom";
import { helpDocPath } from "../../content/help";
import { escapeRegExp, type HelpSearchHit } from "../../lib/helpMarkdown";

/** Unique lowercase search terms from a query string. */
export function splitSearchTerms(query: string): string[] {
  return [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))];
}

/** Wraps every occurrence of the search terms in a highlighted <mark>. */
export function HighlightedText({ text, terms }: { text: string; terms: string[] }) {
  if (terms.length === 0 || !text) return <>{text}</>;
  const pattern = new RegExp(`(${terms.map(escapeRegExp).join("|")})`, "gi");
  const lookup = new Set(terms);
  const parts = text.split(pattern);
  return (
    <>
      {parts.map((part, index) =>
        lookup.has(part.toLowerCase()) ? (
          <mark key={index} className="rounded-sm bg-primary/20 px-0.5 text-foreground">
            {part}
          </mark>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
}

function SearchResultRow({
  hit,
  terms,
  onSelect,
}: {
  hit: HelpSearchHit;
  terms: string[];
  onSelect?: () => void;
}) {
  const target = `${helpDocPath(hit.sectionId, hit.topicId)}${hit.headingId ? `#${hit.headingId}` : ""}`;
  return (
    <Link
      to={target}
      onClick={onSelect}
      className="block w-full rounded-none border border-transparent px-2 py-1.5 text-left transition-colors hover:border-border hover:bg-accent hover:text-accent-foreground"
    >
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">
          <HighlightedText text={hit.title} terms={terms} />
        </span>
        <span className="shrink-0 text-[10px] uppercase tracking-wide text-muted-foreground">{hit.sectionTitle}</span>
      </span>
      {hit.snippet && (
        <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">
          <HighlightedText text={hit.snippet} terms={terms} />
        </span>
      )}
    </Link>
  );
}

/** Search hits shown in the help search dialog. */
export function HelpSearchResults({
  query,
  hits,
  onSelect,
}: {
  query: string;
  hits: HelpSearchHit[];
  onSelect?: () => void;
}) {
  const terms = splitSearchTerms(query);
  if (hits.length === 0) {
    return (
      <StateMessage
        variant="empty"
        className="mt-4 px-2"
        title="No matches"
        description="Try fewer or shorter terms."
      />
    );
  }
  return (
    <div className="space-y-1">
      <p className="px-2 pb-1 text-xs text-muted-foreground">
        {hits.length} result{hits.length === 1 ? "" : "s"}
      </p>
      {hits.map((hit) => (
        <SearchResultRow
          key={`${hit.sectionId}/${hit.topicId}/${hit.headingId ?? ""}`}
          hit={hit}
          terms={terms}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}
