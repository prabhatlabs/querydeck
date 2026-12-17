// MCP help tools: expose the in-app QueryDeck help Markdown to agents so the
// user can ask their MCP client how to do things in the QueryDeck web app.
// The content is the same single source of truth bundled by apps/web.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { QueryDeckError } from "@querydeck/core";
import {
  buildSearchIndex,
  searchHelp,
  sortHelpManifest,
  type HelpManifest,
  type HelpSearchIndex,
} from "@querydeck/types";
import { HelpManifestSchema } from "@querydeck/types/zod";

interface HelpTopicDoc {
  sectionId: string;
  sectionTitle: string;
  topicId: string;
  title: string;
  description: string;
  keywords: string[];
  webPath: string;
  markdown: string;
}

interface HelpContent {
  manifest: HelpManifest;
  docs: HelpTopicDoc[];
  index: HelpSearchIndex;
}

const HELP_PURPOSE =
  "For the user: QueryDeck web app help documentation (same content as the in-app Help page). Use when the user wants details on how to do anything in the QueryDeck web app.";

let cached: HelpContent | null = null;

function findHelpRoot(): string {
  const candidates = [
    resolve(import.meta.dirname, "../../../../apps/web/src/content/help"),
    resolve(process.cwd(), "apps/web/src/content/help"),
  ];
  for (const dir of candidates) {
    if (existsSync(join(dir, "help.json"))) return dir;
  }
  throw new Error("QueryDeck help content not found (expected apps/web/src/content/help/help.json)");
}

function loadHelp(): HelpContent {
  if (cached) return cached;
  const root = findHelpRoot();
  const manifest = sortHelpManifest(HelpManifestSchema.parse(JSON.parse(readFileSync(join(root, "help.json"), "utf8"))));
  const docs: HelpTopicDoc[] = [];
  for (const section of manifest.sections) {
    for (const topic of section.topics) {
      const file = join(root, topic.file);
      if (!existsSync(file)) {
        throw new Error(`QueryDeck help topic file not found: ${topic.file}`);
      }
      docs.push({
        sectionId: section.id,
        sectionTitle: section.title,
        topicId: topic.id,
        title: topic.title,
        description: topic.description ?? "",
        keywords: topic.keywords ?? [],
        webPath: `/help/${section.id}/${topic.id}`,
        markdown: readFileSync(file, "utf8"),
      });
    }
  }
  const index = buildSearchIndex(
    docs.map((doc) => ({
      sectionId: doc.sectionId,
      sectionTitle: doc.sectionTitle,
      topicId: doc.topicId,
      topicTitle: doc.title,
      topicDescription: doc.description,
      keywords: doc.keywords,
      headings: [],
      body: doc.markdown,
    })),
  );
  cached = { manifest, docs, index };
  return cached;
}

function resolveTopic(docs: HelpTopicDoc[], ref: string): HelpTopicDoc {
  const normalized = ref.trim();
  if (!normalized) {
    throw new QueryDeckError("help topic reference is required", "HELP_TOPIC_NOT_FOUND", 400);
  }
  if (normalized.includes("/")) {
    const [sectionId, ...rest] = normalized.split("/");
    const topicId = rest.join("/");
    const doc = docs.find((item) => item.sectionId === sectionId && item.topicId === topicId);
    if (doc) return doc;
  } else {
    const matches = docs.filter((item) => item.topicId === normalized);
    if (matches.length === 1) return matches[0]!;
    if (matches.length > 1) {
      const refs = matches.map((item) => `${item.sectionId}/${item.topicId}`).join(", ");
      throw new QueryDeckError(
        `help topic "${ref}" is ambiguous — use one of: ${refs}`,
        "HELP_TOPIC_AMBIGUOUS",
        400,
      );
    }
  }
  throw new QueryDeckError(
    `help topic "${ref}" not found — call list_help_topics for valid references`,
    "HELP_TOPIC_NOT_FOUND",
    404,
  );
}

export const helpTools = {
  list_help_topics() {
    const { manifest } = loadHelp();
    return JSON.stringify({
      purpose: HELP_PURPOSE,
      sections: manifest.sections.map((section) => ({
        id: section.id,
        title: section.title,
        description: section.description ?? "",
        topics: section.topics.map((topic) => ({
          ref: `${section.id}/${topic.id}`,
          id: topic.id,
          title: topic.title,
          description: topic.description ?? "",
          keywords: topic.keywords ?? [],
          webPath: `/help/${section.id}/${topic.id}`,
        })),
      })),
    });
  },

  search_help(args: { query: string; limit?: number }) {
    const { index } = loadHelp();
    const hits = searchHelp(index, args.query, args.limit ?? 10);
    return JSON.stringify({
      purpose: HELP_PURPOSE,
      query: args.query,
      results: hits.map((hit) => ({
        ...hit,
        ref: `${hit.sectionId}/${hit.topicId}`,
        webPath: `/help/${hit.sectionId}/${hit.topicId}${hit.headingId ? `#${hit.headingId}` : ""}`,
      })),
    });
  },

  read_help_topic(args: { topic: string }) {
    const { docs } = loadHelp();
    const doc = resolveTopic(docs, args.topic);
    return JSON.stringify({
      purpose: HELP_PURPOSE,
      ref: `${doc.sectionId}/${doc.topicId}`,
      sectionId: doc.sectionId,
      sectionTitle: doc.sectionTitle,
      topicId: doc.topicId,
      title: doc.title,
      description: doc.description,
      keywords: doc.keywords,
      webPath: doc.webPath,
      format: "markdown",
      markdown: doc.markdown,
    });
  },
};

export default helpTools;
