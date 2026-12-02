import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

/*
 * Whether a CLI is signed in under one credential home, without asking the CLI. Used for each
 * person's own login on a shared machine (registry `personSignedIn`), so it only ever looks at that
 * person's home: a sign-in in the machine's default home, or another person's, never counts.
 *
 * Codex keeps its sign-in in `auth.json` everywhere. Claude Code keeps it in `.credentials.json`
 * on Linux and Windows, and on macOS in the login keychain instead (the file only when the
 * keychain cannot be used). Its keychain item is a generic password whose service is
 * "Claude Code-credentials", plus `-<first 8 hex digits of sha256(config dir)>` whenever
 * CLAUDE_CONFIG_DIR is set, which it always is for a person's home. That is what Claude Code 2.x
 * names it (`getMacOsKeychainStorageServiceName`), so each config dir has an item of its own.
 */

export interface SignedInWorld {
  readonly platform: NodeJS.Platform;
  exists(path: string): boolean;
  /** Whether the login keychain has a generic password for this service (macOS only). */
  keychainHas(service: string): boolean;
}

/** The keychain service Claude Code stores a config dir's sign-in under on macOS. */
export function claudeKeychainService(configDir: string): string {
  const hash = createHash("sha256").update(configDir.normalize("NFC")).digest("hex").slice(0, 8);
  return `Claude Code-credentials-${hash}`;
}

export function signedInAt(engine: string, home: string, world: SignedInWorld): boolean {
  if (engine !== "claude") return world.exists(join(home, "auth.json"));
  if (world.exists(join(home, ".credentials.json"))) return true;
  return world.platform === "darwin" && world.keychainHas(claudeKeychainService(home));
}

/**
 * Looks the item up by service without reading its secret, so macOS shows no keychain prompt.
 * A missing `security` tool, a locked keychain or a slow answer all count as not signed in.
 */
function keychainHas(service: string): boolean {
  const result = spawnSync("/usr/bin/security", ["find-generic-password", "-s", service], {
    stdio: "ignore",
    timeout: 5_000,
  });
  return result.status === 0;
}

export const systemSignedInWorld: SignedInWorld = {
  platform: process.platform,
  exists: existsSync,
  keychainHas,
};
