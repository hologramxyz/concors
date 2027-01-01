import { expect, it } from "vitest";
import { hostIndexes } from "./host-jobs";

it("loads the person's bot jobs on the phone when the team shares no chats", () => {
  expect(hostIndexes({ sessionJobs: true, chatShares: false }, true)).toEqual({
    jobs: true,
    shares: false,
  });
  expect(hostIndexes({ sessionJobs: true }, true).jobs).toBe(true);
});

it("loads nothing before sign-in or without bot jobs", () => {
  expect(hostIndexes({ sessionJobs: true, chatShares: true }, false)).toEqual({
    jobs: false,
    shares: false,
  });
  expect(hostIndexes({ chatShares: true }, true)).toEqual({ jobs: false, shares: true });
});
