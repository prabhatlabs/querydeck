import type { HelpDoc } from "../../content/help";

// Styling for the HTML emitted by lib/helpMarkdown.ts. All selectors are scoped
// to the article body so headings, tables and code blocks in the docs match the
// rest of the app without a global stylesheet.
const ARTICLE_BODY_CLASS = [
  "text-sm leading-relaxed text-foreground",
  "[&_p]:my-2",
  "[&_h2]:mt-8 [&_h2]:mb-2 [&_h2]:scroll-mt-4 [&_h2]:border-b [&_h2]:pb-1 [&_h2]:text-base [&_h2]:font-semibold",
  "[&_h3]:mt-6 [&_h3]:mb-2 [&_h3]:scroll-mt-4 [&_h3]:text-sm [&_h3]:font-semibold",
  "[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5",
  "[&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5",
  "[&_ul_ul]:pl-4 [&_ul_ol]:pl-4 [&_ol_ul]:pl-4 [&_ol_ol]:pl-4",
  "[&_li]:my-0.5",
  "[&_strong]:font-semibold",
  "[&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2 hover:[&_a]:opacity-80",
  "[&_code]:rounded-sm [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.85em]",
  "[&_pre]:my-3 [&_pre]:overflow-x-auto [&_pre]:border [&_pre]:bg-muted [&_pre]:p-3 [&_pre]:text-xs [&_pre]:leading-normal",
  "[&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-xs",
  "[&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_table]:text-xs",
  "[&_th]:border [&_th]:bg-muted/50 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:font-medium",
  "[&_td]:border [&_td]:px-2 [&_td]:py-1 [&_td]:align-top",
  "[&_blockquote]:my-3 [&_blockquote]:border-l-2 [&_blockquote]:border-primary [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground",
  "[&_hr]:my-6 [&_hr]:border-border",
].join(" ");

/** One rendered help topic: section breadcrumb, title and the Markdown body. */
export function HelpArticle({ doc }: { doc: HelpDoc }) {
  return (
    <article className="min-w-0 w-full max-w-3xl pb-10">
      <header className="mb-6 space-y-1 border-b pb-4">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{doc.sectionTitle}</p>
        <h1 className="text-xl font-semibold tracking-tight">{doc.title}</h1>
        {doc.description && <p className="text-sm text-muted-foreground">{doc.description}</p>}
      </header>
      <div className={ARTICLE_BODY_CLASS} dangerouslySetInnerHTML={{ __html: doc.html }} />
    </article>
  );
}
