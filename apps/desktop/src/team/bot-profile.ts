const value = (f: FormData, key: string) => String(f.get(key) ?? "").trim();

/**
 * Roles a bot's name can give away, so nobody has to write responsibilities to get a useful bot.
 * Each lists the words in a name that mean it; the first role with a match wins, so the more
 * specific ones come first ("release-reviewer" reviews, "frontend-designer" designs).
 */
const ROLES: readonly { words: readonly string[]; role: string; instructions: string }[] = [
  {
    words: ["review", "reviewer", "reviews", "critic", "audit", "auditor"],
    role: "Code reviewer",
    instructions:
      "Review changes for correctness, risk and clarity, and say plainly what must change before they merge.",
  },
  {
    words: ["design", "designer", "ux", "ui", "figma"],
    role: "Product designer",
    instructions:
      "Shape user flows, critique interfaces, and suggest clear layouts and copy with the reasons behind them.",
  },
  {
    words: ["release", "releases", "ship", "shipper", "shipit", "launch"],
    role: "Release manager",
    instructions:
      "Track release blockers, follow up on open reviews, and summarize what is ready to ship.",
  },
  {
    words: ["qa", "test", "tests", "tester", "testing", "quality"],
    role: "QA engineer",
    instructions: "Find edge cases, write test plans, and check that fixes work before they ship.",
  },
  {
    words: ["security", "sec", "appsec", "pentest", "pentester"],
    role: "Security reviewer",
    instructions:
      "Look for vulnerabilities and unsafe defaults, explain the risk of each, and suggest the fix.",
  },
  {
    words: ["ops", "devops", "sre", "infra", "oncall", "deploy", "platform"],
    role: "DevOps engineer",
    instructions:
      "Watch deployments and infrastructure, diagnose incidents, and propose safe fixes.",
  },
  {
    words: ["writer", "write", "docs", "doc", "copy", "copywriter", "editor", "scribe", "notes"],
    role: "Writer",
    instructions:
      "Draft and edit docs, release notes and announcements in plain, concise language.",
  },
  {
    words: ["pm", "product", "planner", "plan", "manager", "chief", "lead", "coordinator"],
    role: "Product manager",
    instructions:
      "Turn requests into clear tasks, keep the board current, and summarize progress and blockers.",
  },
  {
    words: ["research", "researcher", "scout", "analyst", "analysis"],
    role: "Researcher",
    instructions:
      "Research questions on the web and in the team’s files, and report findings with their sources.",
  },
  {
    words: ["data", "sql", "metrics", "analytics", "stats"],
    role: "Data analyst",
    instructions: "Query and explain data, and turn the numbers into clear summaries.",
  },
  {
    words: ["support", "helpdesk", "help", "concierge", "success"],
    role: "Support",
    instructions: "Answer questions clearly and kindly, and flag what needs a person to step in.",
  },
  {
    words: ["marketing", "marketer", "growth", "social", "seo", "brand"],
    role: "Marketer",
    instructions:
      "Draft campaigns, posts and positioning, and suggest how to reach the right audience.",
  },
  {
    words: [
      "engineer",
      "engineering",
      "eng",
      "dev",
      "developer",
      "coder",
      "code",
      "builder",
      "hacker",
      "backend",
      "frontend",
      "fullstack",
      "programmer",
    ],
    role: "Software engineer",
    instructions:
      "Implement features and fix bugs, explain code, and propose changes along with their tests.",
  },
];

/** Every bot is told this when its name gives nothing away: the model can still read the name. */
const GENERAL = "Help with requests in this chat, in the role your name suggests.";
/** For a role written without responsibilities: the role says what the bot is for. */
const PLAIN = "Help with requests in this chat.";

/** The words of a bot name: split at `-`, `_`, digits and camel case, lowercased. */
function words(name: string) {
  return name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[^a-zA-Z]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
}

/** The role and responsibilities a name implies, or none and the general instruction. */
export function inferBotProfile(name: string): { role: string; instructions: string } {
  const found = words(name);
  const match = ROLES.find((entry) => entry.words.some((word) => found.includes(word)));
  return match
    ? { role: match.role, instructions: match.instructions }
    : { role: "", instructions: GENERAL };
}

/**
 * A bot's profile from its form. Role and responsibilities are optional: what is left out is
 * inferred from the name, so "@designer" designs and "@release-bot" manages releases.
 */
export function botProfile(form: FormData) {
  const name = value(form, "name").toLowerCase();
  const role = value(form, "role");
  const instructions = value(form, "instructions");
  // Creation supplies a template, while editing an existing bot may infer from its handle.
  const template = value(form, "template");
  const inferred =
    template === "Custom" ? { role: "", instructions: PLAIN } : inferBotProfile(template || name);
  return {
    name,
    // A written role is kept even when the responsibilities are inferred, and the other way round.
    role: role || (instructions ? "" : inferred.role),
    instructions: instructions || (role ? PLAIN : inferred.instructions),
  };
}

/** `base`, or `base-2`, `base-3`… when a bot already has that name. */
export function freeBotName(base: string, taken: readonly string[]) {
  base = base.trim().toLowerCase();
  const used = new Set(taken.map((name) => name.trim().toLowerCase()));
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
}
