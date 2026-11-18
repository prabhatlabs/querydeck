import { useState } from "react";
import { Button } from "@dbhub/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@dbhub/ui/components/ui/dialog";
import { Input } from "@dbhub/ui/components/ui/input";
import { Label } from "@dbhub/ui/components/ui/label";
import { useDialogStore } from "../store/dialog";
import { api } from "../lib/api";

export function RotateEncryptionDialog({ id }: { id: string }) {
  const close = useDialogStore((s) => s.close);
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setPending(true); setError(null);
    try {
      const r = await api.rotateEncryption(next);
      close(id);
      if (r.reencrypted > 0) console.log(JSON.stringify({ msg: "encryption_key_rotated", reencrypted: r.reencrypted }));
    }
    catch (e) { setError(String((e as Error).message)); }
    finally { setPending(false); }
  };
  const mismatch = confirm && next !== confirm;
  const canSubmit = next.length >= 8 && !mismatch && !pending;

  return (
    <>
      <DialogHeader>
        <DialogTitle>Change encryption key</DialogTitle>
        <DialogDescription>
          Saved connection URIs are re-encrypted under the new key. Your workspaces and databases are untouched.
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
          {mismatch && <p className="text-xs text-destructive">Keys do not match.</p>}
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => close(id)}>Cancel</Button>
        <Button disabled={!canSubmit} onClick={submit}>Save</Button>
      </DialogFooter>
    </>
  );
}
