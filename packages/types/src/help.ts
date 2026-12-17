// In-app help content model. The help page is data-driven: one JSON manifest
// describes the section/topic tree and points at one Markdown file per topic.
// The web app bundles the files and renders them; the manifest is validated so a
// broken link or duplicate id fails loudly instead of rendering an empty page.

/** One topic: the Markdown body plus the metadata the sidebar and search use. */
export interface HelpTopic {
  /** URL segment: /help/:sectionId/:topicId */
  id: string;
  title: string;
  /** One-line summary shown in search results and section lists. */
  description?: string;
  /** Markdown file, relative to the content root (e.g. "topics/views-create.md"). */
  file: string;
  /** Extra search terms that are not part of the body. */
  keywords?: string[];
  order?: number;
}

export interface HelpSection {
  /** URL segment: /help/:sectionId/:topicId */
  id: string;
  title: string;
  description?: string;
  order?: number;
  topics: HelpTopic[];
}

export interface HelpManifest {
  version: number;
  sections: HelpSection[];
}

/** A heading inside one rendered help topic (ids are stable per topic). */
export interface HelpHeading {
  id: string;
  text: string;
  depth: number;
}

/** Validated manifest with sections and topics in their declared order. */
export function sortHelpManifest(manifest: HelpManifest): HelpManifest {
  const byOrder = (a: { order?: number }, b: { order?: number }): number => (a.order ?? 0) - (b.order ?? 0);
  return {
    version: manifest.version,
    sections: [...manifest.sections].sort(byOrder).map((section) => ({
      ...section,
      topics: [...section.topics].sort(byOrder),
    })),
  };
}

// --- Search -------------------------------------------------------------------------
// Shared by the web Help page and the MCP help tools so both search the same index.

export interface HelpSearchSource {
  sectionId: string;
  sectionTitle: string;
  topicId: string;
  topicTitle: string;
  topicDescription?: string;
  keywords?: string[];
  headings: HelpHeading[];
  body: string;
}

export interface HelpSearchEntry {
  sectionId: string;
  sectionTitle: string;
  topicId: string;
  topicTitle: string;
  description: string;
  titleLower: string;
  keywordsLower: string;
  headingsLower: string;
  descriptionLower: string;
  bodyLower: string;
  headings: HelpHeading[];
}

export interface HelpSearchIndex {
  entries: HelpSearchEntry[];
}

export interface HelpSearchHit {
  sectionId: string;
  sectionTitle: string;
  topicId: string;
  title: string;
  headingId: string | null;
  snippet: string;
  score: number;
}

export function buildSearchIndex(sources: HelpSearchSource[]): HelpSearchIndex {
  return {
    entries: sources.map((source) => ({
      sectionId: source.sectionId,
      sectionTitle: source.sectionTitle,
      topicId: source.topicId,
      topicTitle: source.topicTitle,
      description: source.topicDescription ?? "",
      titleLower: source.topicTitle.toLowerCase(),
      keywordsLower: (source.keywords ?? []).join(" ").toLowerCase(),
      headingsLower: source.headings.map((heading) => heading.text).join(" ").toLowerCase(),
      descriptionLower: (source.topicDescription ?? "").toLowerCase(),
      bodyLower: source.body.toLowerCase(),
      headings: source.headings,
    })),
  };
}

function snippetAround(body: string, terms: string[], fallback: string): string {
  const lower = body.toLowerCase();
  let at = -1;
  for (const term of terms) {
    const found = lower.indexOf(term);
    if (found !== -1 && (at === -1 || found < at)) at = found;
  }
  if (at === -1) return fallback;
  const radius = 80;
  const start = Math.max(0, at - radius);
  const end = Math.min(body.length, at + radius);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < body.length ? "…" : "";
  return `${prefix}${body.slice(start, end).replace(/\s+/g, " ").trim()}${suffix}`;
}

/**
 * AND search over the index. A term must appear somewhere in the topic; the
 * score ranks where it appeared (title > keywords > headings > description >
 * body). Results point at the best matching heading when there is one.
 */
export function searchHelp(index: HelpSearchIndex, query: string, limit = 20): HelpSearchHit[] {
  const terms = [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))];
  if (terms.length === 0) return [];

  const hits: HelpSearchHit[] = [];
  for (const entry of index.entries) {
    let score = 0;
    let matchedAll = true;
    for (const term of terms) {
      let termScore = 0;
      if (entry.titleLower.includes(term)) termScore += 10;
      if (entry.keywordsLower.includes(term)) termScore += 8;
      if (entry.headingsLower.includes(term)) termScore += 6;
      if (entry.descriptionLower.includes(term)) termScore += 5;
      if (entry.bodyLower.includes(term)) termScore += 1;
      if (termScore === 0) {
        matchedAll = false;
        break;
      }
      score += termScore;
    }
    if (!matchedAll) continue;

    const heading =
      entry.headings.find((candidate) => terms.some((term) => candidate.text.toLowerCase().includes(term))) ?? null;
    hits.push({
      sectionId: entry.sectionId,
      sectionTitle: entry.sectionTitle,
      topicId: entry.topicId,
      title: entry.topicTitle,
      headingId: heading?.id ?? null,
      snippet: snippetAround(entry.bodyLower, terms, entry.description),
      score,
    });
  }

  return hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, limit);
}

/** Escape a term for use inside a RegExp (search-result highlighting). */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
