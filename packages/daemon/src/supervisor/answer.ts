import {
  SUPERVISOR_STATUS_EMPTY,
  type AgentPending,
  type SupervisorStatusItem,
} from "@concors/protocol";
import { requestShape, shellCommand } from "./risk.ts";
import { pickLine } from "./status.ts";

/*
 * The Supervisor's answers in plain words: what needs the person, its pick and why, what finished and
 * what is still running, a few sentences per topic and never a command. Written from the daemon's
 * own facts (the fixed rules' safe or risky, the pick step's pick), so an answer can never call a
 * risky request safe; `proseProblems` checks that it does not.
 */

/** At most this many sentences per topic. */
export const TOPIC_SENTENCES = 3;

/** What a request does, in plain words: as a verb after the chat's name, and as a noun. */
export interface PlainRequest {
  /** "wants to push to main" */
  verb: string;
  /** "the push to main"; absent when the chat's name says it better ("Notes's request"). */
  noun?: string;
}

const fileName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
const say = (verb: string, noun?: string): PlainRequest => (noun ? { verb, noun } : { verb });

/** One command's words, as a shell would split them, roughly; enough to name what it does. */
function commandWords(command: string): string[][] {
  return command
    .split(/&&|\|\||;|\|/)
    .map((segment) =>
      segment
        .trim()
        .replace(/^(?:sudo|env|time|nohup)\s+/, "")
        .split(/\s+/)
        .filter((word) => word && !/^\w+=/.test(word)),
    )
    .filter((words) => words.length);
}

const CHECKS: [RegExp, PlainRequest][] = [
  [
    /^(?:test|tests|vitest|jest|pytest|mocha|ava|playwright)$/,
    say("wants to run its tests", "the test run"),
  ],
  [/^(?:lint|eslint|ruff|clippy|vet|biome|stylelint)$/, say("wants to run the linter", "the lint")],
  [
    /^(?:typecheck|type-check|tsc|mypy|pyright|check)$/,
    say("wants to type-check", "the type-check"),
  ],
  [/^(?:build|compile)$/, say("wants to build the project", "the build")],
];

/** What one command does, in plain words; the riskiest part of a chain names it. */
function plainCommand(command: string): PlainRequest {
  const segments = commandWords(command);
  const found: PlainRequest[] = [];
  for (const [program = "", sub = "", ...rest] of segments) {
    if (program === "git") {
      const args = rest.filter((word) => !word.startsWith("-"));
      if (sub === "push") {
        const branch = args[1]?.replace(/^.*:/, "");
        found.push(
          branch
            ? say(`wants to push to ${branch}`, `the push to ${branch}`)
            : say("wants to push its changes", "the push"),
        );
      } else if (sub === "merge") found.push(say("wants to merge a branch", "the merge"));
      else if (sub === "reset") found.push(say("wants to reset its changes", "the reset"));
      else if (sub === "rebase") found.push(say("wants to rebase its branch", "the rebase"));
      else if (sub === "commit") found.push(say("wants to commit its changes", "the commit"));
      else if (sub === "checkout" || sub === "switch")
        found.push(say("wants to switch branches", "the branch switch"));
      else if (sub === "branch")
        found.push(say("wants to change its branches", "the branch change"));
      else if (sub === "pull" || sub === "fetch" || sub === "clone")
        found.push(say("wants to download changes", "the download"));
      else if (sub === "stash") found.push(say("wants to set its changes aside", "the stash"));
      else found.push(say("wants to look at its history"));
      continue;
    }
    if (/^(?:rm|rmdir|unlink|shred|trash|srm)$/.test(program)) {
      found.push(say("wants to delete files", "the delete"));
      continue;
    }
    if (/^(?:curl|wget|ssh|scp|rsync|nc)$/.test(program)) {
      found.push(say("wants to go online", "the download"));
      continue;
    }
    if (/^(?:chmod|chown|chgrp|security|defaults|launchctl)$/.test(program)) {
      found.push(say("wants to change settings or permissions", "the settings change"));
      continue;
    }
    if (/^(?:npm|pnpm|yarn|bun|pip|pip3|brew|cargo|gem|go)$/.test(program)) {
      if (/^(?:i|install|add|ci|get)$/.test(sub)) {
        found.push(say("wants to install packages", "the install"));
        continue;
      }
      if (/^(?:remove|uninstall|rm)$/.test(program === "brew" ? sub : sub)) {
        found.push(say("wants to remove packages", "the uninstall"));
        continue;
      }
    }
    if (/^(?:npx|pnpx|bunx|dlx)$/.test(program)) {
      found.push(say("wants to download and run a tool", "the download"));
      continue;
    }
    const words = [program, sub, ...rest].map((word) => word.replace(/^.*[/\\]/, "").toLowerCase());
    const check = CHECKS.find(([pattern]) => words.some((word) => pattern.test(word)));
    if (check) {
      found.push(check[1]);
      continue;
    }
    if (/^(?:cat|ls|rg|grep|find|head|tail|wc|less|tree|stat|file|pwd|echo)$/.test(program)) {
      found.push(say("wants to read files"));
      continue;
    }
    found.push(say("wants to run a command"));
  }
  // The riskiest first: what changes git, deletes, goes online or installs, then checks and reads.
  const order = (plain: PlainRequest) =>
    /push|merge|reset|rebase|commit|switch|branch|delete|online|install|remove|settings|download|aside/.test(
      plain.verb,
    )
      ? 0
      : /tests|linter|type-check|build/.test(plain.verb)
        ? 1
        : /run a command/.test(plain.verb)
          ? 2
          : 3;
  return [...found].sort((a, b) => order(a) - order(b))[0] ?? say("wants to run a command");
}

/** What a waiting request does, in plain words, never its command. */
export function plainRequest(
  pending: AgentPending,
  engine: string,
  files?: (itemId: string) => string[] | undefined,
): PlainRequest {
  if (pending.kind === "questions") {
    const question = pending.questions[0]?.question?.trim().replace(/\s+/g, " ");
    return say(
      question
        ? `asks "${question.length > 100 ? `${question.slice(0, 99)}…` : question}"`
        : "has a question for you",
    );
  }
  if (pending.kind === "elicitation") return say("needs details for a tool");
  if (pending.approvalKind === "plan" || pending.plan !== undefined)
    return say("wants you to review its plan", "the plan");
  if (pending.approvalKind === "mode") return say("wants to change its mode", "the mode change");
  const shape = requestShape(pending, engine, files);
  if (shape.kind === "command") return plainCommand(shape.command);
  if (shape.kind === "files")
    return shape.paths.length === 1
      ? say(
          `wants to change ${fileName(shape.paths[0] ?? "")}`,
          `the change to ${fileName(shape.paths[0] ?? "")}`,
        )
      : say(`wants to change ${shape.paths.length} files`, "the file changes");
  if (shape.kind === "tool") {
    const input = shape.input;
    const path = [
      input["file_path"],
      input["filePath"],
      input["notebook_path"],
      input["path"],
    ].find((value): value is string => typeof value === "string");
    if (shape.tool === "Bash") {
      const command = shellCommand(input["command"]);
      if (command) return plainCommand(command);
    }
    if (shape.tool === "Write" && path)
      return say(`wants to create ${fileName(path)}`, `the new ${fileName(path)}`);
    if (/^(?:Edit|MultiEdit|NotebookEdit)$/.test(shape.tool) && path)
      return say(`wants to edit ${fileName(path)}`, `the change to ${fileName(path)}`);
    if (/^(?:Read|Glob|Grep|LS|NotebookRead)$/.test(shape.tool)) return say("wants to read files");
    if (shape.tool === "WebFetch") return say("wants to open a web page", "the web page");
    if (shape.tool === "WebSearch") return say("wants to search the web", "the web search");
    return say("wants to use a tool");
  }
  return say("wants your approval");
}

/** A reason in a sentence's middle: lower-case first letter, no full stop, no code. */
const clause = (text: string) =>
  text
    .replace(/`[^`]*`/g, "it")
    .replace(/[.!]+$/, "")
    .replace(/^./, (c) => c.toLowerCase());

/** What a request is called on its own: "the push to main", or "Notes's request". */
export const requestNoun = (item: SupervisorStatusItem) =>
  item.noun ?? (item.kind === "question" ? `${item.chat}'s question` : `${item.chat}'s request`);

/**
 * One sentence about an item that waits on the person: what it wants, the pick and why. The pick
 * is the Supervisor's own word, not the agent's: a paragraph of its own after the sentence, which
 * the app shows as a line of its own (see `pickLine`).
 */
function waitingSentence(item: SupervisorStatusItem): string {
  const what = `${item.chat} ${item.plain ?? item.text.replace(/\.$/, "")}`;
  if (item.kind === "failure") return `${item.chat} stopped with an error.`;
  if (item.kind === "paused") return `${what.replace(/\.$/, "")}.`;
  // A question is never "safe to allow" nor "your call": what it asks, and the pick.
  if (item.kind === "question") return `${what}.${item.pick ? `\n\n${pickLine(item.pick)}` : ""}`;
  if (item.group === "need-you") return `${what}, safe to allow.`;
  // Risky: never called safe. The pick, when it is to decline, with why in words.
  if (item.pick === "decline")
    return `${what}; I'd decline${item.why ? `, ${clause(item.why)}` : ""}.`;
  return `${what}, which needs your call${item.why ? `: ${clause(item.why)}` : ""}.`;
}

/** "Game QA and HUD polish", "Game QA, HUD polish and Notes". */
const names = (list: readonly string[]) =>
  list.length <= 1 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;

/** Whether a sentence ends with the Supervisor's pick, a paragraph of its own. */
const endsWithPick = (sentence: string) => /\n\nMy pick: [^\n]*$/.test(sentence);

/** A topic's sentences as text: one paragraph, broken after each that ends with the pick. */
const paragraph = (sentences: readonly string[]) =>
  sentences.reduce(
    (text, sentence, index) =>
      index === 0
        ? sentence
        : `${text}${endsWithPick(sentences[index - 1] ?? "") ? "\n\n" : " "}${sentence}`,
    "",
  );

/** A topic's sentences, at most `TOPIC_SENTENCES`: the first ones, then how many more. */
function topic(sentences: string[], more: (n: number) => string): string[] {
  if (sentences.length <= TOPIC_SENTENCES) return sentences;
  const kept = sentences.slice(0, TOPIC_SENTENCES - 1);
  return [...kept, more(sentences.length - kept.length)];
}

/**
 * The status answer: what needs the person (each with the pick and why), what finished, and what
 * is still running, one short paragraph each.
 */
export function statusProse(items: readonly SupervisorStatusItem[]): string {
  const waiting = items.filter((item) => item.group === "need-you" || item.group === "your-call");
  const finished = items.filter((item) => item.group === "finished");
  const working = items.filter((item) => item.group === "working");
  if (!waiting.length && !finished.length)
    return working.length
      ? `Nothing needs you right now. ${names(working.map((item) => item.chat))} ${working.length === 1 ? "is" : "are"} still working.`
      : SUPERVISOR_STATUS_EMPTY;
  const paragraphs: string[][] = [];
  if (waiting.length)
    paragraphs.push(
      topic(
        waiting.map(waitingSentence),
        (n) => `${n} more ${n === 1 ? "needs" : "need"} you too.`,
      ),
    );
  if (finished.length)
    paragraphs.push(
      topic(
        finished.map(
          (item) =>
            `${item.chat} finished${item.files ? `, ${item.files} ${item.files === 1 ? "file" : "files"} changed` : ""}.`,
        ),
        (n) => `${n} more finished.`,
      ),
    );
  if (working.length) {
    const shown = working.slice(0, 3).map((item) => item.chat);
    const rest = working.length - shown.length;
    paragraphs.push([
      `${names(rest ? [...shown, `${rest} more`] : shown)} ${working.length === 1 ? "is" : "are"} still working.`,
    ]);
  }
  return paragraphs.map(paragraph).join("\n\n");
}

/**
 * What "Allow…" or "Decline…" did, in one or two sentences: how many it allowed or what it declined,
 * what was answered elsewhere, and what still waits for the person.
 */
export function resultProse(
  done: { allowed: number; declined?: SupervisorStatusItem; answered: number },
  left: readonly SupervisorStatusItem[],
): string {
  const first = done.declined
    ? `Declined ${requestNoun(done.declined)}.`
    : done.allowed
      ? `Allowed ${done.allowed}.`
      : "";
  const answered = done.answered
    ? done.declined === undefined && !done.allowed
      ? `${done.answered === 1 ? "It was" : `All ${done.answered} were`} already answered elsewhere.`
      : `${done.answered} ${done.answered === 1 ? "was" : "were"} already answered elsewhere.`
    : "";
  const nouns = left.map(requestNoun);
  const still = !left.length
    ? ""
    : left.length <= 2
      ? `${names(nouns).replace(/^./, (c) => c.toUpperCase())} ${left.length === 1 ? "is" : "are"} still waiting for you.`
      : `${left.length} more requests are still waiting for you.`;
  return [first, answered, still].filter(Boolean).join(" ") || "Nothing was waiting any more.";
}

/** A text's sentences, roughly: split after a full stop, question or exclamation mark. */
const sentencesOf = (text: string) =>
  text
    .split(/(?<=[.!?…])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);

/** Whether a sentence calls something safe: "safe", not "not sure it's safe" or "isn't safe". */
const callsSafe = (sentence: string) =>
  [...sentence.matchAll(/\bsafe\b/gi)].some(
    (match) =>
      !/(?:\bnot\b|n't|\bnever\b|\bun)[^.;:,]{0,12}$/i.test(sentence.slice(0, match.index)),
  );

/**
 * What is wrong with an answer, if anything: a topic longer than `TOPIC_SENTENCES`, a command in
 * code, or a risky item called safe.
 */
export function proseProblems(prose: string, items: readonly SupervisorStatusItem[]): string[] {
  const problems: string[] = [];
  for (const paragraph of prose.split(/\n\s*\n/))
    if (sentencesOf(paragraph).length > TOPIC_SENTENCES)
      problems.push(`More than ${TOPIC_SENTENCES} sentences: ${paragraph}`);
  if (/`/.test(prose)) problems.push("Shows code");
  for (const item of items) {
    if (item.group !== "your-call") continue;
    for (const sentence of sentencesOf(prose))
      if (sentence.includes(item.chat) && callsSafe(sentence))
        problems.push(`Calls a risky request safe: ${sentence}`);
  }
  return problems;
}
