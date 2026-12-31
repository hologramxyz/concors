import { describe, expect, it } from "vitest";
import type { AgentInfo, SupervisorBrief } from "@concors/protocol";
import { botOffer, firstJob, offeredBot, offerSentence } from "./bot-offer";

const agent = (over: Partial<AgentInfo> = {}) =>
  ({ id: "chat", name: "Review a commit", status: "done", turnId: "turn-1", ...over }) as AgentInfo;
const brief = (over: Partial<SupervisorBrief> = {}): SupervisorBrief => ({
  sessionId: "chat",
  turnId: "turn-1",
  prompt: "Review my last commit",
  reply: "Two things to change in auth.ts.",
  nextSteps: [
    { id: "tests", label: "Add a regression test", reply: "Add a regression test for the retry." },
    { id: "fix", label: "Fix these two review comments.", reply: "Fix both review comments." },
  ],
  recommendedStepId: "fix",
  ...over,
});

describe("the bot button's offer", () => {
  it("says the proposed step as one sentence", () => {
    expect(offerSentence("Fix these two review comments.")).toBe(
      "I can fix these two review comments for you.",
    );
    // Capitals that are not a sentence's first letter stay.
    expect(offerSentence("PR title: shorten it")).toBe("I can PR title: shorten it for you.");
    expect(offerSentence("  Add a test…  ")).toBe("I can add a test for you.");
  });

  it("offers the recommended step, and sends its reply with the chat it came from", () => {
    const offer = botOffer(agent(), brief(), "my-app");
    expect(offer?.sentence).toBe("I can fix these two review comments for you.");
    expect(offer?.job).toBe(
      firstJob("Fix both review comments.", { name: "Review a commit", project: "my-app" }),
    );
    expect(offer?.job).toContain("“Review a commit” in my-app");
    expect(offer?.key).toBe("chat:turn-1");
  });

  it("falls back to the first step when none is recommended", () => {
    const { recommendedStepId: _, ...rest } = brief();
    expect(botOffer(agent(), rest, "")?.sentence).toBe("I can add a regression test for you.");
  });

  it("has nothing to offer without a finished turn and a step proposed for it", () => {
    expect(botOffer(undefined, brief(), "")).toBeNull();
    expect(botOffer(agent({ status: "working" }), brief(), "")).toBeNull();
    expect(botOffer(agent({ turnId: "turn-2" }), brief(), "")).toBeNull();
    expect(botOffer(agent(), brief({ nextSteps: [] }), "")).toBeNull();
    expect(botOffer(agent(), undefined, "")).toBeNull();
    expect(
      botOffer(
        agent({ personalBot: { id: "b", name: "pm", role: "", instructions: "x" } }),
        brief(),
        "",
      ),
    ).toBeNull();
  });

  it("makes the Engineer template under a free name", () => {
    expect(offeredBot([]).name).toBe("engineer");
    expect(offeredBot(["Engineer"])).toMatchObject({
      name: "engineer-2",
      role: "Software engineer",
      appearance: { body: "bear", palette: "yellow" },
    });
  });
});
