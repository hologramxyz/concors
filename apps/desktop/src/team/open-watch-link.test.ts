import { describe, expect, it } from "vitest";
import { pastedWatchLink, splitWatchLinks, watchLinkPlace } from "./open-watch-link";

const ID = "wl_e2e0123456789abcd";
const URL = `https://concors.dev/watch/${ID}`;

describe("watch links in a message's text", () => {
  it("finds a watch link and leaves the words around it as they are", () => {
    expect(splitWatchLinks(`Watch this: ${URL} live`)).toEqual([
      { kind: "text", text: "Watch this: " },
      { kind: "watch", url: URL, id: ID },
      { kind: "text", text: " live" },
    ]);
  });

  it("keeps the punctuation that ends a sentence out of the link", () => {
    expect(splitWatchLinks(`See ${URL}.`)).toEqual([
      { kind: "text", text: "See " },
      { kind: "watch", url: URL, id: ID },
      { kind: "text", text: "." },
    ]);
    expect(splitWatchLinks(`(${URL})`)[1]).toEqual({ kind: "watch", url: URL, id: ID });
  });

  it("finds the query form and several links in one message", () => {
    const query = `https://concors.dev/?watch=${ID}`;
    const parts = splitWatchLinks(`${URL} and ${query}`);
    expect(parts.filter((part) => part.kind === "watch")).toEqual([
      { kind: "watch", url: URL, id: ID },
      { kind: "watch", url: query, id: ID },
    ]);
  });

  it("leaves other addresses, short ids and plain text alone", () => {
    expect(splitWatchLinks("Docs at https://concors.dev/docs, ok")).toEqual([
      { kind: "text", text: "Docs at https://concors.dev/docs, ok" },
    ]);
    expect(splitWatchLinks("https://concors.dev/watch/short")).toEqual([
      { kind: "text", text: "https://concors.dev/watch/short" },
    ]);
    expect(splitWatchLinks("")).toEqual([]);
    expect(splitWatchLinks("no links")).toEqual([{ kind: "text", text: "no links" }]);
  });
});

describe("a watch link pasted into search", () => {
  it("is the link alone, spaces around it allowed", () => {
    expect(pastedWatchLink(`  ${URL}\n`)).toBe(ID);
    expect(pastedWatchLink(`https://concors.dev/watch/${ID}/`)).toBe(ID);
  });

  it("is not a word search or a link among other words", () => {
    expect(pastedWatchLink("launch day")).toBeNull();
    expect(pastedWatchLink(`open ${URL}`)).toBeNull();
    expect(pastedWatchLink("https://concors.dev/pricing")).toBeNull();
    expect(pastedWatchLink("")).toBeNull();
  });
});

describe("where a watch link opens", () => {
  it("beside the conversation it was clicked in", () => {
    expect(watchLinkPlace("messages", "c1")).toEqual({
      kind: "conversation",
      conversationId: "c1",
    });
  });

  it("on its own page anywhere else", () => {
    expect(watchLinkPlace("projects", "c1")).toEqual({ kind: "page" });
    expect(watchLinkPlace("overview", null)).toEqual({ kind: "page" });
    expect(watchLinkPlace("messages", null)).toEqual({ kind: "page" });
  });
});
