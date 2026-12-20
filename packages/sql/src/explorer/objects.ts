// Non-table explorer objects (spec §7.1): sequences, functions, enums, triggers
// and installed extensions. Read-only metadata, policy-gated (listing) and logged.
import {
  QueryDeckError,
  resolveSqlGuard,
  resolveWorkspaceForEngine,
  sqlSchemaListingAllowed,
  withQueryLog,
  type Db,
} from "@querydeck/core";
import type { Actor, SqlObjectDefinition, SqlObjectKind, SqlSchemaObjects } from "@querydeck/types";
import { getClientForWorkspace } from "../connection/pool.js";
import { quoteIdentifier } from "../ident.js";

const EMPTY: SqlSchemaObjects = { sequences: [], functions: [], enums: [], triggers: [], extensions: [] };

export async function listSchemaObjects(
  db: Db,
  actor: Actor,
  workspaceId: string,
  schema: string,
): Promise<SqlSchemaObjects> {
  return withQueryLog(
    db,
    { actor, workspaceId, operation: `sql:list_objects ${schema}` },
    async () => {
      const guard = resolveSqlGuard(db, actor, workspaceId, [{ op: "read", schema, listing: true }]);
      // Least information: nothing from a schema the agent cannot list.
      if (actor.type === "agent" && !sqlSchemaListingAllowed(guard.policy, schema)) return EMPTY;
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
      const sql = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      const sequences = await sql`
        SELECT c.relname AS sequence_name, coalesce(format_type(s.seqtypid, NULL), 'bigint') AS data_type
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        LEFT JOIN pg_sequence s ON s.seqrelid = c.oid
        WHERE n.nspname = ${schema} AND c.relkind = 'S'
        ORDER BY c.relname`;
      const functions = await sql`
        SELECT p.proname AS function_name,
               pg_get_function_identity_arguments(p.oid) AS identity_args,
               pg_get_function_result(p.oid) AS return_type,
               p.prokind::text AS kind
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = ${schema}
        ORDER BY p.proname, identity_args`;
      const enums = await sql`
        SELECT t.typname AS enum_name, array_agg(e.enumlabel ORDER BY e.enumsortorder) AS labels
        FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        JOIN pg_enum e ON e.enumtypid = t.oid
        WHERE n.nspname = ${schema}
        GROUP BY t.typname
        ORDER BY t.typname`;
      const triggers = await sql`
        SELECT tg.tgname AS trigger_name, c.relname AS table_name, pg_get_triggerdef(tg.oid) AS definition
        FROM pg_trigger tg
        JOIN pg_class c ON c.oid = tg.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = ${schema} AND NOT tg.tgisinternal
        ORDER BY c.relname, tg.tgname`;
      const extensions = await sql`
        SELECT extname AS extension_name, extversion AS version
        FROM pg_extension
        ORDER BY extname`;
      return {
        sequences: sequences as unknown as SqlSchemaObjects["sequences"],
        functions: functions as unknown as SqlSchemaObjects["functions"],
        enums: enums as unknown as SqlSchemaObjects["enums"],
        triggers: triggers as unknown as SqlSchemaObjects["triggers"],
        extensions: extensions as unknown as SqlSchemaObjects["extensions"],
      };
    },
    (r) => `${r.sequences.length + r.functions.length + r.enums.length + r.triggers.length} objects`,
  );
}

function notFound(kind: SqlObjectKind, name: string): never {
  throw new QueryDeckError(`${kind} ${name} not found`, "NOT_FOUND", 404);
}

/**
 * Catalog-generated definition for one non-table object (spec §7.1). Read-only:
 * the text is rendered from pg_catalog metadata and never executed.
 */
export async function getSchemaObjectDefinition(
  db: Db,
  actor: Actor,
  workspaceId: string,
  schema: string,
  req: { kind: SqlObjectKind; name: string; identityArgs?: string; table?: string },
): Promise<SqlObjectDefinition> {
  return withQueryLog(
    db,
    {
      actor,
      workspaceId,
      operation: `sql:object_definition ${schema}.${req.name}`,
      target: `${schema}.${req.name}`,
    },
    async () => {
      const guard = resolveSqlGuard(db, actor, workspaceId, [{ op: "read", schema, listing: true }]);
      if (actor.type === "agent" && !sqlSchemaListingAllowed(guard.policy, schema)) {
        throw QueryDeckError.blocked("this schema is not visible to the agent", "SCHEMA_LISTING_DENIED", 403);
      }
      const { uri, ssl, connectTimeoutMs, tls } = resolveWorkspaceForEngine(db, workspaceId, "postgres");
      const sql = getClientForWorkspace(workspaceId, uri, ssl, connectTimeoutMs, tls);
      let definition: string | undefined;

      if (req.kind === "function") {
        const rows = req.identityArgs
          ? await sql`
              SELECT pg_get_functiondef(p.oid) AS definition
              FROM pg_proc p
              JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = ${schema} AND p.proname = ${req.name}
                AND pg_get_function_identity_arguments(p.oid) = ${req.identityArgs}
              LIMIT 1`
          : await sql`
              SELECT pg_get_functiondef(p.oid) AS definition
              FROM pg_proc p
              JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = ${schema} AND p.proname = ${req.name}
              ORDER BY (pg_get_function_identity_arguments(p.oid) = '') DESC, p.oid
              LIMIT 1`;
        definition = (rows[0] as { definition?: string } | undefined)?.definition;
      } else if (req.kind === "trigger") {
        const rows = req.table
          ? await sql`
              SELECT pg_get_triggerdef(tg.oid) AS definition
              FROM pg_trigger tg
              JOIN pg_class c ON c.oid = tg.tgrelid
              JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = ${schema} AND c.relname = ${req.table}
                AND tg.tgname = ${req.name} AND NOT tg.tgisinternal`
          : await sql`
              SELECT pg_get_triggerdef(tg.oid) AS definition
              FROM pg_trigger tg
              JOIN pg_class c ON c.oid = tg.tgrelid
              JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = ${schema} AND tg.tgname = ${req.name} AND NOT tg.tgisinternal
              ORDER BY c.relname
              LIMIT 1`;
        definition = (rows[0] as { definition?: string } | undefined)?.definition;
      } else if (req.kind === "enum") {
        const rows = await sql`
          SELECT 'CREATE TYPE ' || quote_ident(n.nspname) || '.' || quote_ident(t.typname) || ' AS ENUM (' ||
                 string_agg(quote_literal(e.enumlabel), ', ' ORDER BY e.enumsortorder) || ');' AS definition
          FROM pg_type t
          JOIN pg_namespace n ON n.oid = t.typnamespace
          JOIN pg_enum e ON e.enumtypid = t.oid
          WHERE n.nspname = ${schema} AND t.typname = ${req.name}
          GROUP BY n.nspname, t.typname`;
        definition = (rows[0] as { definition?: string } | undefined)?.definition;
      } else if (req.kind === "extension") {
        const rows = await sql`
          SELECT 'CREATE EXTENSION IF NOT EXISTS ' || quote_ident(extname) ||
                 ' WITH VERSION ' || quote_literal(extversion) || ';' AS definition
          FROM pg_extension
          WHERE extname = ${req.name}`;
        definition = (rows[0] as { definition?: string } | undefined)?.definition;
      } else {
        const rows = await sql`
          SELECT data_type, start_value, min_value, max_value, increment_by, cycle, cache_size
          FROM pg_sequences
          WHERE schemaname = ${schema} AND sequencename = ${req.name}`;
        const seq = rows[0] as
          | {
              data_type: string;
              start_value: string | number;
              min_value: string | number;
              max_value: string | number;
              increment_by: string | number;
              cycle: boolean;
              cache_size: string | number;
            }
          | undefined;
        if (seq) {
          definition =
            `CREATE SEQUENCE ${quoteIdentifier(schema)}.${quoteIdentifier(req.name)}\n` +
            `    AS ${seq.data_type}\n` +
            `    START WITH ${seq.start_value}\n` +
            `    INCREMENT BY ${seq.increment_by}\n` +
            `    MINVALUE ${seq.min_value}\n` +
            `    MAXVALUE ${seq.max_value}\n` +
            `    CACHE ${seq.cache_size}${seq.cycle ? "\n    CYCLE" : ""};`;
        }
      }

      if (!definition) notFound(req.kind, req.name);
      return { kind: req.kind, schema, name: req.name, definition };
    },
    (r) => `${r.kind} definition`,
  );
}
