import { describe, expect, test } from "bun:test";
import { MCP_INSTRUCTIONS, MONGO_TOOL_NAMES, SQL_TOOL_NAMES, WORKSPACE_ARG_DESCRIPTION } from "./instructions.js";

describe("MCP guidance", () => {
  test("instructions teach the workspace rule and safe workflow", () => {
    expect(MCP_INSTRUCTIONS).toContain("list_workspaces");
    expect(MCP_INSTRUCTIONS).toContain("`id`");
    expect(MCP_INSTRUCTIONS).toContain("`name` is only a label");
    expect(MCP_INSTRUCTIONS).toContain("Omit `workspace`");
    expect(MCP_INSTRUCTIONS).toContain("redacted");
  });

  test("the shared workspace argument description states the canonical value", () => {
    expect(WORKSPACE_ARG_DESCRIPTION).toContain("list_workspaces");
    expect(WORKSPACE_ARG_DESCRIPTION).toContain("NOT the display name");
    expect(WORKSPACE_ARG_DESCRIPTION).toContain("Omit");
  });

  test("help tool lists the engine-scoped tool names", () => {
    expect(SQL_TOOL_NAMES).toContain("sql_list_schemas");
    expect(SQL_TOOL_NAMES).toContain("sql_query");
    expect(MONGO_TOOL_NAMES).toContain("mongo_find");
    expect(MONGO_TOOL_NAMES).toContain("mongo_aggregate");
  });
});
