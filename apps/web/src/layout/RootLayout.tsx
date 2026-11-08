import { NavLink, Outlet } from "react-router-dom";

export default function RootLayout() {
  const linkCls = ({ isActive }: { isActive: boolean }) =>
    `rounded px-3 py-1.5 text-sm ${isActive ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"}`;
  return (
    <div className="flex h-screen flex-col bg-zinc-950 text-zinc-100">
      <header className="flex items-center gap-3 border-b border-zinc-800 px-4 py-3">
        <div>
          <h1 className="text-lg font-bold">DBHub</h1>
          <p className="text-xs text-zinc-400">Your databases. Your agents. Your rules.</p>
        </div>
        <nav className="ml-auto flex items-center gap-2">
          <NavLink to="/" end className={linkCls}>Workspaces</NavLink>
          <NavLink to="/agents" className={linkCls}>Agents</NavLink>
          <NavLink to="/log" className={linkCls}>Query Log</NavLink>
        </nav>
      </header>
      <div className="flex-1 overflow-hidden">
        <Outlet />
      </div>
    </div>
  );
}
