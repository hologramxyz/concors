import type { ApiClient } from "@concors/api-client";
import type { MobileApiCall } from "@concors/client-core";

export const teamSharingDisclosure =
  "Team bots send your prompt, recent conversation and participant names, board items, links and requested project results through OpenRouter to the selected AI providers. Bots can also send search terms to web search services.\n\nAllow for this session? You can withdraw in Settings → Account. Saved schedules and webhooks continue on the server until you pause or delete them.";

// The host decides which calls can start inference. A renderer-supplied binding is
// optional even in bot DMs, so it cannot distinguish a bot from a human recipient.
async function needsPermission(call: MobileApiCall, api: Pick<ApiClient, "teamView">) {
  switch (call.method) {
    case "sendTeamMessage": {
      const [team, room, message] = call.args;
      const view = await api.teamView(team);
      const target = view.rooms.find((r) => r.id === room);
      if (!target) throw new Error("This conversation is unavailable. Refresh and try again.");
      // Channel messages can become context for a bot even without a direct mention.
      return target.bots.length > 0 || (target.kind === "channel" && message.text.includes("@"));
    }
    case "changeTeamAutomation": {
      const command = call.args[2];
      return (
        command.kind === "save" ||
        command.kind === "rotate" ||
        (command.kind === "enable" && command.enabled)
      );
    }
    case "updateTeamTask":
      return call.args[2].kind === "retry" || call.args[2].kind === "resume";
    // Handing or sharing a chat with a bot, restarting its job, and reporting a finished coding turn each
    // give the bot something to run inference on, as a bot action does.
    case "teamAction":
    case "assignSession":
    case "teamSessionCompletion":
      return true;
    case "shareChat":
      return !!call.args[1].botId;
    case "updateBotJob":
      return call.args[2].kind === "resume";
    default:
      return false;
  }
}

// One grant per signed-in workspace host. The host remounts on account or
// organization changes. Switching or disconnecting machines must not grant access.
export function createTeamSharingPermission(
  ask: () => Promise<boolean>,
  onChange: (allowed: boolean) => void,
) {
  let allowed = false;
  let generation = 0;
  let pending: Promise<boolean> | undefined;

  function review() {
    if (allowed) return Promise.resolve(true);
    if (pending) return pending;
    const version = generation;
    pending = ask()
      .then((answer) => {
        if (!answer || version !== generation) return false;
        allowed = true;
        onChange(true);
        return true;
      })
      .finally(() => {
        if (version === generation) pending = undefined;
      });
    return pending;
  }

  function invalidate() {
    generation++;
    allowed = false;
    pending = undefined;
  }

  return {
    review,
    invalidate,
    withdraw() {
      invalidate();
      onChange(false);
    },
    async authorize(call: MobileApiCall, api: Pick<ApiClient, "teamView">) {
      if (allowed) return;
      const version = generation;
      const start = Date.now();
      const required = await needsPermission(call, api);
      if (version !== generation) throw new Error("Team session changed. Try again.");
      if (!required) return;
      // Background claims and reports must never summon an unsolicited dialog.
      const background =
        call.method === "teamSessionCompletion" ||
        (call.method === "teamAction" && call.args[3] !== "manual");
      if (background && !allowed)
        throw new Error("Allow team bot sharing in Settings → Account to resume bot actions.");
      if (!(await review()) || !allowed || version !== generation)
        throw new Error("Team bot sharing was not allowed. Nothing was sent.");
      // The renderer stops waiting after 35 seconds. A late answer can give
      // permission, but must never start a paid request the person may have retried.
      if (Date.now() - start >= 30000) throw new Error("Permission received. Please try again.");
    },
  };
}
