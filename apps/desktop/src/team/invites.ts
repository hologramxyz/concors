/** An invite code as people read it: three groups of four. */
export function formatCode(code: string) {
  return code.match(/.{1,4}/g)?.join("-") ?? code;
}

/** What someone sends to invite a person, account or not: where to get Concors, and the code. */
export function inviteMessage(team: string, code: string) {
  return [
    "Join " + team + " on Concors.",
    "1. Get Concors at https://concors.dev and sign in.",
    "2. Open Teams and enter this invite code: " + formatCode(code),
    "The code works once, within 30 days.",
  ].join("\n");
}
