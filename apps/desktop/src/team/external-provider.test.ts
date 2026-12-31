import { teamCommandSchema } from "@concors/api-client";
import { expect, it } from "vitest";
import {
  externalConfig,
  externalWaiting,
  introduction,
  NO_REPLY_SHOWN_MS,
  replySteps,
  setupSteps,
  SLOW_REPLY_MS,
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

const ready = { state: "ready", sessionUrl: null, detail: null, replyState: "verified" } as const;
const asked = 1_000_000;
const wait = (status: Parameters<typeof externalWaiting>[0], after = 0, unanswered = true) =>
  externalWaiting(status, { unanswered, askedAt: asked, now: asked + after })?.word;

it("says in the chat what a connected bot's answer is waiting on", () => {
  expect(externalWaiting(ready, { sending: true, unanswered: true, now: asked })?.word).toBe(
    "Sending",
  );
  expect(wait({ ...ready, state: "sending" })).toBe("Sending");
  expect(wait({ ...ready, pendingReplies: 1 })).toBe("Working");
  expect(wait({ ...ready, state: "working", replyState: null })).toBe("Working");
  expect(wait({ ...ready, state: "working", detail: "sync_delayed" })).toBe("Reconnecting");
});

it("says so once the answer is slow", () => {
  expect(wait({ ...ready, pendingReplies: 1 }, SLOW_REPLY_MS - 1)).toBe("Working");
  expect(wait({ ...ready, pendingReplies: 1 }, SLOW_REPLY_MS)).toBe("Still working");
  expect(wait({ ...ready, state: "working" }, SLOW_REPLY_MS)).toBe("Still working");
});

it("says when no answer can arrive any more, and nothing once one has", () => {
  const none = externalWaiting(ready, { unanswered: true, askedAt: asked, now: asked });
  expect(none).toMatchObject({ loader: "still", word: "No reply arrived. Send it again" });
  // An old chat that ends on an unanswered message is left alone.
  expect(wait(ready, NO_REPLY_SHOWN_MS - 1)).toBe("No reply arrived. Send it again");
  expect(wait(ready, NO_REPLY_SHOWN_MS)).toBeUndefined();
  expect(externalWaiting(ready, { unanswered: true, now: asked })).toBeUndefined();
  expect(wait(ready, 0, false)).toBeUndefined();
  // Without replies set up, answers never show here, so none is missing.
  expect(wait({ ...ready, replyState: "off" })).toBeUndefined();
  expect(wait({ ...ready, replyState: null })).toBeUndefined();
  expect(wait({ ...ready, state: "uncertain" })).toBeUndefined();
  expect(wait(undefined)).toBeUndefined();
});
