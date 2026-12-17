import { Link } from "react-router-dom";
import { helpDocPath, type HelpDoc } from "../../content/help";

function TopicLink({
  doc,
  direction,
}: {
  doc: HelpDoc;
  direction: "previous" | "next";
}) {
  const align = direction === "previous" ? "items-start text-left" : "items-end text-right";
  const label = direction === "previous" ? "Previous" : "Next";
  return (
    <Link
      to={helpDocPath(doc.sectionId, doc.topicId)}
      className={`flex max-w-[48%] flex-col gap-0.5 border px-3 py-2 text-sm transition-colors hover:bg-accent hover:text-accent-foreground ${align} ${
        direction === "next" ? "ml-auto" : ""
      }`}
    >
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className="font-medium">{doc.title}</span>
    </Link>
  );
}

/** Previous / next topic links at the bottom of a topic page. */
export function HelpTopicFooter({ previous, next }: { previous: HelpDoc | null; next: HelpDoc | null }) {
  if (!previous && !next) return null;
  return (
    <nav
      aria-label="Help topic navigation"
      className="mx-auto mt-2 flex max-w-3xl justify-between gap-2 border-t pt-4"
    >
      {previous ? <TopicLink doc={previous} direction="previous" /> : <span />}
      {next ? <TopicLink doc={next} direction="next" /> : <span />}
    </nav>
  );
}
