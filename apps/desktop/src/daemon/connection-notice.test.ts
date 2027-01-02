import { expect, it } from "vitest";
import { connectionNotice } from "./connection-notice";

it("says nothing while connected, or during a drop too short to mention", () => {
  expect(connectionNotice("agent-box", { link: "connected", error: null }, false)).toBeNull();
  expect(connectionNotice("agent-box", { link: "offline", error: null }, false)).toBeNull();
});

it("says it is reconnecting after a lasting drop, or at once when something was refused", () => {
  const reconnecting = { kind: "reconnecting", text: "Reconnecting to agent-box…" };
  expect(connectionNotice("agent-box", { link: "reconnecting", error: null }, false)).toEqual(
    reconnecting,
  );
  expect(connectionNotice("agent-box", { link: "connected", error: null }, true)).toEqual(
    reconnecting,
  );
});

it("lets a failure speak for a refused action too", () => {
  expect(connectionNotice("agent-box", { link: "offline", error: "timeout" }, true)).toEqual({
    kind: "unreachable",
    text: "Can't reach agent-box. Concors keeps retrying.",
  });
  expect(connectionNotice("agent-box", { link: "offline", error: "Access revoked" }, true)).toEqual(
    { kind: "revoked", text: "Access revoked" },
  );
});
