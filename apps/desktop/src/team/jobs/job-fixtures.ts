import type { AgentItem } from "@concors/protocol";
import { ids } from "../story-fixtures";
import type { ForkMachine, Job, JobChat, JobMessage } from "./job-model";

/** Made-up jobs for the mockup stories. Riley is the person looking; Sam is a teammate. */
const riley = { id: ids.you, name: "Riley Park" };
const sam = { id: ids.sam, name: "Sam Okafor" };
const scout = { id: ids.bot, name: "scout" };

const person = (who: { id: string; name: string }) => ({ kind: "person" as const, ...who });
const bot = { kind: "bot" as const };

const doneWhen = [
  { text: "The release branch builds", met: true },
  { text: "The test suite passes", met: false },
  { text: "A pull request is open for review", met: false },
];

const buildChat: JobChat = {
  id: "chat-1",
  name: "Build release branch",
  provider: "claude",
  status: "working",
  machine: "Riley’s MacBook",
  activity: "Running pnpm test",
};

const reviewChat: JobChat = {
  id: "chat-2",
  name: "Review release PR",
  provider: "codex",
  status: "done",
  machine: "Riley’s MacBook",
  activity: "Found one broken link",
};

const opening: JobMessage[] = [
  {
    id: "m1",
    author: person(riley),
    time: "10:00",
    text: "@scout can you prepare the 2.4 website release?",
  },
  {
    id: "m2",
    author: bot,
    time: "10:00",
    text: "Starting on your machine with Claude Code: cut release/2.4, bump the version, get the suite green and open a pull request.",
  },
  {
    id: "m3",
    author: bot,
    time: "10:19",
    text: "The branch builds. Two snapshot tests fail because the header shows the version, so I asked the chat to update them and rerun the suite.",
  },
  {
    id: "m4",
    author: person(sam),
    time: "10:22",
    text: "@scout can you bump the docs site version too while you’re there?",
  },
  { id: "m5", author: bot, time: "10:23", text: "Added it to the build chat’s next step." },
];

export const working: Job = {
  id: "job-1",
  title: "Website release",
  bot: scout,
  host: riley,
  room: "launch",
  state: "working",
  doneWhen,
  chats: [buildChat],
  outputs: [{ kind: "branch", name: "release/2.4" }],
  thread: opening,
};

export const needsYou: Job = {
  ...working,
  state: "needs-you",
  chats: [
    {
      ...buildChat,
      status: "needs_input",
      // As the Tasks list summarises a pending command (personal/task-action.ts).
      activity: "Decide whether to run “pnpm publish --dry-run”",
    },
  ],
  needs: {
    chat: "Build release branch",
    title: "Wants to run a command",
    why: "It checks what the package would publish, without publishing it.",
    command: "pnpm publish --dry-run",
    waited: "Waiting 2m",
    allow: "Allow once",
    decline: "Decline",
  },
  thread: [
    ...opening,
    {
      id: "m6",
      author: bot,
      time: "10:31",
      text: "The suite passes. The chat wants to check the package with a dry-run publish before opening the pull request.",
    },
  ],
};

const prOutputs: Job["outputs"] = [
  { kind: "branch", name: "release/2.4" },
  { kind: "pr", number: 412, title: "Release 2.4", added: 725, removed: 30 },
];

export const paused: Job = {
  ...working,
  state: "paused",
  chats: [{ ...buildChat, status: "done", activity: "Opened #412" }, reviewChat],
  outputs: prOutputs,
  doneWhen: doneWhen.map((item, index) => ({ ...item, met: index < 2 })),
  used: { steps: 20, minutes: 88 },
  thread: [
    ...opening,
    {
      id: "m7",
      author: bot,
      time: "11:28",
      text: "Opened #412. The review found one broken link in the changelog. I’ve reached my step limit, so I’ll wait before fixing it.",
    },
  ],
};

const { used: _used, ...pausedWithoutUse } = paused;

export const done: Job = {
  ...pausedWithoutUse,
  state: "done",
  chats: [
    { ...buildChat, status: "done", activity: "Opened #412" },
    { ...reviewChat, activity: "Approved" },
  ],
  outputs: [...prOutputs, { kind: "artifact", title: "2.4 release notes" }],
  doneWhen: doneWhen.map((item) => ({ ...item, met: true })),
  thread: [
    ...opening,
    {
      id: "m8",
      author: bot,
      time: "11:06",
      text: "Done. #412 is open and reviewed, and the release notes are in Artifacts.",
    },
  ],
};

export const stuck: Job = {
  ...working,
  state: "stuck",
  chats: [{ ...buildChat, status: "failed", activity: "CDN token missing" }],
  thread: [
    ...opening,
    {
      id: "m9",
      author: bot,
      time: "10:40",
      text: "I’m stuck. The suite failed the same way twice: the CDN token isn’t set on this machine. Add it and reply here, and I’ll continue.",
    },
  ],
};

/** Sam asked the bot in #launch, so it runs on Sam's machine; Riley can watch and fork. */
export const teammates: Job = {
  ...working,
  id: "job-2",
  title: "Fix checkout timeout",
  host: sam,
  outputs: [],
  chats: [
    {
      id: "chat-3",
      name: "Reproduce checkout timeout",
      provider: "claude",
      status: "working",
      machine: "Sam’s desktop",
      activity: "Running the load test",
      repo: "acme/checkout",
      turns: 5,
    },
  ],
  thread: [
    {
      id: "t1",
      author: person(sam),
      time: "10:40",
      text: "@scout checkout times out under load, can you look?",
    },
    {
      id: "t2",
      author: bot,
      time: "10:41",
      text: "Starting on Sam’s machine: reproduce it with the load test, then find the slow call.",
    },
  ],
};

export const proposed: Job = { ...working, id: "job-3", state: "proposed", chats: [], outputs: [] };

const at = "2026-12-20T10:20:00.000Z";
const item = (
  id: string,
  kind: AgentItem["kind"],
  text: string,
  extra: Partial<AgentItem> = {},
): AgentItem => ({
  id,
  sessionId: "00000000-0000-4000-8000-000000000301",
  turnId: "turn-" + id,
  position: Number(id.replace(/\D/g, "")) || 0,
  revision: 0,
  kind,
  title: kind === "tool" ? "Shell" : "",
  text,
  detail: "",
  status: "completed",
  createdAt: at,
  ...extra,
});

/**
 * The chat the bot drives. `driver` marks the prompts the bot sent: the timeline will label them
 * "From @scout" once items carry who sent them.
 */
export const drivenChat: (AgentItem & { driver?: string })[] = [
  {
    ...item(
      "i1",
      "user",
      "Cut release/2.4 from main, bump the website to 2.4.0 and run the full test suite.",
    ),
    driver: "scout",
  },
  item("i2", "tool", "git switch -c release/2.4 && pnpm version 2.4.0", {
    presentation: {
      type: "shell",
      command: "git switch -c release/2.4 && pnpm version 2.4.0",
      output: "Switched to a new branch 'release/2.4'\nv2.4.0",
      exitCode: 0,
    },
  }),
  item("i3", "tool", "pnpm test", {
    presentation: {
      type: "shell",
      command: "pnpm test",
      output: "2 failed, 318 passed\n  header.snap: version text changed",
      exitCode: 1,
    },
  }),
  item(
    "i4",
    "assistant",
    "The branch builds. Two snapshot tests fail because the header shows the version, which is expected after the bump.",
  ),
  {
    ...item(
      "i5",
      "user",
      "Update those two snapshots, then rerun the suite. Don't change any other test.",
    ),
    driver: "scout",
  },
  item("i6", "tool", "pnpm test -u header", {
    status: "running",
    presentation: { type: "shell", command: "pnpm test -u header" },
  }),
];

/** Sam's chat in the checkout job, as Riley watches it. */
export const samChat: (AgentItem & { driver?: string })[] = [
  {
    ...item("s1", "user", "Run the checkout load test against staging and find the slowest call."),
    driver: "scout",
  },
  item("s2", "tool", "pnpm load-test checkout --users 200", {
    presentation: {
      type: "shell",
      command: "pnpm load-test checkout --users 200",
      output: "p95 8.4s, 37 timeouts\n  slowest: POST /tax/quote 7.9s",
      exitCode: 0,
    },
  }),
  item(
    "s3",
    "assistant",
    "The timeouts come from the tax quote call, which runs once per cart line instead of once per cart.",
  ),
  {
    ...item("s4", "user", "Batch the tax quote per cart, then rerun the load test."),
    driver: "scout",
  },
  item("s5", "tool", "pnpm load-test checkout --users 200", {
    status: "running",
    presentation: { type: "shell", command: "pnpm load-test checkout --users 200" },
  }),
];

/** Riley's machines: checkout is cloned on the MacBook, not on the cloud machine. */
export const rileyMachines: ForkMachine[] = [
  {
    id: "m-mac",
    name: "Riley’s MacBook",
    current: true,
    projects: [
      { id: "p-website", name: "website", repo: "acme/website" },
      { id: "p-checkout", name: "checkout", repo: "acme/checkout" },
    ],
    agents: ["claude", "codex"],
  },
  {
    id: "m-cloud",
    name: "riley-cloud",
    current: false,
    projects: [{ id: "p-website-cloud", name: "website", repo: "acme/website" }],
    agents: ["codex"],
  },
];

/** The review chat in Riley's job. */
export const reviewItems: (AgentItem & { driver?: string })[] = [
  {
    ...item("r1", "user", "Review #412 for broken links and anything the release notes missed."),
    driver: "scout",
  },
  item("r2", "tool", "pnpm check-links", {
    presentation: {
      type: "shell",
      command: "pnpm check-links",
      output: "1 broken link: changelog.md → /docs/2.3/upgrade",
      exitCode: 1,
    },
  }),
  item("r3", "assistant", "One broken link in the changelog. Everything else in #412 looks right."),
];

/** A chat from Sam's earlier job, which Riley pinned. */
export const traceItems: (AgentItem & { driver?: string })[] = [
  {
    ...item("t1", "user", "Find why search takes 3 seconds for queries with a filter."),
    driver: "scout",
  },
  item("t2", "tool", "EXPLAIN ANALYZE SELECT … WHERE tag = 'sale'", {
    presentation: {
      type: "shell",
      command: "psql -c \"EXPLAIN ANALYZE SELECT … WHERE tag = 'sale'\"",
      output: "Seq Scan on products (cost=0.00..48211.00) 2914 ms",
      exitCode: 0,
    },
  }),
  item(
    "t3",
    "assistant",
    "The filter scans every product: there is no index on tag. An index brings it to 40 ms.",
  ),
];

/** Ana's chat, started from a thread in #launch. */
export const anaItems: (AgentItem & { driver?: string })[] = [
  item("a1", "user", "Draft the 2.4 launch post from the changelog. Keep it under 300 words."),
  item(
    "a2",
    "assistant",
    "Here is a first draft. It leads with faster checkout, then the new search filters.",
  ),
  item("a3", "tool", "Writing launch-post.md", { status: "running" }),
];

/** Sam's job from yesterday, finished: Riley pinned its chat. */
export const earlier: Job = {
  ...teammates,
  id: "job-0",
  title: "Speed up search",
  state: "done",
  chats: [
    {
      id: "chat-8",
      name: "Trace slow search query",
      provider: "claude",
      status: "done",
      machine: "Sam’s desktop",
      activity: "Found the slow query",
      repo: "acme/checkout",
      turns: 3,
    },
  ],
};

/** Ana's live chat is not a bot's job; it is shown through the same panel. */
export const anaJob: Job = {
  ...teammates,
  id: "job-ana",
  title: "Launch post",
  host: { id: ids.ana, name: "Ana Lima" },
  chats: [
    {
      id: "chat-9",
      name: "Draft launch post",
      provider: "claude",
      status: "working",
      machine: "Ana’s laptop",
      activity: "Writing",
      repo: "acme/website",
      turns: 2,
    },
  ],
};

/** Ana's job she made private: the channel sees only that it exists. */
export const privateJob: Job = {
  ...working,
  id: "job-5",
  title: "Rotate staging keys",
  host: { id: ids.ana, name: "Ana Lima" },
};

/** Riley's job before it starts: the request and the bot's proposal. */
export const proposedJob: Job = {
  ...proposed,
  thread: [
    ...opening.slice(0, 1),
    {
      id: "p2",
      author: bot,
      time: "10:00",
      text: "I’ll cut a release branch, bump the version and open a pull request, on your machine with Claude Code. Start when the list below looks right.",
    },
  ],
};

/** Riley's own chat, started by hand in checkout: nobody else can see it until it is shared. */
export const taxChat: JobChat = {
  id: "chat-tax",
  name: "Batch tax quotes",
  provider: "claude",
  status: "working",
  machine: "Riley’s MacBook",
  activity: "Running the checkout tests",
  repo: "acme/checkout",
  turns: 4,
};

export const taxItems: (AgentItem & { driver?: string })[] = [
  item("x1", "user", "Quote tax once per cart instead of once per line. Keep the API the same."),
  item("x2", "tool", 'rg -n "quoteTax" src', {
    presentation: {
      type: "shell",
      command: 'rg -n "quoteTax" src',
      output: "src/cart/lines.ts:42  await quoteTax(line)\nsrc/cart/total.ts:18  quoteTax(cart)",
      exitCode: 0,
    },
  }),
  item(
    "x3",
    "assistant",
    "Lines call quoteTax one at a time. I’ll collect them and quote the cart once, then split the result back per line.",
  ),
  item("x4", "tool", "pnpm test checkout", {
    status: "running",
    presentation: { type: "shell", command: "pnpm test checkout" },
  }),
];
