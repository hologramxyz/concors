import { expect, it, vi } from "vitest";
import { createCommands } from "./context";

it("captures an enabled action before closing a dialog unregisters its shortcut", () => {
  const commands = createCommands();
  const action = vi.fn();
  expect(commands.getAction("settings")).toBeUndefined();
  const off = commands.register("settings", action);
  const selected = commands.getAction("settings");
  off();
  expect(commands.getAction("settings")).toBeUndefined();
  commands.run("settings");
  expect(action).not.toHaveBeenCalled();
  selected?.();
  expect(action).toHaveBeenCalledTimes(1);
});

it("resolves commands in the focused pane without waiting for a render", () => {
  const commands = createCommands();
  let focused = "left";
  const left = vi.fn(),
    right = vi.fn();
  const offLeft = commands.register("start-dictation", left, () => focused === "left");
  const offRight = commands.register("start-dictation", right, () => focused === "right");
  commands.run("start-dictation");
  expect(left).toHaveBeenCalledTimes(1);
  expect(right).not.toHaveBeenCalled();
  focused = "right";
  commands.run("start-dictation");
  expect(right).toHaveBeenCalledTimes(1);
  focused = "terminal";
  expect(commands.getAction("start-dictation")).toBeUndefined();
  commands.run("start-dictation");
  expect(left).toHaveBeenCalledTimes(1);
  expect(right).toHaveBeenCalledTimes(1);
  offLeft();
  expect(commands.snapshot()).toContain("start-dictation");
  focused = "right";
  commands.getAction("start-dictation")?.();
  expect(right).toHaveBeenCalledTimes(2);
  offRight();
  expect(commands.snapshot()).not.toContain("start-dictation");
});

it("only forwards an origin to explicitly run commands", () => {
  const commands = createCommands();
  const split = vi.fn();
  commands.register("split-horizontal", split);
  const action = commands.getAction("split-horizontal");
  if (action) [42].forEach(action);
  expect(split).toHaveBeenLastCalledWith();
  commands.run("split-horizontal", "origin");
  expect(split).toHaveBeenLastCalledWith("origin");
});
