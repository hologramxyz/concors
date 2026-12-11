import { describe, expect, it } from "vitest";
import { typedAnswer } from "./sent-answers";

describe("typedAnswer", () => {
  const question = {
    id: "color",
    options: [{ label: "Blue" }, { label: "Red" }],
  };
  it("keeps what was typed and leaves out a picked choice", () => {
    expect(typedAnswer([question], { color: ["Green, like the logo"] })).toBe(
      "Green, like the logo",
    );
    expect(typedAnswer([question], { color: ["Blue"] })).toBe("");
  });
  it("never shows a secret answer", () => {
    expect(typedAnswer([{ id: "token", isSecret: true }], { token: ["hunter2"] })).toBe("");
  });
});
