// Shared export dropdown — trigger "Export" with "As CSV" / "As JSON" items.
// Callers pass ready-to-download URLs; anchors keep the browser download behavior.
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";

export function ExportMenu({ csvUrl, jsonUrl }: { csvUrl: string; jsonUrl: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="default" size="sm" title="Exports every row matching the current filters and sort">
          Export
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <a href={csvUrl} download>
            As CSV
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={jsonUrl} download>
            As JSON
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
