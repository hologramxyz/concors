import { describe, expect, it } from "vitest";

import { DEMO_POLICY, DEMO_SANDBOX, demoDataUrl, staticDemo } from "./static-demo";

const page = "<h1>Café ✓</h1><script>1</script>";
const data = btoa(String.fromCharCode(...new TextEncoder().encode(page)));

describe("interactive demos in the external browser", () => {
  it("puts the policy inside a page framed from a data: address", () => {
    const inner = atob(demoDataUrl(data).replace("data:text/html;base64,", ""));
    expect(inner).toContain(`content="${DEMO_POLICY}"`);
    expect(inner.endsWith(atob(data))).toBe(true);
  });

  it("restricts the wrapper to data frames and withholds same origin, popups and top navigation", () => {
    expect(DEMO_POLICY).toContain("default-src 'none'");
    expect(DEMO_POLICY).toContain("form-action 'none'");
    expect(DEMO_POLICY).not.toMatch(/connect-src|https?:/);
    expect(DEMO_SANDBOX.split(" ").sort()).toEqual(["allow-forms", "allow-scripts"]);
    expect(staticDemo(data)).toContain("frame-src data:");
    expect(staticDemo(data)).toContain(`sandbox="${DEMO_SANDBOX}"`);
  });
});
