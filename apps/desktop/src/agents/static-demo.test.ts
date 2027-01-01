import { describe, expect, it } from "vitest";

import {
  DEMO_POLICY,
  DEMO_SANDBOX,
  PAGE_BLOCKED,
  PAGE_BLOCKED_NOTICE,
  demoDataUrl,
  demoDocument,
  staticDemo,
} from "./static-demo";

const page = "<h1>Café ✓</h1><script>1</script>";
const data = btoa(String.fromCharCode(...new TextEncoder().encode(page)));

describe("pages opened from their saved file", () => {
  it("keeps the page's scripts and text, behind a policy that allows no request", () => {
    const document = demoDocument(data);
    expect(document.endsWith(page)).toBe(true);
    expect(document.indexOf(`content="${DEMO_POLICY}"`)).toBeLessThan(document.indexOf("<h1>"));
    // Links out of the page are held, since the policy would block where they lead.
    expect(document).toContain("e.preventDefault()");
    expect(DEMO_POLICY).toContain("script-src 'unsafe-inline'");
    expect(DEMO_POLICY).not.toMatch(/connect-src|frame-src|https?:|\*/);
  });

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

  it("tells what holds it, in one fixed word, when the policy stops a request", () => {
    const document = demoDocument(data);
    expect(document).toContain("securitypolicyviolation");
    expect(document).toContain(`postMessage("${PAGE_BLOCKED}"`);
    // The browser tab has nothing above it, so its wrapper shows the notice itself.
    expect(staticDemo(data)).toContain(PAGE_BLOCKED_NOTICE);
    expect(DEMO_POLICY).toContain("webrtc 'block'");
  });
});
