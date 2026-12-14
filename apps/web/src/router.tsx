import { createBrowserRouter } from "react-router-dom";
import RequireAuth from "./providers/require-auth";
import { AppLayout } from "./layouts/AppLayout";
import Login from "./pages/LoginPage";
import Home from "./pages/HomePage";
import SettingsPage from "./pages/SettingsPage";
import AgentsPage from "./pages/AgentsPage";
import ElevationPage from "./pages/ElevationPage";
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
        element: <AppLayout />,
        children: [
          { index: true, element: <Home /> },
          { path: "agents", element: <AgentsPage /> },
          { path: "elevation", element: <ElevationPage /> },
          // Saved views: the selected id and the mode live in the URL, so a view
          // can be linked, reloaded, and opened straight in edit mode.
          { path: "views", element: <ViewsPage /> },
          { path: "views/new", element: <ViewsPage /> },
          { path: "views/:viewId", element: <ViewsPage /> },
          { path: "views/:viewId/:mode", element: <ViewsPage /> },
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
