import { expect, it, vi } from "vitest";
import { chunk } from "./desktop-chunks";

it("silently retries a failed preload and reuses the successful import", async () => {
  const load = vi
    .fn<() => Promise<() => null>>()
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce(() => null);
  const feature = chunk(load);

  await expect(Promise.all([feature.preload(), feature.preload()])).resolves.toEqual([
    undefined,
    undefined,
  ]);
  expect(feature.ready()).toBe(false);
  expect(load).toHaveBeenCalledTimes(1);

  await feature.preload();
  expect(feature.ready()).toBe(true);
  await feature.preload();
  expect(load).toHaveBeenCalledTimes(2);
});
