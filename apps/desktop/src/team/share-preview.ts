import type { ShareRole } from "@concors/protocol";

/*
 * What someone will and will not see once something is shared with them, in the words the share
 * dialog shows under "<name> will see". Each line is what the machine actually enforces for that
 * role (the daemon's access/policy.ts); nothing here grants anything.
 */

export type ShareTarget =
  | { kind: "workspace"; workspace: string }
  | { kind: "session"; workspace: string; chat: string; messages?: number | undefined };

export interface SharePreview {
  shared: string[];
  notShared: string[];
}

export function sharePreview(target: ShareTarget, role: ShareRole): SharePreview {
  const shared: string[] = [];
  const notShared: string[] = [];
  if (target.kind === "session") {
    shared.push(
      target.messages === undefined
        ? `This chat, ${target.chat}`
        : `This chat, ${target.chat} (${target.messages} ${target.messages === 1 ? "message" : "messages"})`,
    );
    shared.push("Its live progress and the files it changed");
    notShared.push(`Other chats in ${target.workspace}`);
  } else {
    shared.push(`Every chat in ${target.workspace}, except ones marked Only me`);
    shared.push(
      role === "admin"
        ? `Every file in ${target.workspace}, secrets too`
        : `Files in ${target.workspace}, except secrets like .env`,
    );
    if (role === "admin") shared.push("The terminal");
  }
  // The machine opens a preview only to someone it is shared with (access/policy.ts
  // `canOpenPreview`): its server must run in the shared workspace, or in the chat's own folder.
  shared.push(
    target.kind === "session"
      ? "Previews running in this chat's folder"
      : `Previews running in ${target.workspace}`,
  );
  if (role === "watch") notShared.push("Sending messages and approving actions");
  if (target.kind === "session" || role !== "admin") notShared.push("The terminal");
  if (role !== "admin" || target.kind === "session") notShared.push(".env and other secrets");
  notShared.push("Other workspaces on this machine, and their previews");
  notShared.push("Your AI login: they use their own");
  return { shared, notShared };
}
