import { describe, expect, test } from "bun:test";
import { isQueryDeckError } from "@querydeck/core";
import { helpTools } from "./help.js";

describe("MCP help tools", () => {
  test("list_help_topics exposes the in-app help sections and topics for the user", () => {
    const listed = JSON.parse(helpTools.list_help_topics()) as {
      purpose: string;
      sections: Array<{ id: string; title: string; topics: Array<{ ref: string; title: string; webPath: string }> }>;
    };
    expect(listed.purpose.toLowerCase()).toContain("for the user");
    expect(listed.purpose.toLowerCase()).toContain("querydeck web app");
    const gettingStarted = listed.sections.find((section) => section.id === "getting-started");
    expect(gettingStarted?.topics[0]).toMatchObject({
      ref: "getting-started/overview",
      title: "What QueryDeck is",
      webPath: "/help/getting-started/overview",
    });
  });

  test("search_help finds matching topics with a web path", () => {
    const result = JSON.parse(helpTools.search_help({ query: "saved view" })) as {
      results: Array<{ ref: string; topicId: string; webPath: string }>;
    };
    expect(result.results.length).toBeGreaterThan(0);
    expect(result.results.some((hit) => hit.topicId === "create" && hit.ref === "views/create")).toBe(true);
    expect(result.results[0]?.webPath.startsWith("/help/")).toBe(true);
  });

  test("read_help_topic returns the Markdown body for a ref", () => {
    const topic = JSON.parse(helpTools.read_help_topic({ topic: "getting-started/overview" })) as {
      ref: string;
      format: string;
      markdown: string;
      webPath: string;
    };
    expect(topic.ref).toBe("getting-started/overview");
    expect(topic.format).toBe("markdown");
    expect(topic.webPath).toBe("/help/getting-started/overview");
    expect(topic.markdown).toContain("QueryDeck is a local-first web client");
  });

  test("read_help_topic rejects ambiguous and unknown topic ids", () => {
    expect(() => helpTools.read_help_topic({ topic: "create" })).toThrow(/ambiguous/);
    try {
      helpTools.read_help_topic({ topic: "does-not-exist" });
      throw new Error("expected read_help_topic to throw");
    } catch (err) {
      expect(isQueryDeckError(err)).toBe(true);
      if (isQueryDeckError(err)) expect(err.code).toBe("HELP_TOPIC_NOT_FOUND");
    }
  });
});
