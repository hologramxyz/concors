import { describe, expect, it } from "vitest";
import { watchLinkId } from "./watch-links.ts";

const ID = "wl8fQ2xYbN4kLm7Pq3Rs";

describe("watchLinkId", () => {
  it("reads the id from a link or the app's query", () => {
    expect(watchLinkId(`https://concors.dev/watch/${ID}`)).toBe(ID);
    expect(watchLinkId(`https://concors.dev/watch/${ID}/`)).toBe(ID);
    expect(watchLinkId(`/watch/${ID}`)).toBe(ID);
    expect(watchLinkId(`http://localhost:1420/?watch=${ID}`)).toBe(ID);
  });
  it("ignores anything else", () => {
    expect(watchLinkId("https://concors.dev/watch/short")).toBeNull();
    expect(watchLinkId(`https://concors.dev/watch/${ID}/more`)).toBeNull();
    expect(watchLinkId(`https://concors.dev/pricing`)).toBeNull();
    expect(watchLinkId(`https://concors.dev/?watch=${ID}%3Cscript`)).toBeNull();
  });
});
