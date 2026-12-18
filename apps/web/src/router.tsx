import { createBrowserRouter } from "react-router-dom";
import RequireAuth from "./providers/require-auth";
import { AppLayout } from "./layouts/AppLayout";
import Login from "./pages/LoginPage";
import Home from "./pages/HomePage";
import SettingsPage from "./pages/SettingsPage";
import AgentsPage from "./pages/AgentsPage";
import { AgentsIndexPage, AgentCreatePage, AgentDetailPage } from "./pages/AgentPages";
import ElevationPage from "./pages/ElevationPage";
import ViewsPage from "./pages/ViewsPage";
import { ViewsIndexPage, ViewCreatePage, ViewDetailPage, ViewEditPage } from "./pages/ViewPages";
import LogPage from "./pages/LogPage";
import HelpPage from "./pages/HelpPage";
import HelpTopicPage from "./pages/HelpTopicPage";
import { firstHelpDoc } from "./content/help";
import WorkspacePage from "./pages/WorkspacePage";
import { SqlDataPage, MongoDataPage, EditorPage, WorkspaceDefault } from "./pages/WorkspacePages";
import { SchemaPage } from "./pages/SchemaPage";
import { Navigate } from "react-router-dom";

const firstHelpTopic = firstHelpDoc();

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
          // Agent profiles: the layout owns the list, every route is its own element.
          {
            path: "agents",
            element: <AgentsPage />,
            children: [
              { index: true, element: <AgentsIndexPage /> },
              { path: "new", element: <AgentCreatePage /> },
              { path: ":agentId", element: <AgentDetailPage /> },
            ],
          },
          { path: "elevation", element: <ElevationPage /> },
          // Saved views: the layout owns the list, every route is its own element.
          {
            path: "views",
            element: <ViewsPage />,
            children: [
              { index: true, element: <ViewsIndexPage /> },
              { path: "new", element: <ViewCreatePage /> },
              { path: ":viewId", element: <ViewDetailPage /> },
              { path: ":viewId/edit", element: <ViewEditPage /> },
            ],
          },
          { path: "log", element: <LogPage /> },
          // Help: the layout owns the searchable sidebar, every topic is its own element.
          {
            path: "help",
            element: <HelpPage />,
            children: [
              {
                index: true,
                element: <Navigate to={`${firstHelpTopic.sectionId}/${firstHelpTopic.topicId}`} replace />,
              },
              { path: ":sectionId/:topicId", element: <HelpTopicPage /> },
            ],
          },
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
              { path: "schema/:scope?", element: <SchemaPage /> },
            ],
          },
          { path: "*", element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
]);

export default router;
