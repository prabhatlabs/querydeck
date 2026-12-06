import { Dialog, DialogContent } from "@querydeck/ui/components/ui/dialog";
import { AlertDialog, AlertDialogContent } from "@querydeck/ui/components/ui/alert-dialog";
import { useDialogStore } from "../store/dialog";
import { ChangePasswordDialog } from "./ChangePasswordDialog";
import { ConfirmDialog } from "./ConfirmDialog";
import { RotateEncryptionDialog } from "./RotateEncryptionDialog";
import { WorkspaceDialog } from "./WorkspaceDialog";
import { NewAgentDialog } from "./NewAgentDialog";
import { AlertInfo } from "./AlertDialog";
import { RoleScriptDialog } from "./RoleScriptDialog";
import { MongoWriteDialog } from "./MongoWriteDialog";
import { SqlWriteDialog } from "./SqlWriteDialog";
import { AddColumnDialog } from "./AddColumnDialog";
import { RenameColumnDialog } from "./RenameColumnDialog";
import type { OpenDialog } from "./types";

// Each stack entry renders its OWN root so dialog kinds never share a container.
function DialogEntry({ dialog }: { dialog: OpenDialog }) {
  const close = useDialogStore((s) => s.close);

  if (dialog.type === "alert") {
    return (
      <AlertDialog
        open
        onOpenChange={(isOpen) => {
          if (!isOpen) close(dialog.id);
        }}
      >
        <AlertDialogContent>
          <AlertInfo payload={dialog.payload} />
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  if (dialog.type === "changePassword") {
    const force = !!dialog.payload?.force;
    return (
      <Dialog
        open
        onOpenChange={(isOpen) => {
          if (!isOpen && !force) close(dialog.id);
        }}
      >
        <DialogContent
          showCloseButton={!force}
          onEscapeKeyDown={force ? (e) => e.preventDefault() : undefined}
          onInteractOutside={force ? (e) => e.preventDefault() : undefined}
        >
          <ChangePasswordDialog id={dialog.id} payload={dialog.payload ?? {}} />
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(isOpen) => {
        if (!isOpen) close(dialog.id);
      }}
    >
      <DialogContent
        className={
          dialog.type === "roleScript" || dialog.type === "mongoWrite" || dialog.type === "sqlWrite"
            ? "sm:max-w-2xl"
            : undefined
        }
      >
        {dialog.type === "newWorkspace" && <WorkspaceDialog id={dialog.id} payload={undefined} />}
        {dialog.type === "newAgent" && <NewAgentDialog id={dialog.id} />}
        {dialog.type === "editWorkspace" && <WorkspaceDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "confirm" && <ConfirmDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "rotateEncryption" && <RotateEncryptionDialog id={dialog.id} />}
        {dialog.type === "roleScript" && <RoleScriptDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "mongoWrite" && <MongoWriteDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "sqlWrite" && <SqlWriteDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "sqlAddColumn" && <AddColumnDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "sqlRenameColumn" && <RenameColumnDialog id={dialog.id} payload={dialog.payload} />}
      </DialogContent>
    </Dialog>
  );
}

export function DialogHost() {
  const stack = useDialogStore((s) => s.stack);
  return (
    <>
      {stack.map((d) => (
        <DialogEntry key={d.id} dialog={d} />
      ))}
    </>
  );
}
