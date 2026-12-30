import { MeSchema, type Me } from "@concors/api-client";

/**
 * The account as the API last confirmed it, kept on the device so a launch can open the project
 * and start reaching the machine at once instead of waiting for the API to answer first.
 *
 * It is what to show, never what is allowed: the saved session is still verified on every launch,
 * and a machine connection checks the account and mints its token with the API regardless. It is
 * not read without a saved session, and is forgotten with it.
 */
export const SAVED_ACCOUNT_KEY = "account.v1";

interface Storage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string | null): Promise<unknown>;
}

/** An account confirmed by one backend must never be shown for another. */
const scopeOf = (apiUrl: string) => new URL(apiUrl).href.replace(/\/$/, "");

export function parseSavedAccount(apiUrl: string, raw: string | null): Me | null {
  if (!raw) return null;
  try {
    const record = JSON.parse(raw);
    if (record?.apiUrl !== scopeOf(apiUrl)) return null;
    const me = MeSchema.safeParse(record.me);
    return me.success ? me.data : null;
  } catch {
    return null;
  }
}

export function savedAccount(apiUrl: string, storage: Storage) {
  return {
    read: async () =>
      parseSavedAccount(apiUrl, await storage.get(SAVED_ACCOUNT_KEY).catch(() => null)),
    write: (me: Me | null) =>
      storage
        .set(SAVED_ACCOUNT_KEY, me ? JSON.stringify({ apiUrl: scopeOf(apiUrl), me }) : null)
        .then(
          () => undefined,
          () => undefined,
        ),
  };
}
