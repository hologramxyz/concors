import { describe, expect, it } from "vitest";
import { replyGroups } from "./reply-groups";

const user = (id: string) => ({ id, kind: "user" });
const bot = (id: string, kind = "assistant") => ({ id, kind });

describe("a bot's chat in groups", () => {
  it("puts everything the bot sends between two messages from the person in one group", () => {
    const view = [
      user("u1"),
      bot("a1"),
      bot("t1", "tool"),
      bot("s1", "system"),
      user("u2"),
      bot("a2"),
    ];
    expect(replyGroups(view, false)).toEqual([
      { kind: "user", item: view[0] },
      { kind: "group", key: "group:u1", items: [view[1], view[2], view[3]] },
      { kind: "user", item: view[4] },
      { kind: "group", key: "group:u2", items: [view[5]] },
    ]);
  });
  it("groups what came before the person's first message too", () => {
    expect(replyGroups([bot("n", "system"), user("u1")], false)).toEqual([
      { kind: "group", key: "group:start", items: [bot("n", "system")] },
      { kind: "user", item: user("u1") },
    ]);
  });
  it("opens an empty group after the person's message while the turn has nothing yet", () => {
    expect(replyGroups([user("u1")], true)).toEqual([
      { kind: "user", item: user("u1") },
      { kind: "group", key: "group:u1", items: [] },
    ]);
    expect(replyGroups([user("u1")], false)).toEqual([{ kind: "user", item: user("u1") }]);
    // The group keeps its key as the reply arrives, so its character stays.
    expect(replyGroups([user("u1"), bot("a1")], true).at(-1)).toMatchObject({ key: "group:u1" });
  });
});
