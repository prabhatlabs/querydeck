import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { useLogsStore } from "../../store/logs";
import { useAgentsStore } from "../../store/agents";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@querydeck/ui/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@querydeck/ui/components/ui/table";
import { StatusBadge, PolicyBadge, StateMessage } from "@querydeck/ui";

export default function LogViewer() {
  const { data, status, error, actor, fetch, setActor } = useLogsStore(
    useShallow((s) => ({
      data: s.data,
      status: s.status,
      error: s.error,
      actor: s.actor,
      fetch: s.fetch,
      setActor: s.setActor,
    })),
  );
  const { agents, agentsStatus, fetchAgents } = useAgentsStore(
    useShallow((s) => ({
      agents: s.items,
      agentsStatus: s.status,
      fetchAgents: s.fetch,
    })),
  );

  useEffect(() => {
    fetch();
  }, [fetch]);
  useEffect(() => {
    if (agentsStatus === "idle") fetchAgents();
  }, [agentsStatus, fetchAgents]);

  function onActorChange(v: string) {
    const next = v === "all" ? undefined : v;
    setActor(next);
    fetch(undefined, next);
  }

  if (status === "loading" && !data) return <StateMessage variant="loading" />;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs text-muted-foreground">
          Unified query log — {data?.scope}. Blocked attempts are logged; attribution shows human vs named agent.
        </p>
        <div className="ml-auto">
          <Select value={actor ?? "all"} onValueChange={onActorChange}>
            <SelectTrigger size="sm" className="w-48">
              <SelectValue placeholder="All actors" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All actors</SelectItem>
              <SelectItem value="local">human:local</SelectItem>
              {agents.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  agent:{a.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {status === "error" && <StateMessage variant="error" title={error} className="mt-2" />}
      <div className="mt-3 min-h-0 min-w-0 border overflow-auto max-h-[80vh] [&_[data-slot=table-container]]:overflow-visible">
        <Table className="w-full border-b">
          <TableHeader className="sticky top-0 z-10 bg-card">
            <TableRow>
              <TableHead>Time</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Actor</TableHead>
              <TableHead>Policy</TableHead>
              <TableHead>Operation</TableHead>
              <TableHead>Duration</TableHead>
              <TableHead>Summary</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data?.rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                  {new Date(r.ts).toLocaleTimeString()}
                </TableCell>
                <TableCell>
                  <StatusBadge status={r.status} />
                </TableCell>
                <TableCell className="text-xs">
                  {r.actor_type}:{r.actor_id}
                </TableCell>
                <TableCell>
                  <PolicyBadge decision={r.policy_decision} />
                </TableCell>
                <TableCell className="max-w-md truncate font-mono text-xs">{r.operation}</TableCell>
                <TableCell className="text-xs">{r.duration_ms != null ? `${r.duration_ms}ms` : ""}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{r.summary ?? ""}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {data?.rows.length === 0 && (
        <StateMessage variant="info" title="No entries yet. Run a query to see attribution." className="mt-3" />
      )}
    </div>
  );
}
