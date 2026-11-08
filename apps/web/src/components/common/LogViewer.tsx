import { useEffect } from "react";
import { useLogsStore } from "../../store/logs";
import { Badge } from "@dbhub/ui/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@dbhub/ui/components/ui/table";
import { StatusBadge, LoadingState } from "@dbhub/ui";

export default function LogViewer() {
  const store = useLogsStore();
  useEffect(() => { store.fetch(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  if (store.status === "loading" && !store.data) return <LoadingState />;
  const data = store.data;
  return (
    <div>
      <p className="text-xs text-muted-foreground">Unified query log — {data?.scope}. Blocked attempts are logged; attribution shows human vs named agent.</p>
      <div className="mt-3 overflow-auto rounded-md border">
        <Table>
          <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Status</TableHead><TableHead>Actor</TableHead><TableHead>Operation</TableHead><TableHead>Duration</TableHead><TableHead>Summary</TableHead></TableRow></TableHeader>
          <TableBody>
            {data?.rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{new Date(r.ts).toLocaleTimeString()}</TableCell>
                <TableCell><StatusBadge status={r.status} /></TableCell>
                <TableCell className="text-xs">{r.actor_type}:{r.actor_id}</TableCell>
                <TableCell className="max-w-md truncate font-mono text-xs">{r.operation}</TableCell>
                <TableCell className="text-xs">{r.duration_ms != null ? `${r.duration_ms}ms` : ""}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{r.summary ?? ""}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {data?.rows.length === 0 && <p className="mt-3 text-sm text-muted-foreground">No entries yet. Run a query to see attribution.</p>}
    </div>
  );
}
