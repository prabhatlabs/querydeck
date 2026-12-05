import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "../../lib/api";
import { useWorkspacesStore } from "../../store/workspaces";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@querydeck/ui/components/ui/tooltip";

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

function StatusChip({ label, status, addr }: { label: string; status: Status; addr: string | null }) {
  return (
    <Tooltip>
      <TooltipTrigger className="flex flex-col border bg-muted/50 px-1 py-0.5 text-left">
        <span className="flex items-center gap-1">
          <span className={`size-1.5 rounded-full ${dotColor(status)}`} />
          <span className="text-[10px] leading-2.5">{label}</span>
        </span>
        <span className="max-w-40 truncate pl-2.5 text-[8px] leading-2.5 opacity-50">{addr ?? "—"}</span>
      </TooltipTrigger>
      <TooltipContent side="bottom">{`${label}: ${statusTitle(status)}${addr ? ` · ${addr}` : ""}`}</TooltipContent>
    </Tooltip>
  );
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
        const h = await api.health();
        if (!cancelled) {
          setBackend(h.ok ? "ok" : "down");
          setBackendAddr(h.address ?? null);
        }
      } catch {
        if (!cancelled) setBackend("down");
      }
      try {
        const h = await api.mcpHealth();
        if (!cancelled) {
          setMcp(h.ok ? "ok" : "down");
          setMcpAddr(h.url ?? null);
        }
      } catch {
        if (!cancelled) setMcp("down");
      }
    };
    check();
    const t = setInterval(check, 10000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);

  useEffect(() => {
    setDbHost(null); // no stale host when switching workspaces
    if (!id) {
      setDb("idle");
      return;
    }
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
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [id]);

  return (
    <TooltipProvider>
      <div className="ml-auto flex items-center gap-2">
        <StatusChip label="Backend" status={backend} addr={backendAddr} />
        <StatusChip label="MCP" status={mcp} addr={mcpAddr} />
        {id && <StatusChip label={`DB${ws ? ` · ${ws.name}` : ""}`} status={db} addr={dbHost} />}
      </div>
    </TooltipProvider>
  );
}
