import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  useNodesState,
  useEdgesState,
  useReactFlow,
  useNodesInitialized,
  type Viewport,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ChevronDown } from "lucide-react";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@querydeck/ui/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { api } from "../../lib/api";
import { throttle } from "../../lib/throttle";
import {
  applyPositions,
  collectPositions,
  defaultNodePosition,
  layoutKey,
  positionsWith,
  resolveHiddenNodes,
  toggleNodeVisibility,
  type CanvasLayout,
} from "../../lib/canvasLayout";
import { schemaScopeLabel, type SchemaEngine } from "../../lib/schemaScope";
import type { SqlSchemaGraph, MongoSchemaGraph, SchemaLayout, SchemaViewport } from "@querydeck/types";
import { SchemaCanvasSkeleton } from "./SchemaCanvasSkeleton";

/** The layout is written to the database at most once every 2 seconds. */
const SAVE_THROTTLE_MS = 2000;
/** Matches the skeleton overlay's `duration-700` fade-out after data arrives. */
const LOADING_FADE_MS = 700;

function TableNode({ data }: { data: any }) {
  return (
    <div className="w-60 border bg-card text-card-foreground shadow-sm">
      <Handle type="target" position={Position.Left} />
      <div className="border-b bg-muted/50 px-2 py-1 text-xs font-semibold">{data.title}</div>
      <div className="space-y-0.5 p-2 font-mono text-[10px]">
        {(data.columns || []).map((c: any, idx: number) => (
          <div key={idx} className="flex justify-between gap-2">
            <span className={c.pk ? "font-bold" : ""}>{c.name}</span>
            <span className="text-muted-foreground text-end">{c.type}</span>
          </div>
        ))}
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { table: TableNode };

/** A missing or broken layout must never block the graph — fall back to the grid. */
async function fetchLayout(workspaceId: string, engine: SchemaEngine, scope: string): Promise<SchemaLayout | null> {
  try {
    return await api.schemaLayout(workspaceId, engine, scope);
  } catch {
    return null;
  }
}

/**
 * Restores the saved canvas view once the nodes are measured. React Flow queues its own
 * initial fitView, so the saved view has to be applied after that — otherwise the fit
 * would win and the user's zoom/pan would be lost.
 */
function ViewportRestorer({ viewport }: { viewport: SchemaViewport | null }) {
  const { setViewport, fitView } = useReactFlow();
  const initialized = useNodesInitialized();
  const applied = useRef(false);

  useEffect(() => {
    if (!initialized || applied.current) return;
    applied.current = true;
    if (viewport) setViewport(viewport);
    else fitView();
  }, [initialized, viewport, setViewport, fitView]);

  return null;
}

interface Props {
  workspaceId: string;
  engine: SchemaEngine;
  scope: string;
  scopes: string[];
  onScopeChange: (scope: string) => void;
}

function ScopeSelect({
  engine,
  scope,
  scopes,
  onScopeChange,
}: {
  engine: SchemaEngine;
  scope: string;
  scopes: string[];
  onScopeChange: (scope: string) => void;
}) {
  return (
    <Select value={scope} onValueChange={onScopeChange}>
      <SelectTrigger
        size="sm"
        aria-label={schemaScopeLabel(engine)}
        className="max-w-48 border-r-0 border-t-0 bg-background"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {scopes.map((name) => (
          <SelectItem key={name} value={name}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface VisibilityItem {
  id: string;
  label: string;
}

function NodeVisibilityMenu({
  engine,
  items,
  hiddenNodes,
  disabled,
  onToggle,
  onShowAll,
}: {
  engine: SchemaEngine;
  items: VisibilityItem[];
  hiddenNodes: string[];
  disabled: boolean;
  onToggle: (nodeId: string, visible: boolean) => void;
  onShowAll: () => void;
}) {
  const noun = engine === "postgres" ? "Tables" : "Collections";
  const hiddenSet = useMemo(() => new Set(hiddenNodes), [hiddenNodes]);
  const visibleCount = items.filter((item) => !hiddenSet.has(item.id)).length;
  const allVisible = visibleCount === items.length;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="border-r-0 border-t-0" disabled={disabled}>
          {noun} ({visibleCount}/{items.length})
          <ChevronDown data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>
          {visibleCount} of {items.length} {noun.toLowerCase()} shown
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={allVisible}
          onSelect={(event) => {
            event.preventDefault();
            onShowAll();
          }}
        >
          Select all
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {items.map((item) => (
          <DropdownMenuCheckboxItem
            key={item.id}
            checked={!hiddenSet.has(item.id)}
            onCheckedChange={(checked) => onToggle(item.id, checked === true)}
            onSelect={(event) => event.preventDefault()}
            title={item.label}
          >
            <span className="truncate">{item.label}</span>
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function SchemaCanvas({ workspaceId, engine, scope, scopes, onScopeChange }: Props) {
  const [nodes, setNodes, onNodesChange] = useNodesState<any>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<any>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hiddenNodes, setHiddenNodes] = useState<string[]>([]);
  const [skeletonMounted, setSkeletonMounted] = useState(true);
  const [skeletonLeaving, setSkeletonLeaving] = useState(false);

  useEffect(() => {
    if (loading) {
      setSkeletonMounted(true);
      setSkeletonLeaving(false);
      return;
    }
    setSkeletonLeaving(true);
    const timeout = setTimeout(() => setSkeletonMounted(false), LOADING_FADE_MS);
    return () => clearTimeout(timeout);
  }, [loading]);

  // The layout scope (Postgres schema / Mongo database) the current graph belongs to.
  const scopeRef = useRef<string | null>(null);
  const nodesRef = useRef<any[]>([]);
  const viewportRef = useRef<SchemaViewport | null>(null);
  const hiddenRef = useRef<string[]>([]);
  const lastSavedRef = useRef<string | null>(null);
  const [savedViewport, setSavedViewport] = useState<SchemaViewport | null>(null);
  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);

  // The layout is remembered per workspace + scope. Every write goes through ONE 2s
  // throttle — dragging, panning and zooming share it, so the database sees at most one
  // write per two seconds no matter how busy the canvas is. The scope is captured with
  // the payload so a late write can never land in the wrong schema/database.
  const persist = useMemo(
    () =>
      throttle((payload: { scope: string; layout: CanvasLayout }) => {
        const key = layoutKey(payload.layout, payload.scope);
        if (key === lastSavedRef.current) return;
        lastSavedRef.current = key;
        api
          .saveSchemaLayout({
            workspace: workspaceId,
            engine,
            scope: payload.scope,
            positions: payload.layout.positions,
            viewport: payload.layout.viewport ?? undefined,
            hiddenNodes: payload.layout.hiddenNodes,
          })
          .catch(() => undefined);
      }, SAVE_THROTTLE_MS),
    [workspaceId, engine],
  );
  // Leaving the canvas flushes the pending write once — nothing else bypasses the window.
  useEffect(() => () => persist.flush(), [persist]);

  useEffect(() => {
    let cancelled = false;
    // A scope change must not let a queued write from the previous scope get overwritten
    // by the shared throttle's next payload.
    persist.flush();
    setLoading(true);
    setError(null);
    scopeRef.current = null;
    viewportRef.current = null;
    hiddenRef.current = [];
    setHiddenNodes([]);
    setNodes([]);
    setEdges([]);
    lastSavedRef.current = null;
    (async () => {
      try {
        const [built, layout] = await Promise.all([
          engine === "postgres"
            ? api.sqlSchemaGraph(workspaceId, scope).then(buildSql)
            : api.mongoSchemaGraph(workspaceId, scope).then(buildMongo),
          fetchLayout(workspaceId, engine, scope),
        ]);
        if (!cancelled) {
          const restoredHidden = resolveHiddenNodes(
            layout?.hiddenNodes,
            built.nodes.map((node) => String(node.id)),
          );
          scopeRef.current = scope;
          setNodes(applyPositions(built.nodes, layout?.positions));
          setEdges(built.edges);
          hiddenRef.current = restoredHidden;
          setHiddenNodes(restoredHidden);
          setSavedViewport(layout?.viewport ?? null);
          viewportRef.current = layout?.viewport ?? null;
          lastSavedRef.current = layoutKey(
            { positions: layout?.positions ?? {}, viewport: layout?.viewport ?? null, hiddenNodes: restoredHidden },
            scope,
          );
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load schema");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspaceId, engine, scope, persist]);

  const handleNodeDrag = useCallback(
    (_event: MouseEvent | TouchEvent, node: any) => {
      const scope = scopeRef.current;
      if (!scope) return;
      // React Flow reports only the dragged nodes in its event payload — the layout
      // always covers EVERY node, so the full list comes from the canvas state.
      persist({
        scope,
        layout: {
          positions: positionsWith(nodesRef.current, node),
          viewport: viewportRef.current,
          hiddenNodes: hiddenRef.current,
        },
      });
    },
    [persist],
  );

  const handleNodeDragStop = useCallback(
    (_event: MouseEvent | TouchEvent, node: any) => {
      const scope = scopeRef.current;
      if (!scope) return;
      // No flush here: the drag end goes through the same 2s window. The throttle's
      // trailing edge still writes these final positions — just not before the window.
      persist({
        scope,
        layout: {
          positions: positionsWith(nodesRef.current, node),
          viewport: viewportRef.current,
          hiddenNodes: hiddenRef.current,
        },
      });
    },
    [persist],
  );

  const handleMove = useCallback(
    (_event: MouseEvent | TouchEvent | null, viewport: Viewport) => {
      const scope = scopeRef.current;
      if (!scope) return;
      viewportRef.current = { x: viewport.x, y: viewport.y, zoom: viewport.zoom };
      persist({
        scope,
        layout: {
          positions: collectPositions(nodesRef.current),
          viewport: viewportRef.current,
          hiddenNodes: hiddenRef.current,
        },
      });
    },
    [persist],
  );

  const handleToggleNode = useCallback(
    (nodeId: string, visible: boolean) => {
      const scope = scopeRef.current;
      if (!scope) return;
      const nodeIds = nodesRef.current.map((node) => String(node.id));
      const next = toggleNodeVisibility(hiddenRef.current, nodeIds, nodeId, visible);
      hiddenRef.current = next;
      setHiddenNodes(next);
      persist({
        scope,
        layout: {
          positions: collectPositions(nodesRef.current),
          viewport: viewportRef.current,
          hiddenNodes: next,
        },
      });
    },
    [persist],
  );

  const handleShowAllNodes = useCallback(() => {
    const scope = scopeRef.current;
    if (!scope || hiddenRef.current.length === 0) return;
    hiddenRef.current = [];
    setHiddenNodes([]);
    persist({
      scope,
      layout: {
        positions: collectPositions(nodesRef.current),
        viewport: viewportRef.current,
        hiddenNodes: [],
      },
    });
  }, [persist]);

  const handleScopeChange = useCallback(
    (next: string) => {
      if (next === scope) return;
      persist.flush();
      onScopeChange(next);
    },
    [persist, scope, onScopeChange],
  );

  const handleResetLayout = useCallback(() => {
    const currentScope = scopeRef.current;
    if (!currentScope) return;
    persist.cancel();
    lastSavedRef.current = null;
    api.deleteSchemaLayout(workspaceId, engine, currentScope).catch(() => undefined);
    setNodes((current) => current.map((n, i) => ({ ...n, position: defaultNodePosition(i) })));
    hiddenRef.current = [];
    setHiddenNodes([]);
    viewportRef.current = null;
    setSavedViewport(null);
  }, [workspaceId, engine, persist, setNodes]);

  const hiddenSet = useMemo(() => new Set(hiddenNodes), [hiddenNodes]);
  const visibleNodes = useMemo(() => nodes.filter((node) => !hiddenSet.has(node.id)), [nodes, hiddenSet]);
  const visibleEdges = useMemo(() => {
    const visibleIds = new Set(visibleNodes.map((node) => node.id));
    return edges.filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target));
  }, [edges, visibleNodes]);
  const visibilityItems = useMemo<VisibilityItem[]>(
    () => nodes.map((node) => ({ id: String(node.id), label: String(node.data?.title ?? node.id) })),
    [nodes],
  );
  const hasNodes = !loading && !error && nodes.length > 0;
  const hasGraph = hasNodes && visibleNodes.length > 0;
  const showSkeleton = loading || skeletonMounted;
  const skeletonFadesOut = !loading && skeletonLeaving;

  return (
    <div className="relative h-full w-full border">
      {!loading &&
        (error ? (
          <StateMessage variant="error" boxed={false} title={error} className="p-4" />
        ) : !hasGraph ? (
          <StateMessage variant="info" title="No tables/collections." className="p-4" />
        ) : (
          <ReactFlow
            nodes={visibleNodes}
            edges={visibleEdges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeDrag={handleNodeDrag}
            onNodeDragStop={handleNodeDragStop}
            onMove={handleMove}
            nodesDraggable
            proOptions={{ hideAttribution: true }}
          >
            <Background className="bg-background" />
            <Controls />
            <MiniMap />
            <ViewportRestorer viewport={savedViewport} />
          </ReactFlow>
        ))}
      {showSkeleton && (
        <div
          className={`pointer-events-none absolute inset-0 z-10 transition-opacity duration-700 ease-out ${
            skeletonFadesOut ? "opacity-0" : "opacity-100"
          }`}
          aria-hidden={skeletonFadesOut || undefined}
        >
          <SchemaCanvasSkeleton className="border-0" />
        </div>
      )}
      <div className="absolute right-0 top-0 z-20 flex items-stretch">
        <ScopeSelect engine={engine} scope={scope} scopes={scopes} onScopeChange={handleScopeChange} />
        <NodeVisibilityMenu
          engine={engine}
          items={visibilityItems}
          hiddenNodes={hiddenNodes}
          disabled={!hasNodes}
          onToggle={handleToggleNode}
          onShowAll={handleShowAllNodes}
        />
        <Button
          className="border-r-0 border-t-0"
          variant="outline"
          size="sm"
          onClick={handleResetLayout}
          disabled={!hasGraph}
        >
          Reset layout
        </Button>
      </div>
    </div>
  );
}

function buildSql(g: SqlSchemaGraph) {
  const nodes: any[] = [];
  const edges: any[] = [];
  g.tables.forEach((t, i) => {
    nodes.push({
      id: `${t.schema}.${t.table}`,
      type: "table",
      position: defaultNodePosition(i),
      data: {
        title: t.table,
        columns: t.columns.map((c) => ({
          name: c.name,
          type: c.dataType === "USER-DEFINED" && c.udtName ? c.udtName : c.dataType,
          pk: c.isPrimaryKey,
        })),
      },
    });
  });
  g.tables.forEach((t) => {
    t.foreignKeys.forEach((fk, idx) => {
      edges.push({
        id: `${t.schema}.${t.table}-${fk.column}-${idx}`,
        source: `${t.schema}.${t.table}`,
        target: `${fk.referencedSchema}.${fk.referencedTable}`,
        label: fk.column,
        animated: true,
      });
    });
  });
  return { nodes, edges };
}

function buildMongo(g: MongoSchemaGraph) {
  const nodes: any[] = [];
  g.collections.forEach((c, i) => {
    nodes.push({
      id: c.name,
      type: "table",
      position: defaultNodePosition(i),
      data: { title: c.name, columns: c.fields.map((f) => ({ name: f.name, type: f.types.join("|"), pk: false })) },
    });
  });
  return { nodes, edges: [] };
}
