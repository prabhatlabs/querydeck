// Help content loader. Vite bundles the manifest and every Markdown topic into
// the app; everything is validated and rendered once at module load so the
// sidebar, search and topic pages all share the same processed data.

import { sortHelpManifest, type HelpManifest, type HelpSection, type HelpTopic } from "@querydeck/types";
import { HelpManifestSchema } from "@querydeck/types/zod";
import {
  buildSearchIndex,
  renderMarkdown,
  type HelpHeading,
  type HelpSearchIndex,
} from "../../lib/helpMarkdown";
import manifestJson from "./help.json";

const topicSources = import.meta.glob("./topics/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

export interface HelpDoc {
  sectionId: string;
  sectionTitle: string;
  topicId: string;
  title: string;
  description: string;
  keywords: string[];
  html: string;
  headings: HelpHeading[];
  /** Plain-text body used for search snippets. */
  text: string;
}

export interface HelpTopicEntry {
  id: string;
  title: string;
  description: string;
}

export interface HelpSectionEntry {
  id: string;
  title: string;
  description: string;
  topics: HelpTopicEntry[];
}

/** Validated and order-normalized manifest. Throws at load time if malformed. */
export const helpManifest: HelpManifest = sortHelpManifest(HelpManifestSchema.parse(manifestJson));

function loadDoc(section: HelpSection, topic: HelpTopic): HelpDoc {
  const source = topicSources[`./${topic.file}`];
  if (source === undefined) {
    throw new Error(`Help topic file not found: ${topic.file}`);
  }
  const rendered = renderMarkdown(source);
  return {
    sectionId: section.id,
    sectionTitle: section.title,
    topicId: topic.id,
    title: topic.title,
    description: topic.description ?? "",
    keywords: topic.keywords ?? [],
    html: rendered.html,
    headings: rendered.headings,
    text: rendered.text,
  };
}

/** Every topic in reading order. */
export const helpDocs: HelpDoc[] = helpManifest.sections.flatMap((section) =>
  section.topics.map((topic) => loadDoc(section, topic)),
);

/** Section/topic tree for the sidebar (no bodies). */
export const helpSections: HelpSectionEntry[] = helpManifest.sections.map((section) => ({
  id: section.id,
  title: section.title,
  description: section.description ?? "",
  topics: section.topics.map((topic) => ({
    id: topic.id,
    title: topic.title,
    description: topic.description ?? "",
  })),
}));

const docsByKey = new Map(helpDocs.map((doc) => [`${doc.sectionId}/${doc.topicId}`, doc]));

export const helpIndex: HelpSearchIndex = buildSearchIndex(
  helpDocs.map((doc) => ({
    sectionId: doc.sectionId,
    sectionTitle: doc.sectionTitle,
    topicId: doc.topicId,
    topicTitle: doc.title,
    topicDescription: doc.description,
    keywords: doc.keywords,
    headings: doc.headings,
    body: doc.text,
  })),
);

/** Look up one rendered topic by its route segments. */
export function findHelpDoc(sectionId: string | undefined, topicId: string | undefined): HelpDoc | null {
  if (!sectionId || !topicId) return null;
  return docsByKey.get(`${sectionId}/${topicId}`) ?? null;
}

/** First topic in reading order — the `/help` redirect target. */
export function firstHelpDoc(): HelpDoc {
  const first = helpDocs[0];
  if (!first) throw new Error("Help manifest has no topics");
  return first;
}

/** Canonical route for a topic. */
export function helpDocPath(sectionId: string, topicId: string): string {
  return `/help/${sectionId}/${topicId}`;
}
