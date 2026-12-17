import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { useEffect, useLayoutEffect } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { HELP_SCROLL_ID, useHelpChrome } from "../components/help/HelpContext";
import { HelpArticle } from "../components/help/HelpArticle";
import { HelpTopicFooter } from "../components/help/HelpTopicFooter";
import { HelpTopicToc } from "../components/help/HelpTopicToc";
import { findHelpDoc, firstHelpDoc, helpDocs, helpDocPath } from "../content/help";

/** How far below the scroll viewport top a heading counts as "current". */
const SPY_OFFSET_PX = 72;

function decodeHash(hash: string): string {
  const raw = hash.replace(/^#/, "");
  if (!raw) return "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function neighbourDocs(doc: ReturnType<typeof findHelpDoc>) {
  if (!doc) return { previous: null, next: null };
  const index = helpDocs.indexOf(doc);
  return {
    previous: index > 0 ? helpDocs[index - 1] ?? null : null,
    next: index >= 0 ? helpDocs[index + 1] ?? null : null,
  };
}

/**
 * `/help/:sectionId/:topicId` — one topic.
 *
 * Owns the article column's scroll behavior: jumps to `#heading` on navigation,
 * resets to the top for a fresh topic, and reports the heading currently under
 * the top edge back to the topic's "On this page" list (shared through
 * HelpChromeContext).
 */
export default function HelpTopicPage() {
  const { sectionId, topicId } = useParams<{ sectionId: string; topicId: string }>();
  const location = useLocation();
  const doc = findHelpDoc(sectionId, topicId);
  const { setActiveHeadingId } = useHelpChrome();
  const { previous, next } = neighbourDocs(doc);

  useLayoutEffect(() => {
    if (!doc) return;
    const scroll = document.getElementById(HELP_SCROLL_ID);
    const hashId = decodeHash(location.hash);
    if (hashId) {
      const target = document.getElementById(hashId);
      if (target) {
        target.scrollIntoView({ block: "start" });
        setActiveHeadingId(hashId);
        return;
      }
    }
    if (scroll) scroll.scrollTop = 0;
    setActiveHeadingId(doc.headings[0]?.id ?? null);
  }, [doc, location.hash, setActiveHeadingId]);

  useEffect(() => {
    if (!doc) return;
    const scroll = document.getElementById(HELP_SCROLL_ID);
    const headings = doc.headings;
    if (!scroll || headings.length === 0) {
      setActiveHeadingId(null);
      return;
    }
    let frame = 0;
    const update = () => {
      frame = 0;
      const viewportTop = scroll.getBoundingClientRect().top;
      const atBottom = scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2;
      let current = headings[0]?.id ?? null;
      for (const heading of headings) {
        const element = document.getElementById(heading.id);
        if (!element) continue;
        if (element.getBoundingClientRect().top - viewportTop <= SPY_OFFSET_PX) current = heading.id;
      }
      if (atBottom) current = headings[headings.length - 1]?.id ?? current;
      setActiveHeadingId(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    scroll.addEventListener("scroll", onScroll, { passive: true });
    update();
    return () => {
      scroll.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [doc, setActiveHeadingId]);

  if (!doc) {
    const first = firstHelpDoc();
    return (
      <div className="mx-auto max-w-3xl">
        <StateMessage
          variant="info"
          title="Help topic not found."
          actions={
            <Button asChild variant="outline">
              <Link to={helpDocPath(first.sectionId, first.topicId)}>Open the first topic</Link>
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-5xl items-start gap-8">
      <div className="min-w-0 flex-1">
        <HelpArticle doc={doc} />
        <HelpTopicFooter previous={previous} next={next} />
      </div>
      <HelpTopicToc headings={doc.headings} />
    </div>
  );
}
