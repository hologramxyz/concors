import { describe, expect, it } from "vitest";
import { SAVED_ACCOUNT_KEY, parseSavedAccount, savedAccount } from "./saved-account";

const me = {
  user: {
    id: "user-1",
    name: "Ada",
    email: "ada@example.com",
    emailVerified: true,
    image: null,
    createdAt: "2026-09-07T00:00:00.000Z",
    updatedAt: "2026-09-07T00:00:00.000Z",
  },
  session: {
    id: "session-1",
    expiresAt: "2036-01-01T00:00:00.000Z",
    activeOrganizationId: "org-1",
  },
};
function memory() {
  const values = new Map<string, string>();
  return {
    values,
    get: async (key: string) => values.get(key) ?? null,
    set: async (key: string, value: string | null) => {
      if (value === null) values.delete(key);
      else values.set(key, value);
    },
  };
}

describe("saved account", () => {
  it("opens the next launch on the account the API confirmed last", async () => {
    const storage = memory();
    await savedAccount("https://api.concors.dev", storage).write(me);
    const restored = await savedAccount("https://api.concors.dev/", storage).read();
    expect(restored?.user.id).toBe("user-1");
    expect(restored?.session.activeOrganizationId).toBe("org-1");
  });
  it("is forgotten when the account is", async () => {
    const storage = memory();
    const account = savedAccount("https://api.concors.dev", storage);
    await account.write(me);
    await account.write(null);
    expect(storage.values.has(SAVED_ACCOUNT_KEY)).toBe(false);
    expect(await account.read()).toBeNull();
  });
  it("never shows an account another backend confirmed", async () => {
    const storage = memory();
    await savedAccount("https://api.concors.dev", storage).write(me);
    expect(await savedAccount("https://staging.concors.dev", storage).read()).toBeNull();
  });
  it("ignores a record it cannot trust", () => {
    const api = "https://api.concors.dev";
    expect(parseSavedAccount(api, null)).toBeNull();
    expect(parseSavedAccount(api, "{")).toBeNull();
    expect(parseSavedAccount(api, JSON.stringify({ apiUrl: api, me: { user: {} } }))).toBeNull();
  });
  it("opens without it when the device cannot be read or written", async () => {
    const broken = {
      get: () => Promise.reject(new Error("locked")),
      set: () => Promise.reject(new Error("locked")),
    };
    const account = savedAccount("https://api.concors.dev", broken);
    await expect(account.write(me)).resolves.toBeUndefined();
    expect(await account.read()).toBeNull();
  });
});
