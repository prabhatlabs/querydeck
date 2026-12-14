// Workspace route helpers. Kept in one place so every surface that switches
// to another workspace lands on the same URLs.

/**
 * Workspace sections that survive a workspace switch.
 *
 * The editor and the schema canvas are workspace-agnostic views: they render
 * whatever the workspace they are opened for contains.
 */
const PRESERVED_SECTIONS: ReadonlySet<string> = new Set(["editor", "schema"]);

/**
 * Where to land when the user switches to another workspace from `pathname`.
 *
 * The editor and schema sections are preserved so the user keeps the view they
 * were working in. A table or collection selection belongs to the workspace it
 * came from, so it is dropped and the new workspace opens at its root
 * (`/workspaces/:id`, which redirects to the default data view).
 */
export function workspaceSwitchPath(pathname: string, workspaceId: string): string {
  const base = `/workspaces/${workspaceId}`;
  const segments = pathname.split("/").filter(Boolean);
  if (segments[0] !== "workspaces") return base;
  const section = segments[2] ?? "";
  return PRESERVED_SECTIONS.has(section) ? `${base}/${section}` : base;
}
