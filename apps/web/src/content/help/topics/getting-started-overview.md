QueryDeck is a local-first web client for PostgreSQL and MongoDB **with a policy gateway for AI agents**. The same services, the same policy pipeline and the same query log serve both the human UI and every agent tool — human/agent parity is structural, not a convention.

## The two paths

- **Human path** — the web UI and its REST API. You sign in locally, browse data, run SQL, edit rows and manage workspaces, agents and saved views.
- **Agent path** — the MCP server (`/mcp` over streamable HTTP, or the `querydeck-mcp` stdio shim). AI clients authenticate with an agent token, see only the workspaces that agent is bound to, and every call is re-checked against that agent's policy.

Both paths call the same services. An agent cannot bypass a rule the UI enforces, and human actions are logged next to agent actions in the same audit trail.

## Safe by default

- **Denied unless explicitly allowed.** Agents start read-only. Writes, DDL, exports, full scans and cross-collection reads each need an explicit policy grant.
- **Policy is per agent, per workspace.** Each binding carries its own operations, limits, scopes and controls.
- **The server decides.** Rate limits, row/size/timeout ceilings and object rules are enforced server-side on every call; tool visibility is not authorization.
- **Credentials never reach agents.** Connection URIs are encrypted at rest and only the human UI can reveal them. Credential-like fields (passwords, tokens, secrets) are redacted from every agent-visible result.
- **Everything is logged.** Successful, failed and blocked operations are written to the Query Log with actor, policy decision and summary.
- **The policy is the only gate.** There is no approval queue: if an agent needs more than its policy allows, you widen the policy or enable the elevated-access envelope.

## Main areas

| Area | What it is for |
| --- | --- |
| Workspaces | Database connections (PostgreSQL or MongoDB) with encrypted credentials |
| Exploring data | Table and document browsers, SQL and Mongo editors, schema canvas |
| Saved views | Parameterized query templates you share with specific agents |
| Agents | Named AI profiles with tokens, workspace bindings and policies |
| Elevated access | Time-boxed grants an agent can request within its policy envelope |
| Query log | Audit trail for every action, human or agent |
| Settings | Theme, encryption key, password and session |
