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
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { api } from "../../lib/api";
import { throttle } from "../../lib/throttle";
import {
  applyPositions,
  collectPositions,
  defaultNodePosition,
  layoutKey,
  positionsWith,
  type CanvasLayout,
} from "../../lib/canvasLayout";
import type { SqlSchemaGraph, MongoSchemaGraph, SchemaLayout, SchemaViewport } from "@querydeck/types";
import { SchemaCanvasSkeleton } from "./SchemaCanvasSkeleton";

/** The layout is written to the database at most once every 2 seconds. */
const SAVE_THROTTLE_MS = 2000;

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
async function fetchLayout(
  workspaceId: string,
  engine: "postgres" | "mongodb",
  scope: string,
): Promise<SchemaLayout | null> {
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
  engine: "postgres" | "mongodb";
  schema?: string | null;
  db?: string | null;
}

export default function SchemaCanvas({ workspaceId, engine, schema, db }: Props) {
  const [nodes, setNodes, onNodesChange] = useNodesState<any>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<any>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // The layout scope (Postgres schema / Mongo database) the current graph belongs to.
  const scopeRef = useRef<string | null>(null);
  const nodesRef = useRef<any[]>([]);
  const viewportRef = useRef<SchemaViewport | null>(null);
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
          })
          .catch(() => undefined);
      }, SAVE_THROTTLE_MS),
    [workspaceId, engine],
  );
  // Leaving the canvas flushes the pending write once — nothing else bypasses the window.
  useEffect(() => () => persist.flush(), [persist]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    scopeRef.current = null;
    viewportRef.current = null;
    lastSavedRef.current = null;
    (async () => {
      try {
        if (engine === "postgres") {
          let sch = schema;
          if (!sch) {
            const schemas = await api.schemas(workspaceId);
            sch = schemas.find((s) => s.schema_name === "public")?.schema_name || schemas[0]?.schema_name || "public";
          }
          const scope = sch || "public";
          const [g, layout] = await Promise.all([
            api.sqlSchemaGraph(workspaceId, scope),
            fetchLayout(workspaceId, "postgres", scope),
          ]);
          const built = buildSql(g);
          if (!cancelled) {
            scopeRef.current = scope;
            setNodes(applyPositions(built.nodes, layout?.positions));
            setEdges(built.edges);
            setSavedViewport(layout?.viewport ?? null);
            viewportRef.current = layout?.viewport ?? null;
            lastSavedRef.current = layoutKey(
              { positions: layout?.positions ?? {}, viewport: layout?.viewport ?? null },
              scope,
            );
          }
        } else {
          let dbName = db;
          if (!dbName) {
            const dbs = await api.mongoDatabases(workspaceId);
            dbName = dbs.length ? dbs[0].name : null;
          }
          if (!dbName) {
            if (!cancelled) {
              setNodes([]);
              setEdges([]);
            }
            return;
          }
          const scope = dbName;
          const [g, layout] = await Promise.all([
            api.mongoSchemaGraph(workspaceId, scope),
            fetchLayout(workspaceId, "mongodb", scope),
          ]);
          const built = buildMongo(g);
          if (!cancelled) {
            scopeRef.current = scope;
            setNodes(applyPositions(built.nodes, layout?.positions));
            setEdges(built.edges);
            setSavedViewport(layout?.viewport ?? null);
            viewportRef.current = layout?.viewport ?? null;
            lastSavedRef.current = layoutKey(
              { positions: layout?.positions ?? {}, viewport: layout?.viewport ?? null },
              scope,
            );
          }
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
  }, [workspaceId, engine, schema, db]);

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
        layout: { positions: collectPositions(nodesRef.current), viewport: viewportRef.current },
      });
    },
    [persist],
  );

  const handleResetLayout = useCallback(() => {
    const scope = scopeRef.current;
    if (!scope) return;
    api.deleteSchemaLayout(workspaceId, engine, scope).catch(() => undefined);
    setNodes((current) => current.map((n, i) => ({ ...n, position: defaultNodePosition(i) })));
    viewportRef.current = null;
    setSavedViewport(null);
  }, [workspaceId, engine, setNodes]);

  if (loading) return <SchemaCanvasSkeleton />;
  if (error) return <StateMessage variant="error" boxed={false} title={error} className="p-4" />;
  if (nodes.length === 0) return <StateMessage variant="info" title="No tables/collections." className="p-4" />;

  return (
    <div className="relative h-full w-full border">
      <ReactFlow
        nodes={nodes}
        edges={edges}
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
      <div className="absolute right-0 top-0 z-10">
        <Button className="border-r-0 border-t-0" variant="outline" size="sm" onClick={handleResetLayout}>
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
