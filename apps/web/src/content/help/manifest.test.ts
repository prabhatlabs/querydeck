import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { HelpManifestSchema } from "@querydeck/types/zod";
import { renderMarkdown } from "../../lib/helpMarkdown";

const here = fileURLToPath(new URL(".", import.meta.url));
const manifestPath = `${here}help.json`;
const topicsDir = `${here}topics`;

function loadManifest() {
  return HelpManifestSchema.parse(JSON.parse(readFileSync(manifestPath, "utf8")));
}

describe("help manifest", () => {
  test("validates against the schema", () => {
    const manifest = loadManifest();
    expect(manifest.version).toBe(1);
    expect(manifest.sections.length).toBeGreaterThan(0);
  });

  test("every referenced topic file exists and every file is referenced", () => {
    const manifest = loadManifest();
    const referenced = new Set(
      manifest.sections.flatMap((section) => section.topics.map((topic) => topic.file)),
    );
    const onDisk = readdirSync(topicsDir)
      .filter((name) => name.endsWith(".md"))
      .map((name) => `topics/${name}`);

    for (const file of referenced) {
      expect(onDisk).toContain(file);
    }
    for (const file of onDisk) {
      expect(referenced.has(file)).toBe(true);
    }
  });

  test("section and topic ids are unique", () => {
    const manifest = loadManifest();
    const sectionIds = manifest.sections.map((section) => section.id);
    expect(new Set(sectionIds).size).toBe(sectionIds.length);
    for (const section of manifest.sections) {
      const topicIds = section.topics.map((topic) => topic.id);
      expect(new Set(topicIds).size).toBe(topicIds.length);
    }
  });

  test("every topic renders to non-empty HTML with headings", () => {
    const manifest = loadManifest();
    for (const section of manifest.sections) {
      for (const topic of section.topics) {
        const source = readFileSync(`${here}${topic.file}`, "utf8");
        const rendered = renderMarkdown(source);
        expect(rendered.html.length).toBeGreaterThan(0);
        expect(rendered.text.length).toBeGreaterThan(0);
        expect(rendered.headings.length).toBeGreaterThan(0);
        // Topic pages always render the title as the page heading, so content
        // sub-headings start at level 2.
        expect(rendered.headings.every((heading) => heading.depth >= 2)).toBe(true);
      }
    }
  });

  test("content only uses top-level headings inside topic files", () => {
    const manifest = loadManifest();
    for (const section of manifest.sections) {
      for (const topic of section.topics) {
        const source = readFileSync(`${here}${topic.file}`, "utf8");
        expect(source.trimStart().startsWith("# ")).toBe(false);
      }
    }
  });
});
