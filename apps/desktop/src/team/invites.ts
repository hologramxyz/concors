/** An invite code as people read it: three groups of four. */
export function formatCode(code: string) {
  return code.match(/.{1,4}/g)?.join("-") ?? code;
}

/** Invite codes provide team membership within the pilot. */
export function inviteMessage(team: string, code: string) {
  return [
    "Join " + team + " on Concors.",
    "1. Get Concors at https://concors.dev and sign in with your pilot account.",
    "2. Open Tasks and enter this invite code: " + formatCode(code),
    "The code works once, within 30 days.",
  ].join("\n");
}
