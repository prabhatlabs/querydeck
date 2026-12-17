import { AsideSplit, PageHeader } from "@querydeck/ui";
import { useMemo, useState } from "react";
import { Outlet } from "react-router-dom";
import { useShallow } from "zustand/react/shallow";
import { HelpChromeContext, HELP_SCROLL_ID } from "../components/help/HelpContext";
import { HelpSidebar } from "../components/help/HelpSidebar";
import { useSelectedParam } from "../hooks/use-selected-param";
import { ASIDE_MAX_WIDTH, ASIDE_MIN_WIDTH, helpAsideSnapSizes, useHelpLayoutStore } from "../store/helpLayout";

/**
 * Help layout. The route tree owns the selected topic: `/help` redirects to the
 * first topic, and `/help/:sectionId/:topicId` renders one topic in the main
 * column. This element owns the header, the searchable sidebar and the shared
 * active-heading state (used by the topic's "On this page" list scroll-spy).
 */
export default function HelpPage() {
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const chrome = useMemo(() => ({ activeHeadingId, setActiveHeadingId }), [activeHeadingId]);
  const sectionId = useSelectedParam("sectionId");
  const topicId = useSelectedParam("topicId");
  const { asideWidth, setAsideWidth } = useHelpLayoutStore(
    useShallow((s) => ({ asideWidth: s.asideWidth, setAsideWidth: s.setAsideWidth })),
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        className="border-b p-2"
        title="Help"
        description="How QueryDeck works — workspaces, saved views, agents, policies, MCP tools and the query log."
      />
      <div className="min-h-0 flex-1">
        <HelpChromeContext.Provider value={chrome}>
          <AsideSplit
            id="help"
            aside={<HelpSidebar sectionId={sectionId} topicId={topicId} />}
            asideSize={asideWidth}
            minSize={ASIDE_MIN_WIDTH}
            maxSize={ASIDE_MAX_WIDTH}
            snapSizes={helpAsideSnapSizes}
            onAsideSizeChange={setAsideWidth}
            main={
              <main id={HELP_SCROLL_ID} className="h-full min-w-0 overflow-x-hidden overflow-y-auto p-4 md:p-6">
                <Outlet />
              </main>
            }
          />
        </HelpChromeContext.Provider>
      </div>
    </div>
  );
}
