import { describe, expect, it } from "vitest";
import {
  caughtWatchLink,
  pastedWatchLink,
  splitWatchLinks,
  watchLinkCard,
  watchLinkPlace,
  watchLinkWay,
} from "./open-watch-link";

const ID = "wl_e2e0123456789abcd";
const URL = `https://concors.dev/watch/${ID}`;
const APP = "http://localhost:1420";

describe("which watch links the app opens itself", () => {
  it("those on concors.dev, www.concors.dev and the app's own address", () => {
    expect(caughtWatchLink(URL, APP)).toBe(ID);
    expect(caughtWatchLink(`https://www.concors.dev/watch/${ID}`, APP)).toBe(ID);
    expect(caughtWatchLink(`https://concors.dev/?watch=${ID}`, APP)).toBe(ID);
    expect(caughtWatchLink(`${APP}/watch/${ID}`, APP)).toBe(ID);
    // A relative link is on the app's own address.
    expect(caughtWatchLink(`/watch/${ID}`, APP)).toBe(ID);
  });

  it("not the same shape on any other site, or concors.dev over plain http", () => {
    expect(caughtWatchLink(`https://example.com/watch/${ID}`, APP)).toBeNull();
    expect(caughtWatchLink(`https://concors.dev.example.com/watch/${ID}`, APP)).toBeNull();
    expect(caughtWatchLink(`https://docs.concors.dev/watch/${ID}`, APP)).toBeNull();
    expect(caughtWatchLink(`http://concors.dev/watch/${ID}`, APP)).toBeNull();
    expect(caughtWatchLink(`http://localhost:9999/watch/${ID}`, APP)).toBeNull();
    expect(caughtWatchLink("not a link", APP)).toBeNull();
  });
});

describe("watch links in a message's text", () => {
  it("finds a watch link and leaves the words around it as they are", () => {
    expect(splitWatchLinks(`Watch this: ${URL} live`, APP)).toEqual([
      { kind: "text", text: "Watch this: " },
      { kind: "watch", url: URL, id: ID },
      { kind: "text", text: " live" },
    ]);
  });

  it("keeps the punctuation that ends a sentence out of the link", () => {
    expect(splitWatchLinks(`See ${URL}.`, APP)).toEqual([
      { kind: "text", text: "See " },
      { kind: "watch", url: URL, id: ID },
      { kind: "text", text: "." },
    ]);
    expect(splitWatchLinks(`(${URL})`, APP)[1]).toEqual({ kind: "watch", url: URL, id: ID });
  });

  it("finds the query form and several links in one message", () => {
    const query = `https://concors.dev/?watch=${ID}`;
    const parts = splitWatchLinks(`${URL} and ${query}`, APP);
    expect(parts.filter((part) => part.kind === "watch")).toEqual([
      { kind: "watch", url: URL, id: ID },
      { kind: "watch", url: query, id: ID },
    ]);
  });

  it("leaves a link of the same shape on another site as text", () => {
    const other = `https://example.com/watch/${ID}`;
    expect(splitWatchLinks(`See ${other}`, APP)).toEqual([{ kind: "text", text: `See ${other}` }]);
  });

  it("leaves other addresses, short ids and plain text alone", () => {
    expect(splitWatchLinks("Docs at https://concors.dev/docs, ok", APP)).toEqual([
      { kind: "text", text: "Docs at https://concors.dev/docs, ok" },
    ]);
    expect(splitWatchLinks("https://concors.dev/watch/short", APP)).toEqual([
      { kind: "text", text: "https://concors.dev/watch/short" },
    ]);
    expect(splitWatchLinks("", APP)).toEqual([]);
    expect(splitWatchLinks("no links", APP)).toEqual([{ kind: "text", text: "no links" }]);
  });
});

describe("a watch link pasted into search", () => {
  it("is the link alone, spaces around it allowed", () => {
    expect(pastedWatchLink(`  ${URL}\n`, APP)).toBe(ID);
    expect(pastedWatchLink(`https://concors.dev/watch/${ID}/`, APP)).toBe(ID);
  });

  it("is not a word search or a link among other words", () => {
    expect(pastedWatchLink("launch day", APP)).toBeNull();
    expect(pastedWatchLink(`open ${URL}`, APP)).toBeNull();
    expect(pastedWatchLink("https://concors.dev/pricing", APP)).toBeNull();
    expect(pastedWatchLink("", APP)).toBeNull();
    expect(pastedWatchLink(`https://example.com/watch/${ID}`, APP)).toBeNull();
    expect(pastedWatchLink(`/watch/${ID}`, APP)).toBeNull();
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

describe("whether a link's chat opens with the person's own access", () => {
  const chat = { machineId: "box", projectId: "site", sessionId: "launch" };
  const entry = (grants: { p: string; s?: string; r: "watch" | "steer" | "admin" }[]) => ({
    machine: { id: "box" } as never,
    grants,
  });

  it("yes on one of their own machines", () => {
    expect(watchLinkWay(chat, [], [{ id: "box" }])).toBe("normal");
  });

  it("yes when the chat, or its workspace, is shared with them at Watch or more", () => {
    expect(watchLinkWay(chat, [entry([{ p: "site", s: "launch", r: "watch" }])], [])).toBe(
      "normal",
    );
    expect(watchLinkWay(chat, [entry([{ p: "site", r: "steer" }])], [])).toBe("normal");
  });

  it("no when only other chats or workspaces of that machine are shared, or nothing is", () => {
    expect(watchLinkWay(chat, [entry([{ p: "site", s: "other", r: "admin" }])], [])).toBe("link");
    expect(watchLinkWay(chat, [entry([{ p: "elsewhere", r: "admin" }])], [])).toBe("link");
    expect(watchLinkWay(chat, [], [])).toBe("link");
  });

  it("waits for both lists before choosing the link", () => {
    expect(watchLinkWay(chat, undefined, [])).toBe("wait");
    expect(watchLinkWay(chat, [], undefined)).toBe("wait");
    // Either list alone can already say yes.
    expect(watchLinkWay(chat, undefined, [{ id: "box" }])).toBe("normal");
  });

  it("opens it as a card of that chat would, named once it shows", () => {
    const card = watchLinkCard(ID, {
      token: "t",
      link: { id: ID, projectId: "site", sessionId: "launch", ownerName: "Tong" },
      machine: {
        id: "box",
        name: "Team machine",
        icon: null,
        hostname: "team.example",
        connection: "direct",
        status: "running",
        organizationId: "team",
      },
    });
    expect(card).toMatchObject({ machineId: "box", projectId: "site", sessionId: "launch" });
    expect(card.name).toBe("");
  });
});
