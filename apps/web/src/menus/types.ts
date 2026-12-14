import type { ContextMenuEntry } from "@querydeck/ui";

/**
 * Which entries of a canonical menu a surface shows.
 *
 * Every entity menu is declared once; a surface renders that list and
 * drops what does not apply to it. This is how a dropdown trigger and a
 * right-click menu can share one definition without drifting apart.
 */
export type MenuOptions = {
  /** Keep only these entry ids — everything else is dropped. */
  include?: string[];
  /** Drop these entry ids. */
  exclude?: string[];
};

/** Apply an include/exclude filter to a canonical menu. */
export function applyMenuOptions(entries: ContextMenuEntry[], options?: MenuOptions): ContextMenuEntry[] {
  if (!options || (!options.include && !options.exclude)) return entries;
  const include = options.include ? new Set(options.include) : null;
  const exclude = options.exclude ? new Set(options.exclude) : null;
  return entries.filter((entry) => {
    const id = entry.key;
    if (!id) return true;
    if (include && !include.has(id)) return false;
    if (exclude && exclude.has(id)) return false;
    return true;
  });
}
