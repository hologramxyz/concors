import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError, type TeamAction } from "@concors/api-client";
import { api } from "@/auth/api";
import { reportAction, resumeReports } from "./reports";

vi.mock("@/auth/api", () => ({ api: { teamAction: vi.fn() } }));

function memoryStorage() {
  const entries = new Map<string, string>();
  return {
    get length() {
      return entries.size;
    },
    key: (i: number) => Array.from(entries.keys())[i] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  };
}
const action = (id: string): TeamAction => ({
  id,
  machine: "mine",
  project: "p",
  turnId: "t",
  status: "pending",
  operation: { kind: "create_tab", name: "QA" },
});
const send = vi.mocked(api.teamAction);
const update = vi.fn();
let stop: () => void;
beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  const localStorage = memoryStorage(),
    sessionStorage = memoryStorage();
  vi.stubGlobal("localStorage", localStorage);
  vi.stubGlobal("sessionStorage", sessionStorage);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { localStorage, sessionStorage }));
  stop = resumeReports("owner", update);
});
afterEach(() => {
  stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("persists only the completion and retries once at a time for its owner", async () => {
  const request = action("lost");
  send.mockRejectedValueOnce(new ApiError(503, "Offline"));
  await reportAction(request, "owner", "done");
  expect(update).toHaveBeenLastCalledWith(request.id, "done", "waiting");
  expect(JSON.parse(localStorage.getItem(localStorage.key(0)!)!)).toEqual({
    id: request.id,
    machine: "mine",
    project: "p",
    state: "done",
  });
  stop();
  stop = resumeReports("other", update);
  window.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(15_000);
  expect(send).toHaveBeenCalledOnce();

  let finish!: () => void;
  send.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ id: request.id, operation: request.operation });
      }),
  );
  stop();
  stop = resumeReports("owner", update);
  window.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(send).toHaveBeenCalledTimes(2);
  finish();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
  expect(update).toHaveBeenLastCalledWith(request.id, "done", "sent");
  expect(localStorage.length).toBe(0);
});

it("keeps read excerpts out of local storage and retries them on reconnect", async () => {
  const request = action("read");
  send.mockRejectedValueOnce(new Error("Disconnected"));
  await reportAction(request, "owner", "done", "Private excerpt");
  const receipt = localStorage.getItem(localStorage.key(0)!);
  expect(receipt).toContain("app closed");
  expect(receipt).not.toContain("Private excerpt");
  expect(sessionStorage.length).toBe(1);
  window.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(0);
  expect(send).toHaveBeenLastCalledWith(request.id, "mine", "p", "done", "Private excerpt");
  expect(sessionStorage.length).toBe(0);
});

it("settles an interrupted read after the private window session is gone", async () => {
  stop();
  // A fresh app has only the durable receipt, with no window-scoped read excerpt.
  localStorage.setItem(
    "concors:team-report:owner:closed",
    JSON.stringify({
      id: "closed",
      machine: "mine",
      project: "p",
      state: "done",
      result: "The app closed before it could send the read result.",
    }),
  );
  stop = resumeReports("owner", update);
  await vi.advanceTimersByTimeAsync(0);
  expect(send).toHaveBeenLastCalledWith(
    "closed",
    "mine",
    "p",
    "done",
    expect.stringContaining("app closed"),
  );
  expect(localStorage.length).toBe(0);
});

it("keeps the original failure and stops resending after a terminal rejection", async () => {
  send
    .mockRejectedValueOnce(new Error("Offline"))
    .mockRejectedValueOnce(new ApiError(409, "Conflict"));
  await reportAction(action("declined"), "owner", "failed");
  await vi.advanceTimersByTimeAsync(30_000);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenLastCalledWith("declined", "mine", "p", "failed", undefined);
  expect(update).toHaveBeenLastCalledWith("declined", "failed", "rejected");
  expect(localStorage.length).toBe(0);
});

it("never restores a claim or manual approval from untrusted device storage", () => {
  stop();
  for (const state of ["claimed", "manual"]) {
    localStorage.setItem(
      "concors:team-report:owner:" + state,
      JSON.stringify({
        id: state,
        machine: "mine",
        project: "p",
        state,
      }),
    );
  }
  stop = resumeReports("owner", update);
  expect(send).not.toHaveBeenCalled();
});
