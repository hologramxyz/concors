import { expect, it } from "vitest";
import { channelKey, parseChannels } from "./channels";

it("isolates personal channels by signed-in account, guest and machine", () => {
  const keys = [
    channelKey(null, "local"),
    channelKey("guest", "local"),
    channelKey("sam", "local"),
    channelKey("sam", "cloud"),
    channelKey("alex", "cloud"),
  ];
  expect(new Set(keys).size).toBe(keys.length);
});
it("reads only names and session references and tolerates broken storage", () => {
  const channel = { id: "1", name: "release", sessions: ["chat"] };
  expect(parseChannels(JSON.stringify([{ ...channel, reply: "private" }]))).toEqual([channel]);
  for (const invalid of [null, "bad", "{}", '[{"id":0}]'])
    expect(parseChannels(invalid)).toEqual([]);
});
