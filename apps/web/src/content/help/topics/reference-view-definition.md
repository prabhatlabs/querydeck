The full field reference for a saved view's `definition` and `params` JSON. See **Creating a view** for examples.

## Shared rules

- The `definition` shape is engine-specific: `{ "sql": string }` for PostgreSQL, `{ "db": string, "collection": string, "pipeline": object[] }` for MongoDB. Neither definition accepts fields from the other engine.
- The definition is validated strictly: unknown fields are rejected, and each parameter object is strict too. Name max 100 characters, description max 1000 characters, max 50 parameters.
- `:name` placeholders reference parameters by name: PostgreSQL SQL uses `:name`, MongoDB pipeline JSON uses the string `":name"`; values resolve as data and are never interpolated or treated as code.
- PostgreSQL SQL must contain exactly one read-only statement; writes, multiple statements and locking clauses are rejected. MongoDB `pipeline` accepts 1 – 200 stages.

## PostgreSQL definition fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `sql` | string | yes | One read-only SQL statement, max 100,000 characters |

- Reference parameters by name as `:name` (for example `:id`). QueryDeck compiles them to bound positional parameters internally; repeating a placeholder reuses the same binding. Every placeholder must be declared in `params`, otherwise `VIEW_PARAM_UNKNOWN`.
- Raw positional `$1`, `$2`, … placeholders are rejected with `VIEW_INVALID`. Strings, comments, quoted identifiers and dollar-quoted blocks are left untouched.
- Writes, multiple statements and locking clauses (`FOR UPDATE`/`FOR SHARE`) fail with `VIEW_INVALID`.
- Every referenced table is checked against the agent's policy when the view is created/updated by an agent and on every run; masking, row caps and timeouts apply.

## MongoDB definition fields

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `db` | string | yes | Database name |
| `collection` | string | yes | Starting collection name |
| `pipeline` | object[] | yes | Non-empty aggregation pipeline (1 – 200 stages); placeholders resolve anywhere inside it |

- The pipeline runs on `db.collection`. Cross-collection stages (`$lookup`, `$graphLookup`, `$unionWith`) require the policy setting `mongo.aggregate.lookup.enabled` and are policy-checked; `$facet` requires `mongo.aggregate.facet.enabled`.
- Stages and operators `$out`, `$merge`, `$where`, `$function`, `$accumulator`, `$currentOp`, session/stats and change-stream stages are always rejected.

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
| `VIEW_INVALID` | The definition does not match the workspace engine's shape, or is incomplete: an empty `sql`, missing `db`/`collection`, an empty or invalid pipeline; SQL that is not a single read-only statement, uses locking clauses or uses raw positional `$n` placeholders |
| `VIEW_ENGINE_MISMATCH` | The view belongs to a workspace of the other engine |
| `VIEW_PARAM_MISSING` | A required parameter was not supplied |
| `VIEW_PARAM_UNKNOWN` | A parameter was supplied that the view does not declare, or a placeholder names an undeclared parameter |
| `VIEW_PARAM_INVALID` | A `number` value is not numeric or a `boolean` is not true/false |
