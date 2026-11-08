import { create } from "zustand";
import { api } from "../lib/api";
import type { WorkspacePublic } from "@dbhub/types";

interface WsState { list: WorkspacePublic[]; load: () => Promise<void> }
export const useWorkspacesStore = create<WsState>((set) => ({
  list: [],
  load: async () => { set({ list: await api.workspaces() }); },
}));

export function useWorkspaces(): WorkspacePublic[] {
  const store = useWorkspacesStore();
  if (!store.list.length) void store.load();
  return store.list;
}
