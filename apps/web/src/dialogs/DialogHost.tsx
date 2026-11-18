import { Dialog, DialogContent } from "@dbhub/ui/components/ui/dialog";
import { useDialogStore } from "../store/dialog";
import { ChangePasswordDialog } from "./ChangePasswordDialog";
import { ConfirmDialog } from "./ConfirmDialog";
import { RotateEncryptionDialog } from "./RotateEncryptionDialog";
import { WorkspaceDialog } from "./WorkspaceDialog";
import type { DialogPayloadMap } from "./types";

export function DialogHost() {
  const stack = useDialogStore((s) => s.stack);
  const close = useDialogStore((s) => s.close);

  return (
    <>
      {stack.map((d) => (
        <Dialog key={d.id} open onOpenChange={(isOpen) => { if (!isOpen) close(d.id); }}>
          <DialogContent>
            {d.type === "newWorkspace" && <WorkspaceDialog id={d.id} payload={undefined} />}
            {d.type === "editWorkspace" && <WorkspaceDialog id={d.id} payload={d.payload as DialogPayloadMap["editWorkspace"]} />}
            {d.type === "confirm" && <ConfirmDialog id={d.id} payload={d.payload as DialogPayloadMap["confirm"]} />}
            {d.type === "changePassword" && <ChangePasswordDialog id={d.id} payload={(d.payload as DialogPayloadMap["changePassword"]) ?? {}} />}
            {d.type === "rotateEncryption" && <RotateEncryptionDialog id={d.id} />}
          </DialogContent>
        </Dialog>
      ))}
    </>
  );
}
