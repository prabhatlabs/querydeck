import { Button } from "@querydeck/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@querydeck/ui/components/ui/dropdown-menu";
import {
  Bookmark,
  ChevronsUpDown,
  CircleHelp,
  Database,
  Plus,
  ScrollText,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useShallow } from "zustand/react/shallow";
import { EngineBadge } from "../../components/EngineBadge";
import ConnectionStatus from "../../components/common/ConnectionStatus";
import { QueryDeckLogo } from "../../components/common/QueryDeckLogo";
import { workspaceSwitchPath } from "../../lib/routes";
import { useDialogStore } from "../../store/dialog";
import { useElevationStore } from "../../store/elevation";
import { useWorkspacesStore } from "../../store/workspaces";
import { minutesUntil } from "../../components/elevation/elevationFormat";

function WorkspaceSelector() {
  const { items, status, fetch } = useWorkspacesStore(
    useShallow((s) => ({ items: s.items, status: s.status, fetch: s.fetch })),
  );
  const open = useDialogStore((s) => s.open);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (status === "idle") fetch();
  }, [status, fetch]);

  const match = location.pathname.match(/\/workspaces\/([^/]+)/);
  const currentId = match ? match[1] : null;
  const current = items.find((w) => w.id === currentId) ?? null;

  const handleSelect = (id: string) => {
    // Re-picking the current workspace keeps the view as it is.
    if (id === currentId) return;
    navigate(workspaceSwitchPath(location.pathname, id));
  };

  if (status === "loading" && items.length === 0) {
    return <div className="h-8 w-40 animate-pulse rounded-md bg-muted" />;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2">
          <Database className="size-4" />
          <span className="truncate max-w-40">{current?.name ?? "Select workspace"}</span>
          {current && <EngineBadge engine={current.engine} />}
          <ChevronsUpDown className="size-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56" align="start">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
          {items.map((w) => (
            <DropdownMenuItem key={w.id} onClick={() => handleSelect(w.id)}>
              <div className="bg-accent text-accent-foreground flex aspect-square size-6 items-center justify-center rounded-md">
                <Database className="size-3" />
              </div>
              <div className="flex flex-col">
                <span className="font-medium">{w.name}</span>
                <EngineBadge engine={w.engine} />
              </div>
            </DropdownMenuItem>
          ))}
          {items.length === 0 && <DropdownMenuItem disabled>No workspaces yet</DropdownMenuItem>}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => open("newWorkspace", undefined)}>
            <Plus className="size-4" />
            New workspace
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Elevated access: agents currently holding permissions beyond their base policy.
 * The list refreshes while the menu is open so a fresh grant shows up immediately.
 */
function ElevationMenu() {
  const { grants, status, fetch } = useElevationStore(
    useShallow((s) => ({ grants: s.grants, status: s.status, fetch: s.fetch })),
  );

  useEffect(() => {
    if (status === "idle") fetch();
  }, [status, fetch]);

  return (
    <DropdownMenu onOpenChange={(open) => open && fetch()}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2">
          <ShieldCheck className="size-4" />
          Elevated
          {grants.length > 0 && (
            <span className="rounded bg-primary px-1 text-[10px] font-medium text-primary-foreground">
              {grants.length}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72" align="end">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Elevated access ({grants.length})</DropdownMenuLabel>
          {grants.length === 0 && <DropdownMenuItem disabled>No active elevations</DropdownMenuItem>}
          {grants.map((grant) => {
            const minutes = minutesUntil(grant.expires_at);
            return (
              <DropdownMenuItem key={grant.id} asChild>
                <Link to="/elevation" className="flex-col items-start gap-0.5">
                  <span className="font-medium">{grant.ops.join(", ") || "*"}</span>
                  <span className="text-xs text-muted-foreground">
                    {minutes !== null ? `${minutes} min left` : "expiring"}
                  </span>
                </Link>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem asChild>
            <Link to="/elevation">View all elevated access</Link>
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TopNavbar() {
  return (
    <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center justify-between gap-2 border-b bg-background px-2">
      <div className="flex gap-2 items-center">
        <QueryDeckLogo />
        <ConnectionStatus />
      </div>

      <div className="flex gap-2 items-center">
        <WorkspaceSelector />
        <Button asChild variant="outline" size="sm">
          <Link to="/agents">
            <Users className="size-4" />
            Agents
          </Link>
        </Button>
        <ElevationMenu />
        <Button asChild variant="outline" size="sm">
          <Link to="/views">
            <Bookmark className="size-4" />
            Views
          </Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link to="/log">
            <ScrollText className="size-4" />
            Query Log
          </Link>
        </Button>
        <Button asChild variant="outline" size="icon-sm" className="ml-auto">
          <Link to="/help" aria-label="Help">
            <CircleHelp className="size-4" />
          </Link>
        </Button>
        <Button asChild variant="outline" size="icon-sm">
          <Link to="/settings" aria-label="Settings">
            <Settings className="size-4" />
          </Link>
        </Button>
      </div>
    </header>
  );
}
