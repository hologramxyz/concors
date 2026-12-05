import { expect, it } from "vitest";
import { askDraft } from "./ask-question";

it("mentions the chat, ready to type after it", () => {
  expect(askDraft("", "Game QA")).toBe("@Game QA ");
});

it("keeps a draft and adds the mention after it, on the same line", () => {
  expect(askDraft("Please check two things.\n", "Game QA")).toBe(
    "Please check two things. @Game QA ",
  );
  // A second mention joins the first, as text: no line break after either.
  expect(askDraft(askDraft("", "Game QA"), "HUD polish")).toBe("@Game QA @HUD polish ");
});

it("quotes the selected words under the mention", () => {
  expect(askDraft("", "Game QA", "  The last part\n\nneeds the network.  ")).toBe(
    "@Game QA\n\n> The last part\n>\n> needs the network.\n\n",
  );
});

it("does not name a chat the draft already mentions", () => {
  expect(askDraft("Ask @Game QA why", "Game QA", "It failed.")).toBe(
    "Ask @Game QA why\n\n> It failed.\n\n",
  );
  expect(askDraft("Ask @Game QA why", "Game QA")).toBe("Ask @Game QA why");
});
