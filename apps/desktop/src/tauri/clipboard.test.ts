import { afterEach, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ inApp: true, writeText: vi.fn(async () => undefined) }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => native.inApp }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: native.writeText,
  readText: vi.fn(),
  readImage: vi.fn(),
}));

import { writeClipboardText } from "./clipboard";

afterEach(() => {
  vi.unstubAllGlobals();
  native.writeText.mockClear();
  native.inApp = true;
});

// The web view refuses the page's clipboard once a click has been followed by a request, which
// is when a setup prompt is copied. The app's own clipboard does not ask for a click.
it("copies through the app in the desktop app, where the page's clipboard refuses", async () => {
  const refused = vi.fn(async () => {
    throw new Error("NotAllowedError");
  });
  vi.stubGlobal("navigator", { clipboard: { writeText: refused } });
  await expect(writeClipboardText("prompt")).resolves.toBeUndefined();
  expect(native.writeText).toHaveBeenCalledWith("prompt");
  expect(refused).not.toHaveBeenCalled();
});

it("copies through the page in a browser", async () => {
  native.inApp = false;
  const writeText = vi.fn(async () => undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  await writeClipboardText("prompt");
  expect(writeText).toHaveBeenCalledWith("prompt");
  expect(native.writeText).not.toHaveBeenCalled();
});
