// Shared provider status for connection and scene controls.
import { create } from "zustand";
import { disconnectLlm, getLlmStatus, type LlmStatus } from "../net/api";
import { connectionError } from "../net/oauth";

interface Connection {
  status: LlmStatus | null;
  loading: boolean;
  error: string;
  refresh(): Promise<void>;
  disconnect(): Promise<void>;
}
let revision = 0;
export const llm = create<Connection>((set, get) => ({
  status: null,
  loading: true,
  error: "",
  async refresh() {
    const id = ++revision;
    set({ loading: true, error: "" });
    try {
      const status = await getLlmStatus();
      if (id === revision) set({ status, loading: false });
    } catch (e) {
      if (id === revision)
        set({ status: null, loading: false, error: connectionError(e) });
    }
  },
  async disconnect() {
    ++revision;
    set({ loading: true, error: "" });
    try {
      await disconnectLlm();
      await get().refresh();
    } catch (e) {
      set({ loading: false, error: connectionError(e) });
    }
  },
}));
