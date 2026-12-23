import { afterEach, describe, expect, it, vi } from "vitest";
import { browserBounds, browserSession, type BrowserStatus } from "./browser-session";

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

describe("native browser placement", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("hides behind menus and dialogs and stays hidden offscreen", () => {
    const rect = { x: 180, y: 95, width: 720, height: 400 };
    const element = { getBoundingClientRect: () => rect } as HTMLElement;
    let obscured = false;
    let visible = true;
    const page = {
      hidden: false,
      querySelectorAll: () => [{ getClientRects: () => (obscured ? [rect] : []) }],
      elementFromPoint: () => (visible ? element : null),
    };
    vi.stubGlobal("document", page);
    vi.stubGlobal("window", { innerWidth: 960 });
    expect(browserBounds(element)).toEqual({ ...rect, viewport: 960 });
    obscured = true;
    expect(browserBounds(element)).toBeNull();
    obscured = false;
    visible = false;
    expect(browserBounds(element)).toBeNull();
    visible = true;
    page.hidden = true;
    expect(browserBounds(element)).toBeNull();
  });
});
