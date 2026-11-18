export const DIALOGS = ["newWorkspace", "editWorkspace", "confirm", "changePassword", "rotateEncryption"] as const;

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
};

export type OpenDialog = {
  id: string;
  type: DialogType;
  payload?: DialogPayloadMap[DialogType];
};
