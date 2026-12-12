import { afterEach, expect, it, vi } from "vitest";
import { typingReporter } from "./typing";

afterEach(() => {
  vi.useRealTimers();
});

it("shares only activity, throttles renewals and stops after idle or an empty draft", async () => {
  vi.useFakeTimers();
  const report = vi.fn().mockResolvedValue({});
  const typing = typingReporter(report);
  typing.edit("my");
  typing.edit("my unsent");
  await vi.advanceTimersByTimeAsync(2100);
  expect(report.mock.calls).toEqual([[true]]);
  typing.edit("my unsent message");
  await vi.advanceTimersByTimeAsync(3500);
  expect(report.mock.calls).toEqual([[true], [true], [false]]);
  typing.edit("more");
  typing.edit(" ");
  typing.stop();
  await vi.advanceTimersByTimeAsync(4000);
  expect(report.mock.calls.slice(3)).toEqual([[true], [false]]);
});

it("sends a stop after an in-flight start even if it fails", async () => {
  vi.useFakeTimers();
  const start = Promise.withResolvers<unknown>();
  const report = vi.fn().mockReturnValueOnce(start.promise).mockResolvedValue({});
  const typing = typingReporter(report);
  typing.edit("draft");
  typing.stop();
  await vi.advanceTimersByTimeAsync(1);
  expect(report.mock.calls).toEqual([[true]]);
  start.reject(new Error("offline"));
  await vi.advanceTimersByTimeAsync(1);
  expect(report.mock.calls).toEqual([[true], [false]]);
});
