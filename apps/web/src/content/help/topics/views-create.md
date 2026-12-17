A saved view is a **parameterized, pre-approved query template** that belongs to one workspace. You define it once with JSON and share it with specific agents. An agent can run views shared with it or views it created itself (while bound), and every run still passes through the normal policy pipeline.

Open **Views → + New view** to create one.

## What to put in each field

| Field | What to put in |
| --- | --- |
| **Workspace** | The workspace the template reads. The definition `kind` must match its engine: `sql-table` for PostgreSQL, `mongo-find` or `mongo-aggregate` for MongoDB. |
| **Name** | A clear label, e.g. `Support: user by id`. Up to 100 characters; unique per workspace. |
| **Description** | Optional note for people reviewing this template (up to 1000 characters). |
| **Definition** | The JSON object that describes the query. See the three kinds below. |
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
- `where` is optional and supports **equality only**: `{ "column": value }`. A scalar string value of `":name"` binds the parameter; any other value (including nested objects/arrays) is used literally. Several keys are combined with `AND`.
- `orderBy` is optional: `{ "column": "col", "dir": "asc" | "desc" }` (or `null`).
- `limit` is optional, 1–10000.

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

A placeholder is the parameter name prefixed with a colon: `":id"`. Unknown parameters supplied at run time are rejected, missing required parameters fail, and a `number` parameter that is not numeric fails with `VIEW_PARAM_INVALID`.

## Rules and errors

- **Kind vs engine** — `sql-table` only works in a PostgreSQL workspace; `mongo-find` and `mongo-aggregate` only in a MongoDB workspace. The create/edit form rejects a mismatch before submitting and the server reports `VIEW_KIND_MISMATCH`.
- **Incomplete definition** — a saved definition is checked on create/edit and when the view runs: a missing `schema`/`table`, or an aggregate without a non-empty pipeline, fails with `VIEW_INVALID`.
- **Engine mismatch at run time** — `VIEW_ENGINE_MISMATCH`.
- **Parameter errors** — `VIEW_PARAM_MISSING`, `VIEW_PARAM_UNKNOWN`, `VIEW_PARAM_INVALID`.
- **Strict validation** — unknown fields in the definition or in a parameter object are rejected.

## Tips

- Keep `limit` small and parameterize the values that vary per request.
- Parameterize **values**, not identifiers — column, table and collection names are not templated.
- After creating the view, tick agents under **Share with agents** (or use **Agent access** on the view page). An agent also needs the workspace bound to it.
