// Canonical actions for a data row (SQL) and a document (Mongo). Pure
// functions — the row actions depend on the surrounding viewer state, so the
// caller supplies them.
import { ArrowUpDown, PanelRight, PenLine, RefreshCw } from "lucide-react";
import type { ContextMenuEntry } from "@querydeck/ui";
import { clipboardValue } from "../lib/clipboard";
import { copyJsonEntry, copyTextEntry, deleteEntry } from "./entries";
import { applyMenuOptions, type MenuOptions } from "./types";

/** Entry ids of the SQL row menu. */
export const SQL_ROW_MENU = {
  viewDetails: "sqlRow.viewDetails",
  copyCell: "sqlRow.copyCell",
  sortBy: "sqlRow.sortBy",
  copyRow: "sqlRow.copyRow",
  edit: "sqlRow.edit",
  delete: "sqlRow.delete",
  refresh: "sqlRow.refresh",
} as const;

/** Entry ids of the Mongo document menu. */
export const MONGO_DOC_MENU = {
  viewDetails: "mongoDoc.viewDetails",
  copyCell: "mongoDoc.copyCell",
  sortBy: "mongoDoc.sortBy",
  copyJson: "mongoDoc.copyJson",
  update: "mongoDoc.update",
  delete: "mongoDoc.delete",
  refresh: "mongoDoc.refresh",
  runAgain: "mongoDoc.runAgain",
} as const;

/** Where the pointer was when the menu opened. */
export type RowMenuContext = {
  row: Record<string, unknown>;
  index: number;
  /** The value cell the pointer was over, or null. */
  column: string | null;
};

export type SqlRowMenuActions = {
  onViewDetails?: () => void;
  onEditRow?: () => void;
  onDeleteRow?: () => void;
  onRefresh?: () => void;
  /** Sort by the column the pointer was over. */
  onSortBy?: (column: string) => void;
};

export type MongoDocMenuActions = {
  onViewDetails?: () => void;
  onUpdateDoc?: () => void;
  onDeleteDoc?: () => void;
  onRefresh?: () => void;
  /** Sort by the column the pointer was over. */
  onSortBy?: (column: string) => void;
  /** Re-run the query that produced this result. */
  onRunAgain?: () => void;
};

/**
 * The canonical SQL row menu.
 *
 * Write entries only appear when the viewer can perform them, so the
 * read-only result grid of the SQL editor reuses this same list.
 */
export function sqlRowMenuItems(
  ctx: RowMenuContext,
  actions: SqlRowMenuActions,
  options?: MenuOptions,
): ContextMenuEntry[] {
  const entries: ContextMenuEntry[] = [];

  if (actions.onViewDetails) {
    entries.push({
      key: SQL_ROW_MENU.viewDetails,
      label: "View row details",
      icon: PanelRight,
      onSelect: actions.onViewDetails,
    });
  }
  if (ctx.column) {
    entries.push(
      copyTextEntry({
        key: SQL_ROW_MENU.copyCell,
        label: `Copy "${ctx.column}"`,
        value: clipboardValue(ctx.row[ctx.column]),
        message: "Cell copied",
      }),
    );
    if (actions.onSortBy) {
      entries.push({
        key: SQL_ROW_MENU.sortBy,
        label: `Sort by "${ctx.column}"`,
        icon: ArrowUpDown,
        onSelect: () => actions.onSortBy?.(ctx.column as string),
      });
    }
  }
  entries.push(
    copyJsonEntry({
      key: SQL_ROW_MENU.copyRow,
      label: "Copy row as JSON",
      value: ctx.row,
      message: "Row copied as JSON",
    }),
  );
  if (actions.onEditRow) {
    entries.push({
      key: SQL_ROW_MENU.edit,
      label: "Edit row…",
      icon: PenLine,
      separatorBefore: true,
      onSelect: actions.onEditRow,
    });
  }
  if (actions.onDeleteRow) {
    entries.push(
      deleteEntry({
        key: SQL_ROW_MENU.delete,
        label: "Delete row…",
        onSelect: actions.onDeleteRow,
      }),
    );
  }
  if (actions.onRefresh) {
    entries.push({
      key: SQL_ROW_MENU.refresh,
      label: "Refresh",
      icon: RefreshCw,
      separatorBefore: true,
      onSelect: actions.onRefresh,
    });
  }

  return applyMenuOptions(entries, options);
}

/** The canonical Mongo document menu. */
export function mongoDocMenuItems(
  ctx: RowMenuContext,
  actions: MongoDocMenuActions,
  options?: MenuOptions,
): ContextMenuEntry[] {
  const entries: ContextMenuEntry[] = [];

  if (actions.onViewDetails) {
    entries.push({
      key: MONGO_DOC_MENU.viewDetails,
      label: "View details",
      icon: PanelRight,
      onSelect: actions.onViewDetails,
    });
  }
  if (ctx.column) {
    entries.push(
      copyTextEntry({
        key: MONGO_DOC_MENU.copyCell,
        label: `Copy "${ctx.column}"`,
        value: clipboardValue(ctx.row[ctx.column]),
        message: "Cell copied",
      }),
    );
    if (actions.onSortBy) {
      entries.push({
        key: MONGO_DOC_MENU.sortBy,
        label: `Sort by "${ctx.column}"`,
        icon: ArrowUpDown,
        onSelect: () => actions.onSortBy?.(ctx.column as string),
      });
    }
  }
  entries.push(
    copyJsonEntry({
      key: MONGO_DOC_MENU.copyJson,
      label: "Copy document as JSON",
      value: ctx.row,
      message: "Document copied as JSON",
    }),
  );
  if (actions.onUpdateDoc) {
    entries.push({
      key: MONGO_DOC_MENU.update,
      label: "Update document…",
      icon: PenLine,
      separatorBefore: true,
      onSelect: actions.onUpdateDoc,
    });
  }
  if (actions.onDeleteDoc) {
    entries.push(
      deleteEntry({
        key: MONGO_DOC_MENU.delete,
        label: "Delete document…",
        onSelect: actions.onDeleteDoc,
      }),
    );
  }
  if (actions.onRefresh) {
    entries.push({
      key: MONGO_DOC_MENU.refresh,
      label: "Refresh",
      icon: RefreshCw,
      separatorBefore: true,
      onSelect: actions.onRefresh,
    });
  }
  if (actions.onRunAgain) {
    entries.push({
      key: MONGO_DOC_MENU.runAgain,
      label: "Run again",
      icon: RefreshCw,
      separatorBefore: true,
      onSelect: actions.onRunAgain,
    });
  }

  return applyMenuOptions(entries, options);
}
