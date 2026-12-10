import { describe, expect, it } from "vitest";

import { billingView } from "./billing";

describe("billing", () => {
  it("shows nothing for a subscription", () => {
    expect(billingView({ kind: "subscription", plan: "Max", source: null })).toBeNull();
    expect(billingView({ kind: "subscription", plan: null, source: null })).toBeNull();
  });

  it("warns of a per-token charge, and says how to use the subscription instead", () => {
    expect(billingView({ kind: "api", plan: null, source: "Gemini API key" })).toEqual({
      label: "API key",
      detail:
        "Charged per token to Gemini API key, not a subscription. To use your Google account's quota instead, remove \"modelProvider\" from agy's settings.json and restart the chat.",
      warning: true,
    });
    expect(billingView({ kind: "api", plan: null, source: "Amazon Bedrock" })).toMatchObject({
      label: "API · Amazon Bedrock",
      detail: "Charged per token to Amazon Bedrock, not a subscription.",
      warning: true,
    });
  });

  it("says nothing where the harness does not", () => {
    expect(billingView(null)).toBeNull();
    expect(billingView(undefined)).toBeNull();
  });
});
