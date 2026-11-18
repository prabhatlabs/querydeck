import type { MongoWriteOp } from "@dbhub/types";

export const DIALOGS = ["newWorkspace", "editWorkspace", "confirm", "changePassword", "rotateEncryption", "alert", "roleScript", "mongoWrite"] as const;

export type DialogType = (typeof DIALOGS)[number];

export type DialogPayloadMap = {
  newWorkspace: undefined;
  editWorkspace: { workspaceId: string };
  confirm: {
    title: string;
    description?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    destructive?: boolean;
    onConfirm: () => void | Promise<void>;
  };
  changePassword: { force?: boolean };
  rotateEncryption: undefined;
  alert: { title: string; description?: string; okLabel?: string };
  roleScript: { workspaceId: string };
  mongoWrite: {
    workspaceId: string;
    db: string;
    collection: string;
    op: MongoWriteOp;
    /** Called after a successful write so the caller can refresh find/count. */
    onSuccess?: () => void;
  };
};

// Discriminated union so DialogHost can narrow payload by type.
export type OpenDialog = {
  [T in DialogType]: { id: string; type: T; payload: DialogPayloadMap[T] };
}[DialogType];