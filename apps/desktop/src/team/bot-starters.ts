/**
 * What a new bot offers to do before the person has written: two pieces of work in its role, a
 * twice-daily check-in, and the person's own words. The work is sent as a message, so it runs as
 * any request does; the check-in is two weekday automations.
 */
export interface Starter {
  readonly title: string;
  readonly detail: string;
  readonly prompt: string;
}

const STARTERS: Record<string, readonly [Starter, Starter]> = {
  "Software engineer": [
    {
      title: "Find what's broken",
      detail: "Failing sessions, open bugs and stuck tasks",
      prompt:
        "Look through the board and my machine's recent sessions for anything broken or stuck, and tell me what to fix first.",
    },
    {
      title: "Pick up the next task",
      detail: "The most useful thing on the board, planned",
      prompt: "Pick the most useful open task on the board and plan how you would build it.",
    },
  ],
  "Code reviewer": [
    {
      title: "Review what's open",
      detail: "Open pull requests, riskiest first",
      prompt:
        "List the open pull requests you can see, riskiest first, and review the riskiest one.",
    },
    {
      title: "Set the review bar",
      detail: "A short checklist for this team's changes",
      prompt: "Draft a short review checklist for this team's changes and tell me what it is for.",
    },
  ],
  "Product designer": [
    {
      title: "Critique a flow",
      detail: "The steps, the friction, and what to change",
      prompt: "Ask me which flow to look at, then walk through it and say what you would change.",
    },
    {
      title: "Audit the design tasks",
      detail: "What's open on the board for design",
      prompt: "Go through the design work on the board and tell me what is unclear or missing.",
    },
  ],
  "Release manager": [
    {
      title: "Check what's ready to ship",
      detail: "Merged, in review and blocking",
      prompt:
        "Summarize what is ready to ship, what is still in review, and what blocks a release.",
    },
    {
      title: "Own the next release",
      detail: "A checklist with dates and owners",
      prompt: "Draft a checklist for the next release with an owner for each step.",
    },
  ],
  "QA engineer": [
    {
      title: "Find what's untested",
      detail: "Recent changes without tests or a test plan",
      prompt: "Find recent work on the board without a test plan and suggest the tests it needs.",
    },
    {
      title: "Write a test plan",
      detail: "For the change you name",
      prompt: "Ask me which change to cover, then write its test plan with the edge cases.",
    },
  ],
  "Security reviewer": [
    {
      title: "Look for risks",
      detail: "Open changes and settings, worst first",
      prompt: "Look through what you can reach for security risks and list them, worst first.",
    },
    {
      title: "Write a threat model",
      detail: "For the feature you name",
      prompt: "Ask me which feature to model, then list its threats and how to handle each.",
    },
  ],
  "DevOps engineer": [
    {
      title: "Check the machines",
      detail: "What's running, failing or stuck",
      prompt: "Check my machine's projects and sessions for anything failing or stuck.",
    },
    {
      title: "Plan a deploy checklist",
      detail: "Steps, checks and how to roll back",
      prompt: "Draft a deploy checklist with the checks to run and how to roll back.",
    },
  ],
  Writer: [
    {
      title: "Draft release notes",
      detail: "From what was finished recently",
      prompt: "Draft release notes from the work finished recently on the board.",
    },
    {
      title: "Tidy a document",
      detail: "Clearer and shorter, same meaning",
      prompt: "Ask me which document to tidy, then make it clearer and shorter.",
    },
  ],
  "Product manager": [
    {
      title: "Triage the board",
      detail: "What matters, what's stale, what's missing",
      prompt: "Triage the board: what matters most this week, what is stale, and what is missing.",
    },
    {
      title: "Plan this week",
      detail: "Priorities with an owner for each",
      prompt: "Propose this week's priorities from the board, with an owner for each.",
    },
  ],
  Researcher: [
    {
      title: "Research a question",
      detail: "Sources compared, with links",
      prompt: "Ask me what to research, then compare the sources and link them.",
    },
    {
      title: "Size up the competition",
      detail: "Who else does this and how",
      prompt: "Ask me what we make, then compare the main alternatives with sources.",
    },
  ],
  "Data analyst": [
    {
      title: "Find what changed",
      detail: "Shifts in the numbers you point me to",
      prompt: "Ask me which numbers to look at, then find what changed and why it might have.",
    },
    {
      title: "Define the metrics",
      detail: "What to measure and how",
      prompt: "Propose the few metrics this team should track and how to measure each.",
    },
  ],
  Support: [
    {
      title: "Answer a question",
      detail: "Clear, with what needs a person",
      prompt: "Ask me the question to answer, and flag anything that needs a person.",
    },
    {
      title: "Draft an FAQ",
      detail: "From what people ask most",
      prompt: "Draft an FAQ from what the board and this team's notes say people ask about.",
    },
  ],
  Marketer: [
    {
      title: "Announce what shipped",
      detail: "A post from recent work",
      prompt: "Draft a short announcement of what shipped recently, from the board.",
    },
    {
      title: "Plan a campaign",
      detail: "Audience, message and channels",
      prompt: "Ask me what to promote, then plan the audience, message and channels.",
    },
  ],
};

const GENERAL: readonly [Starter, Starter] = [
  {
    title: "Look around",
    detail: "The board, the machine and what you could help with",
    prompt: "Look at what you can reach and suggest three things you could take on for me.",
  },
  {
    title: "Plan my next task",
    detail: "From what's on the board",
    prompt: "Help me plan my next task from what is on the board.",
  },
];

/** The two pieces of work a bot in `role` offers first. */
export function startersFor(role: string): readonly [Starter, Starter] {
  return (Object.hasOwn(STARTERS, role) && STARTERS[role]) || GENERAL;
}

/** When the twice-daily check-in runs: weekdays, in the person's own time zone. */
export const CHECK_IN_TIMES = ["09:00", "17:00"] as const;

/** What each check-in asks the bot to do. */
export const CHECK_IN_PROMPT =
  "Check in on your area: look at the board, my machine and your integrations for anything new since your last check-in, do what only needs reading, and summarize what needs my attention. Say so in a line if nothing does.";
