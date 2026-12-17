import { useState } from "react";
import { toast } from "sonner";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { useDialogStore } from "../store/dialog";
import { api } from "../lib/api";

export function RotateEncryptionDialog({ id }: { id: string }) {
  const close = useDialogStore((s) => s.close);
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setPending(true);
    setError(null);
    try {
      const r = await api.rotateEncryption(next);
      close(id);
      toast.success(`Re-encrypted ${r.reencrypted} workspace(s) and agent tokens`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to rotate encryption key");
    } finally {
      setPending(false);
    }
  };
  const mismatch = confirm && next !== confirm;
  const canSubmit = next.length >= 8 && !mismatch && !pending;

  return (
    <>
      <DialogHeader>
        <DialogTitle>Change encryption key</DialogTitle>
        <DialogDescription>
          Saved connection URIs and agent tokens are re-encrypted under the new key. Your workspaces and databases are
          untouched.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-2">
          <Label htmlFor="re-next">New key (8+ chars)</Label>
          <Input id="re-next" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoFocus />
        </div>
        <div className="space-y-2">
          <Label htmlFor="re-confirm">Confirm new key</Label>
          <Input id="re-confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          {mismatch && <StateMessage variant="error" boxed={false} title="Keys do not match." className="text-xs" />}
        </div>
        {error && <StateMessage variant="error" boxed={false} title={error} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)}>
          Cancel
        </Button>
        <Button disabled={!canSubmit} onClick={submit}>
          Save
        </Button>
      </DialogFooter>
    </>
  );
}
