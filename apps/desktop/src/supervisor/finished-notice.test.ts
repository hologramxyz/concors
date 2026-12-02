import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AgentInfo, AgentItem } from "@concors/protocol";
import { AgentsContext } from "@/agents/context";
import { TimelineItem } from "@/agents/timeline-item";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SupervisorReferences } from "./reference-context";
import type { SupervisorReference } from "./reference-text";
import { SessionLinkContext } from "./session-link";
import {
  FINISHED_TITLE,
  finishedNotice,
  botFolds,
  finishedFolds,
  finishedRuns,
  finishedWord,
  handoffResult,
  handoffRow,
  quoteImages,
  quotePreview,
  ellipsisTrim,
} from "./finished-notice";
import { markFailureSeen } from "@/agents/seen-updates";
import type { TimelineEntry } from "@/agents/thinking";

const SUPERVISOR = "11111111-1111-4111-8111-111111111111";
const CHAT = "22222222-2222-4222-8222-222222222222";

function notice(text: string, overrides: Partial<AgentItem> = {}): AgentItem {
  return {
    id: `supervisor-watch:${SUPERVISOR}:${CHAT}:turn-1:done`,
    sessionId: SUPERVISOR,
    turnId: "supervisor:watch-1",
    position: 0,
    revision: 0,
    kind: "system",
    title: FINISHED_TITLE,
    text,
    detail: "",
    status: "completed",
    createdAt: "2026-11-24T00:00:00.000Z",
    origin: { supervisorId: SUPERVISOR, deliveryId: "watch-1" },
    ...overrides,
  };
}

const sentence = (word = "finished") =>
  `**Star Catcher / [Game QA](concors://session/${CHAT})** ${word}.`;
const haiku = "Maple leaves let go\ndrifting on the cooling wind\ndusk arrives sooner";
const quoted = (text: string) =>
  text
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");

describe("finishedNotice", () => {
  it("reads a reply under the label, keeping its line breaks", () => {
    const text = `${sentence()}\n\nAgent’s reply:\n\n${quoted(`Saved it:\n\n${haiku}`)}`;
    expect(finishedNotice(notice(text))).toEqual({
      sessionId: CHAT,
      state: "done",
      quote: `Saved it:\n\n${haiku}`,
      cut: false,
    });
  });

  it("reads a notice without a reply as the row alone", () => {
    const text = `${sentence()}\n\nNo final text reply was saved. Open the chat for its tool output.`;
    expect(finishedNotice(notice(text))).toEqual({
      sessionId: CHAT,
      state: "done",
      quote: null,
      cut: false,
    });
  });

  it("tells a reply the daemon cut short", () => {
    const text = `${sentence()}\n\nAgent’s reply:\n\n> Part one\n\nRead the original chat for the full reply.`;
    expect(finishedNotice(notice(text))).toMatchObject({ quote: "Part one", cut: true });
  });

  it("reads a failed chat's error, quoted with no label", () => {
    const text = `${sentence("failed")}\n\n> Provider exited with code 1`;
    const item = notice(text, { id: `supervisor-watch:${SUPERVISOR}:${CHAT}:turn-1:failed` });
    expect(finishedNotice(item)).toEqual({
      sessionId: CHAT,
      state: "failed",
      quote: "Provider exited with code 1",
      cut: false,
      error: true,
    });
  });

  it("reads an interrupted chat, with or without a reply", () => {
    const id = `supervisor-watch:${SUPERVISOR}:${CHAT}:turn-1:interrupted`;
    const none = `${sentence("interrupted")}\n\nNo final text reply was saved. Open the chat for its tool output.`;
    expect(finishedNotice(notice(none, { id }))).toMatchObject({
      state: "interrupted",
      quote: null,
    });
    const reply = `${sentence("interrupted")}\n\nAgent’s reply:\n\n> Halfway`;
    expect(finishedNotice(notice(reply, { id }))).toMatchObject({ quote: "Halfway" });
  });

  it("names each ending as a step's row does", () => {
    expect(["done", "failed", "interrupted"].map((s) => finishedWord(s as never))).toEqual([
      "Finished",
      "Failed",
      "Stopped",
    ]);
  });

  describe("leaves to the notice as written", () => {
    const text = `${sentence()}\n\nAgent’s reply:\n\n> Done.`;
    it.each([
      ["another title", notice(text, { title: "Input no longer pending" })],
      ["a message that is not Supervisor's", notice(text, { origin: undefined })],
      ["not a system line", notice(text, { kind: "assistant" })],
      ["an ID with no ending", notice(text, { id: `supervisor-watch:${SUPERVISOR}:${CHAT}` })],
      ["an ID with an unknown ending", notice(text, { id: `supervisor-watch:a:${CHAT}:t:paused` })],
      ["a sentence for another ending", notice(text.replace("finished.", "failed."))],
      ["a sentence linking another chat", notice(text.replace(CHAT, "someone-else"))],
      ["no body", notice(sentence())],
      ["a reply that is not quoted", notice(`${sentence()}\n\nAgent’s reply:\n\nDone.`)],
      ["an empty reply", notice(`${sentence()}\n\nAgent’s reply:\n\n> `)],
      ["text after the reply", notice(`${text}\n\nSomething else.`)],
      ["other wording", notice(`${sentence()}\n\nNo reply was saved.`)],
    ])("%s", (_, item) => expect(finishedNotice(item)).toBeNull());
  });
});

/**
 * The daemon's own watcher, given just enough of a store to post its notices: the client must
 * still read what it writes when a watched chat's turn ends, and a change to its wording fails
 * here. It is loaded by path at run time, as in answered-notice.test.ts.
 */
describe("the daemon's finished notice", () => {
  interface Watches {
    track(supervisorId: string, sessionId: string, id: string): void;
    observe(event: unknown): void;
  }
  type WatchesClass = new (
    store: unknown,
    agents: unknown,
    source: (id: string) => unknown,
    target: (id: string) => unknown,
    delivering: () => boolean,
    selected: () => Set<string>,
  ) => Watches;

  async function ended(after: object, reply?: string) {
    const path = new URL("../../../../packages/daemon/src/supervisor/watch.ts", import.meta.url)
      .href;
    const { SupervisorWatches } = (await import(/* @vite-ignore */ path)) as {
      SupervisorWatches: WatchesClass;
    };
    const records = new Map<string, unknown>();
    const items = new Map<string, AgentItem>();
    const agent = (id: string, extra: object = {}) => ({
      id,
      projectId: "project-1",
      name: "Game QA",
      status: "working",
      turnId: "turn-1",
      pending: [],
      ...extra,
    });
    let target = agent(CHAT);
    const store = {
      keepAgents: () => undefined,
      supervisorRecord: (key: string) => records.get(key),
      supervisorRecords: (prefix: string) =>
        [...records].filter(([key]) => key.startsWith(prefix)).map(([, value]) => value),
      saveSupervisorRecord: (key: string, value: unknown) => records.set(key, value),
      agentItem: (_: string, id: string) => items.get(id),
      agent: (id: string) => (id === CHAT ? target : agent(id)),
      agentTurnItems: () => (reply === undefined ? [] : [{ kind: "assistant", text: reply }]),
      snapshot: () => ({ projects: [{ id: "project-1", name: "Star Catcher" }] }),
    };
    const agents = {
      recordSupervisorUpdate: (_: string, item: AgentItem) => items.set(item.id, item),
    };
    const watches = new SupervisorWatches(
      store,
      agents,
      (id) => agent(id),
      () => target,
      () => false,
      () => new Set([SUPERVISOR]),
    );
    watches.track(SUPERVISOR, CHAT, "watch-1");
    target = agent(CHAT, after);
    watches.observe({ type: "agent.state", agent: target });
    return [...items.values()].find((item) => item.title === FINISHED_TITLE);
  }

  it("is read with its reply, line breaks and all", async () => {
    const item = await ended({ status: "done" }, `I saved this haiku:\n\n${haiku}`);
    expect(item).toBeDefined();
    expect(finishedNotice(item!)).toEqual({
      sessionId: CHAT,
      state: "done",
      quote: `I saved this haiku:\n\n${haiku}`,
      cut: false,
    });
  });

  it("is read without a reply", async () => {
    const item = await ended({ status: "done" });
    expect(finishedNotice(item!)).toEqual({
      sessionId: CHAT,
      state: "done",
      quote: null,
      cut: false,
    });
  });

  it("is read with a reply the daemon cut short", async () => {
    const item = await ended({ status: "done" }, "word ".repeat(1000));
    expect(finishedNotice(item!)).toMatchObject({ cut: true });
    expect(finishedNotice(item!)?.quote).toHaveLength(3000);
  });

  it("is read when the chat failed, with its error", async () => {
    const item = await ended({ status: "failed", error: "Provider exited with code 1" });
    expect(finishedNotice(item!)).toEqual({
      sessionId: CHAT,
      state: "failed",
      quote: "Provider exited with code 1",
      cut: false,
      error: true,
    });
  });

  it("is read when the chat was interrupted", async () => {
    const item = await ended({ status: "interrupted" });
    expect(finishedNotice(item!)).toMatchObject({ state: "interrupted", quote: null });
  });
});

describe("the finished row", () => {
  const known = [
    { id: CHAT, kind: "Agent", label: "Game QA", workspace: "Star Catcher" },
  ] as SupervisorReference[];
  const chatState = (more: Partial<AgentInfo> = {}) =>
    ({ id: CHAT, provider: "codex", pending: [], ...more }) as unknown as AgentInfo;
  const agent = chatState();
  const render = (item: TimelineEntry, agents: AgentInfo[] = [agent]) =>
    renderToStaticMarkup(
      createElement(
        TooltipProvider,
        null,
        createElement(
          AgentsContext,
          { value: agents },
          createElement(
            SessionLinkContext,
            { value: () => undefined },
            createElement(
              SupervisorReferences,
              { value: known },
              createElement(TimelineItem, { item, live: false }),
            ),
          ),
        ),
      ),
    );
  const text = (html: string) =>
    html
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  it("counts a reply's images instead of showing each as missing", () => {
    const one = render(
      notice(`${sentence()}\n\nAgent’s reply:\n\n${quoted("Here it is:\n![Chart](chart.png)")}`),
    );
    expect(one).not.toContain("Image not available");
    expect(text(one)).toBe("Star Catcher / Game QA Finished Here it is: 1 image in the chat");
    const only = render(
      notice(`${sentence()}\n\nAgent’s reply:\n\n${quoted("![a](a.png) ![b](b.png)")}`),
    );
    expect(only).not.toContain("data-finished-quote");
    expect(text(only)).toBe("Star Catcher / Game QA Finished 2 images in the chat");
  });

  const reply = (text: string) =>
    render(notice(`${sentence()}\n\nAgent’s reply:\n\n${quoted(text)}`));

  it("folds a long reply to two lines of its text, its blocks read as lines", () => {
    const html = reply(
      "Fixed the HUD.\n\n## Changes\n\n- Score counter\n- Pause menu\n\n```ts\nhud.layout();\n```\n\nThe pause menu still needs a look.",
    );
    expect(html).toContain("line-clamp-2");
    for (const block of ["<pre", "<h2", "<ul", "<li"]) expect(html).not.toContain(block);
    expect(text(html)).toBe(
      "Star Catcher / Game QA Finished Fixed the HUD. Changes Score counter Pause menu hud.layout(); The pause menu still needs a look.",
    );
    expect(html).toContain("<code>hud.layout();</code>");
    // The copy button copies the reply as written, not the folded lines.
    expect(html).toContain('aria-label="Copy quote"');
  });

  it("shows a short reply whole, with nothing to open", () => {
    const html = reply("Done. All 48 tests pass.");
    expect(text(html)).toBe("Star Catcher / Game QA Finished Done. All 48 tests pass.");
    expect(html).not.toContain("aria-expanded");
  });

  it("folds a reply that is only a code block to its lines as inline code", () => {
    const html = reply("```sh\npnpm install\npnpm test --filter game\npnpm build\n```");
    expect(html).not.toContain("<pre");
    expect(html).toContain("<code>pnpm install</code><br/>");
    expect(html).toContain("<code>pnpm test --filter game</code>");
  });

  it("keeps a finished or stopped turn on one quiet line, with no action", () => {
    const done = render(notice(`${sentence()}\n\nAgent’s reply:\n\n> All good.`));
    expect(text(done)).toBe("Star Catcher / Game QA Finished All good.");
    const stopped = render(
      notice(
        `${sentence("interrupted")}\n\nNo final text reply was saved. Open the chat for its tool output.`,
        {
          id: `supervisor-watch:${SUPERVISOR}:${CHAT}:turn-1:interrupted`,
        },
      ),
    );
    expect(text(stopped)).toBe("Star Catcher / Game QA Stopped");
    expect(done).not.toContain("text-destructive");
  });

  const failure = (turn = 1) =>
    notice(`${sentence("failed")}\n\n> Provider exited with code 1`, {
      id: `supervisor-watch:${SUPERVISOR}:${CHAT}:turn-${turn}:failed`,
    });
  const failedChat = (updatedAt = "2026-11-24T10:00:00.000Z") =>
    chatState({ status: "failed", updatedAt });

  it("puts Failed first in the block, in the error colour, then plain words, then Open chat", () => {
    const html = render(failure(), [failedChat()]);
    // The raw error is behind the chevron.
    expect(text(html)).toBe("Star Catcher / Game QA Failed Stopped unexpectedly Open chat");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toMatch(/text-destructive">Failed</);
    expect(html).not.toContain("bg-warning"); // no attention dot
  });

  it.each([
    ["a later result of its chat", { finishedLater: true as const }, () => [failedChat()]],
    ["its chat working again", {}, () => [chatState({ status: "working" })]],
    ["its chat finishing since", {}, () => [chatState({ status: "done" })]],
    ["a chat the app no longer lists", {}, () => []],
    [
      "its chat being opened",
      {},
      () => {
        const seen = failedChat("2026-11-24T11:00:00.000Z");
        markFailureSeen(seen);
        return [seen];
      },
    ],
  ])(
    "is a quiet row after %s: Failed small in the error colour, then plain words",
    (_, extra, agents) => {
      const html = render({ ...failure(), ...extra }, agents());
      expect(text(html)).toBe("Star Catcher / Game QA Failed Stopped unexpectedly");
      expect(html).toMatch(/text-xs text-destructive">Failed</);
      expect(html).not.toContain("font-semibold");
      // The raw error is behind the chevron.
      expect(html).not.toContain("exited with code");
      expect(html).toContain('aria-expanded="false"');
      expect(html).not.toContain("Open chat");
    },
  );

  it("keeps the block while a newer failure of the same chat is still unseen", () => {
    const seen = failedChat("2026-11-24T12:00:00.000Z");
    markFailureSeen(seen);
    const html = render(failure(), [failedChat("2026-11-24T13:00:00.000Z")]);
    expect(text(html)).toContain("Open chat");
  });
  it("folds a run's earlier results into one quiet line, closed", () => {
    const done = (turn: number) =>
      notice(`${sentence()}\n\nAgent’s reply:\n\n> Reply ${turn}`, {
        id: `supervisor-watch:${SUPERVISOR}:${CHAT}:turn-${turn}:done`,
      });
    const [fold, latest] = finishedFolds([done(1), done(2), done(3)], (id) => id === CHAT);
    const html = render(fold!);
    expect(html).toContain('aria-label="Earlier results"');
    expect(html).toContain('aria-expanded="false"');
    expect(text(html)).toMatch(/^2 earlier results/);
    expect(text(render(latest!))).toBe("Star Catcher / Game QA Finished Reply 3");
  });
});

describe("quotePreview", () => {
  it("keeps each line's words and drops the blocks around them", () => {
    expect(
      quotePreview("# Title\n\n- one\n* [x] two\n\n1. first\n2) second\n\n> quoted\n\n---\nlast"),
    ).toBe(["Title", "one", "two", "1\\. first", "2\\) second", "quoted", "last"].join("  \n"));
  });

  it("reads a code block's lines as inline code, fenced past their own backticks", () => {
    expect(quotePreview("```sh\npnpm test\n\nrun `x`\n```")).toBe("`pnpm test`  \n`` run `x` ``");
  });

  it("reads a table's rows as their cells", () => {
    expect(quotePreview("| Page | State |\n| --- | :-: |\n| Levels | Two broken links |")).toBe(
      "Page | State  \nLevels | Two broken links",
    );
  });

  it("keeps links, emphasis and inline code as written", () => {
    expect(quotePreview("See [the notes](https://example.com), **now**, in `notes.md`.")).toBe(
      "See [the notes](https://example.com), **now**, in `notes.md`.",
    );
  });
});

describe("ellipsisTrim", () => {
  it("takes stops and spaces off a cut so its ellipsis follows a word", () => {
    const shown = (text: string) => text.slice(0, text.length - ellipsisTrim(text)) + "…";
    expect(shown("on narrow phones.")).toBe("on narrow phones…");
    expect(shown("the score counter, ")).toBe("the score counter…");
    expect(shown("What changed:")).toBe("What changed…");
    expect(shown("first; second;")).toBe("first; second…");
    expect(shown("Wait...")).toBe("Wait…");
    expect(shown("a:;. ")).toBe("a…");
  });

  it("keeps a question or an exclamation, and a word as it is", () => {
    expect(ellipsisTrim("Ship it?")).toBe(0);
    expect(ellipsisTrim("Done!")).toBe(0);
    expect(ellipsisTrim("which overlapped")).toBe(0);
    expect(ellipsisTrim("")).toBe(0);
  });
});

describe("quoteImages", () => {
  it("takes a reply's images out and counts them", () => {
    expect(quoteImages("Before\n![Chart](out/chart.png)\nAfter")).toEqual({
      text: "Before\nAfter",
      images: 1,
    });
    expect(quoteImages('See ![a](<a b.png> "A") and ![](b.png).')).toEqual({
      text: "",
      images: 2,
    });
  });

  it("leaves no stray fragment where an image sat in a sentence, and keeps all real text", () => {
    // The fixture's reply: "And ." would be all that is left of its second sentence.
    expect(
      quoteImages(
        "Here is the page:\n\n![The pricing page](shot.png)\n\nAnd ![a missing one](gone.png).",
      ),
    ).toEqual({ text: "Here is the page:", images: 2 });
    expect(quoteImages("Done. And here is ![it](a.png). Ship it?")).toEqual({
      text: "Done. Ship it?",
      images: 1,
    });
    expect(
      quoteImages("The header in ![shot](a.png) still overlaps the logo ![b](b.png)."),
    ).toEqual({
      text: "The header in still overlaps the logo.",
      images: 2,
    });
    expect(quoteImages("- See ![a](a.png) for the layout")).toEqual({
      text: "- See for the layout",
      images: 1,
    });
  });

  it("leaves images in a code block as text, and a reply with none as it was", () => {
    const code = "```md\n![x](x.png)\n```";
    expect(quoteImages(code)).toEqual({ text: code, images: 0 });
    expect(quoteImages(haiku)).toEqual({ text: haiku, images: 0 });
  });
});

describe("finishedRuns", () => {
  const reply = { ...notice("Done."), id: "reply", title: "Codex", kind: "assistant" as const };
  const ended = (turn: number, status = "failed", chat = CHAT) =>
    notice(`${sentence(status === "done" ? "finished" : status)}\n\n> Out of credits`, {
      id: `supervisor-watch:${SUPERVISOR}:${chat}:turn-${turn}:${status}`,
    });
  const later = (view: TimelineEntry[]) => finishedRuns(view).map((entry) => !!entry.finishedLater);

  it("leaves only each chat's most recent result able to ask for a person", () => {
    expect(later([ended(1), ended(2, "done"), ended(3)])).toEqual([true, true, false]);
  });

  it("looks past other rows and other chats' results", () => {
    const OTHER = "33333333-3333-4333-8333-333333333333";
    const other = {
      ...ended(2),
      id: `supervisor-watch:${SUPERVISOR}:${OTHER}:turn-2:failed`,
      text: `**Star Catcher / [HUD](concors://session/${OTHER})** failed.\n\n> Out of credits`,
    };
    expect(later([ended(1), reply, other])).toEqual([false, false, false]);
    expect(later([ended(1), other, ended(3)])).toEqual([true, false, false]);
  });

  it("keeps every notice in its place", () => {
    const view = [ended(1), reply, ended(2)];
    expect(finishedRuns(view).map((entry) => entry.id)).toEqual(view.map((entry) => entry.id));
  });
});

describe("finishedFolds", () => {
  const OTHER = "33333333-3333-4333-8333-333333333333";
  const known = (id: string) => id === CHAT || id === OTHER;
  const ended = (turn: number, status = "done", chat = CHAT): TimelineEntry =>
    notice(
      `**Star Catcher / [Chat](concors://session/${chat})** ${status === "done" ? "finished" : status}.\n\n> Reply ${turn}`,
      { id: `supervisor-watch:${SUPERVISOR}:${chat}:turn-${turn}:${status}` },
    );
  const run = (count: number) => Array.from({ length: count }, (_, i) => ended(i + 1));
  /** Each row as its id's turn, with a fold as "fold:" and the turns it holds. */
  const shape = (view: TimelineEntry[]) =>
    finishedFolds(view, known).map((entry) =>
      entry.earlierResults
        ? `fold:${entry.earlierResults.map((row) => row.id.split(":").at(-2)).join(",")}`
        : (entry.id.split(":").at(-2) ?? entry.id),
    );

  it("leaves two results in a row as they are", () => {
    const view = run(2);
    expect(finishedFolds(view, known)).toEqual(view);
  });

  it("folds three to the latest, under one line for the two before it", () => {
    const rows = finishedFolds(run(3), known);
    expect(shape(run(3))).toEqual(["fold:turn-1,turn-2", "turn-3"]);
    expect(rows[0]!.id).toBe(run(3)[0]!.id);
  });

  it("folds a run of nine to the latest and eight earlier results", () => {
    const rows = finishedFolds(run(9), known);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.earlierResults).toHaveLength(8);
    expect(rows[1]!.id).toBe(run(9)[8]!.id);
  });

  it("ends a run at a failed or stopped result, which stays in view", () => {
    const view = [ended(1), ended(2), ended(3, "failed"), ended(4), ended(5), ended(6)];
    expect(shape(view)).toEqual(["turn-1", "turn-2", "turn-3", "fold:turn-4,turn-5", "turn-6"]);
    const stopped = [...run(2), ended(3, "interrupted"), ended(4)];
    expect(finishedFolds(stopped, known)).toEqual(stopped);
  });

  it("ends a run at another chat's result, or any other row", () => {
    const other = [ended(1), ended(2), ended(3, "done", OTHER), ended(4)];
    expect(finishedFolds(other, known)).toEqual(other);
    const reply = { ...notice("Done."), id: "reply", kind: "assistant" as const };
    const replied = [ended(1), ended(2), reply, ended(3), ended(4)];
    expect(finishedFolds(replied, known)).toEqual(replied);
  });

  it("leaves a chat it cannot name as written, ending the run", () => {
    const stranger = "44444444-4444-4444-8444-444444444444";
    const view = [ended(1), ended(2), ended(3, "done", stranger), ended(4)];
    expect(finishedFolds(view, known)).toEqual(view);
  });

  it("takes a new arrival as the latest, keeping the fold's id and raising its count", () => {
    const before = finishedFolds(run(3), known);
    const after = finishedFolds(run(4), known);
    expect(after[0]!.id).toBe(before[0]!.id);
    expect(before[0]!.earlierResults).toHaveLength(2);
    expect(after[0]!.earlierResults).toHaveLength(3);
    expect(after[1]!.id).toBe(run(4)[3]!.id);
  });
});

describe("a hand-off's result", () => {
  const item = (id: string, text: string) => ({
    kind: "system" as const,
    title: "Bot result",
    id,
    text,
    origin: { supervisorId: "asker", deliveryId: "d" },
  });
  it("reads as a Finished row with the asked bot in place of the chat", () => {
    expect(
      handoffResult(
        item(
          "supervisor-handoff:d1:done",
          "**[Checker](concors://session/s1)** finished.\n\n> Looks good\n> Two nits",
        ),
      ),
    ).toEqual({
      bot: "Checker",
      sessionId: "s1",
      state: "done",
      quote: "Looks good\nTwo nits",
      cut: false,
    });
    expect(
      handoffResult(
        item(
          "supervisor-handoff:d1:failed",
          "**[Checker](concors://session/s1)** failed.\n\n> Daemon restarted.",
        ),
      ),
    ).toMatchObject({ state: "failed", quote: "Daemon restarted." });
    expect(
      handoffResult(
        item(
          "supervisor-handoff:d1:done",
          "**[Checker](concors://session/s1)** finished.\n\n> Long\n\nRead the original chat for the full reply.",
        ),
      ),
    ).toMatchObject({ quote: "Long", cut: true });
    expect(
      handoffResult(
        item(
          "supervisor-handoff:d1:done",
          "**[Checker](concors://session/s1)** finished.\n\nNo final text reply was saved. Open the chat for its tool output.",
        ),
      ),
    ).toMatchObject({ quote: null });
  });
  it("draws the bot's avatar and name, the state word and the quote with its copy button", () => {
    const html = renderToStaticMarkup(
      createElement(
        TooltipProvider,
        null,
        createElement(
          AgentsContext,
          { value: [] },
          createElement(TimelineItem, {
            item: {
              ...item(
                "supervisor-handoff:d1:done",
                "**[Checker](concors://session/s1)** finished.\n\n> Looks good",
              ),
              sessionId: "asker",
              turnId: "t",
              position: 0,
              revision: 0,
              detail: "",
              status: "completed",
              createdAt: "2026-11-30T10:00:00.000Z",
            } as TimelineEntry,
            live: false,
          }),
        ),
      ),
    );
    expect(html).toContain("data-handoff-bot");
    expect(html).toContain('aria-label="Checker finished"');
    expect(html).toContain("Looks good");
    expect(html).toContain('aria-label="Copy quote"');
    expect(html).not.toContain("your request");
    expect(html).not.toContain("reply:");
  });

  it("leaves anything else as the daemon wrote it", () => {
    // The earlier wording, and a sentence that does not match its status.
    expect(
      handoffResult(
        item("supervisor-handoff:d1:done", "**Checker** finished your request.\n\n> Hi"),
      ),
    ).toBeNull();
    expect(
      handoffResult(
        item("supervisor-handoff:d1:done", "**[Checker](concors://session/s1)** failed.\n\n> Hi"),
      ),
    ).toBeNull();
    expect(handoffResult({ ...item("x", "y"), title: "Agent result" })).toBeNull();
  });
});

describe("hand-off rows", () => {
  const asker = "00000000-0000-4000-8000-0000000000a1";
  const asked = "00000000-0000-4000-8000-0000000000a2";
  const row = (text: string) =>
    handoffRow({
      kind: "system",
      title: "Bot hand-off",
      id: "supervisor-handoff-row:00000000-0000-4000-8000-0000000000a3",
      text,
      origin: { supervisorId: asker, deliveryId: "00000000-0000-4000-8000-0000000000a3" },
    });
  const lead = `**[Builder](concors://session/${asker}) › [Checker](concors://session/${asked})**`;

  it("reads a running hand-off, then how it ended", () => {
    expect(row(`${lead} in progress.\n\n> Review farewell.js`)).toEqual({
      asker: "Builder",
      askerSessionId: asker,
      asked: "Checker",
      sessionId: asked,
      running: true,
      state: "done",
      quote: "Review farewell.js",
      cut: false,
    });
    expect(row(`${lead} finished.\n\n> Looks good`)).toMatchObject({
      running: false,
      state: "done",
      quote: "Looks good",
    });
    expect(row(`${lead} failed.\n\n> Bot deleted`)).toMatchObject({
      state: "failed",
      quote: "Bot deleted",
      error: true,
    });
  });

  it("leaves anything else as written", () => {
    expect(row(`${lead} paused.\n\n> Hm`)).toBeNull();
    expect(row(`**Builder › Checker** finished.\n\n> Hm`)).toBeNull();
  });
});

describe("a failure tried again", () => {
  it("is read with the failure, marked retried", () => {
    const chat = "00000000-0000-4000-8000-0000000000c1";
    const item = {
      kind: "system" as const,
      title: FINISHED_TITLE,
      id: `supervisor-watch:00000000-0000-4000-8000-0000000000c0:${chat}:turn-1:failed`,
      text: `**Star Catcher / [Game QA](concors://session/${chat})** failed.\n\n> Fixture failure\n\nRetried.`,
      origin: { supervisorId: chat, deliveryId: "00000000-0000-4000-8000-0000000000c2" },
    };
    expect(finishedNotice(item)).toEqual({
      sessionId: chat,
      state: "failed",
      quote: "Fixture failure",
      cut: false,
      error: true,
      retried: true,
    });
  });
});

describe("botFolds", () => {
  const OWNED = "44444444-4444-4444-8444-444444444444";
  const OTHER = "55555555-5555-4555-8555-555555555555";
  const bots: Record<string, string> = { [CHAT]: "bot-a", [OWNED]: "bot-a", [OTHER]: "bot-b" };
  const botOf = (id: string) => bots[id] ?? null;
  const ended = (turn: number, chat = CHAT, status = "done"): TimelineEntry =>
    notice(
      `**[Chat](concors://session/${chat})** ${status === "done" ? "finished" : status}.\n\n> Reply ${turn}`,
      { id: `supervisor-watch:${SUPERVISOR}:${chat}:turn-${turn}:${status}` },
    );
  const answered = (turn: number, chat = CHAT): TimelineEntry =>
    notice(
      `**[Chat](concors://session/${chat})** is no longer waiting for that approval.\n\n> pnpm test\n\nAllowed once.`,
      {
        id: `supervisor-watch:${SUPERVISOR}:${chat}:input:turn-${turn}:request-${turn}`,
        title: "Input no longer pending",
      },
    );
  const waiting = (turn: number): TimelineEntry =>
    notice(
      `**[Chat](concors://session/${CHAT})** needs your approval.\n\n> pnpm test\n\nAnswer it here or in that chat.`,
      {
        id: `supervisor-watch:${SUPERVISOR}:${CHAT}:input:turn-${turn}:request-${turn}`,
        title: "Agent needs your input",
      },
    );
  const shape = (view: TimelineEntry[]) =>
    botFolds(view, botOf).map((entry) =>
      entry.earlierResults ? `fold:${entry.earlierResults.length}` : entry.id.split(":")[3],
    );

  it("folds three or more finished or answered rows from one bot, across its chats", () => {
    expect(shape([ended(1), answered(2, OWNED), ended(3)])).toEqual(["fold:2", "turn-3"]);
    expect(shape([ended(1), answered(2)])).toEqual(["turn-1", "input"]);
  });

  it("never folds a request still waiting, and another bot's row ends a run", () => {
    expect(shape([ended(1), ended(2), waiting(3), ended(4), ended(5)])).toEqual([
      "turn-1",
      "turn-2",
      "input",
      "turn-4",
      "turn-5",
    ]);
    expect(shape([ended(1), ended(2), ended(3, OTHER), ended(4)])).toEqual([
      "turn-1",
      "turn-2",
      "turn-3",
      "turn-4",
    ]);
  });

  it("leaves a failure that still needs the person in place", () => {
    expect(shape([ended(1), ended(2), ended(3, CHAT, "failed"), ended(4)])).toHaveLength(4);
  });
});
