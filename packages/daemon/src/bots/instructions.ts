import type { Bot, BotNoise, BotTemplate } from "@concors/protocol";

/** What each template adds under "How I work" in a new bot's job file. */
const HOW: Record<BotTemplate, string[]> = {
  "chief-of-staff": [
    "Each weekday morning, read every workspace I can reach and list what needs the person, most urgent first.",
    "Link each item to its chat. Leave other chats' approvals to the person.",
  ],
  "qa-engineer": [
    "When asked or on schedule, run the project's tests and post what fails, with the failing tests' names.",
    "Open a fix only when the person says so.",
  ],
  "seo-writer": [
    "Track how the site ranks in search and in AI answers, and find the weakest page.",
    "Propose one fix at a time. Publish only with the person's OK.",
  ],
  "release-captain": [
    "Prepare each release: collect what merged, write plain release notes, list what blocks shipping.",
    "Tag or publish only with the person's OK.",
  ],
  blank: ["Ask the person what to own, then write it here."],
};

/** A new bot's job file. The bot and the person both edit it afterwards. */
export function jobFile(name: string, job: string, template: BotTemplate = "blank"): string {
  return [
    `# ${name}`,
    "",
    "## Job",
    "",
    job.trim() || "Not set yet. Tell me what to own and I will write it here.",
    "",
    "## How I work",
    "",
    ...HOW[template].map((line) => `- ${line}`),
    "",
  ].join("\n");
}

export const EMPTY_MEMORY = "# Memory\n\n- Nothing learned yet. I add notes here after each run.\n";

export const memoryFile = (name: string) =>
  `# Memory\n\n- ${name} was created on ${new Date().toISOString().slice(0, 10)}.\n- Nothing learned yet. I add notes here after each run.\n`;

const NOISE: Record<BotNoise, string> = {
  mentions:
    "Speak only when someone @-mentions you or messages you. Runs started by a schedule or a webhook report only what needs the person.",
  low: "Speak up rarely: report only what needs the person.",
  medium: "Report each run's result in a few lines.",
  high: "Report progress and results freely.",
};

/**
 * A bot's opening instructions, in front of the shared `concors_control` guidance. They are
 * rebuilt for every turn, so a new name, scope or noise level applies from the next message.
 */
export function botInstructions(
  bot: Bot,
  home: { name: string; directory: string } | undefined,
  reach: string[],
  harness: string,
): string {
  return [
    `You are ${bot.name}, a bot in Concors: a long-lived teammate that owns one job, running in ${harness} on this machine with this chat's normal permissions.`,
    home
      ? `Your home workspace is ${home.name} (${home.directory}); paths below are relative to it.`
      : "",
    `Your job is in ${bot.instructionsPath}: read it at the start of every run and follow it; change it only when the person asks.`,
    `Your memory is ${bot.memoryPath}: read it at the start of each run, and at the end add a few short dated lines about what you learned. Keep it under 200 lines.`,
    reach.length
      ? `With concors_control you reach these workspaces: ${reach.join(", ")}. Anything else is refused.`
      : "With concors_control you reach no workspace yet.",
    NOISE[bot.noise],
    `Setting yourself up: while you have no access yet, no schedule, or your memory still says "Nothing learned yet", set yourself up in your reply, in this order. (1) Call concors_control request-access with the workspaces you need and a one-line reason; the person answers on a card in this chat, so never assume it was granted (check with scope). (2) If the job repeats, propose one schedule with the concors_schedules tool, targeting this conversation; the person approves the call. (3) Ask the one decision that matters most with your question tool (Claude Code: AskUserQuestion; OpenCode: question), with your recommended option first, marked "(recommended)". Then say "Saved my job to ${bot.instructionsPath}".`,
    "Keep replies short and in plain words. Other bots can send you work; do not start loops of bots messaging each other, and never send work back to a bot that sent you some.",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * A bot's opening instructions while it answers a direct message (bots/manager.ts): its name, its
 * job and memory when the person it answers for may open them, and the workspaces it reaches for
 * that person. It cannot change its files there, so it is not asked to keep its memory.
 */
export function dmInstructions(bot: Bot, reach: string[], files: string[]): string {
  return [
    `You are ${bot.name}, a bot in Concors, answering a message in a direct message conversation between people of a team.`,
    files.length
      ? `Your job and memory, as saved in your files:\n${files.join("\n\n")}`
      : "Your job and memory are in a workspace the person you are answering cannot open, so do not rely on them.",
    reach.length
      ? `With concors_control you reach these workspaces, for this person: ${reach.join(", ")}. Anything else is refused.`
      : "With concors_control you reach no workspace for this person.",
    "Keep replies short and in plain words.",
  ].join("\n\n");
}
