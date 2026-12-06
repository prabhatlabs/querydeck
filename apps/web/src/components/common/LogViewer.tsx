import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useLogsStore } from "../../store/logs";
import { useAgentsStore } from "../../store/agents";
import { useWorkspacesStore } from "../../store/workspaces";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@querydeck/ui/components/ui/table";
import { PolicyBadge, StateMessage, StatusBadge } from "@querydeck/ui";
import LogFilterBar from "./LogFilterBar";

function formatLogTime(ts: string): string {
  return new Date(ts).toLocaleString(undefined, { dateStyle: "short", timeStyle: "medium" });
}

export default function LogViewer() {
  const [autoRefresh, setAutoRefresh] = useState(true);
  const { data, status, error, filters, fetch, setFilters } = useLogsStore(
    useShallow((s) => ({
      data: s.data,
      status: s.status,
      error: s.error,
      filters: s.filters,
      fetch: s.fetch,
      setFilters: s.setFilters,
    })),
  );
  const { agents, agentsStatus, fetchAgents } = useAgentsStore(
    useShallow((s) => ({
      agents: s.items,
      agentsStatus: s.status,
      fetchAgents: s.fetch,
    })),
  );
  const { workspaces, workspacesStatus, fetchWorkspaces } = useWorkspacesStore(
    useShallow((s) => ({
      workspaces: s.items,
      workspacesStatus: s.status,
      fetchWorkspaces: s.fetch,
    })),
  );

  useEffect(() => {
    void fetch();
  }, [fetch]);
  useEffect(() => {
    if (agentsStatus === "idle") void fetchAgents();
  }, [agentsStatus, fetchAgents]);
  useEffect(() => {
    if (workspacesStatus === "idle") void fetchWorkspaces();
  }, [workspacesStatus, fetchWorkspaces]);
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      if (useLogsStore.getState().status !== "loading") void fetch();
    }, 10_000);
    return () => clearInterval(timer);
  }, [autoRefresh, fetch]);

  if (status === "loading" && !data) return <StateMessage variant="loading" />;

  return (
    <div className="mt-3">
      <LogFilterBar
        filters={filters}
        workspaces={workspaces}
        agents={agents}
        refreshing={status === "loading"}
        autoRefresh={autoRefresh}
        onFilterChange={setFilters}
        onRefresh={() => void fetch()}
        onAutoRefreshChange={setAutoRefresh}
      />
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
                <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{formatLogTime(r.ts)}</TableCell>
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
        <StateMessage variant="info" title="No entries match these filters." className="mt-3" />
      )}
    </div>
  );
}
