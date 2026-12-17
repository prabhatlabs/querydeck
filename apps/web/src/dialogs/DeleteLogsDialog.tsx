import { useState } from "react";
import { toast } from "sonner";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { api } from "../lib/api";
import { useDialogStore } from "../store/dialog";
import { useLogsStore } from "../store/logs";

export function DeleteLogsDialog({ id }: { id: string }) {
  const close = useDialogStore((s) => s.close);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async () => {
    setPending(true);
    setError(null);
    try {
      const res = await api.purgeLog({ scope: "all" });
      toast.success(`${res.deleted} log ${res.deleted === 1 ? "entry" : "entries"} deleted`);
      close(id);
      void useLogsStore.getState().fetch();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to delete logs";
      setError(message);
      toast.error(message);
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Delete all logs</DialogTitle>
        <DialogDescription>
          Permanently remove every audit log entry. This cannot be undone.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <p className="text-xs text-destructive">
          Deletes every log entry, including blocked attempts and break-glass records. The purge itself is recorded as
          a new log entry.
        </p>
        {error && <StateMessage variant="error" boxed={false} title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)} disabled={pending}>
          Cancel
        </Button>
        <Button variant="destructive" onClick={handleDelete} disabled={pending}>
          {pending ? "Deleting..." : "Delete all"}
        </Button>
      </DialogFooter>
    </>
  );
}
