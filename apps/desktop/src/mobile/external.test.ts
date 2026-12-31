import { beforeEach, expect, test, vi } from "vitest";

const hostAction = vi.fn<(action: unknown) => Promise<unknown>>();
vi.mock("./bridge", () => ({
  hostAction: (action: unknown) => hostAction(action),
  HostTimeoutError: class extends Error {},
}));

const { LINK_FAILED_EVENT, openPreview } = await import("./external");
const preview = { port: 5173, protocol: "http" as const };

beforeEach(() => {
  hostAction.mockReset();
  hostAction.mockResolvedValue(undefined);
});

test("a preview link tells the host the page it named and nothing else of the address", async () => {
  await openPreview(preview, "https://preview.invalid/mockup.html?a=1#http/5173");
  expect(hostAction).toHaveBeenLastCalledWith({
    kind: "open-preview",
    preview,
    path: "/mockup.html?a=1",
  });
  // A page whose path reads like a preview's name is still that page.
  await openPreview(preview, "https://preview.invalid/http/5173?a=1#http/5173");
  expect(hostAction).toHaveBeenLastCalledWith({
    kind: "open-preview",
    preview,
    path: "/http/5173?a=1",
  });
  await openPreview(preview, "https://preview.invalid/#http/5173");
  expect(hostAction).toHaveBeenLastCalledWith({ kind: "open-preview", preview });
});

test("a preview link too long for the host says so instead of going unanswered", async () => {
  const reasons: string[] = [];
  const target = new EventTarget();
  target.addEventListener(LINK_FAILED_EVENT, (event) =>
    reasons.push((event as CustomEvent<string>).detail),
  );
  vi.stubGlobal("window", target);
  try {
    await expect(
      openPreview(preview, `https://preview.invalid/${"a".repeat(2048)}`),
    ).rejects.toThrow("too long");
  } finally {
    vi.unstubAllGlobals();
  }
  expect(hostAction).not.toHaveBeenCalled();
  expect(reasons).toEqual(["This link is too long to open"]);
});
