import type { TokenStore } from "@concors/api-client";

export const SESSION_TOKEN_STORAGE_KEY = "concors.auth.session-token.v1";

/**
 * Keeps the control-plane session token in webview storage so the user stays signed in across
 * launches. Falls back to memory when storage is unavailable (restrictive webview, private mode).
 *
 * The browser build's store. The packaged app keeps the token in the system keychain
 * (`keychainTokenStore`) and uses this only when the keychain cannot be reached.
 */
export function webStorageTokenStore(
  storage: Storage | null = defaultStorage(),
  key: string = SESSION_TOKEN_STORAGE_KEY,
): TokenStore {
  let memory: string | null = null;
  return {
    get: () => {
      if (storage === null) return memory;
      try {
        return storage.getItem(key);
      } catch {
        return memory;
      }
    },
    set: (token) => {
      memory = token;
      if (storage === null) return;
      try {
        if (token === null) storage.removeItem(key);
        else storage.setItem(key, token);
      } catch {
        // Storage may refuse writes (quota, private mode); the in-memory copy still works this session.
      }
    },
  };
}

/** The system keychain entry the packaged app keeps the token in (`@/tauri` `sessionKeychain`). */
export interface SessionKeychain {
  read(): Promise<string | null>;
  /** Saves the token, or deletes the saved one for `null`. */
  write(token: string | null): Promise<void>;
}

export interface KeychainTokenStore extends TokenStore {
  ready(): Promise<void>;
  /** Resolves once every write so far has reached the keychain or its fallback. For tests. */
  flush(): Promise<void>;
  /** Where the token is kept, once `ready` has resolved. */
  readonly where: "keychain" | "web-storage" | "loading";
}

/**
 * Keeps the session token in the system keychain (macOS Keychain, Windows Credential Manager,
 * Linux Secret Service), where other programs cannot simply read it from the webview's files.
 *
 * The keychain is asynchronous and the API client's store is not, so the token is read once into
 * memory (`ready`) and writes go out in order behind it, the last one winning.
 *
 * - **Moving in.** A token found in webview storage (from a version before this store, or saved
 *   there because the keychain refused it last time) is written to the keychain and then removed
 *   from webview storage. It wins over what the keychain holds, being the newer of the two.
 * - **No keychain.** When the keychain cannot be read at all (Linux without a Secret Service, for
 *   one), this launch keeps the token in webview storage exactly as the browser build does, so
 *   signing in still works. A single write the keychain refuses later lands in webview storage too,
 *   and moves in on the next launch.
 */
export function keychainTokenStore(
  keychain: SessionKeychain,
  storage: Storage | null = defaultStorage(),
  key: string = SESSION_TOKEN_STORAGE_KEY,
  warn: (message: string, cause: unknown) => void = (message, cause) =>
    console.warn(message, cause),
): KeychainTokenStore {
  const fallback = webStorageTokenStore(storage, key);
  let where: KeychainTokenStore["where"] = "loading";
  let token: string | null = null;
  // A sign-in or sign-out that happened while loading is newer than anything saved.
  let changed = false;
  let writes: Promise<void> = Promise.resolve();

  const save = (next: string | null) => {
    writes = writes.then(async () => {
      try {
        await keychain.write(next);
        // Whatever webview storage still holds is now older than the keychain.
        fallback.set(null);
      } catch (cause) {
        warn("Could not save the session in the system keychain; keeping it in app storage", cause);
        fallback.set(next);
      }
    });
  };

  const loading = (async () => {
    const legacy = fallback.get();
    let saved: string | null;
    try {
      saved = await keychain.read();
    } catch (cause) {
      warn("The system keychain is unavailable; keeping the session in app storage", cause);
      where = "web-storage";
      if (!changed) token = legacy;
      // Anything set while loading went to the keychain queue; keep it where this launch reads.
      else fallback.set(token);
      return;
    }
    where = "keychain";
    if (changed) return;
    token = legacy ?? saved;
    if (legacy !== null) save(legacy);
  })();

  return {
    get: () => (where === "web-storage" ? fallback.get() : token),
    set: (next) => {
      token = next;
      if (where === "web-storage") {
        fallback.set(next);
        return;
      }
      changed = true;
      save(next);
    },
    ready: () => loading,
    flush: async () => {
      await loading;
      await writes;
    },
    get where() {
      return where;
    },
  };
}

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
