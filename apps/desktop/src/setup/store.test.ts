import { expect, it } from "vitest";
import { opensSetup, parseSetupRecord } from "./store";

it("reads what was saved, and treats anything unreadable as never having run", () => {
  expect(parseSetupRecord(null)).toEqual({ status: "none" });
  expect(parseSetupRecord("{")).toEqual({ status: "none" });
  expect(parseSetupRecord(JSON.stringify({ status: "done", outcome: "finished" }))).toEqual({
    status: "done",
    outcome: "finished",
  });
  expect(parseSetupRecord(JSON.stringify({ status: "done" }))).toEqual({
    status: "done",
    outcome: "skipped",
  });
  expect(parseSetupRecord(JSON.stringify({ status: "open" }))).toEqual({ status: "open" });
  expect(parseSetupRecord(JSON.stringify({ status: "open", replay: true }))).toEqual({
    status: "open",
    replay: true,
  });
});

it("opens for someone with no workspaces, or to finish a prompt left open, and never again after", () => {
  expect(opensSetup({ status: "none" }, false)).toBe(true);
  // Someone who already works in Concors is never stopped by it.
  expect(opensSetup({ status: "none" }, true)).toBe(false);
  // Signing in, or quitting, while it is open brings it back, workspaces or not.
  expect(opensSetup({ status: "open" }, true)).toBe(true);
  expect(opensSetup({ status: "done", outcome: "skipped" }, false)).toBe(false);
  expect(opensSetup({ status: "done", outcome: "finished" }, false)).toBe(false);
});

it("keeps the chat prompt an older build left open", () => {
  expect(parseSetupRecord(JSON.stringify({ status: "open", step: 0 }))).toEqual({ status: "open" });
  expect(parseSetupRecord(JSON.stringify({ status: "open", step: 0, flow: "replay" }))).toEqual({
    status: "open",
    replay: true,
  });
});

it("reads the removed five-step setup as skipped, wherever an older build left it", () => {
  const skipped = { status: "done", outcome: "skipped" };
  for (const open of [
    { status: "open", step: 0, flow: "guided" },
    { status: "open", step: 2, flow: "guided", where: "server", machineId: "m" },
    { status: "open", step: 3 },
    { status: "open", step: 0, where: "cloud", size: "small" },
  ]) {
    const parsed = parseSetupRecord(JSON.stringify(open));
    expect(parsed).toEqual(skipped);
    expect(opensSetup(parsed, false)).toBe(false);
    // A step skipped earlier was kept to resume; there is nothing left to resume.
    expect(parseSetupRecord(JSON.stringify({ ...skipped, resume: open }))).toEqual(skipped);
  }
});
