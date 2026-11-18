import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { useWorkspacesStore } from "../../store/workspaces";
import { api } from "../../lib/api";
import { Badge } from "@dbhub/ui/components/ui/badge";

type Status = "ok" | "down" | "checking" | "idle";

function dotColor(s: Status): string {
  if (s === "ok") return "bg-status-ok";
  if (s === "down") return "bg-status-down";
  if (s === "checking") return "bg-status-connecting animate-pulse";
  return "bg-muted-foreground/40";
}

function badgeColor(s: Status): string {
  let c = "muted-foreground";
  if (s === "ok") c = "status-ok";
  if (s === "down") c = "status-down";
  if (s === "checking") c = "status-connecting";

  const f = `bg-${c}/40 border border-${c}`
  console.log(f)
  return f
}

function statusTitle(s: Status): string {
  if (s === "ok") return "Connected";
  if (s === "down") return "Not connected";
  if (s === "checking") return "Connecting";
  return "Not applicable";
}

export default function ConnectionStatus() {
  const { id } = useParams<{ id: string }>();
  const ws = useWorkspacesStore((s) => s.items.find((w) => w.id === id));
  const [backend, setBackend] = useState<Status>("checking");
  const [mcp, setMcp] = useState<Status>("checking");
  const [db, setDb] = useState<Status>("idle");

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const r = await fetch("/health");
        if (!cancelled) setBackend(r.ok ? "ok" : "down");
      } catch {
        if (!cancelled) setBackend("down");
      }
      try {
        const r = await fetch("/mcp-health");
        if (!cancelled) setMcp(r.ok ? "ok" : "down");
      } catch {
        if (!cancelled) setMcp("down");
      }
    };
    check();
    const t = setInterval(check, 10000);
    return () => { cancelled = true; clearInterval(t); };
  }, []);

  useEffect(() => {
    if (!id) { setDb("idle"); return; }
    let cancelled = false;
    const check = async () => {
      setDb("checking");
      try {
        const r = await api.pingWorkspace(id);
        if (!cancelled) setDb(r.ok ? "ok" : "down");
      } catch {
        if (!cancelled) setDb("down");
      }
    };
    check();
    const t = setInterval(check, 30000);
    return () => { cancelled = true; clearInterval(t); };
  }, [id]);

  const badge = (label: string, s: Status) => (
    <Badge variant="ghost" className={badgeColor(s)} title={`${label}: ${statusTitle(s)}`}>
      <span className={`size-2 rounded-full ${dotColor(s)}`} />
      {label}
    </Badge>
  );

  return (
    <div className="ml-auto flex items-center gap-2">
      {badge("Backend", backend)}
      {badge("MCP", mcp)}
      {id && badge(`DB${ws ? ` · ${ws.name}` : ""}`, db)}
    </div>
  );
}
