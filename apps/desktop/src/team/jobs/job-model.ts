import type { AgentInfo, AgentProviderId } from "@concors/protocol";
import type { WorkState } from "@/components/ui/work-line";

/*
 * A mockup of bot jobs (docs/bots-chats-and-channels.md): a deliverable a bot drives through chats
 * that run on the asking person's machine and subscription. A job lives in the channel thread that
 * asked for it: the bot's replies there are its log. Nothing here talks to a server yet; the shapes
 * are what the views need, to settle the design before the job record exists.
 */

export type JobState =
  "proposed" | "working" | "needs-you" | "paused" | "waiting" | "stuck" | "done" | "stopped";

/** Who is looking: the host runs the chats, a viewer can watch and fork, anyone else sees a card. */
export type JobRole = "host" | "viewer" | "none";

export interface JobPerson {
  id: string;
  name: string;
}

export interface JobChat {
  id: string;
  name: string;
  provider: AgentProviderId;
  status: AgentInfo["status"];
  machine: string;
  /** What it is doing now, or how it ended, in a few words. */
  activity: string;
  /** The host typed into it, so the bot stopped sending to it until they hand it back. */
  takenOver?: boolean;
  /** The repository its folder is a clone of, which a fork looks for on the viewer's machine. */
  repo?: string;
  /** How many turns a fork would take as reference. */
  turns?: number;
}

/** One of the viewer's machines, as the fork picker offers it. */
export interface ForkMachine {
  id: string;
  name: string;
  /** The machine this app is on, offered first. */
  current: boolean;
  projects: { id: string; name: string; repo: string }[];
  /** The agents signed in on it, with the viewer's own accounts. */
  agents: AgentProviderId[];
}

/** What the job has made so far, shown before anything else. */
export type JobOutput =
  | { kind: "branch"; name: string }
  | { kind: "pr"; number: number; title: string; added: number; removed: number }
  | { kind: "artifact"; title: string };

export interface JobMessage {
  id: string;
  author: { kind: "bot" } | { kind: "person"; id: string; name: string };
  time: string;
  text: string;
}

export interface Job {
  id: string;
  title: string;
  bot: JobPerson;
  host: JobPerson;
  room: string;
  state: JobState;
  doneWhen: { text: string; met: boolean }[];
  chats: JobChat[];
  outputs: JobOutput[];
  /** The thread under the request: the person who asked, the bot's updates and anyone's replies. */
  thread: JobMessage[];
  /**
   * An approval waiting on the host, from one of the job's chats, worded as the Tasks review
   * words it (personal/review-title.ts): a title, why the chat asks, the command, how long it has
   * waited and the chat's own one-time choices.
   */
  needs?: {
    chat: string;
    title: string;
    why: string;
    command: string;
    waited: string;
    allow: string;
    decline: string;
  };
  /** What the job used when it paused at its safety limit. */
  used?: { steps: number; minutes: number };
}

/**
 * How a job's state reads to this person. Attention is for what needs *them*: a viewer sees the
 * same wait as plain text, since there is nothing they can do about it.
 */
export function jobStateLabel(job: Job, role: JobRole): { text: string; tone: WorkState } {
  switch (job.state) {
    case "proposed":
      return { text: "Waiting to start", tone: "neutral" };
    case "working":
      return { text: "Working", tone: "neutral" };
    case "needs-you":
      return role === "host"
        ? { text: "Needs you", tone: "attention" }
        : { text: `Waiting for ${firstName(job.host)}`, tone: "neutral" };
    case "paused":
      return role === "host"
        ? { text: "Paused", tone: "attention" }
        : { text: "Paused", tone: "neutral" };
    case "waiting":
      return { text: `Waiting for ${firstName(job.host)}’s machine`, tone: "neutral" };
    case "stuck":
      return { text: "Stuck", tone: "danger" };
    case "done":
      return { text: "Done", tone: "success" };
    case "stopped":
      return { text: "Stopped", tone: "neutral" };
  }
}

/** Live jobs stay in the sidebar; finished ones leave it. */
export function jobIsLive(job: Job) {
  return !["done", "stuck", "stopped"].includes(job.state);
}

export const firstName = (person: JobPerson) => person.name.split(" ")[0] ?? person.name;
