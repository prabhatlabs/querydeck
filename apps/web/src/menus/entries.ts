import { Braces, Copy, Trash } from "lucide-react";
import type { ContextMenuEntry } from "@querydeck/ui";
import { copyToClipboard } from "../lib/clipboard";

/** Entry that copies a plain string to the clipboard. */
export function copyTextEntry(opts: {
  key: string;
  label: string;
  value: string;
  message: string;
  separatorBefore?: boolean;
}): ContextMenuEntry {
  return {
    key: opts.key,
    label: opts.label,
    icon: Copy,
    separatorBefore: opts.separatorBefore,
    onSelect: () => void copyToClipboard(opts.value, opts.message),
  };
}

/** Entry that copies a value as pretty JSON to the clipboard. */
export function copyJsonEntry(opts: {
  key: string;
  label: string;
  value: unknown;
  message: string;
  separatorBefore?: boolean;
}): ContextMenuEntry {
  return {
    key: opts.key,
    label: opts.label,
    icon: Braces,
    separatorBefore: opts.separatorBefore,
    onSelect: () => void copyToClipboard(JSON.stringify(opts.value, null, 2), opts.message),
  };
}

/** Destructive entry — a delete or any other irreversible action. */
export function deleteEntry(opts: {
  key: string;
  label: string;
  onSelect: () => void;
  separatorBefore?: boolean;
}): ContextMenuEntry {
  return {
    key: opts.key,
    label: opts.label,
    icon: Trash,
    variant: "destructive",
    separatorBefore: opts.separatorBefore ?? true,
    onSelect: opts.onSelect,
  };
}
