import { expect, it } from "vitest";
import { CONNECTION_RETRYING } from "@concors/client-core";
import { awayNotice, lastingRefusal } from "./away-notice";

const away = { phase: "reconnecting", refusal: null, away: "briefly", asked: false } as const;
const say = (state: Partial<Parameters<typeof awayNotice>[1]>) =>
  awayNotice("agent-box", { ...away, ...state });

it("says nothing about a short drop, unless something was asked of the machine", () => {
  expect(say({})).toBeNull();
  expect(say({ asked: true })).toEqual({
    kind: "reconnecting",
    text: "Reconnecting to agent-box…",
  });
  expect(say({ phase: "ready", away: "unreachable", asked: true })).toBeNull();
});

it("says the same through every failed attempt, then that the machine is out of reach", () => {
  for (const phase of ["error", "reconnecting"] as const) {
    expect(say({ phase, away: "reconnecting" })?.text).toBe("Reconnecting to agent-box…");
    expect(say({ phase, away: "unreachable" })).toEqual({
      kind: "unreachable",
      text: "Can't reach agent-box. Concors keeps retrying.",
    });
  }
});

it("does not blame the machine for a phone with no network", () => {
  expect(say({ phase: "paused", away: "unreachable" })?.kind).toBe("offline");
});

it("keeps the words of what stopped the connection, and goes on waiting for a machine that is off", () => {
  expect(say({ phase: "error", refusal: "Access revoked" })).toEqual({
    kind: "revoked",
    text: "Access revoked",
  });
  expect(lastingRefusal({ phase: "error", message: "Access revoked" })).toBe("Access revoked");
  expect(lastingRefusal({ phase: "error", message: CONNECTION_RETRYING })).toBeNull();
  expect(
    lastingRefusal({
      phase: "error",
      message: "This machine is offline.",
      waitingForMachine: true,
    }),
  ).toBeNull();
});
