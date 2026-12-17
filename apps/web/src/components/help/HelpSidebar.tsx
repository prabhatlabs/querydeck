import { AsideFrame } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { Input } from "@querydeck/ui/components/ui/input";
import { Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { helpDocPath, helpIndex, helpSections } from "../../content/help";
import { searchHelp } from "../../lib/helpMarkdown";
import { useDialogStore } from "../../store/dialog";
import { ExplorerSection } from "../common/ExplorerSection";
import { HelpSearchResults } from "./HelpSearchResults";

function HelpTree({ sectionId, topicId }: { sectionId: string | null; topicId: string | null }) {
  const navigate = useNavigate();
  const selectedKey = sectionId && topicId ? `${sectionId}/${topicId}` : null;
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});

  function toggleSection(id: string) {
    setOpenSections((current) => ({ ...current, [id]: !current[id] }));
  }

  // Keep the active topic's section open when navigating (previous/next, search, links).
  useEffect(() => {
    if (!sectionId) return;
    setOpenSections((current) => (current[sectionId] ? current : { ...current, [sectionId]: true }));
  }, [sectionId, topicId]);

  return (
    <nav aria-label="Help topics" className="space-y-1">
      {helpSections.map((section) => (
        <ExplorerSection
          key={section.id}
          label={section.title}
          open={!!openSections[section.id]}
          onToggle={() => toggleSection(section.id)}
          entry={{
            status: "success",
            error: null,
            items: section.topics.map((topic) => ({
              key: `${section.id}/${topic.id}`,
              label: topic.title,
            })),
          }}
          selectedKey={selectedKey}
          onSelect={(key) => {
            const [nextSection, nextTopic] = key.split("/");
            if (nextSection && nextTopic) navigate(helpDocPath(nextSection, nextTopic));
          }}
          emptyLabel="No topics."
        />
      ))}
    </nav>
  );
}

/**
 * Help navigation: a search input over every topic (Ctrl+K opens the search
 * dialog), followed by collapsible section/topic groups. Sections start
 * collapsed, but the active topic's section opens automatically on navigation.
 * While a query is typed the search results replace the tree.
 */
export function HelpSidebar({ sectionId, topicId }: { sectionId: string | null; topicId: string | null }) {
  const open = useDialogStore((s) => s.open);
  const [query, setQuery] = useState("");
  const trimmed = query.trim();
  const hits = useMemo(() => searchHelp(helpIndex, trimmed), [trimmed]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      if (useDialogStore.getState().stack.some((dialog) => dialog.type === "helpSearch")) return;
      open("helpSearch");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <AsideFrame>
      <div className="sticky -top-2 z-10 -mx-2 -mt-2 mb-2 border-b bg-background px-2 py-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search help"
            aria-label="Search help"
            className={`pl-7 ${trimmed ? "pr-7" : "pr-16"}`}
          />
          {!trimmed && (
            <span
              aria-hidden
              className="pointer-events-none absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-0.5 font-mono text-[10px] text-muted-foreground"
            >
              <span className="border bg-muted px-1">Ctrl</span>
              <span>+</span>
              <span className="border bg-muted px-1">K</span>
            </span>
          )}
          {trimmed && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Clear search"
              className="absolute right-1 top-1/2 -translate-y-1/2"
              onClick={() => setQuery("")}
            >
              <X className="size-3" />
            </Button>
          )}
        </div>
      </div>
      {trimmed ? (
        <HelpSearchResults query={trimmed} hits={hits} />
      ) : (
        <HelpTree sectionId={sectionId} topicId={topicId} />
      )}
    </AsideFrame>
  );
}
