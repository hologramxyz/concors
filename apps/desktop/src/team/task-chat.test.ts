import { describe, expect, it, vi } from "vitest";
import { interruptChat } from "./task-chat";

type Chat = NonNullable<ReturnType<Parameters<typeof interruptChat>[0]>>;
type Result = Awaited<ReturnType<Parameters<typeof interruptChat>[1]>>;
const working = (turnId: string): Chat => ({ turnId, status: "working" });
const refused = {
  outcome: { status: "error", message: "That turn is no longer active" },
} as Result;

describe("interruptChat", () => {
  it("says nothing when the turn ended by itself before the press arrived", async () => {
    let chat: Chat = working("one");
    const interrupt = vi.fn(async () => refused);
    const pause = async () => {
      chat = { turnId: null, status: "idle" };
    };
    await expect(interruptChat(() => chat, interrupt, pause)).resolves.toBeUndefined();
    expect(interrupt).toHaveBeenCalledOnce();
  });

  it("ends the turn that started meanwhile, once it can be interrupted", async () => {
    const chats = [working("one"), working("pending:two"), working("two")];
    const interrupt = vi.fn(async (turnId: string) => (turnId === "two" ? undefined : refused));
    await interruptChat(
      () => chats[0],
      interrupt,
      async () => void chats.shift(),
    );
    expect(interrupt.mock.calls).toEqual([["one"], ["two"]]);
  });

  it("reports a turn that really will not stop", async () => {
    const stuck = interruptChat(
      () => working("one"),
      async () => refused,
      () => Promise.resolve(),
    );
    await expect(stuck).rejects.toThrow("no longer active");
  });
});
