import { describe, expect, it } from "vitest";
import { storedAs } from "./task-operation";

describe("storedAs", () => {
  it("names a message as the daemon stores it", () => {
    expect(storedAs({ kind: "send", sessionId: "a", text: "Hi" }, "1")).toBe("prompt:1");
    expect(storedAs({ kind: "steer", sessionId: "a", turnId: "t", text: "Hi" }, "1")).toBe(
      "steer:1",
    );
  });

  it("leaves a queued one, which is not a message yet, as its request", () => {
    expect(storedAs({ kind: "queue-add", sessionId: "a", text: "Hi" }, "1")).toBe("1");
  });
});
