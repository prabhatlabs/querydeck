import { useEffect, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  useNodesState,
  useEdgesState,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { StateMessage } from "@querydeck/ui";
import { api } from "../../lib/api";
import type { SqlSchemaGraph, MongoSchemaGraph } from "@querydeck/types";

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

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        if (engine === "postgres") {
          let sch = schema;
          if (!sch) {
            const schemas = await api.schemas(workspaceId);
            sch = schemas.find((s) => s.schema_name === "public")?.schema_name || schemas[0]?.schema_name || "public";
          }
          const g = await api.sqlSchemaGraph(workspaceId, sch || "public");
          const built = buildSql(g);
          if (!cancelled) {
            setNodes(built.nodes);
            setEdges(built.edges);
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
          const g = await api.mongoSchemaGraph(workspaceId, dbName);
          const built = buildMongo(g);
          if (!cancelled) {
            setNodes(built.nodes);
            setEdges(built.edges);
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

  if (loading) return <StateMessage variant="loading" title="Loading schema…" className="p-4" />;
  if (error) return <StateMessage variant="error" boxed={false} title={error} className="p-4" />;
  if (nodes.length === 0) return <StateMessage variant="info" title="No tables/collections." className="p-4" />;

  return (
    <div className="h-full w-full border">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodesDraggable
        proOptions={{ hideAttribution: true }}
        fitView
      >
        <Background className="bg-background" />
        <Controls />
        <MiniMap />
      </ReactFlow>
    </div>
  );
}

function buildSql(g: SqlSchemaGraph) {
  const nodes: any[] = [];
  const edges: any[] = [];
  const cols = 3;
  g.tables.forEach((t, i) => {
    nodes.push({
      id: `${t.schema}.${t.table}`,
      type: "table",
      position: { x: (i % cols) * 260, y: Math.floor(i / cols) * 220 },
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
  const cols = 3;
  g.collections.forEach((c, i) => {
    nodes.push({
      id: c.name,
      type: "table",
      position: { x: (i % cols) * 260, y: Math.floor(i / cols) * 220 },
      data: { title: c.name, columns: c.fields.map((f) => ({ name: f.name, type: f.types.join("|"), pk: false })) },
    });
  });
  return { nodes, edges: [] };
}
