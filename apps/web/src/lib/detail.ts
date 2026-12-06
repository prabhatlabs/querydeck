/** Keep an expanded detail pane usable across result changes (SQL rows and Mongo docs). */
export function clampDetailIndex(index: number | null, count: number): number | null {
  if (index === null) return null;
  if (count === 0) return -1;
  if (index === -1) return 0;
  if (index >= count) return count - 1;
  return index;
}
