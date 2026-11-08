import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { agentsApi } from "../../lib/agents";
import { Button } from "@dbhub/ui/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@dbhub/ui/components/ui/card";
import { Checkbox } from "@dbhub/ui/components/ui/checkbox";
import { Input } from "@dbhub/ui/components/ui/input";
import { Label } from "@dbhub/ui/components/ui/label";
import { Badge } from "@dbhub/ui/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@dbhub/ui/components/ui/select";
import { Textarea } from "@dbhub/ui/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dbhub/ui/components/ui/table";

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
      <h2 className="text-xl font-bold">Agents</h2>
      <p className="text-xs text-muted-foreground">Named profiles bound to workspaces. Tokens are shown once. Revocation is immediate. Default deny; policy is per workspace.</p>

      {token && (
        <Card className="mt-3 border-destructive">
          <CardContent className="pt-6">
            <p className="text-sm font-medium text-destructive">⚠ Copy this token now — it will never be shown again.</p>
            <code className="mt-2 block break-all rounded bg-muted p-2 text-xs">{token}</code>
            <Button variant="ghost" size="sm" className="mt-2" onClick={() => setToken(null)}>Dismiss</Button>
          </CardContent>
        </Card>
      )}

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>New agent</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="agent-name">Name</Label>
              <Input id="agent-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="claude-code-main" />
            </div>
            <div className="space-y-2">
              <Label>Bound workspaces</Label>
              <div className="max-h-32 space-y-1 overflow-auto">
                {workspaces?.map((w) => (
                  <div key={w.id} className="flex items-center gap-2 text-sm">
                    <Checkbox id={`ws-${w.id}`} checked={bound.includes(w.id)} onCheckedChange={(c) => setBound(c ? [...bound, w.id] : bound.filter((x) => x !== w.id))} />
                    <Label htmlFor={`ws-${w.id}`}>{w.name} ({w.engine})</Label>
                  </div>
                ))}
              </div>
            </div>
            <Button disabled={createMut.isPending || !name} onClick={() => createMut.mutate()}>
              {createMut.isPending ? "Creating..." : "Create + issue token"}
            </Button>
            {createMut.error && <p className="text-sm text-destructive">{String((createMut.error as Error).message)}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Profiles</CardTitle><CardDescription>Click to view effective permissions.</CardDescription></CardHeader>
          <CardContent>
            <Table>
              <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Workspaces</TableHead><TableHead>Actions</TableHead></TableRow></TableHeader>
              <TableBody>
                {agents?.map((a) => (
                  <TableRow key={a.id} className={selected === a.id ? "bg-accent" : ""}>
                    <TableCell><Button variant="ghost" size="sm" onClick={() => setSelected(a.id)}>{a.name} {a.revoked && <Badge variant="destructive" className="ml-1">revoked</Badge>}</Button></TableCell>
                    <TableCell>{a.workspaceIds.length}</TableCell>
                    <TableCell>{!a.revoked && <RevokeButton id={a.id} />}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {agents?.length === 0 && <p className="text-sm text-muted-foreground">No agents yet.</p>}
          </CardContent>
        </Card>
      </div>

      {selectedAgent && <AgentDetail agentId={selectedAgent.id} workspaces={(workspaces ?? []) as any[]} />}
    </div>
  );
}

function RevokeButton({ id }: { id: string }) {
  const qc = useQueryClient();
  const m = useMutation({ mutationFn: () => agentsApi.revoke(id), onSuccess: () => qc.invalidateQueries({ queryKey: ["agents"] }) });
  return <Button variant="outline" size="sm" onClick={() => m.mutate()} disabled={m.isPending}>Revoke</Button>;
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
    <Card className="mt-4">
      <CardHeader><CardTitle>Effective permissions — {agentId}</CardTitle></CardHeader>
      <CardContent>
        <pre className="max-h-64 overflow-auto rounded-md bg-muted p-3 text-xs">{JSON.stringify(data, null, 2)}</pre>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          <Select value={wsId} onValueChange={setWsId}>
            <SelectTrigger><SelectValue placeholder="Workspace..." /></SelectTrigger>
            <SelectContent>
              {workspaces.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Textarea value={policyText} onChange={(e) => setPolicyText(e.target.value)}
            placeholder='{"operations":{"read":true,"insert":false,"update":false,"delete":false,"ddl":false},"limits":{"maxRows":1000,"maxBytes":5000000,"timeoutMs":30000}}'
            className="font-mono text-xs" rows={4} />
        </div>
        <Button disabled={!wsId || !policyText || save.isPending} className="mt-2" onClick={() => save.mutate()}>Save policy</Button>
        {save.error && <p className="mt-2 text-sm text-destructive">{String((save.error as Error).message)}</p>}
        <p className="mt-2 text-xs text-muted-foreground">More specific scopes (table/collection) override workspace rules — see docs/SECURITY.md.</p>
      </CardContent>
    </Card>
  );
}
