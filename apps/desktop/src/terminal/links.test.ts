import { describe, expect, it } from "vitest";

import { openableLink } from "./links";

describe("terminal links", () => {
  it("opens only web addresses", () => {
    expect(
      openableLink(
        "https://ujasntkfphywizsdaapi.supabase.co/auth/v1/oauth/authorize?client_id=5693fc50&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback",
      ),
    ).toBe(true);
    expect(openableLink("http://localhost:3000/")).toBe(true);
    for (const uri of [
      "file:///etc/passwd",
      "javascript:alert(1)",
      "vscode://open",
      "not a url",
      "",
    ])
      expect(openableLink(uri)).toBe(false);
  });
});
