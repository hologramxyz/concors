import { createApiClient } from "@concors/api-client";

import { env } from "@/config/env";
import { isTauri, sessionKeychain } from "@/tauri";

import { keychainTokenStore, webStorageTokenStore } from "./token-store.ts";

/**
 * The packaged app keeps the session token in the system keychain; the browser build (and the
 * browser acceptance tests) in webview storage, as there is no keychain to reach.
 */
const tokenStore = isTauri() ? keychainTokenStore(sessionKeychain) : webStorageTokenStore();

/** The one control-plane client of the app. `env.apiUrl` is public build-time configuration. */
export const api = createApiClient({ baseUrl: env.apiUrl, tokenStore });

/** The mobile build supplies an opaque host scope instead of a renderer token store. */
export function getApiCacheScope() {
  return api.tokens.get();
}
