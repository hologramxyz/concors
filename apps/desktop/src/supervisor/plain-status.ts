import { failureWords } from "@/agents/failure-words";
import { briefLine } from "./brief";
import type { OverviewRow } from "./overview-model";

/**
 * The one plain sentence an Overview row or card shows under its chat's name when there is no
 * written explanation: what it needs or where it stands, in everyday words. Never a tool's name, a
 * command, a path or a status label ("Queue paused: 1 instruction waiting", "Finished"). Every
 * wording here is listed in the notes, as each replaced a label the rows showed before.
 */
export function plainStatus(
  row: Pick<OverviewRow, "group" | "needs" | "update" | "queued" | "agent">,
  /** What a working chat is doing right now, in its live line's words (see `liveWords`). */
  live?: string,
): string {
  const { needs, agent } = row;
  if (row.group === "Needs you") {
    if (!needs) return "Waiting for you";
    if (needs.action === "Failed") return failureWords(agent.error);
    if (needs.action === "Queue paused") return pausedWords(row.queued);
    return requestWords(needs);
  }
  // What it is doing now, as its chat's live line says it; else its latest whole sentence, never
  // one still being written ("Hello from").
  if (row.group === "Working") {
    const said = firstSentence(row.update);
    return live || (/[.!?]$/.test(said) ? said : "") || "Working on it";
  }
  if (agent.status === "failed") return failureWords(agent.error);
  if (agent.status === "interrupted") return "Stopped before it finished";
  return firstSentence(row.update) || "Finished without a reply";
}

/**
 * A request in plain words, the same on an Overview row or card, in the Needs you dialog's title
 * and in the Supervisor's chat: a question as what it asks; an approval in Claude Code's own words
 * when it gives them ("Wants to run the test suite"), else what it would do ("Wants to run a
 * command", "Wants to edit cart.js").
 */
export function requestWords(needs: NonNullable<OverviewRow["needs"]>): string {
  if (needs.action === "Respond") return "Waiting for your answer";
  // A question reads as what it asks; with several, the first and how many more.
  if (!needs.action)
    return needs.text
      ? needs.more
        ? `${needs.text} and ${needs.more} more ${needs.more === 1 ? "question" : "questions"}`
        : needs.text
      : "Waiting for your answer";
  // An approval: in its own words when it has them, else what it would do, in plain words.
  if (needs.description && needs.description !== needs.verb)
    return `Wants to ${lowerFirst(needs.description.replace(/[.!]+$/, ""))}`;
  if (needs.verb)
    return `Wants to ${plainVerb(needs.verb)} ${needs.path ? fileName(needs.text) : needs.text}`;
  if (needs.code) return "Wants to run a command";
  return "Wants your OK to carry on";
}

/**
 * "Wants to run a command" said as what the command is for, when the item's written explanation
 * opens by saying so ("It wants to run the test suite."); any other sentence as it is.
 */
export function withPurpose(sentence: string, explanation?: string): string {
  if (sentence !== "Wants to run a command" || !explanation) return sentence;
  const match =
    /^(?:It|This chat)\s+(?:wants|needs|asks)\s+to\s+(?:run a command (?:to|that|which)\s+)?([^.!?\n]{3,80})[.!?]/i.exec(
      explanation.trim(),
    );
  const purpose = match?.[1]?.trim();
  // Only a purpose in plain words: no command, path or code mark.
  if (!purpose || /[`/\\$|<>{}=]/.test(purpose)) return sentence;
  return `Wants to ${purpose}`;
}

/** A paused queue: what waits in it, said as what did not happen. */
export function pausedWords(count: number): string {
  return count > 1
    ? `Stopped before your next ${count} messages were sent`
    : "Stopped before your next message was sent";
}

/** The first sentence of a reply's gist, as written: up to its first stop, or its first line. */
export function firstSentence(text: string): string {
  const line = briefLine(text);
  const stop = /[.!?](?=\s|$)/.exec(line);
  return (stop ? line.slice(0, stop.index + 1) : line).trim();
}

const lowerFirst = (text: string) =>
  // An acronym or a name keeps its capitals: "PR", "README".
  /^[A-Z][a-z]/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;

/** A path's last part, the file's own name. */
export const fileName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/** A tool's verb in everyday words: "Write" → "write", "MultiEdit" → "edit", "Bash" → "run". */
function plainVerb(verb: string): string {
  const word = verb.toLowerCase();
  if (word.includes("edit") || word === "str_replace" || word === "apply_patch") return "edit";
  if (word === "bash" || word === "shell") return "run";
  if (word === "fetch" || word === "webfetch") return "open";
  return word;
}
