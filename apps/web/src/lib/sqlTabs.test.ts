import { describe, expect, test } from "bun:test";
import {
  DEFAULT_SQL,
  activeTab,
  addTab,
  closeTab,
  loadTabs,
  newSqlTab,
  saveTabs,
  switchTo,
  tabTitle,
  withActiveSql,
  type SqlTabState,
} from "./sqlTabs";

function stateOf(...sqls: string[]): SqlTabState {
  const tabs = sqls.map((sql) => newSqlTab(sql));
  return { tabs, activeId: tabs[0]!.id };
}

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  };
}

describe("tabTitle", () => {
  test("uses the first non-empty line, capped", () => {
    expect(tabTitle("")).toBe("New query");
    expect(tabTitle("\n  -- pick everything\nSELECT 1")).toBe("pick everything");
    const long = tabTitle(`SELECT ${"x".repeat(40)}`);
    expect(long).toBe(`SELECT ${"x".repeat(17)}…`);
  });
});

describe("tab transitions", () => {
  test("withActiveSql folds the editor text into the active tab", () => {
    const s = stateOf("SELECT 1", "SELECT 2");
    const next = withActiveSql(s, "SELECT 10");
    expect(next.tabs[0]!.sql).toBe("SELECT 10");
    expect(next.tabs[1]!.sql).toBe("SELECT 2");
  });

  test("switchTo saves the current text before moving", () => {
    const s = stateOf("SELECT 1", "SELECT 2");
    const next = switchTo(s, s.tabs[1]!.id, "SELECT 9");
    expect(next.activeId).toBe(s.tabs[1]!.id);
    expect(next.tabs[0]!.sql).toBe("SELECT 9");
    expect(activeTab(next).sql).toBe("SELECT 2");
  });

  test("addTab appends a fresh tab and focuses it", () => {
    const s = stateOf("SELECT 1");
    const next = addTab(s, "SELECT 1 -- edited");
    expect(next.tabs).toHaveLength(2);
    expect(next.activeId).toBe(next.tabs[1]!.id);
    expect(next.tabs[0]!.sql).toBe("SELECT 1 -- edited");
  });

  test("closeTab picks the neighbour and never leaves zero tabs", () => {
    const s = stateOf("a", "b", "c");
    const activeSecond = { ...s, activeId: s.tabs[1]!.id };
    const next = closeTab(activeSecond, s.tabs[1]!.id);
    expect(next.tabs).toHaveLength(2);
    expect(activeTab(next).id).toBe(s.tabs[0]!.id);
    const only = closeTab(stateOf("x"), stateOf("x").tabs[0]!.id);
    expect(only.tabs).toHaveLength(1);
    expect(only.tabs[0]!.sql).toBe(DEFAULT_SQL);
  });
});

describe("persistence", () => {
  test("round-trips through storage", () => {
    const storage = memoryStorage();
    const s = stateOf("SELECT 1", "SELECT 2");
    saveTabs("ws1", { ...s, activeId: s.tabs[1]!.id }, storage);
    const loaded = loadTabs("ws1", storage);
    expect(loaded.tabs.map((t) => t.sql)).toEqual(["SELECT 1", "SELECT 2"]);
    expect(loaded.activeId).toBe(s.tabs[1]!.id);
  });

  test("falls back on corrupt or foreign storage", () => {
    expect(loadTabs("ws1", memoryStorage({ "querydeck:sql-editor:ws1": "{not json" })).tabs[0]!.sql).toBe(DEFAULT_SQL);
    expect(loadTabs("ws1", memoryStorage()).tabs[0]!.sql).toBe(DEFAULT_SQL);
  });
});
