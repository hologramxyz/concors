import type { ExplainModel } from "../../packages/daemon/src/supervisor/explain.ts";

// Explanations of waiting items, from what the model is given: a moment late, so the review
// shows its loading line first; a request that says EXPLAIN-FAIL gets none, and a question
// whose trigger says EXPLAIN-SKIP has nothing to add to itself.
export const fixtureExplainModel: ExplainModel = async ({ prompt, signal }) => {
  await new Promise((resolve) => setTimeout(resolve, 1200));
  // The Supervisor's suggestions (see the daemon's `suggest.ts`): a person's message saying
  // SUGGEST-FAIL as their latest message makes the step fail. One line would allow the push, which the daemon drops.
  if (prompt.includes("MESSAGE: <the message>")) {
    const last = prompt
      .split("\n")
      .filter((line) => line.startsWith("Person: "))
      .at(-1);
    if (last?.includes("SUGGEST-FAIL")) throw new Error("No suggestions");
    const push = /git push origin main\. \(waiting/.test(prompt);
    return {
      text: push
        ? "MESSAGE: Allow the push\nMESSAGE: What's going on?\nMESSAGE: Why decline the push?\nMESSAGE: Show what finished\nNEXT: Why decline the push?"
        : "MESSAGE: What's going on?\nMESSAGE: Show what finished\nNEXT: Show what finished",
      model: "test-small",
    };
  }
  // A chat's short title (see the daemon's `agents/title.ts`): the message's words that say what it
  // is about, two or three of them; none that fit when fewer are left, so the first words stay.
  if (prompt.startsWith("Give a chat a short title")) {
    const message = prompt.split("First message:\n")[1]?.split("\n")[0] ?? "";
    if (message.includes("TITLE-FAIL")) throw new Error("No title");
    // The fixture chats' messages, titled as a model would title them.
    const known: Record<string, string> = {
      "Please approve the test command": "Test run",
      "Please approve the push": "Push to main",
      "Please approve the lint": "Lint check",
      "I have a question": "Colour choice",
    };
    if (known[message]) return { text: `TITLE: ${known[message]}`, model: "test-small" };
    const filler = new Set(
      "please approve allow the a an i have can you run to for me my of and in on with this that is it".split(
        " ",
      ),
    );
    const kept = message
      .replace(/[^\p{L}\p{N}\s-]/gu, " ")
      .split(/\s+/)
      .filter((word) => word && !filler.has(word.toLowerCase()))
      .slice(0, 3);
    const title = kept.join(" ").toLowerCase();
    return {
      text: kept.length >= 2 ? `TITLE: ${title.charAt(0).toUpperCase()}${title.slice(1)}` : "",
      model: "test-small",
    };
  }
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
