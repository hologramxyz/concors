import {
  devinOrganizationIdSchema,
  type TeamCommand,
  type TeamRoomView,
} from "@concors/api-client";
type Config = Extract<TeamCommand, { kind: "connect_bot" }>["connection"];
export type ExternalProvider = Config["provider"];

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

/** The server gives a Devin bot no chat access while it is shared, whatever its switch says. */
export const sharedBot = (bot: { sharedWith: string[]; sharedWithTeam?: boolean | undefined }) =>
  bot.sharedWith.length > 0 || !!bot.sharedWithTeam;

export function introduction(
  provider: ExternalProvider,
  status: TeamRoomView["external"],
  shared = false,
) {
  if (provider === "devin" && !status?.replyState)
    return (
      "Start a private Devin session. " +
      (status?.control === "on" && !shared
        ? "Chat access is on, so Devin can also read and work the chats in your projects. "
        : "Only the text you send here goes to Devin. ") +
      "Your Devin organization pays for this session."
    );
  const target = provider === "devin" ? "Devin automation" : "Grok Bot routine";
  const hint =
    status?.replyState === "off"
      ? "Set up replies in Bot settings to see answers here."
      : status?.replyState
        ? "Each run can send one answer here."
        : "Check Grok Bot for results.";
  return "Each message goes to your " + target + ". " + hint;
}

export const canSubmit = (status: TeamRoomView["external"]) =>
  status?.state === "ready" || status?.state === "working";
