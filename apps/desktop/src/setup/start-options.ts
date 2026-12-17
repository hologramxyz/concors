import machineVideo from "@/assets/setup/machine.mp4";
import machinePoster from "@/assets/setup/machine.jpg";
import botsVideo from "@/assets/setup/bots.mp4";
import botsPoster from "@/assets/setup/bots.jpg";
import channelVideo from "@/assets/setup/channels.mp4";
import channelPoster from "@/assets/setup/channels.jpg";

/** The ways setup's last step can start, each with a clip recorded from the real app
 * and the steps it shows, each marked from its second in the clip on. */
export const START_OPTIONS = [
  {
    id: "machine",
    label: "Your machine",
    video: machineVideo,
    poster: machinePoster,
    useCase: "An agent does the work, on this computer or your Concors cloud machine.",
    steps: [
      { at: 0, title: "Ask", text: "Say what you want done" },
      { at: 5.6, title: "Work", text: "It works in your project" },
      { at: 10.3, title: "Done", text: "Review it or ask for more" },
    ],
  },
  {
    id: "bots",
    label: "Bots",
    video: botsVideo,
    poster: botsPoster,
    useCase: "Got a bigger job? A bot runs the agents for you.",
    steps: [
      { at: 0, title: "Ask", text: "Give your bot a goal" },
      { at: 6.2, title: "Delegate", text: "It puts agents on each part" },
      { at: 12.9, title: "Report", text: "Get one answer back" },
    ],
  },
  {
    id: "channels",
    label: "Channels",
    video: channelVideo,
    poster: channelPoster,
    useCase: "Running several agents? A channel puts their chats in one feed.",
    steps: [
      { at: 0, title: "Create", text: "Pick the chats to follow" },
      { at: 7.3, title: "Watch", text: "See who is working or stuck" },
      { at: 12, title: "Answer", text: "Reply without leaving it" },
    ],
  },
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

/** First requests for an agent in the new workspace. */
export const AGENT_TEMPLATES = [
  "Explain how this project is organised",
  "Find and fix a failing test",
  "Review my last commit",
  "Write a README for this project",
] as const;

/** Bots a new user can make in one click; the name and responsibilities stay editable. */
export const BOT_TEMPLATES = [
  {
    label: "Bug triage",
    name: "scout",
    instructions:
      "Triage bugs across my workspaces. Start an agent in the right workspace to fix each one, watch it and report back when it is done.",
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
