import { describe, expect, test } from "bun:test";
import {
  buildSearchIndex,
  escapeRegExp,
  renderMarkdown,
  searchHelp,
  slugify,
  type HelpSearchSource,
} from "./helpMarkdown";

describe("slugify", () => {
  test("lowercases and kebab-cases", () => {
    expect(slugify("Policy model")).toBe("policy-model");
    expect(slugify("What is a `saved view`?")).toBe("what-is-a-saved-view");
    expect(slugify("A — B")).toBe("a-b");
  });

  test("never returns an empty id", () => {
    expect(slugify("!!!")).toBe("section");
  });
});

describe("renderMarkdown", () => {
  test("renders headings with ids and collects them", () => {
    const result = renderMarkdown("## Policy model\n\nText.\n\n### Limits");
    expect(result.headings).toEqual([
      { id: "policy-model", text: "Policy model", depth: 2 },
      { id: "limits", text: "Limits", depth: 3 },
    ]);
    expect(result.html).toContain('<h2 id="policy-model">Policy model</h2>');
    expect(result.html).toContain('<h3 id="limits">Limits</h3>');
  });

  test("de-duplicates repeated heading ids", () => {
    const result = renderMarkdown("## Notes\n\n## Notes\n\n## Notes");
    expect(result.headings.map((heading) => heading.id)).toEqual(["notes", "notes-2", "notes-3"]);
  });

  test("paragraph lines join and blocks stay separate", () => {
    const result = renderMarkdown("One line\nsecond line.\n\nAnother paragraph.");
    expect(result.html).toContain("<p>One line second line.</p>");
    expect(result.html).toContain("<p>Another paragraph.</p>");
  });

  test("renders unordered and ordered lists, including one nesting level", () => {
    const unordered = renderMarkdown("- one\n- two\n  - nested\n- three");
    expect(unordered.html).toBe("<ul><li>one</li><li>two<ul><li>nested</li></ul></li><li>three</li></ul>");

    const ordered = renderMarkdown("1. first\n2. second");
    expect(ordered.html).toBe("<ol><li>first</li><li>second</li></ol>");
  });

  test("a list type change starts a new list", () => {
    const result = renderMarkdown("- bullet\n1. number");
    expect(result.html).toBe("<ul><li>bullet</li></ul><ol><li>number</li></ol>");
  });

  test("renders fenced code blocks verbatim and never parses their contents", () => {
    const result = renderMarkdown("```json\n{\n  \"kind\": \"sql-table\"\n}\n```");
    expect(result.html).toContain('<pre data-lang="json"><code>');
    expect(result.html).toContain("&quot;kind&quot;");
    expect(result.headings).toEqual([]);
    expect(result.html).not.toContain("<h");
  });

  test("renders inline code, bold, italic and links", () => {
    const result = renderMarkdown("Use `maxRows` with **care** and *maybe* a [link](/help).");
    expect(result.html).toContain("<code>maxRows</code>");
    expect(result.html).toContain("<strong>care</strong>");
    expect(result.html).toContain("<em>maybe</em>");
    expect(result.html).toContain('<a href="/help" target="_blank" rel="noreferrer">link</a>');
  });

  test("leaves unsafe links as text", () => {
    const result = renderMarkdown("[click](javascript:alert(1))");
    expect(result.html).not.toContain("<a ");
    expect(result.html).toContain("click");
  });

  test("escapes raw HTML instead of passing it through", () => {
    const result = renderMarkdown('<script>alert("x")</script>');
    expect(result.html).not.toContain("<script>");
    expect(result.html).toContain("&lt;script&gt;");
  });

  test("does not italicize snake_case identifiers", () => {
    const result = renderMarkdown("The `query_text` and max_rows values.");
    expect(result.html).not.toContain("<em>");
  });

  test("renders tables", () => {
    const result = renderMarkdown("| Key | Meaning |\n| --- | --- |\n| `maxRows` | cap |");
    expect(result.html).toContain("<table>");
    expect(result.html).toContain("<th>Key</th>");
    expect(result.html).toContain("<td><code>maxRows</code></td>");
  });

  test("escaped pipes stay inside their table cell", () => {
    const result = renderMarkdown(
      "| Type | Meaning |\n| --- | --- |\n| `string \\| number` | either |",
    );
    expect(result.html).toContain("<td><code>string | number</code></td>");
    expect(result.html.match(/<td>/g)?.length).toBe(2);
  });

  test("renders blockquotes and rules", () => {
    const result = renderMarkdown("> Read-only by default.\n\n---");
    expect(result.html).toContain("<blockquote><p>Read-only by default.</p></blockquote>");
    expect(result.html).toContain("<hr />");
  });

  test("collects plain text for search", () => {
    const result = renderMarkdown("## Title\n\nSome **bold** text with `code`.");
    expect(result.text).toContain("Title");
    expect(result.text).toContain("Some bold text with code.");
    expect(result.text).not.toContain("**");
  });
});

function source(overrides: Partial<HelpSearchSource> & Pick<HelpSearchSource, "topicId" | "topicTitle">) {
  return {
    sectionId: "section",
    sectionTitle: "Section",
    topicDescription: "",
    keywords: [],
    headings: [],
    body: "",
    ...overrides,
  } satisfies HelpSearchSource;
}

describe("searchHelp", () => {
  const index = buildSearchIndex([
    source({
      topicId: "views-create",
      topicTitle: "Creating a view",
      topicDescription: "Definition and parameter JSON.",
      keywords: ["saved view", "sql-table"],
      headings: [{ id: "definition", text: "Definition JSON", depth: 2 }],
      body: "A saved view is a parameterized query template shared with agents.",
    }),
    source({
      topicId: "agents-policy",
      topicTitle: "Policy model",
      topicDescription: "Operations, limits and scopes.",
      keywords: ["policy", "preset"],
      headings: [{ id: "limits", text: "Limits", depth: 2 }],
      body: "Every operation is denied unless the policy enables it.",
    }),
  ]);

  test("empty query returns nothing", () => {
    expect(searchHelp(index, "   ")).toEqual([]);
  });

  test("matches titles and ranks them above body matches", () => {
    const hits = searchHelp(index, "policy");
    expect(hits[0]?.topicId).toBe("agents-policy");
    expect(hits[0]?.score).toBeGreaterThan(0);
  });

  test("matches keywords and points at the best heading", () => {
    const keywordHit = searchHelp(index, "sql-table")[0];
    expect(keywordHit?.topicId).toBe("views-create");
    expect(keywordHit?.headingId).toBeNull();

    const headingHit = searchHelp(index, "definition")[0];
    expect(headingHit?.topicId).toBe("views-create");
    expect(headingHit?.headingId).toBe("definition");
  });

  test("requires every term (AND)", () => {
    expect(searchHelp(index, "policy limits")).toHaveLength(1);
    expect(searchHelp(index, "policy saved")).toHaveLength(0);
  });

  test("snippets are plain text around the match", () => {
    const hits = searchHelp(index, "denied");
    expect(hits[0]?.snippet).toContain("denied");
    expect(hits[0]?.snippet).not.toContain("<");
  });
});

describe("escapeRegExp", () => {
  test("escapes regex metacharacters", () => {
    expect(escapeRegExp("a.b(c)")).toBe("a\\.b\\(c\\)");
  });
});
