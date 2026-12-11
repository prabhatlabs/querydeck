// SQL explorer (spec §7.1) through the shared pipeline: schemas, tables, views,
// columns, indexes, constraints. Policy-gated (read) and logged for humans AND agents.
import {
  guardSql,
  isSqlOperationAllowed,
  resolveSqlGuard,
  sqlSchemaListingAllowed,
  resolveWorkspaceForEngine,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type {
  Actor,
  SchemaRow,
  TableRow,
  DescribeTable,
  SqlSchemaGraph,
  SqlSchemaTable,
  SqlSchemaColumn,
  SqlSchemaForeignKey,
} from "@querydeck/types";
import { getClientForWorkspace } from "../connection/pool.js";

export async function listSchemas(db: Db, actor: Actor, workspaceId: string): Promise<SchemaRow[]> {
  return withQueryLog(
    db,
    { actor, workspaceId, operation: "sql:list_schemas" },
    async () => {
      const guard = resolveSqlGuard(db, actor, workspaceId, [{ op: "read", listing: true }]);
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
      const sql = getClientForWorkspace(workspaceId, uri, ssl);
      const rows = await sql`
      SELECT schema_name FROM information_schema.schemata
      WHERE schema_name NOT IN ('pg_catalog', 'information_schema')
      ORDER BY schema_name`;
      // Least information: don't reveal schemas the agent cannot read — but a
      // schema containing a permitted table stays visible even when the
      // workspace-level rule denies (deny-by-default table scopes).
      if (actor.type !== "agent") return rows as unknown as SchemaRow[];
      return (rows as unknown as SchemaRow[]).filter((r) => sqlSchemaListingAllowed(guard.policy, r.schema_name));
    },
    (r) => `${r.length} schemas`,
  );
}

export async function listTables(db: Db, actor: Actor, workspaceId: string, schema?: string): Promise<TableRow[]> {
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `sql:list_tables${schema ? ` ${schema}` : ""}` },
    async () => {
      guardSql(db, actor, workspaceId, [{ op: "read", schema, listing: true }]);
      const viewOnly =
        actor.type === "agent" &&
        resolveSqlGuard(db, actor, workspaceId, [{ op: "read", schema, listing: true }]).policy.controls.objects
          .viewOnly;
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
      const sql = getClientForWorkspace(workspaceId, uri, ssl);
      const rows = schema
        ? await sql`
        SELECT table_schema, table_name, table_type
        FROM information_schema.tables
        WHERE table_schema = ${schema}
        ORDER BY table_name`
        : await sql`
        SELECT table_schema, table_name, table_type
        FROM information_schema.tables
        WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
        ORDER BY table_schema, table_name`;
      // Least information: don't reveal tables the agent cannot read.
      return (rows as unknown as TableRow[])
        .filter((r) => !viewOnly || r.table_type === "VIEW")
        .filter((r) =>
          isSqlOperationAllowed(db, actor, workspaceId, "read", { schema: r.table_schema, table: r.table_name }),
        );
    },
    (r) => `${r.length} tables`,
  );
}

export async function describeTable(
  db: Db,
  actor: Actor,
  workspaceId: string,
  schema: string,
  table: string,
): Promise<DescribeTable> {
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `sql:describe ${schema}.${table}` },
    async () => {
      guardSql(db, actor, workspaceId, [{ op: "read", schema, table }]);
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
      const sql = getClientForWorkspace(workspaceId, uri, ssl);
      const columns = await sql`
      SELECT column_name, data_type, udt_name, is_nullable, column_default, ordinal_position
      FROM information_schema.columns
      WHERE table_schema = ${schema} AND table_name = ${table}
      ORDER BY ordinal_position`;
      const indexes = await sql`
      SELECT i.relname AS index_name, a.attname AS column_name,
             ix.indisunique, ix.indisprimary
      FROM pg_index ix
      JOIN pg_class i ON i.oid = ix.indexrelid
      JOIN pg_attribute a ON a.attrelid = ix.indrelid AND a.attnum = ANY(ix.indkey)
      JOIN pg_class t ON t.oid = ix.indrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = ${schema} AND t.relname = ${table}`;
      const constraints = await sql`
      SELECT tc.constraint_name, tc.constraint_type, kcu.column_name
      FROM information_schema.table_constraints tc
      LEFT JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
      WHERE tc.table_schema = ${schema} AND tc.table_name = ${table}
      ORDER BY tc.constraint_name`;
      return { columns, indexes, constraints } as unknown as DescribeTable;
    },
    (d) => `${d.columns.length} columns`,
  );
}

export async function describeSchemaGraph(
  db: Db,
  actor: Actor,
  workspaceId: string,
  schema: string,
): Promise<SqlSchemaGraph> {
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `sql:schema_graph ${schema}` },
    async () => {
      guardSql(db, actor, workspaceId, [{ op: "read", schema, listing: true }]);
      const { uri, ssl } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
      const sql = getClientForWorkspace(workspaceId, uri, ssl);

      const colRows = await sql`
      SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = ${schema}
      ORDER BY table_name, ordinal_position`;

      const pkRows = await sql`
      SELECT tc.table_name, kcu.column_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
      WHERE tc.table_schema = ${schema} AND tc.constraint_type = 'PRIMARY KEY'`;

      const pkSet = new Set(pkRows.map((r: any) => `${r.table_name}.${r.column_name}`));

      const fkRows = await sql`
      SELECT tc.table_name AS table_name, kcu.column_name AS column_name,
             ccu.table_schema AS ref_schema, ccu.table_name AS ref_table, ccu.column_name AS ref_column
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
      JOIN information_schema.constraint_column_usage ccu
        ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
      WHERE tc.table_schema = ${schema} AND tc.constraint_type = 'FOREIGN KEY'`;

      const tablesMap = new Map<string, SqlSchemaTable>();
      for (const r of colRows as any[]) {
        if (!tablesMap.has(r.table_name)) {
          tablesMap.set(r.table_name, { schema, table: r.table_name, columns: [], foreignKeys: [] });
        }
        tablesMap.get(r.table_name)!.columns.push({
          name: r.column_name,
          dataType: r.data_type,
          udtName: r.udt_name,
          isNullable: r.is_nullable === "YES",
          defaultValue: r.column_default,
          isPrimaryKey: pkSet.has(`${r.table_name}.${r.column_name}`),
        });
      }
      for (const r of fkRows as any[]) {
        const t = tablesMap.get(r.table_name);
        if (t)
          t.foreignKeys.push({
            column: r.column_name,
            referencedSchema: r.ref_schema,
            referencedTable: r.ref_table,
            referencedColumn: r.ref_column,
          });
      }

      const tables = [...tablesMap.values()].sort((a, b) => a.table.localeCompare(b.table));
      // Least information: omit tables the agent cannot read.
      return {
        schema,
        tables: tables.filter((t) => isSqlOperationAllowed(db, actor, workspaceId, "read", { schema, table: t.table })),
      };
    },
    (g) => `${g.tables.length} tables`,
  );
}
