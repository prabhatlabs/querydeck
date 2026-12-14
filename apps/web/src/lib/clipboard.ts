import { toast } from "sonner";

/**
 * Text representation of a cell/document value for the clipboard.
 * Null and undefined become an empty string; objects are serialised as JSON.
 */
export function clipboardValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** Copy text to the clipboard, reporting the outcome with a toast. */
export async function copyToClipboard(text: string, message = "Copied to clipboard"): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(message);
  } catch {
    toast.error("Clipboard unavailable — select and copy manually");
  }
}
