import { useState } from "react";
import { toast } from "sonner";
import { StateMessage } from "@querydeck/ui";
import { Button } from "@querydeck/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@querydeck/ui/components/ui/dialog";
import { Input } from "@querydeck/ui/components/ui/input";
import { Label } from "@querydeck/ui/components/ui/label";
import { useDialogStore } from "../store/dialog";
import { useAuthStore } from "../store/auth";

export function ChangePasswordDialog({ id, payload }: { id: string; payload: { force?: boolean } }) {
  const changePassword = useAuthStore((s) => s.changePassword);
  const close = useDialogStore((s) => s.close);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const force = !!payload.force;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setPending(true);
    setError(null);
    try {
      await changePassword(current, next);
      toast.success("Password changed");
      close(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to change password");
    } finally {
      setPending(false);
    }
  };
  const mismatch = confirm && next !== confirm;
  const canSubmit = current && next.length >= 8 && !mismatch && !pending;

  return (
    <>
      <DialogHeader>
        <DialogTitle>Change password</DialogTitle>
        {force && (
          <DialogDescription>You logged in with the default password — please change it now.</DialogDescription>
        )}
      </DialogHeader>
      <div className="space-y-3">
        <div className="space-y-2">
          <Label htmlFor="cp-current">Current password</Label>
          <Input id="cp-current" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="cp-next">New password (8+ chars)</Label>
          <Input id="cp-next" type="password" value={next} onChange={(e) => setNext(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="cp-confirm">Confirm new password</Label>
          <Input id="cp-confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          {mismatch && (
            <StateMessage variant="error" boxed={false} title="Passwords do not match." className="text-xs" />
          )}
        </div>
        {error && <StateMessage variant="error" boxed={false} title={error} />}
      </div>
      <DialogFooter>
        {!force && (
          <Button variant="outline" onClick={() => close(id)}>
            Cancel
          </Button>
        )}
        <Button disabled={!canSubmit} onClick={submit}>
          Save
        </Button>
      </DialogFooter>
    </>
  );
}
