import { createBrowserRouter } from "react-router-dom";
import RequireAuth from "./providers/require-auth";
import { AppWithSidebarLayout } from "./layouts/AppLayout";
import Login from "./pages/LoginPage";
import Home from "./pages/HomePage";
import SettingsPage from "./pages/SettingsPage";
import AgentsPage from "./pages/AgentsPage";
import ApprovalsPage from "./pages/ApprovalsPage";
import ViewsPage from "./pages/ViewsPage";
import LogPage from "./pages/LogPage";
import WorkspacePage from "./pages/WorkspacePage";
import { SqlDataPage, MongoDataPage, EditorPage, WorkspaceDefault } from "./pages/WorkspacePages";
import { SchemaPage } from "./pages/SchemaPage";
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
          { path: "approvals", element: <ApprovalsPage /> },
          { path: "views", element: <ViewsPage /> },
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
              { path: "editor/:db?/:collection?", element: <EditorPage /> },
              { path: "schema", element: <SchemaPage /> },
            ],
          },
          { path: "*", element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
]);

export default router;
