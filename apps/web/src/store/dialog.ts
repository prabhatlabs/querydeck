import { create } from "zustand";
import type { DialogPayloadMap, DialogType, OpenDialog } from "../dialogs/types";

type DialogState = {
  stack: OpenDialog[];
  open: <T extends DialogType>(type: T, payload?: DialogPayloadMap[T]) => string;
  close: (id: string) => void;
};

export const useDialogStore = create<DialogState>((set) => ({
  stack: [],
  open: (type, payload) => {
    const id = crypto.randomUUID();
    set((s) => ({ stack: [...s.stack, { id, type, payload } as OpenDialog] }));
    return id;
  },
  close: (id) => set((s) => ({ stack: s.stack.filter((d) => d.id !== id) })),
}));
