import { expect, it } from "vitest";
import { hostIndexes } from "./host-jobs";

it("loads the person's bot jobs on the phone when the team shares no chats", () => {
  expect(hostIndexes({ sessionJobs: true, chatShares: false }, "me")).toEqual({
    jobs: "me",
    shares: "",
  });
  expect(hostIndexes({ sessionJobs: true }, "me").jobs).toBe("me");
});

it("loads nothing before sign-in or without bot jobs", () => {
  expect(hostIndexes({ sessionJobs: true, chatShares: true }, null)).toEqual({
    jobs: "",
    shares: "",
  });
  expect(hostIndexes(undefined, "me")).toEqual({ jobs: "", shares: "" });
  expect(hostIndexes({ chatShares: true }, "me")).toEqual({ jobs: "", shares: "me" });
});
