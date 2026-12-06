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
import { Bookmark, ChevronsUpDown, Database, Plus, ScrollText, Settings, ShieldCheck, Users } from "lucide-react";
import { useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useShallow } from "zustand/react/shallow";
import { EngineBadge } from "../../components/EngineBadge";
import ConnectionStatus from "../../components/common/ConnectionStatus";
import { useDialogStore } from "../../store/dialog";
import { useWorkspacesStore } from "../../store/workspaces";

function HomeLink() {
  return (
    <Link to="/" className="flex items-center gap-1 font-semibold border border-primary">
      <span className="bg-primary text-primary-foreground flex aspect-square h-6 items-center justify-center">
        <span className="font-bold px-1">Query</span>
      </span>
      <span className="hidden sm:inline font-bold pr-1">Deck</span>
    </Link>
  );
}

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
    navigate(`/workspaces/${id}/data`);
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

export function TopNavbar() {
  return (
    <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center justify-between gap-2 border-b bg-background px-2">
      <div className="flex gap-2 items-center">
        <HomeLink />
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
        <Button asChild variant="outline" size="sm">
          <Link to="/approvals">
            <ShieldCheck className="size-4" />
            Approvals
          </Link>
        </Button>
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
          <Link to="/settings" aria-label="Settings">
            <Settings className="size-4" />
          </Link>
        </Button>
      </div>
    </header>
  );
}
