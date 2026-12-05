import { useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useShallow } from "zustand/react/shallow";
import { useWorkspacesStore } from "../../store/workspaces";
import { useDialogStore } from "../../store/dialog";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@querydeck/ui/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@querydeck/ui/components/ui/dropdown-menu";
import { Database, LayoutDashboard, Users, ScrollText, Plus, ChevronsUpDown, Settings } from "lucide-react";
import { EngineBadge } from "../../components/EngineBadge";

function WorkspaceSwitcher() {
  const { items, status, fetch } = useWorkspacesStore(
    useShallow((s) => ({ items: s.items, status: s.status, fetch: s.fetch })),
  );
  const navigate = useNavigate();
  const location = useLocation();
  const open = useDialogStore((s) => s.open);

  useEffect(() => {
    if (status === "idle") fetch();
  }, [status, fetch]);

  // current workspace from URL
  const match = location.pathname.match(/\/workspaces\/([^/]+)/);
  const currentId = match ? match[1] : null;
  const current = items.find((w) => w.id === currentId) ?? null;

  const handleSelect = (id: string) => {
    // Switching workspaces changes the underlying DB, so always land on the
    // generic data view instead of carrying over table/doc/editor routes.
    navigate(`/workspaces/${id}/data`);
  };

  return status === "loading" && items.length === 0 ? (
    <div className="h-14 w-full animate-pulse rounded-md bg-muted" />
  ) : (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton size="lg">
          <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center">
            <Database className="size-4" />
          </div>
          <div className="grid flex-1 text-left text-sm leading-tight">
            <span className="truncate font-semibold">{current?.name ?? "Select workspace"}</span>
            {current ? (
              <EngineBadge engine={current.engine} />
            ) : (
              <span className="truncate text-xs text-muted-foreground">No workspace selected</span>
            )}
          </div>
          <ChevronsUpDown className="ml-auto size-4 text-muted-foreground" />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56" align="end">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
          {items.map((w) => (
            <DropdownMenuItem key={w.id} onClick={() => handleSelect(w.id)}>
              <div className="bg-sidebar-accent text-sidebar-accent-foreground flex aspect-square size-6 items-center justify-center rounded-md">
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

export function AppSidebar() {
  return (
    <Sidebar collapsible="icon" className="border-r">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link to="/" />}>
              <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center">
                <span className="text-lg font-bold">D</span>
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-semibold">QueryDeck</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <WorkspaceSwitcher />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Navigation</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton render={<Link to="/" />}>
                  <LayoutDashboard className="size-4" />
                  <span>Workspaces</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton render={<Link to="/agents" />}>
                  <Users className="size-4" />
                  <span>Agents</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton render={<Link to="/log" />}>
                  <ScrollText className="size-4" />
                  <span>Query Log</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton render={<Link to="/settings" />}>
              <Settings className="size-4" />
              <span>Settings</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
