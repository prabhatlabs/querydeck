import type { ReactNode } from "react";
import type { AsyncStatus, ViewMode } from "@querydeck/types";
import { useShallow } from "zustand/react/shallow";
import { DataDetailSplit, ItemContextMenu, SelectAllToggle, StateMessage, type ContextMenuEntry } from "@querydeck/ui";
import { Checkbox } from "@querydeck/ui/components/ui/checkbox";
import { Skeleton } from "@querydeck/ui/components/ui/skeleton";
import {
  DETAIL_MAX_WIDTH,
  DETAIL_MIN_WIDTH,
  detailSnapSizes,
  useWorkspaceLayoutStore,
} from "../../store/workspaceLayout";
import DocumentCards from "./DocumentCard";
import DocumentDetailPanel, { type MongoDocumentUpdate } from "./DocumentDetailPanel";

interface StatusState {
  status: AsyncStatus;
  error: string | null;
}

interface DocumentDataBodyProps {
  find: StatusState;
  count: StatusState;
  describe: StatusState;
  docs: Record<string, unknown>[];
  mode: ViewMode;
  selected: Set<number>;
  detailIndex: number | null;
  detailDoc: Record<string, unknown> | null;
  hasFilter: boolean;
  expandButton: ReactNode;
  onToggle: (index: number, checked: boolean) => void;
  onToggleAll: (checked: boolean) => void;
  onUpdateField: (index: number, path: string, value: unknown) => void;
  onHover: (index: number, element: HTMLElement) => void;
  onHoverEnd: () => void;
  onCloseDetail: () => void;
  onSaveDetail: (update: MongoDocumentUpdate) => Promise<void>;
  /** Right-click menu for one document. */
  docMenu?: (ctx: { doc: Record<string, unknown>; index: number }) => { label?: string; items: ContextMenuEntry[] };
}

export default function DocumentDataBody({
  find,
  count,
  describe,
  docs,
  mode,
  selected,
  detailIndex,
  detailDoc,
  hasFilter,
  expandButton,
  onToggle,
  onToggleAll,
  onUpdateField,
  onHover,
  onHoverEnd,
  onCloseDetail,
  onSaveDetail,
  docMenu,
}: DocumentDataBodyProps) {
  const { detailWidth, setDetailWidth } = useWorkspaceLayoutStore(
    useShallow((s) => ({ detailWidth: s.detailWidth, setDetailWidth: s.setDetailWidth })),
  );
  const allSelected = docs.length > 0 && docs.every((_, i) => selected.has(i));

  return (
    <>
      {find.status === "error" && <StateMessage variant="error" title={find.error} className="mt-4" />}
      {count.status === "error" && (
        <StateMessage variant="error" boxed={false} title={`Count failed: ${count.error}`} className="mt-2 text-xs" />
      )}
      {describe.status === "error" && (
        <StateMessage
          variant="error"
          boxed={false}
          title={`Describe failed: ${describe.error}`}
          className="mt-2 text-xs"
        />
      )}
      <div className="mt-2 flex shrink-0 items-center gap-2">
        <SelectAllToggle allSelected={allSelected} onToggle={onToggleAll} />
      </div>
      <DataDetailSplit
        open={detailIndex !== null}
        className="mt-2 min-h-0 min-w-0 flex-1"
        viewer={
          <div className="h-full w-full min-h-0 min-w-0 overflow-auto">
            {find.status === "loading" ? (
              <div className="space-y-3">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : (
              find.status !== "error" &&
              (docs.length === 0 ? (
                <StateMessage variant="empty" bordered title={hasFilter ? "No documents match." : "No documents."} />
              ) : mode === "grid" ? (
                <DocumentCards
                  docs={docs}
                  selected={selected}
                  highlightedIndex={detailIndex}
                  onToggle={onToggle}
                  onUpdateField={onUpdateField}
                  onHover={onHover}
                  onHoverEnd={onHoverEnd}
                  docMenu={docMenu}
                />
              ) : (
                <div className="space-y-2">
                  {docs.map((d, i) => {
                    const menu = docMenu?.({ doc: d, index: i });
                    return (
                      <ItemContextMenu key={i} label={menu?.label} items={menu?.items ?? []}>
                        <div
                          className={`flex items-start gap-2 border-2 border-transparent ${detailIndex === i ? "border-primary bg-primary/10 dark:bg-primary/20" : ""}`}
                          onMouseEnter={(e) => onHover(i, e.currentTarget)}
                          onMouseLeave={onHoverEnd}
                        >
                          <Checkbox
                            className="mt-3"
                            checked={selected.has(i)}
                            onCheckedChange={(c) => onToggle(i, c === true)}
                          />
                          <pre className="max-h-64 flex-1 overflow-auto border bg-muted p-3 font-mono text-xs">
                            {JSON.stringify(d, null, 2)}
                          </pre>
                        </div>
                      </ItemContextMenu>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        }
        detail={<DocumentDetailPanel doc={detailDoc} onClose={onCloseDetail} onSave={onSaveDetail} />}
        detailSize={detailWidth}
        detailMinSize={DETAIL_MIN_WIDTH}
        detailMaxSize={DETAIL_MAX_WIDTH}
        detailSnapSizes={detailSnapSizes}
        onDetailSizeChange={setDetailWidth}
      />
      {expandButton}
    </>
  );
}
