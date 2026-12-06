import { useEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { StateMessage } from "@querydeck/ui";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@querydeck/ui/components/ui/resizable";
import { useAgentsStore } from "../../store/agents";
import { useAgentsLayoutStore, ASIDE_MAX_WIDTH, ASIDE_MIN_WIDTH, agentsAsideSnapSizes } from "../../store/agentsLayout";
import { useWorkspacesStore } from "../../store/workspaces";
import { AgentDetail } from "./AgentDetail";
import { AgentsAside } from "./AgentsAside";

export default function AgentsPanel() {
  const { agents, status, error, fetch, selected, setSelected } = useAgentsStore(
    useShallow((s) => ({
      agents: s.items,
      status: s.status,
      error: s.error,
      fetch: s.fetch,
      selected: s.selected,
      setSelected: s.setSelected,
    })),
  );
  const { workspaces, wsStatus, fetchWorkspaces } = useWorkspacesStore(
    useShallow((s) => ({
      workspaces: s.items,
      wsStatus: s.status,
      fetchWorkspaces: s.fetch,
    })),
  );
  const { asideWidth, setAsideWidth } = useAgentsLayoutStore(
    useShallow((s) => ({ asideWidth: s.asideWidth, setAsideWidth: s.setAsideWidth })),
  );
  const groupRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (status === "idle") fetch();
  }, [status, fetch]);
  useEffect(() => {
    if (wsStatus === "idle") fetchWorkspaces();
  }, [wsStatus, fetchWorkspaces]);

  if (status === "loading" && !agents.length) return <StateMessage variant="loading" />;
  if (status === "error") return <StateMessage variant="error" title={error ?? "Failed to load agents"} />;

  const selectedAgent = agents.find((a) => a.id === selected) ?? null;

  return (
    <ResizablePanelGroup
      orientation="horizontal"
      className="theme-surface h-full text-foreground"
      elementRef={groupRef}
      snapBehavior="on-release"
      onLayoutChanged={(layout, meta) => {
        const groupWidth = groupRef.current?.clientWidth;
        const percent = layout["agents-explorer"];
        if (meta.isUserInteraction && groupWidth && percent !== undefined) {
          setAsideWidth((percent / 100) * groupWidth);
        }
      }}
    >
      <ResizablePanel
        id="agents-explorer"
        className="min-w-0"
        defaultSize={asideWidth}
        minSize={ASIDE_MIN_WIDTH}
        maxSize={ASIDE_MAX_WIDTH}
        snapSizes={agentsAsideSnapSizes}
      >
        <AgentsAside agents={agents} selected={selected} onSelect={setSelected} />
      </ResizablePanel>

      <ResizableHandle withHandle />

      <ResizablePanel id="agents-main" className="min-w-0">
        <main className="flex h-full min-w-0 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-2">
            {selectedAgent ? (
              <AgentDetail agent={selectedAgent} workspaces={workspaces} />
            ) : (
              <StateMessage
                variant="empty"
                title="No agent selected"
                description="Select a profile in the sidebar to view its effective permissions."
              />
            )}
          </div>
        </main>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
