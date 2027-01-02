import {
  devinOrganizationIdSchema,
  type BotSetup,
  type TeamCommand,
  type TeamRoomView,
  type TeamView,
} from "@concors/api-client";
import type { WorkingFace } from "./working-face";
type Config = Extract<TeamCommand, { kind: "connect_bot" }>["connection"];
export type ExternalProvider = Config["provider"];

// A copied prompt returns a webhook. Keep the preview and the manual fallback in sync.
export function connectionMode(draft: Record<string, string> | undefined, selfConnect: boolean) {
  return draft?.["mode"] ?? (selfConnect ? "automation" : "session");
}

/** The provider a stored bot appearance names, if it names one. */
export function providerMark(
  appearance: Record<string, unknown> | null | undefined,
): ExternalProvider | null {
  const mark = appearance?.["mark"];
  return mark === "devin" || mark === "grok-bot" ? mark : null;
}

/** What a connected bot is saved with as its appearance. */
export const markAppearance = (provider: ExternalProvider) => ({ mark: provider });

// Keep keys in the form until submission. They never join the saved profile or a chat draft.
export function externalConfig(provider: ExternalProvider, form: FormData): Config {
  const read = (field: string) => String(form.get(field) ?? "").trim();
  const key = read("providerKey").replace(/^(?:Authorization:\s*)?Bearer\s+/i, "");
  if (!/^[!-~]{8,2048}$/.test(key)) throw new Error("Paste the provider key without spaces.");
  if (provider === "devin" && !form.has("webhook")) {
    const organization = read("organization"),
      maxAcu = Number(read("maxAcu"));
    if (!devinOrganizationIdSchema.safeParse(organization).success)
      throw new Error("Paste the organization ID from Devin’s API settings.");
    if (!Number.isInteger(maxAcu) || maxAcu < 1 || maxAcu > 100)
      throw new Error("Choose a session limit between 1 and 100 ACUs.");
    return { provider, organization, maxAcu, key };
  }
  const webhook = read("webhook");
  if (!URL.canParse(webhook) || new URL(webhook).protocol !== "https:")
    throw new Error("Paste the HTTPS webhook URL from the provider.");
  return { provider, webhook, key };
}

/** Who can message a connected bot, as its settings say it. Private chats follow sharing, and a
 * channel lets its members ask the bot whatever the sharing is, so the line names both. */
export function audience(bot: {
  /** The owner's name when a teammate reads this. */
  lender?: string;
  everyone: boolean;
  shared: number;
  inChannel: boolean;
}) {
  if (bot.lender)
    return (
      "Shared by " +
      bot.lender +
      ". This chat is private to you. Your messages use their provider account and cost no Concors credits."
    );
  const chats = bot.everyone
    ? "Everyone in the team can message this bot, each in a private chat."
    : bot.shared
      ? "You and " +
        bot.shared +
        (bot.shared === 1 ? " teammate" : " teammates") +
        " can message this bot, each in a private chat."
      : bot.inChannel
        ? "Only you can message this bot in a private chat."
        : "Only you can message this bot.";
  return (
    chats +
    (bot.inChannel ? " Anyone in its channels can mention it there." : "") +
    " It uses your provider account and costs no Concors credits."
  );
}

/** `lender` is the owner's name when a teammate reads this: the account and its settings are the owner's. */
export function introduction(
  provider: ExternalProvider,
  status: TeamRoomView["external"],
  lender?: string,
) {
  const whose = lender ? lender + "’s" : "your";
  if (provider === "devin" && !status?.replyState)
    return (
      "Start a private Devin session. Only the text you send here goes to Devin. " +
      (lender ? whose : "Your") +
      " Devin organization pays for this session."
    );
  const target = provider === "devin" ? "Devin automation" : "Grok Bot routine";
  const hint =
    status?.replyState === "off"
      ? lender
        ? lender + " hasn’t set up replies, so answers won’t show here."
        : "Set up replies to see answers here."
      : status?.replyState
        ? "Each run can send one answer here."
        : "Check Grok Bot for results.";
  return "Each message goes to " + whose + " " + target + ". " + hint;
}

export const canSubmit = (status: TeamRoomView["external"]) =>
  status?.state === "ready" || status?.state === "working";

/** After this long without an answer the row says so, and the person knows it is not stuck. */
export const SLOW_REPLY_MS = 2 * 60_000;

const waitingFace = (word: string): WorkingFace => ({
  state: "working",
  loader: "pulse",
  word,
  label: word,
});

/**
 * What a connected bot's chat shows where its answer will appear, from what the provider last said.
 * A connected bot streams nothing, so the row never claims a step it cannot see ("Thinking"): it
 * says the message is on its way, that the bot has it, that the answer is taking a while, or that
 * none came. Undefined when nothing is awaited.
 *
 * `unanswered`: the chat ends on the person's own message. `askedAt`: when that message was sent.
 */
export function externalWaiting(
  status: TeamRoomView["external"],
  {
    sending = false,
    unanswered,
    askedAt,
    now,
  }: { sending?: boolean; unanswered: boolean; askedAt?: number | undefined; now: number },
): WorkingFace | undefined {
  if (sending || status?.state === "sending") return waitingFace("Sending");
  if (!status) return undefined;
  const slow = askedAt !== undefined && now - askedAt >= SLOW_REPLY_MS;
  if (status.state === "working")
    return waitingFace(
      status.detail === "sync_delayed" ? "Reconnecting" : slow ? "Still working" : "Working",
    );
  if (status.state !== "ready") return undefined;
  if (status.pendingReplies) return waitingFace(slow ? "Still working" : "Working");
  // Replies are set up and the last word is the person's, yet nothing is awaited any more: the
  // request ran out, or its key was replaced, so no answer to it can arrive. Said only while the
  // message is recent: an old chat that ends on an unanswered message is not asking to be resent.
  if (
    unanswered &&
    askedAt !== undefined &&
    now - askedAt < NO_REPLY_SHOWN_MS &&
    (status.replyState === "configured" || status.replyState === "verified")
  )
    return { state: "needsInput", loader: "still", word: NO_REPLY, label: NO_REPLY };
  return undefined;
}
const NO_REPLY = "No reply arrived. Send it again";
/** A request runs out a day after it is sent (the server's); the miss is said for a day more. */
export const NO_REPLY_SHOWN_MS = 2 * 24 * 60 * 60_000;

/**
 * Whether a task can be sent to a connected bot now and then shows as a row in Tasks. A Grok Bot
 * without replies set up takes the message, but the server keeps no request for it, so it would
 * never get a row.
 */
export const takesTasks = (provider: ExternalProvider, status: TeamRoomView["external"]) =>
  canSubmit(status) &&
  (provider !== "grok-bot" ||
    status?.replyState === "configured" ||
    status?.replyState === "verified");

/** Said when nothing confirms a delivery, in the words the server's own note opens with. */
export const UNCONFIRMED = "Delivery is unconfirmed. Open the chat to check it.";

/**
 * What became of a message sent to a connected bot. The server answers the send before the bot's
 * service has taken the message, and posts the service's refusal in the chat as the bot's own
 * message. So the chat is read back: still `sending` is "waiting", and work that started was taken.
 * A Grok Bot answers in the same chat, so a message after ours may be its answer: `kept` says
 * whether the server still holds the request, which it drops when the service refuses it.
 * `uncertain` is neither: the service did not answer, so the note says delivery is unconfirmed.
 */
export function sendOutcome(
  room: Pick<TeamRoomView, "external" | "messages">,
  id: string,
  botId: string,
  kept?: boolean,
): "waiting" | "sent" | { note: string } {
  const state = room.external?.state;
  if (state === "sending") return "waiting";
  const at = room.messages.findIndex((message) => message.id === id);
  const note = at < 0 ? undefined : room.messages.slice(at + 1).find((m) => m.botId === botId);
  // The service never said whether it took the message. The server will not send it again, and
  // says so in the chat: that is not a delivery, though the request is still held.
  if (state === "uncertain") return { note: note?.text || UNCONFIRMED };
  if (state === "working" || kept) return "sent";
  if (note?.text) return { note: note.text };
  return kept === false
    ? { note: "The message was not taken. Open the chat to check it." }
    : "sent";
}

/** A connected bot the person owns, with the private chat a message to it goes through. */
export interface ConnectedBot {
  bot: TeamView["bots"][number];
  provider: ExternalProvider;
  roomId: string;
}

/** The person's own connected bots that have a private chat to send through, and whose work then
 *  shows as a row in their Tasks. A bot shared with others is left out, as the server leaves its
 *  work out of the person's list: by name for both, with the whole team for a Grok Bot. */
export function connectedBots(view: TeamView | null | undefined, user: string): ConnectedBot[] {
  return (view?.bots ?? []).flatMap((bot) => {
    const provider = bot.externalProvider;
    if (!provider || !bot.canDm || bot.owner !== user) return [];
    if (bot.sharedWith.length > 0 || (provider === "grok-bot" && bot.sharedWithTeam)) return [];
    const room = view?.rooms.find((r) => r.kind === "dm" && r.bots.includes(bot.id));
    return room ? [{ bot, provider, roomId: room.id }] : [];
  });
}

export type ConnectMode = "prompt" | "paste";
/** A prompt the person copied, and how far their bot has got with it. */
export interface SetupLink {
  id: string;
  provider: ExternalProvider;
  space: string;
  inTeam: boolean;
  name: string;
  prompt: string;
  copied: boolean;
  state: BotSetup["state"];
  detail: string | null;
  /** Who the link gives the bot to, as chosen when it was made. */
  access?: { shared: boolean; people: string[]; everyone: boolean };
}

// Closing the dialog used to forget the link, so opening it again made another and retired the
// one already pasted into the bot. A link still waiting on its bot is kept for the account and
// place it was made in, one for each kind of bot, since Devin and Grok Bot are set up side by side.
// Only in memory: it is a credential, and quitting the app drops it.
const kept = new Map<string, { link: SetupLink; until: number }>();
const linkLife = 24 * 60 * 60 * 1000;
const keptKey = (scope: string, provider: ExternalProvider) => scope + ":" + provider;

/** The links made earlier in `scope`, while their bots can still use them, the latest made last. */
export function keptSetupLinks(scope: string, now = Date.now()): SetupLink[] {
  const links: SetupLink[] = [];
  for (const [key, entry] of kept) {
    if (key !== keptKey(scope, entry.link.provider)) continue;
    if (entry.until > now) links.push(entry.link);
    else kept.delete(key);
  }
  return links;
}

/** Keeps a link that is still waiting on its bot, and drops one that is used, dead or replaced. */
export function keepSetupLink(
  scope: string,
  provider: ExternalProvider,
  link: SetupLink | null,
  now = Date.now(),
) {
  const key = keptKey(scope, provider);
  const before = kept.get(key);
  if (!link || (link.state !== "waiting" && link.state !== "joined")) kept.delete(key);
  // The same link keeps the expiry of the day it was made, however often its state is read.
  else if (before?.link.id === link.id) before.link = link;
  else {
    // A new link goes last, as the one made latest.
    kept.delete(key);
    kept.set(key, { link, until: now + linkLife });
  }
}

// A step is named for what has happened only once it has: until then it says what is awaited.
const steps = [
  { done: "Prompt copied", working: "Prompt copied", pending: "Prompt copied" },
  {
    done: "Bot opened the link",
    working: "Waiting for the bot to open the link",
    pending: "Bot opens the link",
  },
  {
    done: "Webhook received",
    working: "Waiting for the bot's webhook",
    pending: "Bot sends its webhook",
  },
  { done: "Connected", working: "Connecting", pending: "Bot connects" },
];

/** What each step of the prompt path shows for a link's state. */
export function setupSteps(state: BotSetup["state"], copied = true) {
  const reached = { waiting: 1, expired: 1, joined: 2, manual: 2, connected: 4 }[state];
  return steps.map((labels, index) => {
    const status =
      index < reached
        ? ("done" as const)
        : index === reached && state !== "expired" && state !== "manual"
          ? ("working" as const)
          : ("pending" as const);
    // A refused clipboard leaves the prompt on screen to select: ready, not copied.
    return { label: index || copied ? labels[status] : "Prompt ready", status };
  });
}

type ReplyState = NonNullable<NonNullable<TeamRoomView["external"]>["replyState"]>;
const testReply = {
  done: "Test reply arrived",
  working: "Send a test message in this chat",
  pending: "Test reply arrives",
};
const replyLabels = [
  { done: "Prompt copied", working: "Prompt copied", pending: "Prompt copied" },
  {
    done: "Bot added the connector",
    working: "Waiting for the bot to add the connector",
    pending: "Bot adds the connector",
  },
  testReply,
];

const signInLabels = [
  { done: "Address copied", working: "Address copied", pending: "Address copied" },
  {
    done: "Approved in Concors",
    working: "Waiting for you to sign in and approve",
    pending: "Sign in and approve",
  },
  testReply,
];

/** What each step of setting up replies shows. Replies count as ready only once one arrives. */
export const replySteps = (state: ReplyState) => stepsFor(replyLabels, state);
/** The same, for a connector added by address and approved on the Concors sign-in page. */
export const signInSteps = (state: ReplyState) => stepsFor(signInLabels, state);

function stepsFor(labels: typeof replyLabels, state: ReplyState) {
  const reached = { off: 1, configured: 2, verified: 3 }[state];
  return labels.map((labels, index) => {
    const status =
      index < reached
        ? ("done" as const)
        : index === reached
          ? ("working" as const)
          : ("pending" as const);
    return { label: labels[status], status };
  });
}
