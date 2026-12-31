import { expect, it } from "vitest";
import {
  RESTARTS_BEFORE_STOPPED,
  RESTART_WINDOW_MS,
  afterRendererFailure,
} from "./renderer-recovery";

it("starts a page that ended again without asking", () => {
  expect(afterRendererFailure([], 1_000)).toEqual({ restart: true, restarts: [1_000] });
});

it("stops restarting a page that keeps ending, and says so", () => {
  let restarts: number[] = [];
  for (let attempt = 0; attempt < RESTARTS_BEFORE_STOPPED; attempt++) {
    const next = afterRendererFailure(restarts, attempt);
    expect(next.restart).toBe(true);
    restarts = next.restarts;
  }
  expect(afterRendererFailure(restarts, RESTARTS_BEFORE_STOPPED).restart).toBe(false);
});

it("forgets failures from an earlier visit to the app", () => {
  const earlier = Array.from({ length: RESTARTS_BEFORE_STOPPED }, (_, index) => index);
  const later = RESTART_WINDOW_MS + RESTARTS_BEFORE_STOPPED;
  expect(afterRendererFailure(earlier, later)).toEqual({ restart: true, restarts: [later] });
});
