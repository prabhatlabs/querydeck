import { Dialog, DialogContent } from "@querydeck/ui/components/ui/dialog";
import { AlertDialog, AlertDialogContent } from "@querydeck/ui/components/ui/alert-dialog";
import { useDialogStore } from "../store/dialog";
import { ChangePasswordDialog } from "./ChangePasswordDialog";
import { ConfirmDialog } from "./ConfirmDialog";
import { RotateEncryptionDialog } from "./RotateEncryptionDialog";
import { WorkspaceDialog } from "./WorkspaceDialog";
import { AlertInfo } from "./AlertDialog";
import { RoleScriptDialog } from "./RoleScriptDialog";
import { MongoWriteDialog } from "./MongoWriteDialog";
import { SqlWriteDialog } from "./SqlWriteDialog";
import { AddColumnDialog } from "./AddColumnDialog";
import { EditColumnDialog } from "./EditColumnDialog";
import { CreateTableDialog } from "./CreateTableDialog";
import { CreateCollectionDialog } from "./CreateCollectionDialog";
import { OpenViewDialog } from "./OpenViewDialog";
import { SaveViewDialog } from "./SaveViewDialog";
import { ShareViewDialog } from "./ShareViewDialog";
import { HelpSearchDialog } from "./HelpSearchDialog";
import { DeleteLogsDialog } from "./DeleteLogsDialog";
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
          dialog.type === "helpSearch"
            ? "flex min-h-[320px] max-h-[80dvh] flex-col overflow-hidden sm:max-w-xl"
            : dialog.type === "shareView"
              ? "flex min-h-[400px] max-h-[80dvh] flex-col overflow-y-auto"
              : dialog.type === "openView"
                ? "flex min-h-[280px] max-h-[80dvh] flex-col sm:max-w-lg"
                : dialog.type === "saveView"
                  ? "max-h-[85dvh] overflow-y-auto sm:max-w-lg"
                  : dialog.type === "roleScript" ||
                      dialog.type === "mongoWrite" ||
                      dialog.type === "sqlWrite" ||
                      dialog.type === "sqlCreateTable"
                    ? "sm:max-w-2xl"
                    : undefined
        }
      >
        {dialog.type === "newWorkspace" && <WorkspaceDialog id={dialog.id} payload={undefined} />}
        {dialog.type === "editWorkspace" && <WorkspaceDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "confirm" && <ConfirmDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "rotateEncryption" && <RotateEncryptionDialog id={dialog.id} />}
        {dialog.type === "roleScript" && <RoleScriptDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "mongoWrite" && <MongoWriteDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "sqlWrite" && <SqlWriteDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "sqlAddColumn" && <AddColumnDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "sqlEditColumn" && <EditColumnDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "sqlCreateTable" && <CreateTableDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "mongoCreateCollection" && <CreateCollectionDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "openView" && <OpenViewDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "saveView" && <SaveViewDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "shareView" && <ShareViewDialog id={dialog.id} payload={dialog.payload} />}
        {dialog.type === "helpSearch" && <HelpSearchDialog id={dialog.id} />}
        {dialog.type === "deleteLogs" && <DeleteLogsDialog id={dialog.id} />}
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
