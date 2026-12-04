import type { ExplainModel } from "../../packages/daemon/src/supervisor/explain.ts";

// Explanations of waiting items, from what the model is given: a moment late, so the review
// shows its loading line first; a request that says EXPLAIN-FAIL gets none, and a question
// whose trigger says EXPLAIN-SKIP has nothing to add to itself.
export const fixtureExplainModel: ExplainModel = async ({ prompt, signal }) => {
  await new Promise((resolve) => setTimeout(resolve, 1200));
  if (signal.aborted || prompt.includes("EXPLAIN-FAIL")) throw new Error("No explanation");
  if (prompt.includes("EXPLAIN-SKIP")) return { text: "NONE", model: "test-small" };
  const line = (label: string) =>
    prompt
      .split("\n")
      .find((entry) => entry.startsWith(label))
      ?.slice(label.length)
      .trim() ?? "";
  // One or two plain sentences, as the prompt asks the real model for: what it wants or what
  // went wrong, then what happens next. No chat name in front and none of the request's labels.
  const waiting = line("Waiting:");
  const text = waiting.startsWith("Approval requested:")
    ? "It wants your OK before it goes on. Once you answer, it carries on."
    : waiting.startsWith("Question for the person:")
      ? "It has a question for you. Once you answer, it carries on."
      : "Its last turn stopped with an error. Try again when you're ready.";
  // The pick and the judgement, as the prompt asks for them on two last lines: a push is risky
  // and declined, a question gets its first choice, anything else is a safe check to allow.
  const choice = /\(options: ([^,)]+)/.exec(prompt)?.[1]?.trim();
  const judged = !prompt.includes("PICK:")
    ? ""
    : prompt.includes("git push")
      ? "\nPICK: decline\nRISK: risky - it pushes to the remote"
      : waiting.startsWith("Question for the person:")
        ? `\nPICK: ${choice ?? "none"}\nRISK: safe - one of the choices it offered`
        : "\nPICK: allow\nRISK: safe - it only runs a check in its workspace";
  return { text: text + judged, model: "test-small" };
};
