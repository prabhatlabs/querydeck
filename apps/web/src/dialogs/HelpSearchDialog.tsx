import { Input } from "@querydeck/ui/components/ui/input";
import { DialogDescription, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { HelpSearchResults } from "../components/help/HelpSearchResults";
import { helpIndex } from "../content/help";
import { searchHelp } from "../lib/helpMarkdown";
import { useDialogStore } from "../store/dialog";

/** Search dialog opened from the help sidebar's dummy search field or Ctrl+K. */
export function HelpSearchDialog({ id }: { id: string }) {
  const close = useDialogStore((s) => s.close);
  const [query, setQuery] = useState("");
  const trimmed = query.trim();
  const hits = useMemo(() => searchHelp(helpIndex, trimmed), [trimmed]);

  return (
    <>
      <DialogHeader className="pr-6">
        <DialogTitle>Search help</DialogTitle>
        <DialogDescription>Search across all help topics and headings.</DialogDescription>
      </DialogHeader>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search help topics…"
          aria-label="Search help"
          className="pl-7"
          autoFocus
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto border-t pt-2">
        {trimmed ? (
          <HelpSearchResults query={trimmed} hits={hits} onSelect={() => close(id)} />
        ) : (
          <p className="px-2 py-4 text-xs text-muted-foreground">
            Type a few words to search titles, keywords, headings and body text.
          </p>
        )}
      </div>
    </>
  );
}
