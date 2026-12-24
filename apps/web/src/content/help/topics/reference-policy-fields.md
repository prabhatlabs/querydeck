The full JSON shape of an agent policy. Open an agent → **Policy** → pick a workspace → **JSON** to edit it. Unknown keys are rejected.

## Top-level keys

| Key | Type | Meaning |
| --- | --- | --- |
| `version` | `2` | Policy schema version |
| `preset` | `"read-analytics" \| "support-lookup" \| "ops-write" \| "prod-read" \| "custom"` | Last preset applied |
| `environment` | `"dev" \| "staging" \| "prod"` | Environment label; drives audit alerts |
| `operations` | object | The allow/deny matrix (see below) |
| `limits` | object | `maxRows`/`maxDocs`, `maxBytes`, `timeoutMs`, `maxPageSize` |
| `scopes` | array? | Optional narrower operation scopes per schema/table or db/collection |
| `controls` | object | Shared rule groups (dangerous, objects, fields, rows, results, rate, audit, views) |
| `sql` or `mongo` | object | Engine-specific rules |
| `elevated` | object | Self-service elevation envelope |

## `operations`

- SQL: `read`, `insert`, `update`, `delete`, `ddl` (all booleans).
- MongoDB: `find`, `aggregate`, `count`, `estimatedCount`, `distinct`, `describe`, `insert`, `update`, `delete` (all booleans).

Anything not enabled is denied. `ddl` on SQL enables DDL statements filtered by `sql.ddlAllow`.

## `limits`

`maxRows` (SQL) or `maxDocs` (MongoDB), `maxBytes`, `timeoutMs`, `maxPageSize`. Values are clamped to the server ceilings — a policy can only lower them.

## `controls`

| Group | Keys |
| --- | --- |
| `dangerous` | `export`, `fullScan`, `crossCollection` — full scans (unbounded SQL reads without WHERE/LIMIT, empty Mongo find/count/distinct or pipelines without `$match`/`$limit`) and Mongo cross-collection stages (`$lookup`/`$graphLookup`/`$unionWith`) and SQL cross-schema joins require the tier to be enabled or elevated |
| `objects` | `databasesAllow`, `schemasAllow`, `tablesAllow`, `tablesDeny`, `systemDeny`, `viewOnly` (agents may only read/write views; direct base-table/collection access is denied), `systemCollectionsDeny`, `cappedCollectionsDeny` (enforced on all Mongo reads/describes/writes) |
| `fields` | `secretPatterns`, `mode` (`off\|redact\|hash\|partial`), `allow`, `deny`, `perOperation` (`{ [op]: { mode?, allow?, deny? } }`), `forbidSelectStar`, `forbidEmptyProjection` |
| `rows` | `mandatoryFilters`, `defaultFilters`, `maxAgeDays` (number \| null), `piiClasses`. `maxAgeDays` applies a recency window using timestamp/date columns (`created_at`/`updated_at`/`timestamp`/`ts` or the first date column; Mongo `created_at`/`createdAt`/...); it fails closed with `MAX_AGE_UNENFORCEABLE` when no usable date field exists unless elevated |
| `results` | `requirePagination` (denies unbounded reads unless a LIMIT/$limit is present or `autoInjectLimit` is enabled), `autoInjectLimit`, `truncation` (`marker\|resume\|deny`), `maxEstimatedCost` (number \| null), `maxJsonDepth`, `maxBsonBytes` |
| `rate` | `perMinute`, `perOperation` (`{ [op]: number }`), `concurrent` |
| `audit` | `queryText` (`full\|hash\|redact`), `alerts`: `{ denySpike, prodWrite, largeScan }` — `largeScan` raises a `large_scan` policy alert on full/large scans |
| `views` | `manage` (boolean, default `false`): agent may create/edit/delete its own saved views in this workspace, validated against this policy |

## `sql`

| Group | Keys |
| --- | --- |
| `statements` | `multi`, `maxJoins`, `joinTypes` (`inner\|left\|right\|full\|cross`[]), `maxSubqueries`, `maxCteDepth`, `recursiveCte`, `forUpdate`, `selectInto`, `explainAnalyze` |
| `ddlAllow` | string[] of allowed DDL statement prefixes |
| `performance` | `idleInTransactionMs`, `maxCost` (number \| null), `seqScanGuard`, `largeTableRows`, `workMemMb`, `parallelWorkers`, `searchPath` (string[]), `killLongQueries` |
| `writes` | `structuredOnly` (must be `true` — raw SQL writes are always blocked for agents), `maxAffectedRows`, `returning` (`none\|filtered\|all`), `upsert` (`ON CONFLICT` on the primary key), `softDeleteField` (string \| null), `truncate` |

## `mongo`

| Group | Keys |
| --- | --- |
| `find` | `emptyFilter` (`allow\|deny`), `maxDepth`, `maxFilterKeys`, `operatorAllow`, `sortAllow`, `requireIndexedEquality`, `indexRequiredAbove`, `requireHint`, `allowDiskUse`, `readPreference` (`primary\|secondary\|secondaryPreferred\|nearest`) |
| `aggregate` | `mode` (`allowlist\|denylist`), `stagesAllow`, `stagesDeny`, `maxStages`, `forceTerminalLimit` (server enforces a terminal `$limit` cap; when false the cursor still bounds the transfer defensively), `lookup` (`enabled`, `maxDepth`, `collectionsAllow`), `facet` (`enabled`, `maxBranches`). `$unionWith` string and `{ coll }` forms are both validated as cross-collection targets |
| `count` | `estimated`, `distinct` |
| `describe` | `sampleSize`, `profile` (masking mode), `indexMetadata`, `stats` |
| `writes` | `maxMatched`, `maxModified`, `updateOpsAllow`, `replacement`, `upsert`, `multi`, `softDeleteField` (string \| null), `collectionPatterns`, `requiredFields` (`{ [collection]: string[] }`) |
| `admin` | `transactions`, `changeStreams`, `indexes`, `gridfs`, `users`, `dropDatabase`, `renameCollection` (all default `false`) |

## `elevated`

| Key | Type | Meaning |
| --- | --- | --- |
| `enabled` | boolean | Allow self-service elevation |
| `ttlSeconds` | number | Max grant lifetime, 30 – 86400 |
| `ops` | string[] | Operations the agent may request |
| `scopes` | array | `{ schema?, table?, db?, collection? }` limits; empty means the whole workspace |

## Defaults

When a workspace has no stored policy, the read-only defaults apply: read operations enabled, writes disabled, limits `maxRows`/`maxDocs` 1000, `maxBytes` 5,000,000, `timeoutMs` 30000, `maxPageSize` 500; fields masked with mode `redact`; system objects denied; rate 120/min with 2 concurrent; truncation `marker`; MongoDB aggregate in `denylist` mode with a terminal limit; all Mongo admin switches off; elevation disabled.

Some fields have narrow ranges enforced by the schema — for example `maxJsonDepth` 1–256, `concurrent` 1–32, `maxPageSize` 1–10000, `maxAffectedRows` 1–100000. A value outside the range is reported as a validation issue before saving.
