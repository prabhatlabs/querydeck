import { useMatches } from "react-router-dom";

/**
 * The dynamic param of the currently matched route element.
 *
 * The route tree owns the selection, so a layout reads it from the router
 * instead of parsing the URL or keeping a second copy of it in a store.
 *
 * @param name the param name, e.g. "agentId" for `/agents/:agentId`.
 */
export function useSelectedParam(name: string): string | null {
  const matches = useMatches();
  const leaf = matches.at(-1);
  return leaf?.params[name] ?? null;
}
