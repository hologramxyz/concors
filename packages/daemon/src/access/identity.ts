import { z } from "zod";
import { AccessGrantSchema, type AccessGrant, type Person } from "@concors/protocol";

import type { Principal } from "../managed/auth.ts";

/*
 * Who is on the other end of a connection. The managed gateway verifies the machine token and
 * hands the private session host the identity it read from it, in one header on the socket it
 * opens there. The session host takes that header only from a request that also carries its own
 * private credential (which only the gateway and this machine's app hold), and the loopback
 * gateway strips the header from anything a local client sends. A connection without the header
 * is the machine's owner: the app on this computer, or the owner's own token.
 *
 * Clients never name themselves: nothing a client sends can change who it is.
 */

export const IDENTITY_HEADER = "x-concors-identity";

export interface Identity {
  /** The person: their Concors user id, or `local` for the owner reached without a token. */
  readonly person: Person;
  /** The machine's owner: full access. */
  readonly owner: boolean;
  /** What a non-owner may reach (empty for the owner, who has everything). */
  readonly grants: readonly AccessGrant[];
  /**
   * `dm`: the gateway answering a direct message tag for this person (managed/direct-messages.ts).
   * Such a connection may only ask a bot to answer, within what this person may see; no device
   * ever gets it, since only the gateway writes this header.
   *
   * `cards`: the gateway following chats that direct message session cards show. It reads each
   * chat's state, Only me ones included, so a card says whose it is and stays theirs alone; it may
   * send nothing but its handshake, and receives nothing else.
   *
   * `link`: someone who opened a chat's watch link (docs/watch-links.md). Such a connection reads
   * that one chat, live, and nothing else: no files, terminal, previews or changes.
   *
   * `attention`: the gateway telling the control plane when a chat finishes or needs input, for
   * push notifications (managed/attention.ts). It hears exactly what `cards` does, Only me chats
   * included, so the person an Only me chat belongs to is told, and nobody else.
   */
  readonly channel?: "dm" | "cards" | "link" | "attention";
}

export const LOCAL_OWNER: Identity = Object.freeze({
  person: Object.freeze({ id: "local", name: "", owner: true as const }),
  owner: true,
  grants: Object.freeze([]) as readonly AccessGrant[],
});

export function identityFromPrincipal(principal: Principal): Identity {
  if (principal.access.kind === "owner")
    return {
      person: { id: principal.userId, name: principal.name, owner: true },
      owner: true,
      grants: [],
    };
  return {
    person: { id: principal.userId, name: principal.name },
    owner: false,
    grants: principal.access.grants,
    ...(principal.access.link ? { channel: "link" as const } : {}),
  };
}

const WireIdentitySchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().max(120),
  owner: z.boolean(),
  grants: z.array(AccessGrantSchema).max(200),
  channel: z.enum(["dm", "cards", "link", "attention"]).optional(),
});

export function encodeIdentity(identity: Identity): string {
  return Buffer.from(
    JSON.stringify({
      id: identity.person.id,
      name: identity.person.name,
      owner: identity.owner,
      grants: identity.grants,
      ...(identity.channel ? { channel: identity.channel } : {}),
    }),
  ).toString("base64url");
}

/** Throws on anything malformed: a connection whose identity cannot be read is refused. */
export function decodeIdentity(header: string): Identity {
  const wire = WireIdentitySchema.parse(
    JSON.parse(Buffer.from(header, "base64url").toString("utf8")),
  );
  // A watch link is never the owner: it reads one chat as Watch.
  if (wire.channel === "link" && wire.owner) throw new Error("A watch link cannot be the owner");
  const channel = wire.channel ? { channel: wire.channel } : {};
  return wire.owner
    ? { person: { id: wire.id, name: wire.name, owner: true }, owner: true, grants: [], ...channel }
    : { person: { id: wire.id, name: wire.name }, owner: false, grants: wire.grants, ...channel };
}

/** Whether two identities would be allowed exactly the same things. */
export function sameAccess(a: Identity, b: Identity): boolean {
  return (
    a.person.id === b.person.id &&
    a.owner === b.owner &&
    a.channel === b.channel &&
    JSON.stringify(a.grants) === JSON.stringify(b.grants)
  );
}
