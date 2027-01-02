import type { DraftStorage } from "@/agents/draft-storage";

/** What the host accepts for one draft (MobileDraftValueSchema); a larger one stays in memory. */
const LIMIT = 64 * 1024;

/**
 * Keeps unsent chat drafts with the phone's host, as its renderer has no localStorage to keep them
 * in like desktop does. The host's copy is read once per account, when the first chat asks: after
 * that this page is the one writing, so its own values are the current ones.
 */
export function hostDraftStorage(
  host: () => { scope: string; drafts?: Record<string, string> | undefined } | null,
  save: (key: string, value: string | null) => void,
): DraftStorage {
  let scope: string | null = null;
  let values = new Map<string, string>();
  let merged = false;
  const current = () => {
    const state = host();
    if (!state) return values;
    if (state.scope !== scope) {
      scope = state.scope;
      values = new Map();
      merged = false;
    }
    if (!merged && state.drafts) {
      merged = true;
      // Anything typed before the host's copy arrived is newer than it.
      for (const [key, value] of Object.entries(state.drafts))
        if (!values.has(key)) values.set(key, value);
    }
    return values;
  };
  return {
    getItem: (key) => current().get(key) ?? null,
    setItem(key, value) {
      if (value.length > LIMIT) {
        // An older saved copy would otherwise come back in place of this one.
        this.removeItem(key);
        throw new Error("Draft too large to keep");
      }
      current().set(key, value);
      save(key, value);
    },
    removeItem(key) {
      if (current().delete(key)) save(key, null);
    },
  };
}
