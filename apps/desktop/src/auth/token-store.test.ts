import { describe, expect, it, vi } from "vitest";

import {
  keychainTokenStore,
  SESSION_TOKEN_STORAGE_KEY as KEY,
  webStorageTokenStore,
  type SessionKeychain,
} from "./token-store.ts";

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(initial));
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => void values.delete(key),
    setItem: (key, value) => void values.set(key, value),
  };
}

/** A keychain in memory; `broken` makes every call reject, as with no Secret Service. */
function fakeKeychain(initial: string | null = null, broken = { read: false, write: false }) {
  let saved = initial;
  const keychain = {
    read: vi.fn(async () => {
      if (broken.read) throw new Error("No credential store is available on this computer");
      return saved;
    }),
    write: vi.fn(async (token: string | null) => {
      if (broken.write) throw new Error("The credential store is locked");
      saved = token;
    }),
  } satisfies SessionKeychain;
  return { keychain, saved: () => saved, broken };
}

const quiet = () => undefined;

describe("keychainTokenStore", () => {
  it("reads the saved token from the keychain before reporting ready", async () => {
    const { keychain } = fakeKeychain("tok-1");
    const store = keychainTokenStore(keychain, memoryStorage(), KEY, quiet);
    expect(store.get()).toBeNull();
    expect(store.where).toBe("loading");
    await store.ready();
    expect(store.get()).toBe("tok-1");
    expect(store.where).toBe("keychain");
  });

  it("saves sign-ins to the keychain only, and deletes the entry on sign-out", async () => {
    const storage = memoryStorage();
    const { keychain, saved } = fakeKeychain();
    const store = keychainTokenStore(keychain, storage, KEY, quiet);
    await store.ready();
    store.set("tok-2");
    expect(store.get()).toBe("tok-2");
    await store.flush();
    expect(saved()).toBe("tok-2");
    expect(storage.getItem(KEY)).toBeNull();

    store.set(null);
    await store.flush();
    expect(store.get()).toBeNull();
    expect(saved()).toBeNull();
    expect(keychain.write).toHaveBeenLastCalledWith(null);
  });

  it("moves a token from webview storage into the keychain once, then removes it", async () => {
    const storage = memoryStorage({ [KEY]: "old" });
    const { keychain, saved } = fakeKeychain();
    const store = keychainTokenStore(keychain, storage, KEY, quiet);
    await store.flush();
    expect(store.get()).toBe("old");
    expect(saved()).toBe("old");
    expect(storage.getItem(KEY)).toBeNull();

    // The next launch finds nothing left to move.
    const next = keychainTokenStore(keychain, storage, KEY, quiet);
    await next.flush();
    expect(next.get()).toBe("old");
    expect(keychain.write).toHaveBeenCalledTimes(1);
  });

  it("prefers the webview's token over an older one in the keychain", async () => {
    // Left there when the keychain refused a write on an earlier launch: it is the newer one.
    const storage = memoryStorage({ [KEY]: "newer" });
    const { keychain, saved } = fakeKeychain("older");
    const store = keychainTokenStore(keychain, storage, KEY, quiet);
    await store.flush();
    expect(store.get()).toBe("newer");
    expect(saved()).toBe("newer");
    expect(storage.getItem(KEY)).toBeNull();
  });

  it("keeps the token in webview storage when the keychain cannot be moved into", async () => {
    const storage = memoryStorage({ [KEY]: "old" });
    const { keychain } = fakeKeychain(null, { read: false, write: true });
    const warn = vi.fn();
    const store = keychainTokenStore(keychain, storage, KEY, warn);
    await store.flush();
    expect(store.get()).toBe("old");
    expect(storage.getItem(KEY)).toBe("old");
    expect(warn).toHaveBeenCalledOnce();
  });

  it("falls back to webview storage for the whole launch when there is no keychain", async () => {
    const storage = memoryStorage({ [KEY]: "old" });
    const { keychain } = fakeKeychain(null, { read: true, write: true });
    const warn = vi.fn();
    const store = keychainTokenStore(keychain, storage, KEY, warn);
    await store.ready();
    expect(store.where).toBe("web-storage");
    expect(store.get()).toBe("old");
    expect(warn).toHaveBeenCalledOnce();

    store.set("tok-3");
    expect(storage.getItem(KEY)).toBe("tok-3");
    store.set(null);
    expect(storage.getItem(KEY)).toBeNull();
    // Nothing more is tried against a keychain that is not there.
    await store.flush();
    expect(keychain.write).not.toHaveBeenCalled();
  });

  it("keeps a token in webview storage when the keychain refuses one write, and moves it later", async () => {
    const storage = memoryStorage();
    const state = fakeKeychain();
    const store = keychainTokenStore(state.keychain, storage, KEY, quiet);
    await store.ready();
    state.broken.write = true;
    store.set("tok-4");
    await store.flush();
    expect(store.get()).toBe("tok-4");
    expect(storage.getItem(KEY)).toBe("tok-4");

    state.broken.write = false;
    const next = keychainTokenStore(state.keychain, storage, KEY, quiet);
    await next.flush();
    expect(next.get()).toBe("tok-4");
    expect(state.saved()).toBe("tok-4");
    expect(storage.getItem(KEY)).toBeNull();
  });

  it("clears webview storage on sign-out even when the keychain refuses the delete", async () => {
    const storage = memoryStorage();
    const state = fakeKeychain("tok-5");
    const store = keychainTokenStore(state.keychain, storage, KEY, quiet);
    await store.ready();
    state.broken.write = true;
    store.set(null);
    await store.flush();
    expect(store.get()).toBeNull();
    expect(storage.getItem(KEY)).toBeNull();
  });

  it("lets a sign-in made while loading win over what was saved", async () => {
    const storage = memoryStorage({ [KEY]: "old" });
    const { keychain, saved } = fakeKeychain("saved");
    const store = keychainTokenStore(keychain, storage, KEY, quiet);
    store.set("fresh");
    await store.flush();
    expect(store.get()).toBe("fresh");
    expect(saved()).toBe("fresh");
    expect(storage.getItem(KEY)).toBeNull();
  });

  it("writes in order, so the last sign-in or sign-out wins", async () => {
    const { keychain, saved } = fakeKeychain();
    const store = keychainTokenStore(keychain, memoryStorage(), KEY, quiet);
    await store.ready();
    store.set("a");
    store.set(null);
    store.set("b");
    await store.flush();
    expect(keychain.write.mock.calls.map(([token]) => token)).toEqual(["a", null, "b"]);
    expect(saved()).toBe("b");
  });
});

describe("webStorageTokenStore", () => {
  it("keeps the token in webview storage, or in memory without any", () => {
    const storage = memoryStorage();
    const store = webStorageTokenStore(storage);
    store.set("tok");
    expect(storage.getItem(KEY)).toBe("tok");
    expect(store.get()).toBe("tok");
    const memory = webStorageTokenStore(null);
    memory.set("tok");
    expect(memory.get()).toBe("tok");
  });
});

describe("the app's store", () => {
  it("uses the keychain in the packaged app and webview storage in a browser", async () => {
    vi.resetModules();
    const sessionKeychain = { read: vi.fn(async () => "from-keychain"), write: vi.fn() };
    vi.doMock("@/tauri", () => ({ isTauri: () => true, sessionKeychain }));
    const packaged = await import("./api.ts");
    await packaged.api.tokens.ready?.();
    expect(packaged.api.tokens.get()).toBe("from-keychain");

    vi.resetModules();
    vi.doMock("@/tauri", () => ({ isTauri: () => false, sessionKeychain }));
    const browser = await import("./api.ts");
    expect(browser.api.tokens.ready).toBeUndefined();
    expect(sessionKeychain.read).toHaveBeenCalledOnce();
    vi.doUnmock("@/tauri");
  });
});
