// SQL explorer (spec §7.1): schemas, tables, views, columns, indexes, constraints.
import type { PgClient } from "../connection/client.js";

export async function listSchemas(sql: PgClient) {
  const rows = await sql`
    SELECT schema_name FROM information_schema.schemata
    WHERE schema_name NOT IN ('pg_catalog', 'information_schema')
    ORDER BY schema_name`;
  return rows;
}

export async function listTables(sql: PgClient, schema?: string) {
  if (schema) {
    return sql`
      SELECT table_schema, table_name, table_type
      FROM information_schema.tables
      WHERE table_schema = ${schema}
      ORDER BY table_name`;
  }
  return sql`
    SELECT table_schema, table_name, table_type
    FROM information_schema.tables
    WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
    ORDER BY table_schema, table_name`;
}

export async function describeTable(sql: PgClient, schema: string, table: string) {
  const columns = await sql`
    SELECT column_name, data_type, is_nullable, column_default, ordinal_position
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
  return { columns, indexes, constraints };
}
