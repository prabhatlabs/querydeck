A saved view is a **parameterized, pre-approved query template** that belongs to one workspace. The workspace engine decides the definition format: **SQL** for PostgreSQL and a **JSON aggregation pipeline** for MongoDB. You define it once and share it with specific agents. An agent can run views shared with it or views it created itself (while bound), and every run still passes through the normal policy pipeline.

Open **Views → + New view** to create one.

## What to put in each field

| Field | What to put in |
| --- | --- |
| **Workspace** | The workspace the template reads. PostgreSQL shows the SQL editor; MongoDB shows the database and collection selectors. The workspace cannot be changed after creation. |
| **Name** | A clear label, e.g. `Support: user by id`. Up to 100 characters; unique per workspace. |
| **Description** | Optional note for people reviewing this template (up to 1000 characters). |
| **Database / Collection** (MongoDB only) | Select from the databases and collections available on the workspace connection. The collection is the aggregation's starting collection; the pipeline can still read other collections through `$lookup`, `$unionWith` or `$graphLookup` when policy allows. |
| **SQL** (PostgreSQL) | One read-only SQL statement. Reference parameters by name as `:name` (for example `WHERE id = :id`); values are bound as data and never interpolated. |
| **Aggregation pipeline** (MongoDB) | A non-empty JSON array of aggregation stages. Reference a parameter as `":name"` anywhere inside it. |
| **Parameters** | A JSON array of parameter definitions. |
| **Share with agents** | Tick the agents allowed to run this view. Only shared agents see it in `list_saved_views`; you can change sharing later with **Agent access** on the view page. |

The form validates the definition and parameters before submitting and reports issues under the fields.

## Definition: PostgreSQL (`sql`)

A single read-only SQL statement. This is the view's `definition` payload:

```json
{
  "sql": "SELECT u.id, u.name, u.email FROM public.users u WHERE u.name ILIKE :term ORDER BY u.created_at DESC LIMIT 100"
}
```

- `sql` is required and must be a **single read-only statement**; writes, multiple statements and locking clauses (`FOR UPDATE`/`FOR SHARE`) fail with `VIEW_INVALID`.
- Reference parameters by name as `:name` (for example `:term`). QueryDeck compiles each `:name` into a bound positional parameter internally; repeating the same placeholder reuses the same value. The placeholder must be declared in `params` or the view fails with `VIEW_PARAM_UNKNOWN`.
- Raw positional `$1`, `$2`, … placeholders are not used in saved views and fail with `VIEW_INVALID`. Placeholders inside strings, comments, quoted identifiers and dollar-quoted blocks are not treated as parameters.
- Every run passes through the normal policy pipeline: each referenced table is checked against the agent's policy, and masking, row caps and timeouts apply.
- No JSON table/filter structure is needed — write joins, aggregates, expressions and filters directly in SQL.

## Definition: MongoDB (`db`, `collection`, `pipeline`)

A parameterized aggregation pipeline that starts on one collection in one database. The saved `definition` shape is:

```json
{
  "db": "app",
  "collection": "orders",
  "pipeline": [
    { "$match": { "customerId": ":customerId" } },
    { "$sort": { "createdAt": -1 } },
    { "$limit": 50 }
  ]
}
```

In the create/edit form you pick **Database** and **Collection** from selects, then edit the pipeline JSON.

- `db`, `collection` and a non-empty `pipeline` array are required (at most 200 stages).
- Stages and operators `$out`, `$merge`, `$where`, `$function`, `$accumulator`, `$currentOp`, session/stats and change-stream stages are always rejected. `$lookup`, `$graphLookup` and `$unionWith` require the policy setting `mongo.aggregate.lookup.enabled`; `$facet` requires `mongo.aggregate.facet.enabled`. The policy's aggregate rules still apply.
- `":name"` placeholders resolve as data anywhere inside the pipeline (nested objects and arrays included), never as code.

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

In PostgreSQL views placeholders are written as `:name` and in MongoDB views as the JSON string `":name"`. Parameters are resolved by name — array order does not matter, and a placeholder may appear multiple times. Unknown parameters supplied at run time are rejected, missing required parameters fail, and a `number` parameter that is not numeric fails with `VIEW_PARAM_INVALID`.

## Rules and errors

- **Engine-specific definition** — a PostgreSQL view must define `{ "sql": "..." }`; a MongoDB view must define `{ "db", "collection", "pipeline" }`. A definition in the other engine's shape is rejected with `VIEW_INVALID`.
- **Incomplete definition** — a missing or empty `sql`, missing `db`/`collection`, or an empty pipeline fails with `VIEW_INVALID`.
- **Raw SQL** — the SQL must contain exactly one read-only statement; writes, multiple statements, locking clauses and raw positional `$n` placeholders fail with `VIEW_INVALID`; a `:name` placeholder that is not declared in `params` fails with `VIEW_PARAM_UNKNOWN`.
- **Parameter errors** — `VIEW_PARAM_MISSING`, `VIEW_PARAM_UNKNOWN`, `VIEW_PARAM_INVALID`.
- **Strict validation** — unknown fields in the definition or in a parameter object are rejected.

## Tips

- Keep SQL `LIMIT` and Mongo `$limit` small and parameterize the values that vary per request.
- Parameterize **values**, not identifiers — table, column and collection names are not templated.
- After creating the view, tick agents under **Share with agents** (or use **Agent access** on the view page). An agent also needs the workspace bound to it.
