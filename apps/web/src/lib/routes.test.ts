import { describe, expect, test } from "bun:test";
import { workspaceSwitchPath } from "./routes";

describe("workspace switch path", () => {
  test("preserves the editor section", () => {
    expect(workspaceSwitchPath("/workspaces/a/editor", "b")).toBe("/workspaces/b/editor");
    expect(workspaceSwitchPath("/workspaces/a/editor/mydb/users", "b")).toBe("/workspaces/b/editor");
  });

  test("preserves the schema section", () => {
    expect(workspaceSwitchPath("/workspaces/a/schema", "b")).toBe("/workspaces/b/schema");
    expect(workspaceSwitchPath("/workspaces/a/schema/mydb", "b")).toBe("/workspaces/b/schema");
  });

  test("drops a table selection and lands on the workspace root", () => {
    expect(workspaceSwitchPath("/workspaces/a/table/public/users", "b")).toBe("/workspaces/b");
  });

  test("drops a document selection and lands on the workspace root", () => {
    expect(workspaceSwitchPath("/workspaces/a/docs/mydb/users", "b")).toBe("/workspaces/b");
  });

  test("drops the data view and lands on the workspace root", () => {
    expect(workspaceSwitchPath("/workspaces/a/data", "b")).toBe("/workspaces/b");
  });

  test("ignores sections that only look like the preserved ones", () => {
    // A collection named "editor" is not the editor section.
    expect(workspaceSwitchPath("/workspaces/a/docs/mydb/editor", "b")).toBe("/workspaces/b");
    // A view id named "schema" is not a workspace path at all.
    expect(workspaceSwitchPath("/views/schema", "b")).toBe("/workspaces/b");
  });
});
