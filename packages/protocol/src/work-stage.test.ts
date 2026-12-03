import { describe, expect, it } from "vitest";
import { dmCardStage } from "./direct-messages.ts";
import { finishedStage, WORK_STAGES } from "./work-stage.ts";

describe("work stages", () => {
  it("are Overview's four, in its order", () => {
    expect(WORK_STAGES).toEqual(["Needs you", "Working", "Ready for review", "Done"]);
  });

  it("call a finished chat ready for review while it has changed files", () => {
    expect(finishedStage(3)).toBe("Ready for review");
    expect(finishedStage(0)).toBe("Done");
    expect(finishedStage(Number.NaN)).toBe("Done");
  });

  it("say a card's stage as Overview says the same chat's", () => {
    expect(dmCardStage({ status: "needs_you", filesChanged: 4 })).toBe("Needs you");
    expect(dmCardStage({ status: "working", filesChanged: 4 })).toBe("Working");
    expect(dmCardStage({ status: "done", filesChanged: 4 })).toBe("Ready for review");
    expect(dmCardStage({ status: "done", filesChanged: 0 })).toBe("Done");
  });
});
