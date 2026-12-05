import { describe, expect, it } from "vitest";
import { cardPath, shortenPaths } from "./card-path";

const roots = ["/Users/me/Holo Work/agent-sandbox", "/Users/me/app"];

describe("cardPath", () => {
  it("writes a path inside a workspace from the workspace's folder down", () => {
    expect(cardPath("/Users/me/Holo Work/agent-sandbox/CHECKLIST.md", roots)).toBe(
      "agent-sandbox/CHECKLIST.md",
    );
    expect(cardPath("/Users/me/app/src/index.ts", roots)).toBe("app/src/index.ts");
    expect(cardPath("/Users/me/app/", roots)).toBe("app");
  });

  it("takes the deepest workspace that holds it", () => {
    expect(cardPath("/Users/me/app/web/a.ts", [...roots, "/Users/me/app/web"])).toBe("web/a.ts");
  });

  it("leaves any other path whole", () => {
    expect(cardPath("/Users/me/application/a.ts", roots)).toBe("/Users/me/application/a.ts");
    expect(cardPath("/tmp/x.txt", roots)).toBe("/tmp/x.txt");
  });
});

describe("shortenPaths", () => {
  it("shortens workspace paths in a line, spaces in the folder included, and keeps its stop", () => {
    expect(
      shortenPaths('cd "/Users/me/Holo Work/agent-sandbox" && cat /Users/me/app/README.md.', roots),
    ).toBe('cd "agent-sandbox" && cat app/README.md.');
  });

  it("leaves other paths and words alone", () => {
    expect(shortenPaths("Check and/or fix /tmp/x.txt", roots)).toBe("Check and/or fix /tmp/x.txt");
  });
});
