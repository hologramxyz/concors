import { teamCommandSchema } from "@concors/api-client";
import { expect, it } from "vitest";
import {
  connectedBots,
  externalConfig,
  introduction,
  replySteps,
  sendOutcome,
  takesTasks,
  setupSteps,
} from "./external-provider";

function devinForm(organization: string) {
  const form = new FormData();
  form.set("organization", organization);
  form.set("providerKey", "test-fixture");
  form.set("maxAcu", "5");
  return form;
}

it.each(["org_Abc123", "org-Abc123"])(
  "preserves %s through the form and mobile command schema",
  (organization) => {
    const connection = externalConfig("devin", devinForm(` ${organization} `));
    const command = { kind: "connect_bot", name: "reviewer", connection };
    expect(teamCommandSchema.parse(command)).toMatchObject({ connection: { organization } });
  },
);

it.each(["org_", "org-", "org:test", "org_test/foo", "org_abc?foo"])(
  "rejects malformed Devin organization ID %s",
  (organization) => {
    expect(() => externalConfig("devin", devinForm(organization))).toThrow(/organization ID/);
  },
);

it("tells a teammate whose account pays and does not ask them to set up replies", () => {
  expect(introduction("devin", undefined)).toContain("Your Devin organization pays");
  expect(introduction("devin", undefined, "Maya")).toContain("Maya’s Devin organization pays");
  const off = { state: "ready", replyState: "off", sessionUrl: null, detail: null } as const;
  expect(introduction("grok-bot", off)).toContain("Set up replies to see answers here.");
  const shared = introduction("grok-bot", off, "Maya");
  expect(shared).toContain("Maya’s Grok Bot routine");
  expect(shared).not.toContain("Set up replies");
});

it("walks the prompt path one step at a time and stops when the bot gives up", () => {
  const marks = (state: Parameters<typeof setupSteps>[0]) =>
    setupSteps(state).map((step) => step.status);
  expect(marks("waiting")).toEqual(["done", "working", "pending", "pending"]);
  expect(marks("joined")).toEqual(["done", "done", "working", "pending"]);
  expect(marks("connected")).toEqual(["done", "done", "done", "done"]);
  // Nothing is under way once the link is dead or the bot handed the job back.
  expect(marks("expired")).toEqual(["done", "pending", "pending", "pending"]);
  expect(marks("manual")).toEqual(["done", "done", "pending", "pending"]);
  // Only a finished step is worded as finished.
  expect(setupSteps("waiting").map((step) => step.label)).toEqual([
    "Prompt copied",
    "Waiting for the bot to open the link",
    "Bot sends its webhook",
    "Bot connects",
  ]);
  expect(setupSteps("connected").map((step) => step.label)).toEqual([
    "Prompt copied",
    "Bot opened the link",
    "Webhook received",
    "Connected",
  ]);
  // A prompt the clipboard refused is on screen to select, not copied.
  expect(setupSteps("waiting", false)[0]).toEqual({ label: "Prompt ready", status: "done" });
});

it("counts replies as ready only once a test reply arrives", () => {
  expect(replySteps("off").map((step) => step.status)).toEqual(["done", "working", "pending"]);
  expect(replySteps("configured").map((step) => step.label)).toEqual([
    "Prompt copied",
    "Bot added the connector",
    "Send a test message in this chat",
  ]);
  expect(replySteps("verified").map((step) => step.status)).toEqual(["done", "done", "done"]);
});

it("offers a task only the person's own connected bots that have a private chat", () => {
  const bot = (id: string, extra: object) => ({
    id,
    name: id,
    owner: "me",
    canDm: true,
    sharedWith: [],
    ...extra,
  });
  const view = {
    bots: [
      bot("devin", { externalProvider: "devin" }),
      bot("grok", { externalProvider: "grok-bot" }),
      bot("scout", {}),
      bot("lent", { externalProvider: "devin", owner: "teammate" }),
      bot("chatless", { externalProvider: "grok-bot" }),
      // Shared bots' work is not in the person's Tasks, so they are not offered.
      bot("named", { externalProvider: "grok-bot", sharedWith: ["teammate"] }),
      bot("named-devin", { externalProvider: "devin", sharedWith: ["teammate"] }),
      bot("open", { externalProvider: "grok-bot", sharedWithTeam: true }),
    ],
    rooms: [
      { id: "channel", kind: "channel", bots: ["devin"] },
      { id: "dm-devin", kind: "dm", bots: ["devin"] },
      { id: "dm-grok", kind: "dm", bots: ["grok"] },
      { id: "dm-lent", kind: "dm", bots: ["lent"] },
      { id: "dm-named", kind: "dm", bots: ["named"] },
      { id: "dm-named-devin", kind: "dm", bots: ["named-devin"] },
      { id: "dm-open", kind: "dm", bots: ["open"] },
    ],
  } as unknown as Parameters<typeof connectedBots>[0];
  expect(connectedBots(view, "me").map((c) => [c.bot.id, c.provider, c.roomId])).toEqual([
    ["devin", "devin", "dm-devin"],
    ["grok", "grok-bot", "dm-grok"],
  ]);
  expect(connectedBots(undefined, "me")).toEqual([]);
});

it("reads what became of a sent message from the bot's chat", () => {
  const message = (id: string, botId: string | null, text = "") => ({ id, botId, text });
  const room = (state: string, ...messages: ReturnType<typeof message>[]) =>
    ({ external: { state }, messages }) as unknown as Parameters<typeof sendOutcome>[0];
  const mine = message("m1", null, "Draft a launch checklist");
  expect(sendOutcome(room("sending", mine), "m1", "grok")).toBe("waiting");
  expect(sendOutcome(room("working", mine), "m1", "grok")).toBe("sent");
  expect(sendOutcome(room("ready", mine), "m1", "grok")).toBe("sent");
  // The service refused it: the server posts why as the bot's message and takes the request back.
  const refused = message("m2", "grok", "The provider returned 404");
  expect(sendOutcome(room("ready", mine, refused), "m1", "grok")).toEqual({
    note: "The provider returned 404",
  });
  expect(sendOutcome(room("uncertain", mine, refused), "m1", "grok")).toEqual({
    note: "The provider returned 404",
  });
  // A Grok Bot answers in the same chat. A request the server still holds was taken, whatever
  // follows it; one it dropped was refused.
  const answer = message("m2", "grok", "Here is the checklist");
  expect(sendOutcome(room("ready", mine, answer), "m1", "grok", true)).toBe("sent");
  expect(sendOutcome(room("ready", mine, refused), "m1", "grok", false)).toEqual({
    note: "The provider returned 404",
  });
  expect(sendOutcome(room("ready", mine), "m1", "grok", false)).toEqual({
    note: "The message was not taken. Open the chat to check it.",
  });
  // The service did not answer in time: the request is held, but nothing confirms delivery.
  const unconfirmed = message("m2", "grok", "Delivery is unconfirmed.");
  expect(sendOutcome(room("uncertain", mine, unconfirmed), "m1", "grok", true)).toEqual({
    note: "Delivery is unconfirmed.",
  });
  expect(sendOutcome(room("uncertain", mine), "m1", "grok", true)).toEqual({
    note: "Delivery is unconfirmed. Open the chat to check it.",
  });
  // An answer to an earlier message, or another bot's, says nothing about this one.
  expect(sendOutcome(room("ready", refused, mine), "m1", "grok")).toBe("sent");
  expect(sendOutcome(room("ready", mine, message("m2", "other", "Hi")), "m1", "grok")).toBe("sent");
});

it("sends a task only to a bot that is connected and whose work shows in Tasks", () => {
  const status = (state: string, replyState?: string) =>
    ({ state, replyState, sessionUrl: null, detail: null }) as Parameters<typeof takesTasks>[1];
  expect(takesTasks("devin", status("ready"))).toBe(true);
  expect(takesTasks("devin", status("working"))).toBe(true);
  expect(takesTasks("devin", status("disconnected"))).toBe(false);
  expect(takesTasks("devin", undefined)).toBe(false);
  // A Grok Bot's request is kept, and so shown, only once replies are set up.
  expect(takesTasks("grok-bot", status("ready", "verified"))).toBe(true);
  expect(takesTasks("grok-bot", status("ready", "configured"))).toBe(true);
  expect(takesTasks("grok-bot", status("ready", "off"))).toBe(false);
  expect(takesTasks("grok-bot", status("ready"))).toBe(false);
  expect(takesTasks("grok-bot", status("disconnected", "verified"))).toBe(false);
});
