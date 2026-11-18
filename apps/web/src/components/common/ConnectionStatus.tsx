import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "../../lib/api";
import { useWorkspacesStore } from "../../store/workspaces";

type Status = "ok" | "down" | "checking" | "idle";

function dotColor(s: Status): string {
  if (s === "ok") return "bg-status-ok";
  if (s === "down") return "bg-status-down";
  if (s === "checking") return "bg-status-connecting animate-pulse";
  return "bg-muted-foreground/40";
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
  const [backendAddr, setBackendAddr] = useState<string | null>(null);
  const [mcpAddr, setMcpAddr] = useState<string | null>(null);
  const [dbHost, setDbHost] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const r = await fetch("/health");
        const data = (await r.json().catch(() => null)) as { address?: string } | null;
        if (!cancelled) {
          setBackend(r.ok ? "ok" : "down");
          setBackendAddr(data?.address ?? null);
        }
      } catch {
        if (!cancelled) setBackend("down");
      }
      try {
        const r = await fetch("/mcp-health");
        const data = (await r.json().catch(() => null)) as { url?: string } | null;
        if (!cancelled) {
          setMcp(r.ok ? "ok" : "down");
          setMcpAddr(data?.url ?? null);
        }
      } catch {
        if (!cancelled) setMcp("down");
      }
    };
    check();
    const t = setInterval(check, 10000);
    return () => { cancelled = true; clearInterval(t); };
  }, []);

  useEffect(() => {
    setDbHost(null); // no stale host when switching workspaces
    if (!id) { setDb("idle"); return; }
    let cancelled = false;
    const check = async () => {
      setDb("checking");
      try {
        const r = await api.pingWorkspace(id);
        if (!cancelled) {
          setDb(r.ok ? "ok" : "down");
          setDbHost(r.host ?? null);
        }
      } catch {
        if (!cancelled) setDb("down");
      }
    };
    check();
    const t = setInterval(check, 30000);
    return () => { cancelled = true; clearInterval(t); };
  }, [id]);

  const badge = (label: string, s: Status, addr: string | null) => (
    <div className={`flex flex-col px-1 py-0.5 border bg-muted/50`} title={`${label}: ${statusTitle(s)}${addr ? ` · ${addr}` : ""}`}>
      <div className="flex gap-1 items-center">
        <span className={`size-1.5 rounded-full ${dotColor(s)}`} />
        <span className="text-[10px] leading-2.5">
          {label}
        </span>
      </div>
      <span className="pl-2.5 opacity-50 text-[8px] leading-2.5 max-w-40 truncate">
        {addr ?? "—"}
      </span>
    </div>
  );

  return (
    <div className="ml-auto flex items-center gap-2">
      {badge("Backend", backend, backendAddr)}
      {badge("MCP", mcp, mcpAddr)}
      {id && badge(`DB${ws ? ` · ${ws.name}` : ""}`, db, dbHost)}
    </div>
  );
}
