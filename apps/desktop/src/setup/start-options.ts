import machineVideo from "@/assets/setup/machine.mp4";
import machinePoster from "@/assets/setup/machine.jpg";

/** Only the project chat still uses a recording. The other examples reflect the form and workspace. */
export const MACHINE_DEMO = {
  video: machineVideo,
  poster: machinePoster,
  headline: "One agent, one job",
  useCase: "It works in your project, on this computer or your Concors cloud machine.",
  steps: [
    { at: 0, title: "Ask", text: "Say what you want done" },
    { at: 5.1, title: "Work", text: "It works in your project" },
    { at: 9.4, title: "Review", text: "Open the change it made" },
  ],
} as const;

export const START_OPTIONS = [
  { id: "machine", label: "Your machine" },
  { id: "bots", label: "Bots" },
  { id: "channels", label: "Channels" },
] as const;

export type StartOption = (typeof START_OPTIONS)[number];
export type StartOptionId = StartOption["id"];

/** The option `step` places after `id`, going round. */
export function startOptionAfter(id: StartOptionId, step: number): StartOption {
  const index = START_OPTIONS.findIndex((option) => option.id === id);
  return (
    START_OPTIONS[(index + step + START_OPTIONS.length) % START_OPTIONS.length] ?? START_OPTIONS[0]
  );
}

/** First requests for an agent in the new project: a short label, and the request it fills in. */
export const AGENT_TEMPLATES = [
  { label: "Explain it", text: "Explain how this project is organised" },
  { label: "Fix a test", text: "Find and fix a failing test" },
  { label: "Review a commit", text: "Review my last commit" },
  { label: "Write a README", text: "Write a README for this project" },
] as const;

/** Bots a new user can make in one click; the name and responsibilities stay editable. */
export const BOT_TEMPLATES = [
  {
    label: "Bug triage",
    name: "scout",
    instructions:
      "Triage bugs across my projects. Start an agent in the right project to fix each one, watch it and report back when it is done.",
  },
  {
    label: "Review follow-up",
    name: "reviewer",
    instructions:
      "Go through review comments on my open pull requests. Start an agent to address each one and tell me which pull requests are ready to merge.",
  },
  {
    label: "Agent wrangler",
    name: "lead",
    instructions:
      "Keep an eye on my running agents. Answer what you can from the code, and tell me only about what needs my decision.",
  },
] as const;
