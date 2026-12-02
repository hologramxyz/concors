import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";

/*
 * Wrapper around `src-tauri/src/session_token.rs`: the account session token in the system's
 * credential store. Both calls reject when there is no usable store (Linux without a Secret
 * Service); `auth/token-store.ts` decides what to do then.
 */
export const sessionKeychain = {
  read: async (): Promise<string | null> =>
    z
      .string()
      .nullable()
      .parse(await invoke("session_token")) || null,
  write: async (token: string | null): Promise<void> => {
    await invoke("store_session_token", { token });
  },
} as const;
