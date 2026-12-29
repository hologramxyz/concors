import { teamCommandSchema } from "@concors/api-client";
import { expect, it } from "vitest";
import { externalConfig, introduction, sharedBot } from "./external-provider";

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

it("does not tell the owner of a shared Devin bot that it can work their chats", () => {
  const status = {
    state: "ready",
    sessionUrl: null,
    detail: null,
    control: "on",
  } as const;
  expect(introduction("devin", status)).toMatch(/Chat access is on/);
  expect(introduction("devin", status, true)).toMatch(/Only the text you send here/);
  expect(sharedBot({ sharedWith: [] })).toBe(false);
  expect(sharedBot({ sharedWith: ["teammate"] })).toBe(true);
  expect(sharedBot({ sharedWith: [], sharedWithTeam: true })).toBe(true);
});
