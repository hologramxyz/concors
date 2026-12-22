import { describe, expect, it } from "vitest";

import { DEMO_POLICY, DEMO_SANDBOX, demoDataUrl, demoText, staticDemo } from "./static-demo";

const page = "<h1>Café ✓</h1><script>1</script>";
const data = btoa(String.fromCharCode(...new TextEncoder().encode(page)));

describe("attached pages", () => {
  it("reads the page as UTF-8 for the desktop frame, which serves it under the policy", () => {
    expect(demoText(data)).toBe(page);
  });

  it("puts the policy inside a page framed from a data: address", () => {
    const inner = atob(demoDataUrl(data).replace("data:text/html;base64,", ""));
    expect(inner).toContain(`content="${DEMO_POLICY}"`);
    expect(inner.endsWith(atob(data))).toBe(true);
  });

  it("never lets a page out of its frame: no network, same origin, popups or top navigation", () => {
    expect(DEMO_POLICY).toContain("default-src 'none'");
    expect(DEMO_POLICY).toContain("form-action 'none'");
    expect(DEMO_POLICY).not.toMatch(/connect-src|https?:/);
    expect(DEMO_SANDBOX.split(" ").sort()).toEqual(["allow-forms", "allow-scripts"]);
    expect(staticDemo(data)).toContain(`sandbox="${DEMO_SANDBOX}"`);
  });
});
