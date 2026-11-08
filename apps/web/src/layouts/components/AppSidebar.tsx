import { NavLink } from "react-router-dom";
import { useTheme } from "../../providers/theme-provider";
import { Button } from "@dbhub/ui/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@dbhub/ui/components/ui/select";

export function AppSidebar({ onChangePassword, onLogout }: { onChangePassword: () => void; onLogout: () => void }) {
  const { theme, setTheme } = useTheme();
  const linkCls = ({ isActive }: { isActive: boolean }) =>
    `rounded-md px-3 py-1.5 text-sm ${isActive ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:text-foreground"}`;

  return (
    <header className="border-b">
      <div className="flex items-center gap-3 px-4 py-3">
        <div>
          <h1 className="text-lg font-bold">DBHub</h1>
          <p className="text-xs text-muted-foreground">Your databases. Your agents. Your rules.</p>
        </div>
        <nav className="ml-auto flex items-center gap-2">
          <NavLink to="/" end className={linkCls}>Workspaces</NavLink>
          <NavLink to="/agents" className={linkCls}>Agents</NavLink>
          <NavLink to="/log" className={linkCls}>Query Log</NavLink>
          <Select value={theme} onValueChange={(v) => setTheme(v as typeof theme)}>
            <SelectTrigger className="w-32 capitalize"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="light">Light</SelectItem>
              <SelectItem value="dark">Dark</SelectItem>
              <SelectItem value="system">System</SelectItem>
            </SelectContent>
          </Select>
          <Button variant="ghost" size="sm" onClick={onChangePassword}>Password</Button>
          <Button variant="outline" size="sm" onClick={onLogout}>Log out</Button>
        </nav>
      </div>
    </header>
  );
}
