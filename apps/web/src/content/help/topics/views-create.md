A saved view is a **parameterized, pre-approved query template** that belongs to one workspace. You define it once with JSON and share it with specific agents. An agent can run views shared with it or views it created itself (while bound), and every run still passes through the normal policy pipeline.

Open **Views → + New view** to create one.

## What to put in each field

| Field | What to put in |
| --- | --- |
| **Workspace** | The workspace the template reads. The definition `kind` must match its engine: `sql-table` or `sql-query` for PostgreSQL, `mongo-find` or `mongo-aggregate` for MongoDB. |
| **Name** | A clear label, e.g. `Support: user by id`. Up to 100 characters; unique per workspace. |
| **Description** | Optional note for people reviewing this template (up to 1000 characters). |
| **Kind** | The template kind. The form shows the matching editor: definition JSON for `sql-table`/`mongo-find`, a SQL editor for `sql-query`, and Database/Collection plus a pipeline JSON editor for `mongo-aggregate`. |
| **Parameters** | A JSON array of parameter definitions. Reference a parameter in the definition as `":name"`. |
| **Share with agents** | Tick the agents allowed to run this view. Only shared agents see it in `list_saved_views`; you can change sharing later with **Agent access** on the view page. |

The form validates the definition and parameters before submitting and reports issues under the fields. The workspace itself cannot be changed after creation.

## Definition: `sql-table` (PostgreSQL)

A restricted, parameterized table read. QueryDeck builds `SELECT … FROM schema.table WHERE … ORDER BY … LIMIT …` with bound parameters — the values are never interpolated.

```json
{
  "kind": "sql-table",
  "schema": "public",
  "table": "users",
  "columns": ["id", "email", "created_at"],
  "where": { "id": ":id" },
  "orderBy": { "column": "created_at", "dir": "desc" },
  "limit": 100
}
```

- `schema` and `table` are required.
- `columns` is optional; omit it (or leave empty) to select `*`.
- `where` is optional and supports **equality only**: `{ "column": value }`. A scalar string value of `":name"` binds the parameter; any other value is used literally. Several keys are combined with `AND`. An object value that carries an `op` key is rejected with `VIEW_INVALID` — put operator clauses in `filters`.
- `filters` is optional: an array (max 50) of `{ "column", "op", "value" }` operator clauses, combined with `AND` alongside `where`. See the operators table below.
- `orderBy` is optional: `{ "column": "col", "dir": "asc" | "desc" }` (or `null`).
- `limit` is optional, 1–10000.

### `filters` operators

Column names are quoted; the operator comes from the fixed list below; **every value is bound as a parameter** — never interpolated into SQL text.

| `op` | Compiles to | Value |
| --- | --- | --- |
| `eq` / `ne` | `"col" = $n` / `"col" <> $n` | scalar |
| `lt` / `lte` / `gt` / `gte` | `"col" < $n` … | scalar, typed (no cast) |
| `like` / `ilike` | `"col" LIKE $n` / `"col" ILIKE $n` | pattern bound as given (include `%`) |
| `contains` | `"col"::text ILIKE $n` | `%` + escaped value + `%` |
| `starts_with` / `ends_with` | `"col"::text ILIKE $n` | escaped value + `%` / `%` + escaped value |
| `in` | `"col" IN ($1, $2, …)` | non-empty array |
| `is_null` / `is_not_null` | `"col" IS NULL` / `"col" IS NOT NULL` | none |

`contains`, `starts_with` and `ends_with` escape `%`, `_` and `\` in the value before wrapping it in a pattern. An array element or scalar string of `":name"` references a parameter.

```json
{
  "kind": "sql-table",
  "schema": "public",
  "table": "users",
  "columns": ["id", "name", "email", "created_at"],
  "filters": [{ "column": "name", "op": "contains", "value": ":term" }],
  "orderBy": { "column": "created_at", "dir": "desc" },
  "limit": 100
}
```

## Definition: `sql-query` (PostgreSQL)

A raw read-only SQL statement, for when the structured clauses are not enough (joins, aggregates, expressions). The form shows a SQL editor for this kind.

```json
{
  "kind": "sql-query",
  "sql": "SELECT u.id, u.name, u.email FROM public.users u WHERE u.name ILIKE $1 ORDER BY u.created_at DESC LIMIT 100"
}
```

- `sql` is required and must be a **single read-only statement**; writes, multiple statements and locking clauses (`FOR UPDATE`/`FOR SHARE`) fail with `VIEW_INVALID`.
- Bind parameters positionally: `$1` is `params[0]`, `$2` is `params[1]`, and so on. The highest `$n` referenced must not exceed the number of declared parameters, or the view fails with `VIEW_INVALID`.
- Structured fields (`schema`, `table`, `columns`, `where`, `filters`, `orderBy`, `limit`) are not allowed on a `sql-query` definition and are rejected.
- Every run still passes through the normal policy pipeline: each referenced table is checked against the agent's policy, and masking, row caps and timeouts apply.

## Definition: `mongo-find` (MongoDB)

A parameterized `find`.

```json
{
  "kind": "mongo-find",
  "db": "app",
  "collection": "users",
  "filter": { "_id": ":id" },
  "projection": { "email": 1, "createdAt": 1 },
  "sort": { "createdAt": -1 },
  "limit": 100
}
```

- `db` and `collection` are required.
- `filter`, `projection`, `sort` and `limit` are optional.
- `":name"` placeholders are resolved anywhere inside `filter` (nested objects and arrays included); they are bound as data, never as operators. `projection` and `sort` are sent as-is without placeholder substitution.

## Definition: `mongo-aggregate` (MongoDB)

A parameterized aggregation pipeline. The pipeline is required and must be non-empty.

```json
{
  "kind": "mongo-aggregate",
  "db": "app",
  "collection": "orders",
  "pipeline": [
    { "$match": { "customerId": ":customerId" } },
    { "$sort": { "createdAt": -1 } },
    { "$limit": 50 }
  ]
}
```

- The form shows Database and Collection inputs plus a JSON pipeline editor; raw aggregation JSON is entered directly.
- `db` and `collection` are required (even when the pipeline's `$match` names other fields).
- Stages and operators `$out`, `$merge`, `$where`, `$function`, `$accumulator`, `$currentOp`, session/stats and change-stream stages are always rejected. `$lookup`, `$graphLookup` and `$unionWith` require the policy setting `mongo.aggregate.lookup.enabled`; `$facet` requires `mongo.aggregate.facet.enabled`. The policy's aggregate rules still apply.
- Placeholders resolve in the whole pipeline as data.

## Parameters JSON

A JSON array of `{ name, type, required?, description? }`:

```json
[
  { "name": "id", "type": "string", "required": true, "description": "Row id" }
]
```

- `name` must be a valid identifier: starts with a letter or `_`, then letters, digits or `_`. Max 50 parameters.
- `type` is `string`, `number` or `boolean`.
- `required` defaults to false.
- `description` is optional (max 500 characters) and shown on the run form.

A placeholder is the parameter name prefixed with a colon: `":id"`. In `sql-query` views the parameter `name` is a label; binding is positional by array order — `params[0]` binds `$1`, `params[1]` binds `$2`, and so on. Unknown parameters supplied at run time are rejected, missing required parameters fail, and a `number` parameter that is not numeric fails with `VIEW_PARAM_INVALID`.

## Rules and errors

- **Kind vs engine** — `sql-table` and `sql-query` only work in a PostgreSQL workspace; `mongo-find` and `mongo-aggregate` only in a MongoDB workspace. The create/edit form rejects a mismatch before submitting and the server reports `VIEW_KIND_MISMATCH`.
- **Incomplete definition** — a saved definition is checked on create/edit and when the view runs: a missing `schema`/`table`, a `sql-query` without a non-empty `sql`, or an aggregate without a non-empty pipeline fails with `VIEW_INVALID`.
- **Filter clauses** — an unknown `op`, a missing `value`, an empty or non-array `in`, a `value` on `is_null`/`is_not_null`, or an operator-shaped object left in `where` fails with `VIEW_INVALID`.
- **Raw SQL** — `sql-query` must contain exactly one read-only statement; writes, multiple statements and locking clauses fail with `VIEW_INVALID`.
- **Engine mismatch at run time** — `VIEW_ENGINE_MISMATCH`.
- **Parameter errors** — `VIEW_PARAM_MISSING`, `VIEW_PARAM_UNKNOWN`, `VIEW_PARAM_INVALID`.
- **Strict validation** — unknown fields in the definition or in a parameter object are rejected.

## Tips

- Keep `limit` small and parameterize the values that vary per request.
- Parameterize **values**, not identifiers — column, table and collection names are not templated.
- After creating the view, tick agents under **Share with agents** (or use **Agent access** on the view page). An agent also needs the workspace bound to it.
