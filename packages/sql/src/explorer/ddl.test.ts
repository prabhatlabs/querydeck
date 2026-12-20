import { describe, expect, test } from "bun:test";
import { composeDdl, type DdlMeta } from "./ddl";

const base: DdlMeta = {
  schema: "public",
  table: "users",
  relkind: "r",
  owner: "postgres",
  comment: "it's users",
  columns: [
    {
      name: "id",
      dataType: "uuid",
      notNull: true,
      defaultExpr: "gen_random_uuid()",
      identity: "",
      generated: "",
      collation: null,
      comment: null,
    },
    {
      name: "email",
      dataType: "text",
      notNull: false,
      defaultExpr: null,
      identity: "",
      generated: "",
      collation: 'pg_catalog."C"',
      comment: "login's email",
    },
    {
      name: "seq",
      dataType: "integer",
      notNull: true,
      defaultExpr: null,
      identity: "a",
      generated: "",
      collation: null,
      comment: null,
    },
    {
      name: "upper_email",
      dataType: "text",
      notNull: false,
      defaultExpr: "upper(email)",
      identity: "",
      generated: "s",
      collation: null,
      comment: null,
    },
  ],
  constraints: [
    { name: "users_pkey", definition: "PRIMARY KEY (id)" },
    { name: "users_email_key", definition: "UNIQUE (email)" },
    { name: "users_org_fk", definition: "FOREIGN KEY (org_id) REFERENCES orgs(id)" },
  ],
  indexes: [
    { name: "users_email_idx", definition: "CREATE INDEX users_email_idx ON public.users USING btree (email)" },
  ],
};

describe("composeDdl", () => {
  test("renders a table with columns, defaults, identities, constraints and indexes", () => {
    const ddl = composeDdl(base);
    expect(ddl).toContain(`-- Table: public.users (owner: postgres)`);
    expect(ddl).toContain(`CREATE TABLE "public"."users" (`);
    expect(ddl).toContain(`  "id" uuid DEFAULT gen_random_uuid() NOT NULL`);
    expect(ddl).toContain(`  "email" text COLLATE pg_catalog."C"`);
    expect(ddl).toContain(`  "seq" integer GENERATED ALWAYS AS IDENTITY NOT NULL`);
    expect(ddl).toContain(`  "upper_email" text GENERATED ALWAYS AS (upper(email)) STORED`);
    expect(ddl).toContain(`  CONSTRAINT "users_pkey" PRIMARY KEY (id)`);
    expect(ddl).toContain(`  CONSTRAINT "users_org_fk" FOREIGN KEY (org_id) REFERENCES orgs(id)`);
    expect(ddl).toContain(`CREATE INDEX users_email_idx ON public.users USING btree (email);`);
    expect(ddl).toContain(`COMMENT ON TABLE "public"."users" IS 'it''s users';`);
    expect(ddl).toContain(`COMMENT ON COLUMN "public"."users"."email" IS 'login''s email';`);
    expect(ddl.trimEnd().endsWith(";")).toBe(true);
  });

  test("renders views from their definition without semicolon doubling", () => {
    const ddl = composeDdl({
      ...base,
      table: "active_users",
      relkind: "v",
      viewDefinition: " SELECT users.id\n   FROM users\n  WHERE (users.active = true);\n",
      constraints: [],
      indexes: [],
      comment: null,
    });
    expect(ddl).toContain(`CREATE VIEW "public"."active_users" AS`);
    expect(ddl).toContain(`WHERE (users.active = true);`);
    expect(ddl).not.toContain(";;");
    expect(ddl).not.toContain("CREATE TABLE");
  });

  test("renders materialized views with their keyword", () => {
    const ddl = composeDdl({ ...base, relkind: "m", viewDefinition: "SELECT 1", constraints: [], indexes: [] });
    expect(ddl).toContain(`CREATE MATERIALIZED VIEW "public"."users" AS`);
  });

  test("partitioned tables keep their partition key", () => {
    const ddl = composeDdl({ ...base, relkind: "p", partitionKey: "RANGE (created_at)", constraints: [], indexes: [] });
    expect(ddl).toContain(")\nPARTITION BY RANGE (created_at);");
  });

  test("foreign tables use CREATE FOREIGN TABLE", () => {
    const ddl = composeDdl({ ...base, relkind: "f", constraints: [], indexes: [] });
    expect(ddl).toContain(`CREATE FOREIGN TABLE "public"."users" (`);
  });

  test("quotes hostile identifiers", () => {
    const ddl = composeDdl({ ...base, table: 'x"; DROP TABLE y; --', constraints: [], indexes: [] });
    expect(ddl).toContain(`CREATE TABLE "public"."x""; DROP TABLE y; --" (`);
  });
});
