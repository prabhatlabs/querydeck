import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { agentsApi } from "../api-agents";

export default function AgentsPanel() {
  const qc = useQueryClient();
  const { data: agents } = useQuery({ queryKey: ["agents"], queryFn: agentsApi.list });
  const { data: workspaces } = useQuery({ queryKey: ["workspaces"], queryFn: agentsApi.workspaces });
  const [name, setName] = useState("");
  const [bound, setBound] = useState<string[]>([]);
  const [token, setToken] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const createMut = useMutation({
    mutationFn: () => agentsApi.create({ name, workspaceIds: bound }),
    onSuccess: (r) => { setToken(r.token); setName(""); setBound([]); qc.invalidateQueries({ queryKey: ["agents"] }); },
  });

  const selectedAgent = agents?.find((a) => a.id === selected);

  return (
    <div>
      <h2 className="text-lg font-bold">Agents</h2>
      <p className="text-xs text-zinc-400">Named profiles bound to workspaces. Tokens are shown once — save them in your MCP client config. Revocation is immediate. Default deny; policy is per workspace.</p>

      {token && (
        <div className="mt-3 rounded border border-amber-700 bg-amber-950 p-3">
          <p className="text-sm font-medium text-amber-200">⚠ Copy this token now — it will never be shown again.</p>
          <code className="mt-2 block break-all rounded bg-black p-2 text-xs">{token}</code>
          <button onClick={() => setToken(null)} className="mt-2 text-xs text-zinc-400 hover:text-white">Dismiss</button>
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-4">
        <div className="rounded border border-zinc-800 p-3">
          <h3 className="text-sm font-medium">New agent</h3>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="claude-code-main" className="mt-2 w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-sm" />
          <p className="mt-2 text-xs text-zinc-400">Bound workspaces:</p>
          <div className="mt-1 max-h-32 space-y-1 overflow-auto">
            {workspaces?.map((w) => (
              <label key={w.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={bound.includes(w.id)} onChange={(e) => setBound(e.target.checked ? [...bound, w.id] : bound.filter((x) => x !== w.id))} />
                {w.name} ({w.engine})
              </label>
            ))}
          </div>
          <button disabled={createMut.isPending || !name} onClick={() => createMut.mutate()}
            className="mt-3 rounded bg-emerald-600 px-3 py-1.5 text-sm disabled:opacity-50 hover:bg-emerald-500">Create + issue token</button>
          {createMut.error && <p className="mt-2 text-sm text-red-400">{String((createMut.error as Error).message)}</p>}
        </div>

        <div className="rounded border border-zinc-800 p-3">
          <h3 className="text-sm font-medium">Profiles</h3>
          <div className="mt-2 space-y-1">
            {agents?.map((a) => (
              <div key={a.id} className={`flex items-center gap-2 rounded p-2 text-sm ${selected === a.id ? "bg-zinc-800" : "hover:bg-zinc-900"}`}>
                <button onClick={() => setSelected(a.id)} className="flex-1 text-left">
                  <span className="font-medium">{a.name}</span>
                  <span className="ml-2 text-xs text-zinc-500">{a.workspaceIds.length} workspaces{a.revoked ? " · revoked" : ""}</span>
                </button>
                {!a.revoked && (
                  <RevokeButton id={a.id} />
                )}
              </div>
            ))}
            {agents?.length === 0 && <p className="text-sm text-zinc-500">No agents yet.</p>}
          </div>
        </div>
      </div>

      {selectedAgent && <AgentDetail agentId={selectedAgent.id} workspaces={workspaces ?? []} />}
    </div>
  );
}

function RevokeButton({ id }: { id: string }) {
  const qc = useQueryClient();
  const m = useMutation({ mutationFn: () => agentsApi.revoke(id), onSuccess: () => qc.invalidateQueries({ queryKey: ["agents"] }) });
  return <button onClick={() => m.mutate()} disabled={m.isPending} className="rounded border border-red-800 px-2 py-1 text-xs text-red-300 hover:bg-red-950">Revoke</button>;
}

function AgentDetail({ agentId, workspaces }: { agentId: string; workspaces: any[] }) {
  const { data } = useQuery({ queryKey: ["perms", agentId], queryFn: () => agentsApi.permissions(agentId) });
  const [wsId, setWsId] = useState("");
  const [policyText, setPolicyText] = useState("");
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: () => agentsApi.setPolicy(agentId, wsId, JSON.parse(policyText)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["perms", agentId] }),
  });

  return (
    <div className="mt-4 rounded border border-zinc-800 p-3">
      <h3 className="text-sm font-medium">Effective permissions — {agentId}</h3>
      <pre className="mt-2 max-h-64 overflow-auto rounded bg-zinc-900 p-3 text-xs">{JSON.stringify(data, null, 2)}</pre>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <select value={wsId} onChange={(e) => setWsId(e.target.value)} className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-sm">
          <option value="">Workspace...</option>
          {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <textarea value={policyText} onChange={(e) => setPolicyText(e.target.value)} placeholder='{"operations":{"read":true,"insert":false,"update":false,"delete":false,"ddl":false},"limits":{"maxRows":1000,"maxBytes":5000000,"timeoutMs":30000}}'
          className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 font-mono text-xs" rows={4} />
      </div>
      <button disabled={!wsId || !policyText || save.isPending} onClick={() => save.mutate()} className="mt-2 rounded bg-emerald-600 px-3 py-1.5 text-sm disabled:opacity-50 hover:bg-emerald-500">Save policy</button>
      {save.error && <p className="mt-2 text-sm text-red-400">{String((save.error as Error).message)}</p>}
      <p className="mt-2 text-xs text-zinc-500">More specific scopes (table/collection) override workspace rules — see docs/SECURITY.md.</p>
    </div>
  );
}
