import { Navigate, Route, Routes } from "react-router-dom";
import RootLayout from "./layout/RootLayout";
import HomePage from "./pages/HomePage";
import WorkspacePage from "./pages/WorkspacePage";
import { SqlDataPage, MongoDataPage, EditorPage } from "./pages/WorkspacePages";
import AgentsPage from "./pages/AgentsPage";
import LogPage from "./pages/LogPage";

// Browser router: / (workspaces) · /workspaces/:id/{table,docs,editor} · /agents · /log.
// Backend keeps /api/* REST and /mcp (Vite proxies /api; Hono mounts /mcp — see backend index).
export default function App() {
  return (
    <Routes>
      <Route element={<RootLayout />}>
        <Route index element={<HomePage />} />
        <Route path="agents" element={<AgentsPage />} />
        <Route path="log" element={<LogPage />} />
        <Route path="workspaces/:id" element={<WorkspacePage />}>
          <Route index element={<Navigate to="data" replace />} />
          <Route path="data" element={<WorkspaceDefault />} />
          <Route path="table/:schema/:table" element={<SqlDataPage />} />
          <Route path="docs/:db/:collection" element={<MongoDataPage />} />
          <Route path="editor" element={<EditorPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

function WorkspaceDefault() {
  // Index under /workspaces/:id — explorer hint; actual selected table/collection is via nested routes.
  return <p className="text-sm text-zinc-500">Pick a table or collection in the explorer. Use the tabs above to switch between Data/Documents and the Editor.</p>;
}
