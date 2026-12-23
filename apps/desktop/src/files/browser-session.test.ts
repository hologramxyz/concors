import { describe, expect, it } from "vitest";
import { browserSession, type BrowserStatus } from "./browser-session";

const status: BrowserStatus = {
  url: null,
  canGoBack: false,
  canGoForward: false,
  loading: false,
  error: null,
};

describe("browser tab lifecycle", () => {
  it("cannot leave a late native view on top of the next workspace", async () => {
    const actions: string[] = [];
    let finish!: () => void;
    const opened = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const send = browserSession("browser:1", async (id, action) => {
      actions.push(id + "/" + action.kind);
      if (action.kind === "navigate") await opened;
      return status;
    });
    const navigating = send({ kind: "navigate", url: "https://example.org" });
    const hiding = send({ kind: "place", bounds: null });
    const closing = send({ kind: "close" });
    await Promise.resolve();
    expect(actions).toEqual(["browser:1/navigate"]);
    finish();
    await Promise.all([navigating, hiding, closing]);
    expect(actions).toEqual(["browser:1/navigate", "browser:1/place", "browser:1/close"]);
  });

  it("still closes after a denied navigation", async () => {
    const send = browserSession("browser:2", async (_, action) => {
      if (action.kind === "navigate") throw new Error("blocked");
      return status;
    });
    await expect(send({ kind: "navigate", url: "file:///tmp/x" })).rejects.toThrow("blocked");
    await expect(send({ kind: "close" })).resolves.toEqual(status);
  });
});
