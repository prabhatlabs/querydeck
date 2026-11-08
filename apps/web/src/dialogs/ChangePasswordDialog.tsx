import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { authApi } from "../lib/auth";
import { Button } from "@dbhub/ui/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@dbhub/ui/components/ui/dialog";
import { Input } from "@dbhub/ui/components/ui/input";
import { Label } from "@dbhub/ui/components/ui/label";
import { useDialogStore } from "../store/dialog";

export function ChangePasswordDialog({ id, payload }: { id: string; payload: { force?: boolean } }) {
  const qc = useQueryClient();
  const close = useDialogStore((s) => s.close);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const force = !!payload.force;
  const mut = useMutation({
    mutationFn: () => authApi.changePassword(current, next),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["auth-me"] }); qc.invalidateQueries({ queryKey: ["auth-status"] }); close(id); },
  });
  const mismatch = confirm && next !== confirm;
  const canSubmit = current && next.length >= 8 && !mismatch && !mut.isPending;

  return (
    <>
      <DialogHeader>
        <DialogTitle>Change password</DialogTitle>
        {force && <DialogDescription>You logged in with the default password — please change it now.</DialogDescription>}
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
          {mismatch && <p className="text-xs text-destructive">Passwords do not match.</p>}
        </div>
        {mut.error && <p className="text-sm text-destructive">{String((mut.error as Error).message)}</p>}
      </div>
      <DialogFooter>
        {!force && <Button variant="outline" onClick={() => close(id)}>Cancel</Button>}
        <Button disabled={!canSubmit} onClick={() => mut.mutate()}>Save</Button>
      </DialogFooter>
    </>
  );
}
