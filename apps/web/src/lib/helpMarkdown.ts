// Minimal Markdown renderer for the in-app help content.
//
// The help page ships its own small renderer instead of a Markdown dependency.
// The supported syntax is deliberately limited and documented here — it is the
// authoring contract for everything under src/content/help/topics:
//
//   # .. ######       ATX headings (ids are generated for the sidebar TOC)
//   paragraph         blank-line separated; single newlines join with a space
//   - * + / 1.        unordered / ordered lists, one nesting level (2+ spaces)
//   ```lang```        fenced code blocks (language kept as data-lang)
//   `code` **bold** *italic* _italic_ [text](url)
//   > quote           blockquote
//   ---               horizontal rule
//   | a | b |         GFM pipe tables (a separator row is required; `\|` is a literal pipe)
//
// Every piece of text is HTML-escaped: raw HTML in the source is displayed as
// text, never executed. That keeps dangerouslySetInnerHTML safe by construction.

import type { HelpHeading } from "@querydeck/types";

export type { HelpHeading } from "@querydeck/types";
export {
  buildSearchIndex,
  escapeRegExp,
  searchHelp,
  type HelpSearchEntry,
  type HelpSearchHit,
  type HelpSearchIndex,
  type HelpSearchSource,
} from "@querydeck/types";

export interface RenderedMarkdown {
  html: string;
  headings: HelpHeading[];
  /** Plain-text rendering used for search snippets and indexing. */
  text: string;
}

const FENCE = /^\s*```(\S*)\s*$/;
const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const HR = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const UNORDERED = /^(\s*)[-*+]\s+(.*)$/;
const ORDERED = /^(\s*)\d+[.)]\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/;

/** Stable, unique-per-document heading id ("Policy model" -> "policy-model"). */
export function slugify(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[`*_~]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "section";
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Drop inline markers so headings, search text and snippets read as plain text. */
function stripInline(value: string): string {
  return value
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1$2")
    .replace(/(^|[^A-Za-z0-9_])_([^_\n]+)_(?![A-Za-z0-9_])/g, "$1$2")
    .replace(/\\([\\`*_{}[\]()#+\-.!|>])/g, "$1")
    .trim();
}

/** Only http(s), mailto and in-page/app links are rendered as anchors. */
function safeHref(href: string): string | null {
  const trimmed = href.trim();
  if (/^(https?:\/\/|mailto:)/i.test(trimmed)) return trimmed;
  if (/^[/#]/.test(trimmed)) return trimmed;
  return null;
}

function emphasis(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/(^|[^A-Za-z0-9_])_([^_\n]+)_(?![A-Za-z0-9_])/g, "$1<em>$2</em>");
}

/**
 * Inline spans. Code and links are stashed before escaping so their attributes
 * and bodies are never double-processed; placeholders use NUL, which cannot
 * appear in the source text.
 */
function renderInline(source: string): string {
  const tokens: string[] = [];
  const stash = (html: string): string => `\u0000${tokens.push(html) - 1}\u0000`;

  let text = source.replace(/`([^`]+)`/g, (_, code: string) => stash(`<code>${escapeHtml(code)}</code>`));
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label: string, href: string) => {
    const safe = safeHref(href);
    if (!safe) return match;
    return stash(`<a href="${escapeHtml(safe)}" target="_blank" rel="noreferrer">${emphasis(escapeHtml(label))}</a>`);
  });
  text = emphasis(escapeHtml(text));
  return text.replace(/\u0000(\d+)\u0000/g, (_, index: string) => tokens[Number(index)] ?? "");
}

function splitRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|")) row = row.slice(0, -1);
  const cells: string[] = [];
  let cell = "";
  for (let index = 0; index < row.length; index++) {
    const char = row[index] ?? "";
    if (char === "\\" && row[index + 1] === "|") {
      // `\|` is a literal pipe inside a cell, not a column break.
      cell += "|";
      index++;
      continue;
    }
    if (char === "|") {
      cells.push(cell.trim());
      cell = "";
      continue;
    }
    cell += char;
  }
  cells.push(cell.trim());
  return cells;
}

function isTableStart(lines: string[], index: number): boolean {
  const line = lines[index];
  const next = lines[index + 1];
  return line !== undefined && next !== undefined && line.includes("|") && TABLE_SEPARATOR.test(next);
}

function startsBlock(lines: string[], index: number): boolean {
  const line = lines[index] ?? "";
  return (
    FENCE.test(line) ||
    HEADING.test(line) ||
    HR.test(line) ||
    QUOTE.test(line) ||
    UNORDERED.test(line) ||
    ORDERED.test(line) ||
    isTableStart(lines, index)
  );
}

interface ListItem {
  indent: number;
  ordered: boolean;
  text: string;
}

function parseList(
  lines: string[],
  start: number,
): { html: string; texts: string[]; next: number } {
  const items: ListItem[] = [];
  let index = start;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    const unordered = UNORDERED.exec(line);
    const ordered = ORDERED.exec(line);
    if (!unordered && !ordered) break;
    const match = unordered ?? ordered!;
    items.push({
      indent: (match[1] ?? "").replace(/\t/g, "  ").length,
      ordered: Boolean(ordered),
      text: (match[2] ?? "").trim(),
    });
    index++;
  }

  const html: string[] = [];
  const texts: string[] = [];
  let listTag: "ul" | "ol" | null = null;
  let nestedTag: "ul" | "ol" | null = null;
  let itemOpen = false;

  const closeNested = (): void => {
    if (nestedTag) {
      html.push(`</${nestedTag}>`);
      nestedTag = null;
    }
  };
  const closeItem = (): void => {
    closeNested();
    if (itemOpen) {
      html.push("</li>");
      itemOpen = false;
    }
  };
  const closeList = (): void => {
    closeItem();
    if (listTag) {
      html.push(`</${listTag}>`);
      listTag = null;
    }
  };

  for (const item of items) {
    const tag: "ul" | "ol" = item.ordered ? "ol" : "ul";
    texts.push(stripInline(item.text));

    if (item.indent >= 2 && itemOpen) {
      if (!nestedTag) {
        html.push(`<${tag}>`);
        nestedTag = tag;
      }
      html.push(`<li>${renderInline(item.text)}</li>`);
      continue;
    }

    if (listTag && listTag !== tag) closeList();
    if (!listTag) {
      html.push(`<${tag}>`);
      listTag = tag;
    }
    closeItem();
    html.push(`<li>${renderInline(item.text)}`);
    itemOpen = true;
  }
  closeList();

  return { html: html.join(""), texts, next: index };
}

function renderTable(header: string[], rows: string[][]): string {
  const head = header.map((cell) => `<th>${renderInline(cell)}</th>`).join("");
  const body = rows
    .map((row) => `<tr>${row.map((cell) => `<td>${renderInline(cell)}</td>`).join("")}</tr>`)
    .join("");
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

export function renderMarkdown(markdown: string): RenderedMarkdown {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const html: string[] = [];
  const headings: HelpHeading[] = [];
  const plain: string[] = [];
  const usedIds = new Map<string, number>();

  const nextHeadingId = (text: string): string => {
    const base = slugify(text);
    const count = usedIds.get(base) ?? 0;
    usedIds.set(base, count + 1);
    return count === 0 ? base : `${base}-${count + 1}`;
  };

  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (line.trim() === "") {
      index++;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const lang = fence[1] ?? "";
      const body: string[] = [];
      index++;
      while (index < lines.length && !/^\s*```\s*$/.test(lines[index] ?? "")) {
        body.push(lines[index] ?? "");
        index++;
      }
      index++; // closing fence (or end of input)
      const code = body.join("\n");
      const langAttr = lang ? ` data-lang="${escapeHtml(lang)}"` : "";
      html.push(`<pre${langAttr}><code>${escapeHtml(code)}</code></pre>`);
      plain.push(code);
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const depth = (heading[1] ?? "#").length;
      const raw = heading[2] ?? "";
      const text = stripInline(raw);
      const id = nextHeadingId(text);
      headings.push({ id, text, depth });
      html.push(`<h${depth} id="${id}">${renderInline(raw)}</h${depth}>`);
      plain.push(text);
      index++;
      continue;
    }

    if (HR.test(line)) {
      html.push("<hr />");
      index++;
      continue;
    }

    if (QUOTE.test(line)) {
      const parts: string[] = [];
      while (index < lines.length) {
        const quoted = QUOTE.exec(lines[index] ?? "");
        if (!quoted) break;
        parts.push(quoted[1] ?? "");
        index++;
      }
      const text = parts.join(" ");
      html.push(`<blockquote><p>${renderInline(text)}</p></blockquote>`);
      plain.push(stripInline(text));
      continue;
    }

    if (isTableStart(lines, index)) {
      const header = splitRow(line);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length) {
        const current = lines[index] ?? "";
        if (current.trim() === "" || !current.includes("|")) break;
        rows.push(splitRow(current));
        index++;
      }
      html.push(renderTable(header, rows));
      plain.push(header.join(" "), ...rows.map((row) => row.join(" ")));
      continue;
    }

    if (UNORDERED.test(line) || ORDERED.test(line)) {
      const parsed = parseList(lines, index);
      html.push(parsed.html);
      plain.push(...parsed.texts);
      index = parsed.next;
      continue;
    }

    const paragraph: string[] = [];
    while (index < lines.length) {
      const current = lines[index] ?? "";
      if (current.trim() === "" || startsBlock(lines, index)) break;
      paragraph.push(current.trim());
      index++;
    }
    const text = paragraph.join(" ");
    html.push(`<p>${renderInline(text)}</p>`);
    plain.push(stripInline(text));
  }

  return { html: html.join("\n"), headings, text: plain.join("\n") };
}
