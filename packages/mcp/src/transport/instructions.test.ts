import { describe, expect, test } from "bun:test";
import {
  HELP_TOOL_NAMES,
  MCP_INSTRUCTIONS,
  META_TOOL_NAMES,
  MONGO_TOOL_NAMES,
  SQL_TOOL_NAMES,
  WORKSPACE_ARG_DESCRIPTION,
} from "./instructions.js";

describe("MCP guidance", () => {
  test("instructions teach the workspace rule and safe workflow", () => {
    expect(MCP_INSTRUCTIONS).toContain("list_workspaces");
    expect(MCP_INSTRUCTIONS).toContain("`id`");
    expect(MCP_INSTRUCTIONS).toContain("`name` is only a label");
    expect(MCP_INSTRUCTIONS).toContain("Omit `workspace`");
    expect(MCP_INSTRUCTIONS).toContain("redacted");
  });

  test("instructions describe elevation as self-service, not approved by a human", () => {
    expect(MCP_INSTRUCTIONS).toContain("request_elevation");
    expect(MCP_INSTRUCTIONS).toContain("list_my_grants");
    expect(MCP_INSTRUCTIONS).not.toContain("request_write_confirm");
    expect(MCP_INSTRUCTIONS).not.toContain("list_my_approvals");
  });

  test("the shared workspace argument description states the canonical value", () => {
    expect(WORKSPACE_ARG_DESCRIPTION).toContain("list_workspaces");
    expect(WORKSPACE_ARG_DESCRIPTION).toContain("NOT the display name");
    expect(WORKSPACE_ARG_DESCRIPTION).toContain("Omit");
  });

  test("help tool lists the engine-scoped tool names", () => {
    expect(SQL_TOOL_NAMES).toContain("sql_list_schemas");
    expect(SQL_TOOL_NAMES).toContain("sql_query");
    expect(SQL_TOOL_NAMES).toContain("sql_create_table");
    expect(SQL_TOOL_NAMES).toContain("sql_drop_column");
    expect(SQL_TOOL_NAMES).toContain("sql_create_index");
    expect(SQL_TOOL_NAMES).toContain("sql_truncate_table");
    expect(SQL_TOOL_NAMES).toContain("sql_create_view");
    expect(SQL_TOOL_NAMES).toContain("sql_drop_constraint");
    expect(MONGO_TOOL_NAMES).toContain("mongo_find");
    expect(MONGO_TOOL_NAMES).toContain("mongo_aggregate");
    expect(MONGO_TOOL_NAMES).toContain("mongo_explain");
    expect(MONGO_TOOL_NAMES).toContain("mongo_create_index");
    expect(MONGO_TOOL_NAMES).toContain("mongo_drop_database");
    expect(MONGO_TOOL_NAMES).toContain("mongo_rename_collection");
    expect(META_TOOL_NAMES).toContain("request_elevation");
    expect(META_TOOL_NAMES).toContain("create_saved_view");
    expect(META_TOOL_NAMES).toContain("update_saved_view");
    expect(META_TOOL_NAMES).toContain("delete_saved_view");
    expect(META_TOOL_NAMES).not.toContain("request_write_confirm");
  });

  test("help tools are documented as user-facing QueryDeck web app help", () => {
    expect(HELP_TOOL_NAMES).toContain("list_help_topics");
    expect(HELP_TOOL_NAMES).toContain("search_help");
    expect(HELP_TOOL_NAMES).toContain("read_help_topic");
    expect(MCP_INSTRUCTIONS).toContain("list_help_topics");
    expect(MCP_INSTRUCTIONS).toContain("for the user");
    expect(MCP_INSTRUCTIONS).toContain("QueryDeck web app");
  });
});
