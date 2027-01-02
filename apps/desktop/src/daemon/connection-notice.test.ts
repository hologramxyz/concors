import { expect, it } from "vitest";
import { connectionNotice } from "./connection-notice";

it("says nothing while connected, or during a drop too short to mention", () => {
  expect(
    connectionNotice("agent-box", { link: "connected", error: null, failed: false }, false),
  ).toBeNull();
  expect(
    connectionNotice("agent-box", { link: "offline", error: null, failed: false }, false),
  ).toBeNull();
});

it("says it is reconnecting after a lasting drop, or at once when something was refused", () => {
  const reconnecting = { kind: "reconnecting", text: "Reconnecting to agent-box…" };
  expect(
    connectionNotice("agent-box", { link: "reconnecting", error: null, failed: true }, false),
  ).toEqual(reconnecting);
  expect(
    connectionNotice("agent-box", { link: "connected", error: null, failed: false }, true),
  ).toEqual(reconnecting);
});

it("lets a failure speak for a refused action too", () => {
  expect(
    connectionNotice("agent-box", { link: "offline", error: "timeout", failed: true }, true),
  ).toEqual({
    kind: "unreachable",
    text: "Can't reach agent-box. Concors keeps retrying.",
  });
  expect(
    connectionNotice("agent-box", { link: "offline", error: "Access revoked", failed: true }, true),
  ).toEqual({ kind: "revoked", text: "Access revoked" });
});

it("says a machine is out of reach once a drop has gone on too long", () => {
  expect(
    connectionNotice("agent-box", { link: "offline", error: null, failed: true }, true),
  ).toEqual({ kind: "unreachable", text: "Can't reach agent-box. Concors keeps retrying." });
});
