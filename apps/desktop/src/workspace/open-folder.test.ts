import { describe, expect, it, vi } from "vitest";
import { openFolder, systemWindowStart } from "./open-folder";

const setup = (over: Partial<Parameters<typeof openFolder>[0]> = {}) => {
  const env = {
    desktop: true,
    local: true,
    start: "/Users/sam/Projects",
    pick: vi.fn(async () => "/Users/sam/Projects/app" as string | null),
    openPicked: vi.fn(async () => undefined),
    showInApp: vi.fn(),
    ...over,
  };
  return env;
};

describe("openFolder", () => {
  it("uses the system window on this computer in the desktop app, and opens what was picked", async () => {
    const env = setup();
    await openFolder(env);
    expect(env.pick).toHaveBeenCalledWith("/Users/sam/Projects");
    expect(env.openPicked).toHaveBeenCalledWith("/Users/sam/Projects/app");
    expect(env.showInApp).not.toHaveBeenCalled();
  });

  it("keeps the in-app dialog for a remote machine, the browser build and the phone", async () => {
    for (const where of [
      { desktop: true, local: false },
      { desktop: false, local: true },
      { desktop: false, local: false },
    ]) {
      const env = setup(where);
      await openFolder(env);
      expect(env.pick).not.toHaveBeenCalled();
      expect(env.openPicked).not.toHaveBeenCalled();
      expect(env.showInApp).toHaveBeenCalledWith();
    }
  });

  it("does nothing when the system window is closed without a folder", async () => {
    const env = setup({ pick: vi.fn(async () => null) });
    await openFolder(env);
    expect(env.openPicked).not.toHaveBeenCalled();
    expect(env.showInApp).not.toHaveBeenCalled();
  });

  it("falls back to the in-app dialog when the system window cannot be shown", async () => {
    const env = setup({
      pick: vi.fn(async () => {
        throw new Error("plugin not available");
      }),
    });
    await openFolder(env);
    expect(env.openPicked).not.toHaveBeenCalled();
    expect(env.showInApp).toHaveBeenCalledWith();
  });

  it("opens the in-app dialog at the folder with the error when opening it fails", async () => {
    const env = setup({
      openPicked: vi.fn(async () => {
        throw new Error("Permission denied");
      }),
    });
    await openFolder(env);
    expect(env.showInApp).toHaveBeenCalledWith({
      directory: "/Users/sam/Projects/app",
      error: "Permission denied",
    });
  });
});

describe("systemWindowStart", () => {
  it("starts in the folder holding the workspace added last, else leaves it to the system", () => {
    expect(
      systemWindowStart({
        projects: [{ directory: "/Users/sam/old/one" }, { directory: "/Users/sam/Projects/app" }],
      }),
    ).toBe("/Users/sam/Projects");
    expect(systemWindowStart({ projects: [] })).toBeUndefined();
    expect(systemWindowStart(null)).toBeUndefined();
  });
});
