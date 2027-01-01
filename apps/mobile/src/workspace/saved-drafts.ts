import { MobileDraftKeySchema, MobileDraftValueSchema } from "@concors/client-core";
import { z } from "zod";

/**
 * Unsent chat drafts the renderer asks the host to keep, so a page reload brings them back. One
 * account's at a time: signing in as someone else starts from none. The host never reads a draft;
 * the renderer names each by machine and chat, which is what keeps every draft in its own chat.
 */
export const SAVED_DRAFTS_KEY = "drafts.v1";
/** Enough for the chats someone is in the middle of; the one written longest ago goes first. */
const LIMIT = 40;

const StoredSchema = z.object({
  account: z.string(),
  drafts: z.record(MobileDraftKeySchema, MobileDraftValueSchema),
});
export type SavedDrafts = z.infer<typeof StoredSchema>["drafts"];

export function parseSavedDrafts(raw: string | null, account: string): SavedDrafts {
  if (!raw) return {};
  try {
    const parsed = StoredSchema.safeParse(JSON.parse(raw));
    return parsed.success && parsed.data.account === account ? parsed.data.drafts : {};
  } catch {
    return {};
  }
}

/** Saves `value` as the newest draft, or forgets the draft for `key` when it is null. */
export function saveDraft(drafts: SavedDrafts, key: string, value: string | null): SavedDrafts {
  const entries = Object.entries(drafts).filter(([existing]) => existing !== key);
  if (value !== null) entries.push([key, value]);
  return Object.fromEntries(entries.slice(-LIMIT));
}

/** What goes to storage: nothing at all once the last draft is sent or cleared. */
export function serializeSavedDrafts(drafts: SavedDrafts, account: string): string | null {
  return Object.keys(drafts).length ? JSON.stringify({ account, drafts }) : null;
}
