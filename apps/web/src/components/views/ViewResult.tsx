// The result column of a saved view — shared by the read and the edit route
// elements so the last run stays visible in both.
import { JsonViewer, StateMessage } from "@querydeck/ui";
import { Label } from "@querydeck/ui/components/ui/label";

export function ViewResult({
  result,
  summary,
  error,
  running,
}: {
  /** The last run result, or undefined when the view has not been run. */
  result: unknown;
  /** One-line summary of the last run. */
  summary: string | null;
  /** The failure of the last run, if it failed. */
  error: string | null;
  /** True while a run is in flight. */
  running: boolean;
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-1">
      <div className="flex items-center gap-2">
        <Label>Result</Label>
        {summary && <span className="text-xs text-muted-foreground">{summary}</span>}
      </div>
      {error ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <StateMessage variant="error" title={error} />
        </div>
      ) : result !== null && result !== undefined ? (
        <JsonViewer value={result} fill maxHeight="max-h-none" className="min-h-0 flex-1" />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto bg-muted p-3 text-xs text-muted-foreground">
          {running ? "Running..." : "No result yet. Run the view to see the result here."}
        </div>
      )}
    </div>
  );
}
