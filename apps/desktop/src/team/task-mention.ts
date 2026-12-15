export type TaskTarget =
  | { kind: "chat"; projectId: string; sessionId: string }
  | { kind: "board"; id: string; key: string };

interface Recipient {
  space: string;
  id: string;
  name: string;
}

/** Only the leading handle can address a bot. A team and a personal space may both have
 * an @editor, in which case the author must choose a recipient before spending credits. */
export function taskMention<T extends Recipient>(
  bots: T[],
  text: string,
  choice: Recipient | null,
) {
  const match = /^\s*@(?:bot:)?([\w-]*)(?:\s+|$)/i.exec(text);
  const handle = match?.[1]?.toLowerCase() ?? "";
  const instruction = text.slice(match?.[0].length ?? 0).trim();
  const options = bots.filter((b) => b.name.toLowerCase().startsWith(handle));
  const exact = options.filter((b) => b.name.toLowerCase() === handle);
  const recipient = choice
    ? exact.find((b) => b.space === choice.space && b.id === choice.id)
    : exact.length === 1
      ? exact[0]
      : undefined;
  return { options, instruction, recipient };
}

/** Send only stable references. A task's title, other people's comments and the private
 * transcript are not instructions from the person pressing Send. */
export function taskRequest(target: TaskTarget, instruction: string) {
  const reference =
    target.kind === "chat"
      ? `Agent chat (projectId ${target.projectId}, sessionId ${target.sessionId})`
      : `${target.key} (board task ID ${target.id})`;
  return `${instruction}\n\n${reference}`;
}
