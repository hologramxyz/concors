import machineVideo from "@/assets/setup/machine.mp4";
import machinePoster from "@/assets/setup/machine.jpg";
import botsVideo from "@/assets/setup/bots.mp4";
import botsPoster from "@/assets/setup/bots.jpg";
import channelVideo from "@/assets/setup/channels.mp4";
import channelPoster from "@/assets/setup/channels.jpg";

/** The ways setup's last step can start: what each is for, a clip recorded from the real app, and
 * the steps the clip shows, each marked from its second in the clip on. */
export const START_OPTIONS = [
  {
    id: "machine",
    label: "Your machine",
    video: machineVideo,
    poster: machinePoster,
    headline: "One agent, one job",
    useCase: "It works in your project, on this computer or your Concors cloud machine.",
    steps: [
      { at: 0, title: "Ask", text: "Say what you want done" },
      { at: 5.1, title: "Work", text: "It works in your project" },
      { at: 9.4, title: "Review", text: "Open the change it made" },
    ],
  },
  {
    id: "bots",
    label: "Bots",
    video: botsVideo,
    poster: botsPoster,
    headline: "A bot runs the agents for you",
    useCase: "For bigger jobs: it splits the work between agents and brings back one answer.",
    steps: [
      { at: 0, title: "Ask", text: "Give your bot a goal" },
      { at: 4.9, title: "Delegate", text: "It puts agents on each part" },
      { at: 11.4, title: "Report", text: "Get one answer back" },
    ],
  },
  {
    id: "channels",
    label: "Channels",
    // Only accounts on the Teams pilot can make a channel or add people.
    note: "Pilot only",
    video: channelVideo,
    poster: channelPoster,
    headline: "Bring your team in",
    useCase:
      "Anyone in the channel can ask its bot to put an agent on a job, and everyone sees the result.",
    steps: [
      { at: 0, title: "Add", text: "Pick who joins the channel" },
      { at: 5.5, title: "Ask", text: "The bot starts an agent" },
      { at: 17, title: "Follow up", text: "Anyone can ask for more" },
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

/** First requests for an agent in the new project: a short label, and the request it fills in. */
export const AGENT_TEMPLATES = [
  { label: "Explain it", text: "Explain how this project is organised" },
  { label: "Fix a test", text: "Find and fix a failing test" },
  { label: "Review a commit", text: "Review my last commit" },
  { label: "Write a README", text: "Write a README for this project" },
] as const;

/** How people get into a channel, in the order it is done. */
export const ADD_PEOPLE_STEPS = [
  { title: "Invite your team", text: "By email, from Settings, Team." },
  { title: "Make a channel", text: "Press + next to Channels." },
  { title: "Add anyone later", text: "From the top of the channel." },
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
