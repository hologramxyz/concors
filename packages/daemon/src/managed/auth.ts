import type { IncomingMessage } from "node:http";

import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";
import { z } from "zod";
import { AccessGrantSchema, WATCH_LINK_ID, type AccessGrant } from "@concors/protocol";

/*
 * Who may talk to this agent: holders of a machine token minted by the
 * control plane (see lib/machine-tokens.ts there). Tokens are verified
 * offline against the control plane's JWK Set, cached by jose and refreshed
 * when an unknown key id shows up, so the machine stays reachable while the
 * control plane is not.
 *
 * A token also says who its holder is to this machine: `own: true` for the
 * owner, or `grants` for someone it was shared with (docs/sharing.md). A token
 * with neither predates sharing, when only owners could mint one, so it is the
 * owner's. Anything else, such as both claims at once, is refused.
 */

const ALG = "EdDSA";

export interface Principal {
  userId: string;
  /** Login session (= device) the token was minted for. */
  sessionId: string;
  organizationId: string;
  /** Absolute deadline for every authenticated transport, not just its upgrade. */
  expiresAt: number;
  /** The machine's owner, or someone it was shared with and their grants. */
  access: PrincipalAccess;
  /** Display name from the control plane, shown next to what they do here. */
  name: string;
}

/**
 * `link`: someone who opened a chat's watch link (docs/watch-links.md). Their token names the link
 * and holds exactly one Watch grant on one chat, and the machine lets them read that chat only.
 */
export type PrincipalAccess =
  { kind: "owner" } | { kind: "guest"; grants: AccessGrant[]; link?: string };

const GrantsClaimSchema = z.array(AccessGrantSchema).max(200);

/** Reads `own`/`grants` from a verified payload; throws on a shape no control plane mints. */
export function accessFromClaims(payload: JWTPayload): PrincipalAccess {
  const { own, grants, link } = payload;
  if (link !== undefined) {
    // A watch link reads one chat: one Watch grant on one session, never the owner.
    const parsed = GrantsClaimSchema.safeParse(grants);
    const grant = parsed.success && parsed.data.length === 1 ? parsed.data[0] : undefined;
    if (
      own !== undefined ||
      typeof link !== "string" ||
      !WATCH_LINK_ID.test(link) ||
      !grant ||
      !grant.s ||
      grant.f !== undefined ||
      grant.r !== "watch"
    )
      throw new TokenError("watch link token is malformed");
    return { kind: "guest", grants: [grant], link };
  }
  if (own === undefined && grants === undefined) return { kind: "owner" };
  if (own === true && grants === undefined) return { kind: "owner" };
  if (own === undefined && grants !== undefined) {
    const parsed = GrantsClaimSchema.safeParse(grants);
    if (!parsed.success) throw new TokenError("token grants are malformed");
    return { kind: "guest", grants: parsed.data };
  }
  throw new TokenError("token has conflicting access claims");
}

export interface TokenVerifier {
  verify(token: string): Promise<Principal>;
}

export class TokenError extends Error {
  override readonly name = "TokenError";
}

export interface TokenVerifierOptions {
  controlPlaneUrl: string;
  machineId: string;
  /** Key source; defaults to the control plane's `/.well-known/jwks.json`. */
  getKey?: JWTVerifyGetKey;
}

export function createTokenVerifier(options: TokenVerifierOptions): TokenVerifier {
  const getKey =
    options.getKey ??
    createRemoteJWKSet(new URL(`${options.controlPlaneUrl}/.well-known/jwks.json`), {
      cooldownDuration: 30_000,
      cacheMaxAge: 60 * 60 * 1000,
    });

  return {
    async verify(token) {
      let payload: JWTPayload;
      try {
        const result = await jwtVerify(token, getKey, {
          algorithms: [ALG],
          issuer: options.controlPlaneUrl,
          audience: options.machineId,
          requiredClaims: ["sub", "sid", "org", "iat", "exp", "jti"],
        });
        if (typeof result.protectedHeader.kid !== "string" || !result.protectedHeader.kid)
          throw new TokenError("token is missing kid");
        payload = result.payload;
      } catch (error) {
        throw new TokenError(error instanceof Error ? error.message : "invalid token");
      }
      const { sub, sid, org } = payload;
      if (
        typeof sub !== "string" ||
        !sub ||
        typeof sid !== "string" ||
        !sid ||
        typeof org !== "string" ||
        !org
      ) {
        throw new TokenError("token is missing sub, sid or org");
      }
      if (typeof payload.jti !== "string" || !payload.jti)
        throw new TokenError("token is missing jti");
      if (
        typeof payload.exp !== "number" ||
        typeof payload.iat !== "number" ||
        !Number.isFinite(payload.exp) ||
        !Number.isFinite(payload.iat) ||
        payload.exp <= payload.iat ||
        payload.exp - payload.iat > 900 ||
        payload.iat > Date.now() / 1000 + 30
      )
        throw new TokenError("token lifetime exceeds the machine access policy");
      const access = accessFromClaims(payload);
      const name = typeof payload["name"] === "string" ? payload["name"].slice(0, 120) : "";
      return {
        userId: sub,
        sessionId: sid,
        organizationId: org,
        expiresAt: payload.exp * 1000,
        access,
        name,
      };
    },
  };
}

/**
 * Browser subprotocol first, then Authorization, then query string as a last resort.
 */
export function tokenFromRequest(request: IncomingMessage): string | null {
  const protocol = bearerProtocol(request);
  if (protocol) return protocol.slice("concors.bearer.".length);
  const header = request.headers.authorization;
  if (header) {
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    if (match) return match[1] ?? null;
  }
  const url = new URL(request.url ?? "/", "http://daemon");
  return url.searchParams.get("token");
}

export function bearerProtocol(request: IncomingMessage): string | undefined {
  return request.headers["sec-websocket-protocol"]
    ?.split(",")
    .map((value) => value.trim())
    .find((value) => value.startsWith("concors.bearer."));
}
