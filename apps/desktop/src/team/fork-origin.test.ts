import { afterEach, expect, test, vi } from "vitest";
import { forkOrigin, rememberForkOrigin } from "./fork-origin";

afterEach(() => vi.unstubAllGlobals());

test("a fork's origin is remembered where the webview has no storage, as on the phone", () => {
  const blocked = () => {
    throw new DOMException("The document is sandboxed.", "SecurityError");
  };
  vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
  expect(forkOrigin("fork")).toBeUndefined();
  rememberForkOrigin("fork", "share");
  expect(forkOrigin("fork")).toBe("share");
});

test("a fork's origin is read back from storage after a reload", () => {
  vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "saved" ? "share" : null) });
  expect(forkOrigin("saved")).toBe("share");
  expect(forkOrigin("other")).toBeUndefined();
});
