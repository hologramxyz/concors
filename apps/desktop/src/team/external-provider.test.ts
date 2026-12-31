import { teamCommandSchema } from "@concors/api-client";
import { expect, it } from "vitest";
import {
  audience,
  externalConfig,
  introduction,
  replySteps,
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

it("says who can message a connected bot, including the people in its channels", () => {
  const paid = " It uses your provider account and costs no Concors credits.";
  const mention = " Anyone in its channels can mention it there.";
  const bot = { everyone: false, shared: 0, inChannel: false };
  expect(audience(bot)).toBe("Only you can message this bot." + paid);
  expect(audience({ ...bot, inChannel: true })).toBe(
    "Only you can message this bot in a private chat." + mention + paid,
  );
  expect(audience({ ...bot, shared: 2 })).toBe(
    "You and 2 teammates can message this bot, each in a private chat." + paid,
  );
  expect(audience({ ...bot, shared: 1, inChannel: true })).toBe(
    "You and 1 teammate can message this bot, each in a private chat." + mention + paid,
  );
  expect(audience({ ...bot, everyone: true, inChannel: true })).toBe(
    "Everyone in the team can message this bot, each in a private chat." + mention + paid,
  );
  // A teammate reads about their own chat, which a channel does not change.
  expect(audience({ ...bot, lender: "Riley", inChannel: true })).toMatch(/^Shared by Riley\. /);
});
