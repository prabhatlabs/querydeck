import { NavLink } from "react-router-dom";
import { useTheme } from "../../providers/theme-provider";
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
} from "@dbhub/ui/components/ui/sidebar";
import { Button } from "@dbhub/ui/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@dbhub/ui/components/ui/select";
import { LayoutDashboard, Users, ScrollText, KeyRound, LogOut } from "lucide-react";

export function AppSidebar({ onChangePassword, onLogout }: { onChangePassword: () => void; onLogout: () => void }) {
  const { theme, setTheme } = useTheme();
  return (
    <Sidebar>
      <SidebarHeader>
        <div className="px-2 py-1">
          <h1 className="text-lg font-bold">DBHub</h1>
          <p className="text-xs text-muted-foreground">Your databases. Your agents. Your rules.</p>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Navigation</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton render={<NavLink to="/" end />}>
                  <LayoutDashboard className="size-4" /><span>Workspaces</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton render={<NavLink to="/agents" />}>
                  <Users className="size-4" /><span>Agents</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton render={<NavLink to="/log" />}>
                  <ScrollText className="size-4" /><span>Query Log</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <div className="space-y-2 px-2">
          <Select value={theme} onValueChange={(v) => setTheme(v as typeof theme)}>
            <SelectTrigger className="w-full capitalize"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="light">Light</SelectItem>
              <SelectItem value="dark">Dark</SelectItem>
              <SelectItem value="system">System</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" className="flex-1" onClick={onChangePassword}><KeyRound className="size-4" /> Password</Button>
            <Button variant="outline" size="sm" className="flex-1" onClick={onLogout}><LogOut className="size-4" /> Log out</Button>
          </div>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
