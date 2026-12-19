// Pure state machine + persistence for the SQL editor's query tabs. Keeping it
// here (instead of inside SqlEditor) makes the transitions unit-testable and the
// component a thin coordinator over Monaco.

export interface SqlEditorTab {
  id: string;
  title: string;
  sql: string;
}

export interface SqlTabState {
  tabs: SqlEditorTab[];
  activeId: string;
}

export const DEFAULT_SQL = "SELECT * FROM information_schema.tables LIMIT 10;";

const STORAGE_PREFIX = "querydeck:sql-editor:";

/** Tab label from the first non-empty line, trimmed and capped. */
export function tabTitle(sql: string): string {
  const line = sql
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!line) return "New query";
  const clean = line.replace(/^--\s*/, "");
  return clean.length > 24 ? `${clean.slice(0, 24)}…` : clean;
}

export function newSqlTab(sql = ""): SqlEditorTab {
  return { id: crypto.randomUUID(), title: tabTitle(sql), sql };
}

/** The active tab (falls back to the first when the id is stale). */
export function activeTab(state: SqlTabState): SqlEditorTab {
  return state.tabs.find((t) => t.id === state.activeId) ?? state.tabs[0]!;
}

/** Fold the editor's current text into the active tab. */
export function withActiveSql(state: SqlTabState, sql: string): SqlTabState {
  return {
    ...state,
    tabs: state.tabs.map((t) => (t.id === state.activeId ? { ...t, sql, title: tabTitle(sql) } : t)),
  };
}

/** Switch tabs, saving the editor's current text into the tab being left. */
export function switchTo(state: SqlTabState, id: string, currentSql: string): SqlTabState {
  if (id === state.activeId || !state.tabs.some((t) => t.id === id)) return state;
  return { ...withActiveSql(state, currentSql), activeId: id };
}

export function addTab(state: SqlTabState, currentSql: string): SqlTabState {
  const tab = newSqlTab("");
  return { tabs: [...withActiveSql(state, currentSql).tabs, tab], activeId: tab.id };
}

/** Close a tab; the last tab is replaced by a fresh one instead of leaving none. */
export function closeTab(state: SqlTabState, id: string): SqlTabState {
  if (state.tabs.length === 1) {
    const fresh = newSqlTab(DEFAULT_SQL);
    return { tabs: [fresh], activeId: fresh.id };
  }
  const index = state.tabs.findIndex((t) => t.id === id);
  if (index < 0) return state;
  const tabs = state.tabs.filter((t) => t.id !== id);
  if (state.activeId !== id) return { ...state, tabs };
  const next = tabs[Math.max(0, index - 1)] ?? tabs[0]!;
  return { tabs, activeId: next.id };
}

/** Load this workspace's tabs from storage; falls back to one default tab. */
export function loadTabs(
  workspaceId: string,
  storage: Pick<Storage, "getItem"> = localStorage,
): SqlTabState {
  try {
    const raw = storage.getItem(STORAGE_PREFIX + workspaceId);
    if (raw) {
      const parsed = JSON.parse(raw) as { tabs?: unknown; activeId?: unknown };
      const tabs = (Array.isArray(parsed.tabs) ? parsed.tabs : [])
        .filter(
          (t): t is SqlEditorTab =>
            !!t &&
            typeof t === "object" &&
            typeof (t as SqlEditorTab).id === "string" &&
            typeof (t as SqlEditorTab).sql === "string",
        )
        .map((t) => ({ id: t.id, sql: t.sql, title: tabTitle(t.sql) }));
      if (tabs.length > 0) {
        const activeId = tabs.some((t) => t.id === parsed.activeId) ? (parsed.activeId as string) : tabs[0]!.id;
        return { tabs, activeId };
      }
    }
  } catch {
    // Corrupt or inaccessible storage: start fresh.
  }
  const tab = newSqlTab(DEFAULT_SQL);
  return { tabs: [tab], activeId: tab.id };
}

/** Persist this workspace's tabs; storage failures (quota/private mode) are ignored. */
export function saveTabs(
  workspaceId: string,
  state: SqlTabState,
  storage: Pick<Storage, "setItem"> = localStorage,
): void {
  try {
    storage.setItem(STORAGE_PREFIX + workspaceId, JSON.stringify(state));
  } catch {
    // Not fatal: tabs simply don't survive a reload.
  }
}
