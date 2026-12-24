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
  SqlCompletionResponse,
} from "@querydeck/types";
import { getClientForWorkspace } from "../connection/pool.js";
import { assertSqlViewsOnly } from "../query/access.js";

export async function listSchemas(db: Db, actor: Actor, workspaceId: string): Promise<SchemaRow[]> {
  return withQueryLog(
    db,
    { actor, workspaceId, operation: "sql:list_schemas" },
    async () => {
      const guard = resolveSqlGuard(db, actor, workspaceId, [{ op: "read", listing: true }]);
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
      const sql = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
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
      const guard = resolveSqlGuard(db, actor, workspaceId, [{ op: "read", schema, listing: true }]);
      const viewOnly = actor.type === "agent" && guard.policy.controls.objects.viewOnly;
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
      const sql = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      // pg_class includes materialized views (information_schema.tables does not).
      const rows = schema
        ? await sql`
        SELECT n.nspname AS table_schema, c.relname AS table_name,
          CASE c.relkind
            WHEN 'v' THEN 'VIEW'
            WHEN 'm' THEN 'MATERIALIZED VIEW'
            WHEN 'f' THEN 'FOREIGN TABLE'
            ELSE 'BASE TABLE'
          END AS table_type
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND n.nspname = ${schema}
        ORDER BY c.relname`
        : await sql`
        SELECT n.nspname AS table_schema, c.relname AS table_name,
          CASE c.relkind
            WHEN 'v' THEN 'VIEW'
            WHEN 'm' THEN 'MATERIALIZED VIEW'
            WHEN 'f' THEN 'FOREIGN TABLE'
            ELSE 'BASE TABLE'
          END AS table_type
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND n.nspname NOT IN ('pg_catalog', 'information_schema')
        ORDER BY n.nspname, c.relname`;
      // Least information: don't reveal tables the agent cannot read.
      return (rows as unknown as TableRow[])
        .filter((r) => !viewOnly || r.table_type === "VIEW" || r.table_type === "MATERIALIZED VIEW")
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
      const guard = resolveSqlGuard(db, actor, workspaceId, [{ op: "read", schema, table }]);
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
      const sql = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      if (actor.type === "agent" && guard.policy.controls.objects.viewOnly) {
        await assertSqlViewsOnly(sql, [{ schema, table }], guard.policy, guard.limits.timeoutMs);
      }
      // information_schema.columns omits materialized views; fall back to pg_attribute
      // when the relation has no information_schema rows.
      let columns = await sql`
      SELECT column_name, data_type, udt_name, is_nullable, column_default, ordinal_position
      FROM information_schema.columns
      WHERE table_schema = ${schema} AND table_name = ${table}
      ORDER BY ordinal_position`;
      if ((columns as unknown as unknown[]).length === 0) {
        columns = await sql`
        SELECT a.attname AS column_name,
               format_type(a.atttypid, a.atttypmod) AS data_type,
               t.typname AS udt_name,
               CASE WHEN a.attnotnull THEN 'NO' ELSE 'YES' END AS is_nullable,
               pg_get_expr(d.adbin, d.adrelid) AS column_default,
               a.attnum AS ordinal_position
        FROM pg_attribute a
        JOIN pg_class c ON c.oid = a.attrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_type t ON t.oid = a.atttypid
        LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE n.nspname = ${schema} AND c.relname = ${table} AND a.attnum > 0 AND NOT a.attisdropped
        ORDER BY a.attnum`;
      }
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
      SELECT tc.constraint_name, tc.constraint_type, kcu.column_name,
             pg_get_constraintdef(con.oid, true) AS definition
      FROM information_schema.table_constraints tc
      LEFT JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
      LEFT JOIN pg_constraint con
        ON con.conname = tc.constraint_name
       AND con.conrelid = (quote_ident(tc.table_schema) || '.' || quote_ident(tc.table_name))::regclass
      WHERE tc.table_schema = ${schema} AND tc.table_name = ${table}
      ORDER BY tc.constraint_name`;
      // FK targets via pg_constraint + paired attribute arrays so composite keys
      // pair column i with referenced column i (constraint_column_usage does not).
      const foreignKeys = await sql`
      SELECT con.conname AS constraint_name,
             att.attname AS column_name,
             fns.nspname AS referenced_schema,
             fcl.relname AS referenced_table,
             fatt.attname AS referenced_column
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
      JOIN pg_class fcl ON fcl.oid = con.confrelid
      JOIN pg_namespace fns ON fns.oid = fcl.relnamespace
      CROSS JOIN LATERAL unnest(con.conkey, con.confkey) WITH ORDINALITY AS k(attnum, fattnum, ord)
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = k.attnum
      JOIN pg_attribute fatt ON fatt.attrelid = con.confrelid AND fatt.attnum = k.fattnum
      WHERE con.contype = 'f' AND nsp.nspname = ${schema} AND rel.relname = ${table}
      ORDER BY con.conname, k.ord`;
      // Column comments live on pg_attribute, not information_schema.
      const columnComments = await sql`
      SELECT a.attname AS column_name, col_description(a.attrelid, a.attnum) AS comment
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = ${schema} AND c.relname = ${table} AND a.attnum > 0 AND NOT a.attisdropped`;
      const commentByColumn = new Map(
        (columnComments as unknown as { column_name: string; comment: string | null }[]).map((r) => [
          r.column_name,
          r.comment,
        ]),
      );
      // Relation metadata: owner, comment, planner estimate and on-disk size.
      // Cast to text so int8 parsing cannot differ between drivers.
      const relations = await sql`
      SELECT pg_get_userbyid(c.relowner) AS owner,
             obj_description(c.oid, 'pg_class') AS table_comment,
             CASE WHEN c.reltuples < 0 THEN NULL ELSE c.reltuples::bigint::text END AS row_estimate,
             pg_total_relation_size(c.oid)::text AS size_bytes
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = ${schema} AND c.relname = ${table}`;
      const relation = (
        relations as unknown as {
          owner: string;
          table_comment: string | null;
          row_estimate: string | null;
          size_bytes: string | null;
        }[]
      )[0];
      const withComments = (
        columns as unknown as { column_name: string }[]
      ).map((col) => ({ ...col, column_comment: commentByColumn.get(col.column_name) ?? null }));
      // PostgreSQL 18 emits synthetic `<oid>_<oid>_<n>_not_null` CHECK rows with
      // no definition; column nullability is already reported in `columns`.
      const usefulConstraints = (
        constraints as unknown as {
          constraint_type: string;
          column_name: string | null;
          definition: string | null;
        }[]
      ).filter(
        (c) =>
          !(c.constraint_type === "CHECK" && c.column_name === null && c.definition === null),
      );
      return {
        columns: withComments,
        indexes,
        constraints: usefulConstraints,
        foreignKeys,
        table_comment: relation?.table_comment ?? null,
        owner: relation?.owner ?? null,
        row_estimate: relation?.row_estimate != null ? Number(relation.row_estimate) : null,
        size_bytes: relation?.size_bytes != null ? Number(relation.size_bytes) : null,
      } as unknown as DescribeTable;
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
      const guard = resolveSqlGuard(db, actor, workspaceId, [{ op: "read", schema, listing: true }]);
      const viewOnly = actor.type === "agent" && guard.policy.controls.objects.viewOnly;
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
      const sql = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);

      const colRows = await sql`
      SELECT c.relname AS table_name, c.relkind::text AS relkind, a.attname AS column_name,
             format_type(a.atttypid, a.atttypmod) AS data_type, t.typname AS udt_name,
             CASE WHEN a.attnotnull THEN 'NO' ELSE 'YES' END AS is_nullable,
             pg_get_expr(d.adbin, d.adrelid) AS column_default
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_type t ON t.oid = a.atttypid
      LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE n.nspname = ${schema} AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
        AND a.attnum > 0 AND NOT a.attisdropped
      ORDER BY c.relname, a.attnum`;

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
        if (viewOnly && r.relkind !== "v" && r.relkind !== "m") continue;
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

/** Column metadata for SQL editor autocomplete (human UI). Policy-gated and logged. */
export async function completionMetadata(
  db: Db,
  actor: Actor,
  workspaceId: string,
): Promise<SqlCompletionResponse> {
  return withQueryLog(
    db,
    { actor, workspaceId, operation: "sql:completion_metadata" },
    async () => {
      resolveSqlGuard(db, actor, workspaceId, [{ op: "read", listing: true }]);
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
      const sql = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      const rows = (await sql`
        SELECT table_schema AS schema, table_name AS table, column_name AS column, data_type AS "dataType"
        FROM information_schema.columns
        WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
        UNION ALL
        SELECT n.nspname AS schema, c.relname AS table, a.attname AS column,
               format_type(a.atttypid, a.atttypmod) AS "dataType"
        FROM pg_attribute a
        JOIN pg_class c ON c.oid = a.attrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind = 'm' AND n.nspname NOT IN ('pg_catalog', 'information_schema')
          AND a.attnum > 0 AND NOT a.attisdropped
        ORDER BY 1, 2, 3`) as unknown as SqlCompletionResponse;
      if (actor.type !== "agent") return rows;
      return rows.filter((r) =>
        isSqlOperationAllowed(db, actor, workspaceId, "read", { schema: r.schema, table: r.table }),
      );
    },
    (r) => `${r.length} columns`,
  );
}
