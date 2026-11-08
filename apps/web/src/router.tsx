import { createBrowserRouter } from "react-router-dom";
import RequireAuth from "./providers/require-auth";
import { AppWithSidebarLayout } from "./layouts/AppLayout";
import Login from "./pages/LoginPage";
import Home from "./pages/HomePage";
import SettingsPage from "./pages/SettingsPage";
import AgentsPage from "./pages/AgentsPage";
import LogPage from "./pages/LogPage";
import WorkspacePage from "./pages/WorkspacePage";
import { SqlDataPage, MongoDataPage, EditorPage } from "./pages/WorkspacePages";
import { Navigate } from "react-router-dom";

const router = createBrowserRouter([
  {
    path: "/login",
    element: <Login />,
  },
  {
    path: "/",
    element: <RequireAuth />,
    children: [
      {
        element: <AppWithSidebarLayout />,
        children: [
          { index: true, element: <Home /> },
          { path: "agents", element: <AgentsPage /> },
          { path: "log", element: <LogPage /> },
          { path: "settings", element: <SettingsPage /> },
          {
            path: "workspaces/:id",
            element: <WorkspacePage />,
            children: [
              { index: true, element: <Navigate to="data" replace /> },
              { path: "data", element: <WorkspaceDefault /> },
              { path: "table/:schema/:table", element: <SqlDataPage /> },
              { path: "docs/:db/:collection", element: <MongoDataPage /> },
              { path: "editor", element: <EditorPage /> },
            ],
          },
          { path: "*", element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
]);

export default router;

function WorkspaceDefault() {
  return <p className="text-sm text-muted-foreground">Pick a table or collection in the explorer. Use the tabs above to switch between Data/Documents and the Editor.</p>;
}
