The full field reference for a saved view's `definition` and `params` JSON. See **Creating a view** for examples.

## Shared rules

- `kind` is required and must match the workspace engine: `sql-table` or `sql-query` for PostgreSQL, `mongo-find` or `mongo-aggregate` for MongoDB.
- The definition is validated strictly: unknown fields are rejected, and each parameter object is strict too. Name max 100 characters, description max 1000 characters, max 50 parameters, max 50 `filters`.
- `":name"` in a value position references a parameter; it is resolved as data and never as code. SQL substitutes scalar `where` values and scalar or array `filters` values; `sql-query` uses positional `$1`, `$2`, … binding; MongoDB substitutes anywhere inside `filter` and `pipeline`. `projection` and `sort` are not templated.
- `limit`, where accepted, is 1 – 10000; `pipeline` accepts at most 200 stages.

## `sql-table` fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `kind` | `"sql-table"` | yes | Template kind |
| `schema` | string | yes | Schema name |
| `table` | string | yes | Table or view name |
| `columns` | string[] | no | Columns to select; omit or empty for `*` |
| `where` | object | no | `{ "column": value }` equality clauses joined with `AND`; a scalar `":name"` binds a parameter. An `{ "op": … }` object value is rejected — use `filters` |
| `filters` | `{ column, op, value? }[]` | no | Operator clauses joined with `AND` alongside `where`; see below |
| `orderBy` | object \| null | no | `{ "column": string, "dir"?: "asc" \| "desc" }` |
| `limit` | number | no | 1 – 10000 |

### `filters` operators

| `op` | SQL | Value |
| --- | --- | --- |
| `eq` / `ne` | `= $n` / `<> $n` | scalar |
| `lt` / `lte` / `gt` / `gte` | `< $n` … | scalar, typed (no cast) |
| `like` / `ilike` | `LIKE $n` / `ILIKE $n` | pattern bound as given |
| `contains` | `"col"::text ILIKE $n` | `%` + escaped value + `%` |
| `starts_with` / `ends_with` | `"col"::text ILIKE $n` | escaped value + `%` / `%` + escaped value |
| `in` | `IN ($1, $2, …)` | non-empty array |
| `is_null` / `is_not_null` | `IS NULL` / `IS NOT NULL` | none |

`value` is required except for `is_null` and `is_not_null` (where a value is rejected). `contains`, `starts_with` and `ends_with` escape `%`, `_` and `\`.

## `sql-query` fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `kind` | `"sql-query"` | yes | Raw SQL template kind |
| `sql` | string | yes | Exactly one read-only SQL statement (no writes, no locking clauses) |

- Bind parameters positionally as `$1`, `$2`, … — `params[0]` binds `$1`, `params[1]` binds `$2`. The highest `$n` must not exceed the number of declared parameters.
- Structured fields (`schema`, `table`, `columns`, `where`, `filters`, `orderBy`, `limit`) must not be present on a `sql-query` definition.

## `mongo-find` fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `kind` | `"mongo-find"` | yes | Template kind |
| `db` | string | yes | Database name |
| `collection` | string | yes | Collection name |
| `filter` | object | no | Raw MongoDB filter; placeholders resolve anywhere inside it |
| `projection` | object | no | Fields to include/exclude; sent literally (no placeholders) |
| `sort` | object | no | `{ "field": 1 \| -1 }`; sent literally (no placeholders) |
| `limit` | number | no | 1 – 10000 |

## `mongo-aggregate` fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `kind` | `"mongo-aggregate"` | yes | Template kind |
| `db` | string | yes | Database name |
| `collection` | string | yes | Collection name (required even when the pipeline starts elsewhere) |
| `pipeline` | object[] | yes | Non-empty aggregation pipeline; placeholders resolve anywhere inside it |

## Parameter fields

`params` is a JSON array (max 50 entries), each:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `name` | string | yes | Identifier: `[a-zA-Z_][a-zA-Z0-9_]*` |
| `type` | `"string" \| "number" \| "boolean"` | yes | Coerced before use |
| `required` | boolean | no | Missing required parameter fails the run |
| `description` | string | no | Shown on the run form (max 500 characters) |

## Errors

| Code | Cause |
| --- | --- |
| `VIEW_KIND_MISMATCH` | `kind` does not match the workspace engine (checked when creating or updating) |
| `VIEW_INVALID` | Missing required fields when the view runs (e.g. no `schema`/`table`, no `db`/`collection`, empty or missing pipeline, missing `sql`); malformed `filters` or an operator-shaped `where` value; a `sql-query` that is not a single read-only statement (or uses locking clauses) or references a `$n` beyond the declared parameters; structured fields on a kind that does not accept them |
| `VIEW_ENGINE_MISMATCH` | The view belongs to a workspace of the other engine |
| `VIEW_PARAM_MISSING` | A required parameter was not supplied |
| `VIEW_PARAM_UNKNOWN` | A parameter was supplied that the view does not declare, or a placeholder names an undeclared parameter |
| `VIEW_PARAM_INVALID` | A `number` value is not numeric or a `boolean` is not true/false |
