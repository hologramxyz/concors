import { createHash } from "node:crypto";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { claudeKeychainService, signedInAt, type SignedInWorld } from "./signed-in.ts";

const DASHK = "/data/accounts/claude/person-aaa";
const SIMONE = "/data/accounts/claude/person-bbb";

function world(platform: NodeJS.Platform, files: string[], items: string[]) {
  const asked: string[] = [];
  const value: SignedInWorld = {
    platform,
    exists: (path) => files.includes(path),
    keychainHas: (service) => {
      asked.push(service);
      return items.includes(service);
    },
  };
  return { value, asked };
}

describe("claudeKeychainService", () => {
  it("names the item after the config dir the way Claude Code does", () => {
    const hash = createHash("sha256").update(DASHK).digest("hex").slice(0, 8);
    expect(claudeKeychainService(DASHK)).toBe(`Claude Code-credentials-${hash}`);
    expect(claudeKeychainService(DASHK)).not.toBe(claudeKeychainService(SIMONE));
  });
});

describe("signedInAt", () => {
  it("finds a Claude sign-in in the keychain on macOS, for that person's home only", () => {
    const mac = world("darwin", [], [claudeKeychainService(DASHK)]);
    expect(signedInAt("claude", DASHK, mac.value)).toBe(true);
    expect(signedInAt("claude", SIMONE, mac.value)).toBe(false);
    expect(mac.asked).toEqual([claudeKeychainService(DASHK), claudeKeychainService(SIMONE)]);
  });

  it("never counts the machine's default Claude login for a person", () => {
    const mac = world("darwin", [], ["Claude Code-credentials"]);
    expect(signedInAt("claude", DASHK, mac.value)).toBe(false);
  });

  it("still reads the credentials file on macOS when the keychain was not used", () => {
    const mac = world("darwin", [join(DASHK, ".credentials.json")], []);
    expect(signedInAt("claude", DASHK, mac.value)).toBe(true);
    expect(mac.asked).toEqual([]);
  });

  it("reads only the credentials file on Linux and Windows, never a keychain", () => {
    for (const platform of ["linux", "win32"] as const) {
      const other = world(
        platform,
        [join(DASHK, ".credentials.json")],
        [claudeKeychainService(SIMONE)],
      );
      expect(signedInAt("claude", DASHK, other.value)).toBe(true);
      expect(signedInAt("claude", SIMONE, other.value)).toBe(false);
      expect(other.asked).toEqual([]);
    }
  });

  it("reads Codex's auth.json on every system", () => {
    const home = "/data/accounts/codex/person-aaa";
    for (const platform of ["darwin", "linux"] as const) {
      const each = world(platform, [join(home, "auth.json")], []);
      expect(signedInAt("codex", home, each.value)).toBe(true);
      expect(signedInAt("codex", "/data/accounts/codex/person-bbb", each.value)).toBe(false);
      expect(each.asked).toEqual([]);
    }
  });
});
