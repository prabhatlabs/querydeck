import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "cn";
import { formatJson, tokenizeJson, type JsonTokenType } from "../lib/json.js";
import { Button } from "./ui/button";

// Read-only, syntax-highlighted JSON. Every JSON pane in the app renders
// through this component so the look (and the copy action) stays identical.
// Editing JSON is a different job and stays in the Monaco-based JsonEditor.

const TOKEN_CLASS: Record<JsonTokenType, string> = {
  key: "text-doc-key",
  string: "text-doc-string",
  number: "text-doc-number",
  boolean: "text-doc-boolean",
  null: "text-doc-null",
  punctuation: "text-muted-foreground",
  plain: "",
};

// Beyond this size the token stream costs more than the highlighting is worth.
const MAX_HIGHLIGHT_CHARS = 120_000;

export interface JsonViewerProps {
  /** Any JSON-serializable value; it is pretty-printed with two spaces. */
  value: unknown;
  className?: string;
  /** Tailwind height class for the scroll area. */
  maxHeight?: string;
  /** Draw a border around the JSON area. */
  bordered?: boolean;
  /** Grow with the parent instead of using a fixed height. */
  fill?: boolean;
  /** Show the copy-to-clipboard button. */
  copyable?: boolean;
  /** Soft-wrap long lines instead of scrolling horizontally. */
  wrap?: boolean;
  emptyMessage?: string;
}

function HighlightedJson({ text }: { text: string }) {
  const tokens = useMemo(() => tokenizeJson(text), [text]);
  return (
    <>
      {tokens.map((token, index) => (
        <span key={index} className={TOKEN_CLASS[token.type]}>
          {token.value}
        </span>
      ))}
    </>
  );
}

export function JsonViewer({
  value,
  className,
  maxHeight = "max-h-96",
  bordered = false,
  fill = false,
  copyable = true,
  wrap = false,
  emptyMessage = "Nothing to show.",
}: JsonViewerProps) {
  const text = useMemo(() => formatJson(value), [value]);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  if (text === "") {
    return <p className={cn("text-xs text-muted-foreground", className)}>{emptyMessage}</p>;
  }

  return (
    <div className={cn("relative min-w-0", fill && "flex min-h-0 flex-1 flex-col", className)}>
      <pre
        className={cn(
          "overflow-auto bg-muted p-3 font-mono text-xs",
          bordered && "border",
          maxHeight,
          fill && "h-full min-h-0 flex-1",
          wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre",
        )}
      >
        {text.length > MAX_HIGHLIGHT_CHARS ? text : <HighlightedJson text={text} />}
      </pre>
      {copyable && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Copy JSON"
          title={copied ? "Copied" : "Copy JSON"}
          onClick={() => void copy()}
          className="absolute right-1 top-1 bg-background/90 text-muted-foreground hover:text-foreground"
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        </Button>
      )}
    </div>
  );
}

export default JsonViewer;
