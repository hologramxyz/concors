import { MachineIconSchema } from "./machine-icon.ts";
import {
  GitHubStatusSchema,
  GitHubAccountsSchema,
  GitHubRepositoriesSchema,
  GitHubPreparedSchema,
} from "./github.ts";
import type { DesktopUpdate, DevelopmentTools } from "./schemas.ts";
import type { z } from "zod";
import {
  AnsweredInvitationSchema,
  CreatedTeamSchema,
  InvitationListSchema,
  InvitationResponseSchema,
  MemberListSchema,
  MyInvitationListSchema,
  SharedMachineListSchema,
  ShareListSchema,
  ShareResponseSchema,
  WatchLinkAccessSchema,
  WatchLinkListSchema,
  WatchLinkResponseSchema,
  type Invitation,
  type MyInvitation,
  type OrganizationMember,
  type Share,
  type SharedMachine,
  type ShareGrantee,
  type ShareResource,
  type ShareRole,
  type WatchLink,
  type WatchLinkAccess,
} from "./team.ts";
import {
  DmConversationListSchema,
  BrowseChannelsSchema,
  ChannelFilesSchema,
  ChannelListSchema,
  ChannelResponseSchema,
  ChannelThreadSchema,
  type BrowseChannel,
  type Channel,
  type ChannelAlerts,
  type ChannelFiles,
  type ChannelList,
  type ChannelThread,
  DmConversationResponseSchema,
  DmMessageListSchema,
  DmMessageResponseSchema,
  type DmBotRef,
  type DmCardInput,
  type DmConversation,
  type DmConversationList,
  type DmMessage,
  type DmMessageList,
} from "./direct-messages.ts";

import { ApiError, ApiNetworkError } from "./errors.ts";
import {
  NativeSignInResponseSchema,
  SignInProvidersSchema,
  DesktopUpdateSchema,
  type SignInProviders,
  BillingStatusSchema,
  SetupCheckoutSchema,
  SetupConfirmationSchema,
  SubscriptionListSchema,
  type SetupCheckout,
  type MachineSubscription,
  ErrorBodySchema,
  InvoiceListSchema,
  ConnectCommandSchema,
  type ConnectCommand,
  MachineCatalogSchema,
  MachineCostsSchema,
  MachineListSchema,
  MachineResponseSchema,
  MachineTokenSchema,
  type MachineToken,
  MeSchema,
  OrganizationListSchema,
  RedirectSchema,
  SshKeyListSchema,
  SshKeyResponseSchema,
  ProviderSubscriptionListSchema,
  ProviderSubscriptionResponseSchema,
  type BillingStatus,
  type Invoice,
  type Machine,
  type Money,
  type MachineCatalog,
  type MachineCosts,
  type Me,
  type Organization,
  type SshKey,
  type ProviderSubscription,
} from "./schemas.ts";
import { memoryTokenStore, type TokenStore } from "./token-store.ts";
import {
  AccountDeletionPlanSchema,
  AccountDeletionReceiptSchema,
  AccountDeletionStatusSchema,
  SupportReportReceiptSchema,
  MachineConnectionTicketSchema,
  MachineAccessTokenSchema,
  MobileCapabilitiesSchema,
  NO_MOBILE_CAPABILITIES,
  PushDeviceSchema,
  type MobileCapabilities,
  type MachineConnectionTicket,
  type MachineAccessToken,
  type PushDevice,
} from "./mobile.ts";

export interface ApiClientOptions {
  /** Base URL of the control-plane API, e.g. `https://api.concors.dev`. */
  readonly baseUrl: string;
  /** Where the session token is kept between requests. Defaults to memory (lost on reload). */
  readonly tokenStore?: TokenStore;
  /** `fetch` implementation; defaults to the global one. Injected in tests and unusual hosts. */
  readonly fetch?: typeof globalThis.fetch;
}

/**
 * Organization a request acts on. Every machine, key and billing call is scoped to one; when
 * omitted the API uses the session's active organization (see `setActiveOrganization`).
 */
export interface OrganizationScope {
  readonly organizationId?: string;
}

export interface CreateMachineInput extends OrganizationScope {
  readonly developmentTools?: DevelopmentTools;
  readonly expectedMonthlyPrice?: Money;
  /** Lowercase letters, digits and hyphens; unique among the organization's live machines. */
  readonly name: string;
  /** Region id from the catalog. */
  readonly region: string;
  /** Size id from the catalog. */
  readonly size: string;
}

export interface CreateExternalMachineInput extends OrganizationScope {
  /** Lowercase letters, digits and hyphens; unique among the organization's live machines. */
  readonly name: string;
}

export interface AddSshKeyInput extends OrganizationScope {
  readonly name: string;
  /** OpenSSH public key line (`ssh-ed25519 AAAA… comment`). */
  readonly publicKey: string;
}

/** A provider subscription's public fields; omitted optional ones keep their stored value. */
export interface SaveProviderSubscriptionInput {
  readonly engine: ProviderSubscription["engine"];
  readonly nickname: string;
  /** null clears it. */
  readonly accountNickname?: string | null;
  /** null clears it. */
  readonly accountLabel?: string | null;
}

/** Where a native sign-in returns: the desktop loopback port or the mobile URL scheme. */
export type NativeSignInTarget = { readonly port: number } | { readonly app: string };

/** How someone signs in: GitHub or Google directly, or a code emailed to them. */
export type SignInMethod = "github" | "google" | "email";

/**
 * What the person chose in the app. The sign-in page goes straight to that method: GitHub or
 * Google at once, or the emailed code. Signing in and signing up are one step: the API matches a
 * returning person to their account and creates one for anyone new.
 */
export type NativeSignInChoice =
  | { readonly method: "apple" | "github" | "google" }
  | {
      readonly method: "email";
      /** Where the code goes; without it the page asks. */
      readonly email?: string;
    };

/**
 * Client for the Concors control-plane API.
 *
 * Authentication works two ways at once, so the same code serves every host:
 *
 * - **Bearer token.** Sign-in returns a session token; it is kept in the `TokenStore` and sent as
 *   `Authorization: Bearer …` on every request. This is what native apps (Tauri, React Native) use,
 *   since their webviews are cross-site to the API and cannot rely on cookies.
 * - **Cookies.** Requests are sent with `credentials: "include"`, so when the API is same-site (the
 *   web app, or the desktop dev server proxying `/api`) the HttpOnly session cookie works as well.
 *
 * Every method throws `ApiError` for non-2xx answers and `ApiNetworkError` when the API could not
 * be reached at all. Responses are validated against the schemas in `schemas.ts`.
 */
export class ApiClient {
  readonly baseUrl: string;
  readonly tokens: TokenStore;
  readonly #fetch: typeof globalThis.fetch;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.tokens = options.tokenStore ?? memoryTokenStore();
    // Bind to a plain variable: browsers throw "Illegal invocation" when fetch is called with a
    // `this` other than the global object.
    const fetchImpl = options.fetch ?? globalThis.fetch;
    this.#fetch = (input, init) => fetchImpl(input, init);
  }

  /**
   * The published desktop build newer than `version`, or `null` when this copy is current — which
   * is also the answer while no version is pinned, or when nothing is published in a format this
   * installation can apply. Needs no session: it reveals only what we publish, and the app checks
   * before anyone signs in.
   */
  async getDesktopUpdate(input: {
    readonly version: string;
    readonly platform: string;
    readonly arch: string;
    readonly formats: readonly string[];
    /** Adds this copy to today's anonymous total. Sent once a day; see `findUpdate`. */
    readonly count?: "account" | "guest";
  }): Promise<DesktopUpdate | null> {
    if (input.formats.length === 0) return null;
    const path =
      `/api/v1/releases/desktop/${encodeURIComponent(input.platform)}` +
      `/${encodeURIComponent(input.arch)}/${encodeURIComponent(input.version)}` +
      `?formats=${encodeURIComponent(input.formats.join(","))}` +
      (input.count ? `&count=${input.count}` : "");
    const { response } = await this.#request("GET", path, { schema: null });
    if (response.status === 204) return null;

    const parsed = DesktopUpdateSchema.safeParse(await readJson(response));
    if (!parsed.success)
      throw new ApiError(
        response.status,
        "Unexpected response from the update check",
        "INVALID_RESPONSE",
      );
    const { pub_date: publishedAt, ...rest } = parsed.data;
    return { ...rest, publishedAt };
  }

  /**
   * Sign-in methods the API offers on its sign-in page. An environment without an identity provider
   * configured reports none, so clients can say so instead of opening a page that fails.
   */
  async getSignInProviders(): Promise<SignInProviders> {
    const { data } = await this.#request("GET", "/api/v1/native-auth/providers", {
      schema: SignInProvidersSchema,
    });
    return data;
  }

  /**
   * Browser URL of the API's sign-in page for a native client, which goes straight to the method in
   * `choice` (without one, the page offers GitHub, Google and an emailed code). The result returns
   * only to `target`: a loopback port the desktop app listens on, or the mobile app's URL scheme
   * (one of the builds the API allowlists). `challenge` is the base64url SHA-256 of a PKCE verifier
   * the client keeps.
   */
  nativeSignInUrl(
    target: NativeSignInTarget,
    challenge: string,
    choice?: NativeSignInChoice,
    options?: { reauthenticate: boolean },
  ): string {
    const url = new URL(`${this.baseUrl}/api/v1/native-auth/start`);
    if ("port" in target) url.searchParams.set("port", String(target.port));
    else url.searchParams.set("app", target.app);
    url.searchParams.set("challenge", challenge);
    if (options?.reauthenticate) url.searchParams.set("purpose", "reauthenticate");
    if (choice) {
      url.searchParams.set("method", choice.method);
      if (choice.method === "email" && choice.email) url.searchParams.set("email", choice.email);
    }
    return url.toString();
  }

  /**
   * Redeems the one-time code the sign-in page returned and keeps the session token. The code is
   * single-use: a failed attempt means starting over.
   */
  async completeNativeSignIn(
    input: { readonly code: string; readonly verifier: string },
    expectedUserId?: string,
  ) {
    const { data } = await this.#request("POST", "/api/v1/native-auth/exchange", {
      body: input,
      schema: NativeSignInResponseSchema,
    });
    if (expectedUserId) {
      const temporary = new ApiClient({
        baseUrl: this.baseUrl,
        tokenStore: memoryTokenStore(data.token),
        fetch: this.#fetch,
      });
      try {
        const me = await temporary.getMe();
        if (me.user.id !== expectedUserId)
          throw new Error(
            "Sign in with the same account to confirm deletion. Your original account is still selected.",
          );
      } catch (error) {
        await temporary.signOut().catch(() => undefined);
        throw error;
      }
    }
    this.tokens.set(data.token);
  }

  /**
   * Ends the session. The local token is dropped immediately; revoking the session on the server
   * is best-effort and must not clear a newer sign-in when its response arrives late.
   */
  async signOut(): Promise<void> {
    const hadCredentials = this.tokens.get() !== null;
    // #request captures the original credential synchronously, before its first await.
    const revocation = this.#request("POST", "/api/auth/sign-out", { body: {}, schema: null });
    this.tokens.set(null);
    try {
      await revocation;
    } catch (error) {
      // An expired session answers 401: the goal (no session) is already reached. Anything else
      // only matters if the caller had a token worth revoking.
      if (!(error instanceof ApiError) && hadCredentials) throw error;
    }
  }

  /** Current user and session. Throws `ApiError` with status 401 when there is no valid session. */
  async getMe(): Promise<Me> {
    const { data } = await this.#request("GET", "/api/v1/me", { schema: MeSchema });
    return data;
  }

  /** Organizations the current user belongs to, personal one first. */
  async listOrganizations(): Promise<Organization[]> {
    const { data } = await this.#request("GET", "/api/v1/organizations", {
      schema: OrganizationListSchema,
    });
    return data.organizations;
  }

  /** Switches the organization the session acts within. */
  async setActiveOrganization(organizationId: string): Promise<void> {
    await this.#request("POST", "/api/auth/organization/set-active", {
      body: { organizationId },
      schema: null,
    });
  }

  /** Makes a team with the signed-in person as its owner. */
  async createTeam(name: string): Promise<Organization> {
    const { data } = await this.#request("POST", "/api/v1/organizations", {
      body: { name },
      schema: CreatedTeamSchema,
    });
    return data.organization;
  }

  // --- teams and sharing ----------------------------------------------------

  async listMembers(organizationId: string): Promise<OrganizationMember[]> {
    const { data } = await this.#request(
      "GET",
      `/api/v1/organizations/${encodeURIComponent(organizationId)}/members`,
      { schema: MemberListSchema },
    );
    return data.members;
  }

  /** Owners and admins; inviting an address again renews its invitation. */
  async inviteMember(
    organizationId: string,
    input: { email: string; role?: "admin" | "member" },
  ): Promise<Invitation> {
    const { data } = await this.#request(
      "POST",
      `/api/v1/organizations/${encodeURIComponent(organizationId)}/invitations`,
      { body: input, schema: InvitationResponseSchema },
    );
    return data.invitation;
  }

  async listInvitations(organizationId: string): Promise<Invitation[]> {
    const { data } = await this.#request(
      "GET",
      `/api/v1/organizations/${encodeURIComponent(organizationId)}/invitations`,
      { schema: InvitationListSchema },
    );
    return data.invitations;
  }

  async revokeInvitation(organizationId: string, invitationId: string): Promise<void> {
    await this.#request(
      "DELETE",
      `/api/v1/organizations/${encodeURIComponent(organizationId)}/invitations/${encodeURIComponent(invitationId)}`,
      { schema: null },
    );
  }

  /** Invitations addressed to the signed-in person's verified email. */
  async listMyInvitations(): Promise<MyInvitation[]> {
    const { data } = await this.#request("GET", "/api/v1/invitations", {
      schema: MyInvitationListSchema,
    });
    return data.invitations;
  }

  /** Joins or declines; answers with the team's organization id. */
  async answerInvitation(invitationId: string, accept: boolean): Promise<string> {
    const { data } = await this.#request(
      "POST",
      `/api/v1/invitations/${encodeURIComponent(invitationId)}/${accept ? "accept" : "decline"}`,
      { schema: AnsweredInvitationSchema },
    );
    return data.organizationId;
  }

  /** Who has access to what on a machine (its owner, or a workspace Admin for theirs). */
  async listShares(machineId: string): Promise<Share[]> {
    const { data } = await this.#request(
      "GET",
      `/api/v1/machines/${encodeURIComponent(machineId)}/shares`,
      { schema: ShareListSchema },
    );
    return data.shares;
  }

  /** Shares, or changes the role of what is already shared with the same person. */
  async share(
    machineId: string,
    input: {
      organizationId?: string;
      resource: ShareResource;
      grantee: ShareGrantee;
      role: ShareRole;
      /** Kept with the share so it is named while this machine is off. */
      workspaceName?: string;
      sessionName?: string;
    },
  ): Promise<Share> {
    const { data } = await this.#request(
      "POST",
      `/api/v1/machines/${encodeURIComponent(machineId)}/shares`,
      { body: input, schema: ShareResponseSchema },
    );
    return data.share;
  }

  async changeShareRole(machineId: string, shareId: string, role: ShareRole): Promise<Share> {
    const { data } = await this.#request(
      "PATCH",
      `/api/v1/machines/${encodeURIComponent(machineId)}/shares/${encodeURIComponent(shareId)}`,
      { body: { role }, schema: ShareResponseSchema },
    );
    return data.share;
  }

  /** Takes effect on the machine when the person's current machine token expires. */
  async stopSharing(machineId: string, shareId: string): Promise<void> {
    await this.#request(
      "DELETE",
      `/api/v1/machines/${encodeURIComponent(machineId)}/shares/${encodeURIComponent(shareId)}`,
      { schema: null },
    );
  }

  /** Machines other people shared with the signed-in person. */
  async listSharedWithMe(): Promise<SharedMachine[]> {
    const { data } = await this.#request("GET", "/api/v1/shares", {
      schema: SharedMachineListSchema,
    });
    return data.machines;
  }

  /** A chat's watch link while it is on (at most one), for its owner or a workspace Admin. */
  async listWatchLinks(machineId: string, sessionId: string): Promise<WatchLink[]> {
    const { data } = await this.#request(
      "GET",
      `/api/v1/machines/${encodeURIComponent(machineId)}/watch-links?sessionId=${encodeURIComponent(sessionId)}`,
      { schema: WatchLinkListSchema },
    );
    return data.links;
  }

  /** Turns a chat's watch link on, or answers the one that already is. */
  async createWatchLink(
    machineId: string,
    input: { organizationId: string; projectId: string; sessionId: string },
  ): Promise<WatchLink> {
    const { data } = await this.#request(
      "POST",
      `/api/v1/machines/${encodeURIComponent(machineId)}/watch-links`,
      { body: input, schema: WatchLinkResponseSchema },
    );
    return data.link;
  }

  /** Turns it off for good: no new tokens, and the machine cuts whoever is watching. */
  async revokeWatchLink(machineId: string, linkId: string): Promise<void> {
    await this.#request(
      "DELETE",
      `/api/v1/machines/${encodeURIComponent(machineId)}/watch-links/${encodeURIComponent(linkId)}`,
      { schema: null },
    );
  }

  /**
   * Opens a watch link as the signed-in team member: a short-lived token for that one chat, read
   * only. 403 outside the team; 404 once it is turned off. Mint again for every connection.
   */
  async openWatchLink(linkId: string): Promise<WatchLinkAccess> {
    const { data } = await this.#request(
      "POST",
      `/api/v1/watch-links/${encodeURIComponent(linkId)}/token`,
      { body: {}, schema: WatchLinkAccessSchema },
    );
    return data;
  }

  // --- direct messages --------------------------------------------------------

  /**
   * Your conversations in a team, newest first. With `after` (the `cursor` of a previous answer),
   * only those that changed since, and the ones you left in `removed`: cheap enough to poll.
   */
  async listConversations(organizationId: string, after?: number): Promise<DmConversationList> {
    const query = new URLSearchParams({ organizationId });
    if (after !== undefined) query.set("after", String(after));
    const { data } = await this.#request("GET", `/api/v1/dms?${query.toString()}`, {
      schema: DmConversationListSchema,
    });
    return data;
  }

  /** Starts a conversation; one person and no title reuses the one you two already have. */
  async startConversation(input: {
    organizationId: string;
    people: string[];
    bots?: DmBotRef[];
    title?: string | null;
  }): Promise<DmConversation> {
    const { data } = await this.#request("POST", "/api/v1/dms", {
      body: input,
      schema: DmConversationResponseSchema,
    });
    return data.conversation;
  }

  async getConversation(id: string): Promise<DmConversation> {
    const { data } = await this.#request("GET", `/api/v1/dms/${encodeURIComponent(id)}`, {
      schema: DmConversationResponseSchema,
    });
    return data.conversation;
  }

  /** The latest page, or the messages before or after a `seq`, oldest first. */
  async listMessages(
    id: string,
    page: { before?: number; after?: number; limit?: number } = {},
  ): Promise<DmMessageList> {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(page))
      if (value !== undefined) query.set(key, String(value));
    const suffix = query.size ? `?${query.toString()}` : "";
    const { data } = await this.#request(
      "GET",
      `/api/v1/dms/${encodeURIComponent(id)}/messages${suffix}`,
      { schema: DmMessageListSchema },
    );
    return data;
  }

  /** `mentions` are member ids; mentioned bots are asked to answer. */
  async postMessage(
    id: string,
    input: { body: string; mentions?: string[]; cards?: DmCardInput[] },
  ): Promise<DmMessage> {
    const { data } = await this.#request("POST", `/api/v1/dms/${encodeURIComponent(id)}/messages`, {
      body: input,
      schema: DmMessageResponseSchema,
    });
    return data.message;
  }

  async markConversationRead(id: string, seq: number): Promise<void> {
    await this.#request("POST", `/api/v1/dms/${encodeURIComponent(id)}/read`, {
      body: { seq },
      schema: null,
    });
  }

  /** Your bots leave with you. */
  async leaveConversation(id: string): Promise<void> {
    await this.#request("POST", `/api/v1/dms/${encodeURIComponent(id)}/leave`, { schema: null });
  }

  async addConversationMembers(
    id: string,
    input: { people?: string[]; bots?: DmBotRef[] },
  ): Promise<DmConversation> {
    const { data } = await this.#request("POST", `/api/v1/dms/${encodeURIComponent(id)}/members`, {
      body: input,
      schema: DmConversationResponseSchema,
    });
    return data.conversation;
  }

  async removeConversationMember(id: string, memberId: string): Promise<void> {
    await this.#request(
      "DELETE",
      `/api/v1/dms/${encodeURIComponent(id)}/members/${encodeURIComponent(memberId)}`,
      { schema: null },
    );
  }

  // --- channels -------------------------------------------------------------

  /** Your channels in a team; with `after`, only what changed since (and the ones you left). */
  async listChannels(organizationId: string, after?: number): Promise<ChannelList> {
    const query = new URLSearchParams({ organizationId });
    if (after !== undefined) query.set("after", String(after));
    const { data } = await this.#request("GET", `/api/v1/channels?${query.toString()}`, {
      schema: ChannelListSchema,
    });
    return data;
  }

  /** The team's public channels; private ones are never listed. */
  async browseChannels(organizationId: string): Promise<BrowseChannel[]> {
    const { data } = await this.#request(
      "GET",
      `/api/v1/channels/browse?${new URLSearchParams({ organizationId }).toString()}`,
      { schema: BrowseChannelsSchema },
    );
    return data.channels;
  }

  async createChannel(input: {
    organizationId: string;
    name: string;
    topic?: string | null;
    private?: boolean;
    people?: string[];
    bots?: DmBotRef[];
  }): Promise<Channel> {
    const { data } = await this.#request("POST", "/api/v1/channels", {
      body: input,
      schema: ChannelResponseSchema,
    });
    return data.channel;
  }

  async getChannel(id: string): Promise<Channel> {
    const { data } = await this.#request("GET", `/api/v1/channels/${encodeURIComponent(id)}`, {
      schema: ChannelResponseSchema,
    });
    return data.channel;
  }

  async joinChannel(id: string): Promise<Channel> {
    const { data } = await this.#request(
      "POST",
      `/api/v1/channels/${encodeURIComponent(id)}/join`,
      { schema: ChannelResponseSchema },
    );
    return data.channel;
  }

  async leaveChannel(id: string): Promise<void> {
    await this.#request("POST", `/api/v1/channels/${encodeURIComponent(id)}/leave`, {
      schema: null,
    });
  }

  async inviteToChannel(
    id: string,
    input: { people?: string[]; bots?: DmBotRef[] },
  ): Promise<Channel> {
    const { data } = await this.#request(
      "POST",
      `/api/v1/channels/${encodeURIComponent(id)}/members`,
      { body: input, schema: ChannelResponseSchema },
    );
    return data.channel;
  }

  /** The channel's own messages (not thread replies), oldest first. */
  async listChannelMessages(
    id: string,
    page: { before?: number; after?: number; limit?: number } = {},
  ): Promise<DmMessageList> {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(page))
      if (value !== undefined) query.set(key, String(value));
    const suffix = query.size ? `?${query.toString()}` : "";
    const { data } = await this.#request(
      "GET",
      `/api/v1/channels/${encodeURIComponent(id)}/messages${suffix}`,
      { schema: DmMessageListSchema },
    );
    return data;
  }

  /** Posts in the channel, or with `threadId` replies in that message's thread. */
  async postChannelMessage(
    id: string,
    input: { body: string; mentions?: string[]; cards?: DmCardInput[]; threadId?: string },
  ): Promise<DmMessage> {
    const { data } = await this.#request(
      "POST",
      `/api/v1/channels/${encodeURIComponent(id)}/messages`,
      { body: input, schema: DmMessageResponseSchema },
    );
    return data.message;
  }

  async getChannelThread(id: string, messageId: string): Promise<ChannelThread> {
    const { data } = await this.#request(
      "GET",
      `/api/v1/channels/${encodeURIComponent(id)}/threads/${encodeURIComponent(messageId)}`,
      { schema: ChannelThreadSchema },
    );
    return data;
  }

  /** Adds (`on`) or takes back your reaction; answers the message as it is now. */
  async reactToChannelMessage(
    id: string,
    messageId: string,
    input: { emoji: string; on: boolean },
  ): Promise<DmMessage> {
    const { data } = await this.#request(
      "POST",
      `/api/v1/channels/${encodeURIComponent(id)}/messages/${encodeURIComponent(messageId)}/reactions`,
      { body: input, schema: DmMessageResponseSchema },
    );
    return data.message;
  }

  async markChannelRead(id: string, seq: number): Promise<void> {
    await this.#request("POST", `/api/v1/channels/${encodeURIComponent(id)}/read`, {
      body: { seq },
      schema: null,
    });
  }

  async setChannelAlerts(id: string, alerts: ChannelAlerts): Promise<void> {
    await this.#request("PUT", `/api/v1/channels/${encodeURIComponent(id)}/alerts`, {
      body: { alerts },
      schema: null,
    });
  }

  async channelFiles(id: string): Promise<ChannelFiles> {
    const { data } = await this.#request(
      "GET",
      `/api/v1/channels/${encodeURIComponent(id)}/files`,
      { schema: ChannelFilesSchema },
    );
    return data;
  }

  // --- machines -------------------------------------------------------------

  /** Regions, sizes (with monthly prices when billing is on) and the OS image of new machines. */
  async getMachineCatalog(): Promise<MachineCatalog> {
    const { data } = await this.#request("GET", "/api/v1/machines/catalog", {
      schema: MachineCatalogSchema,
    });
    return data;
  }

  /** Machines of an organization, newest first; destroyed ones are left out. */
  async listMachines(scope: OrganizationScope = {}): Promise<Machine[]> {
    const { data } = await this.#request("GET", withScope("/api/v1/machines", scope), {
      schema: MachineListSchema,
    });
    return data.machines;
  }

  /** Mint immediately before opening a managed daemon connection; never persist this token. */
  async mintMachineToken(id: string): Promise<MachineToken> {
    const { data } = await this.#request(
      "POST",
      `/api/v1/machines/${encodeURIComponent(id)}/token`,
      {
        body: {},
        schema: MachineTokenSchema,
      },
    );
    return data;
  }

  /** Retry failed optional tool setup without recreating or charging for the machine. */
  async retryDevelopmentTools(id: string): Promise<Machine> {
    const { data } = await this.#request(
      "POST",
      `/api/v1/machines/${encodeURIComponent(id)}/development-tools/retry`,
      { schema: MachineResponseSchema },
    );
    return data.machine;
  }

  /**
   * Installs the machine's pending `daemonUpdate` now instead of waiting until its agents are
   * idle. This restarts them: running work stops, conversations are kept. Accepted with 202; the
   * machine then reports `daemonUpdate.installing` until the new version is up. 409 (with a
   * message) when the daemon is already current or the machine is not running.
   */
  async updateMachineDaemon(id: string): Promise<void> {
    await this.#request("POST", `/api/v1/machines/${encodeURIComponent(id)}/daemon/update`, {
      schema: null,
    });
  }

  /**
   * Creates a machine: charges the first month (402 without a card on file or when it is
   * declined), then orders or reuses a VPS. Poll `getMachine` until `status` is `running`.
   */
  async createMachine(input: CreateMachineInput): Promise<Machine> {
    const { data } = await this.#request("POST", "/api/v1/machines", {
      body: input,
      schema: MachineResponseSchema,
    });
    return data.machine;
  }

  /**
   * Adds the person's own server as a machine, never billed. Returns it (`provisioning`) with the
   * command to run as root on the server; the machine turns `running` once that command has run.
   */
  async createExternalMachine(input: CreateExternalMachineInput): Promise<ConnectCommand> {
    const { data } = await this.#request("POST", "/api/v1/machines/external", {
      body: input,
      schema: ConnectCommandSchema,
    });
    return data;
  }

  /** A new setup command for an external machine still waiting for its server; the old one stops working. */
  async renewConnectCommand(id: string): Promise<ConnectCommand> {
    const { data } = await this.#request(
      "POST",
      `/api/v1/machines/${encodeURIComponent(id)}/connect-command`,
      { body: {}, schema: ConnectCommandSchema },
    );
    return data;
  }

  /** One machine, refreshed from OVH. 404 for machines of other organizations. */
  async getMachine(id: string): Promise<Machine> {
    const { data } = await this.#request("GET", `/api/v1/machines/${encodeURIComponent(id)}`, {
      schema: MachineResponseSchema,
    });
    return data.machine;
  }

  /** Rename the Concors label without changing the machine's connection details. */
  async renameMachine(id: string, name: string): Promise<Machine> {
    const { data } = await this.#request("PATCH", `/api/v1/machines/${encodeURIComponent(id)}`, {
      body: { name },
      schema: MachineResponseSchema,
    });
    return data.machine;
  }

  /** Save an account-wide machine emoji; null restores the default server icon. */
  async updateMachineIcon(id: string, icon: string | null): Promise<Machine> {
    const { data } = await this.#request(
      "PATCH",
      `/api/v1/machines/${encodeURIComponent(id)}/icon`,
      {
        body: { icon: MachineIconSchema.parse(icon) },
        schema: MachineResponseSchema,
      },
    );
    return data.machine;
  }

  /**
   * Cancels a machine: nothing is renewed and it keeps running until `paidUntil`, then ends.
   * No refund for the current month. Undo with `resumeMachine` before then.
   */
  async cancelMachine(id: string): Promise<Machine> {
    const { data } = await this.#request("DELETE", `/api/v1/machines/${encodeURIComponent(id)}`, {
      schema: MachineResponseSchema,
    });
    return data.machine;
  }

  /** Undoes `cancelMachine` while the paid month is still running (409 once it ended). */
  async resumeMachine(id: string): Promise<Machine> {
    const { data } = await this.#request(
      "POST",
      `/api/v1/machines/${encodeURIComponent(id)}/resume`,
      { body: {}, schema: MachineResponseSchema },
    );
    return data.machine;
  }

  /** What an organization pays per month for its machines. */
  async getMachineCosts(scope: OrganizationScope = {}): Promise<MachineCosts> {
    const { data } = await this.#request("GET", withScope("/api/v1/machines/costs", scope), {
      schema: MachineCostsSchema,
    });
    return data;
  }

  // --- ssh keys -------------------------------------------------------------

  /** SSH public keys installed on the organization's machines, oldest first. */
  async listSshKeys(scope: OrganizationScope = {}): Promise<SshKey[]> {
    const { data } = await this.#request("GET", withScope("/api/v1/ssh-keys", scope), {
      schema: SshKeyListSchema,
    });
    return data.sshKeys;
  }

  /** Registers a key (422 when it does not parse, 409 when already registered). */
  async addSshKey(input: AddSshKeyInput): Promise<SshKey> {
    const { data } = await this.#request("POST", "/api/v1/ssh-keys", {
      body: input,
      schema: SshKeyResponseSchema,
    });
    return data.sshKey;
  }

  /** Removes a key; machines already installed with it keep it. */
  async removeSshKey(id: string): Promise<void> {
    await this.#request("DELETE", `/api/v1/ssh-keys/${encodeURIComponent(id)}`, {
      schema: null,
    });
  }

  // --- provider subscriptions -----------------------------------------------

  /** The signed-in person's provider accounts, oldest first, the same on every computer. */
  async listProviderSubscriptions(): Promise<ProviderSubscription[]> {
    const { data } = await this.#request("GET", "/api/v1/subscriptions", {
      schema: ProviderSubscriptionListSchema,
    });
    return data.subscriptions;
  }

  /** Adds an account to the library or updates it (404 once removed, 409 to change provider). */
  async saveProviderSubscription(
    id: string,
    input: SaveProviderSubscriptionInput,
  ): Promise<ProviderSubscription> {
    const { data } = await this.#request("PUT", `/api/v1/subscriptions/${encodeURIComponent(id)}`, {
      body: input,
      schema: ProviderSubscriptionResponseSchema,
    });
    return data.subscription;
  }

  /**
   * Adds accounts a computer or machine already holds and returns the library. Accounts already
   * in it, or removed from it, are left alone.
   */
  async importProviderSubscriptions(
    subscriptions: readonly ({ readonly id: string } & SaveProviderSubscriptionInput)[],
  ): Promise<ProviderSubscription[]> {
    const { data } = await this.#request("POST", "/api/v1/subscriptions/import", {
      body: { subscriptions },
      schema: ProviderSubscriptionListSchema,
    });
    return data.subscriptions;
  }

  /** Removes an account from the library; computers still holding it won't add it back. */
  async removeProviderSubscription(id: string): Promise<void> {
    await this.#request("DELETE", `/api/v1/subscriptions/${encodeURIComponent(id)}`, {
      schema: null,
    });
  }

  // --- billing --------------------------------------------------------------

  /** Card on file, payment trouble and machine prices for an organization. */
  async getBillingStatus(scope: OrganizationScope = {}): Promise<BillingStatus> {
    const { data } = await this.#request("GET", withScope("/api/v1/billing", scope), {
      schema: BillingStatusSchema,
    });
    return data;
  }

  /**
   * URL of a hosted Stripe Checkout page where the user saves a card for the organization. Open
   * it in the system browser; the API learns about the card through Stripe's webhook.
   */
  async createBillingSetupUrl(scope: OrganizationScope = {}): Promise<string> {
    const { data } = await this.#request("POST", "/api/v1/billing/setup", {
      body: scope,
      schema: RedirectSchema,
    });
    return data.url;
  }

  async createBillingSetup(scope: OrganizationScope = {}): Promise<SetupCheckout> {
    const { data } = await this.#request("POST", "/api/v1/billing/setup", {
      body: scope,
      schema: SetupCheckoutSchema,
    });
    return data;
  }

  async confirmBillingSetup(sessionId: string, scope: OrganizationScope = {}) {
    const { data } = await this.#request("POST", "/api/v1/billing/setup/confirm", {
      body: { ...scope, sessionId },
      schema: SetupConfirmationSchema,
    });
    return data;
  }

  async listMachineSubscriptions(scope: OrganizationScope = {}): Promise<MachineSubscription[]> {
    const { data } = await this.#request("GET", withScope("/api/v1/billing/subscriptions", scope), {
      schema: SubscriptionListSchema,
    });
    return data.subscriptions;
  }

  /** URL of the Stripe customer portal (change card, download invoices). 404 before any card. */
  async createBillingPortalUrl(scope: OrganizationScope = {}): Promise<string> {
    const { data } = await this.#request("POST", "/api/v1/billing/portal", {
      body: scope,
      schema: RedirectSchema,
    });
    return data.url;
  }

  /** Invoices of an organization, newest first. */
  async listInvoices(scope: OrganizationScope = {}): Promise<Invoice[]> {
    const { data } = await this.#request("GET", withScope("/api/v1/billing/invoices", scope), {
      schema: InvoiceListSchema,
    });
    return data.invoices;
  }

  /** Optional mobile contracts. A 404 means this deployment has not implemented them yet. */
  async getMobileCapabilities(): Promise<MobileCapabilities> {
    try {
      const { data } = await this.#request("GET", "/api/v1/mobile/capabilities", {
        schema: MobileCapabilitiesSchema,
      });
      return data;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return { ...NO_MOBILE_CAPABILITIES };
      throw error;
    }
  }
  /** @deprecated Unimplemented historical proposal; managed clients use getMachineAccessToken. */
  async connectMachine(machineId: string): Promise<MachineConnectionTicket> {
    const { data } = await this.#request(
      "POST",
      `/api/v1/machines/${encodeURIComponent(machineId)}/connect`,
      {
        body: {},
        schema: MachineConnectionTicketSchema,
      },
    );
    if (data.machineId !== machineId || Date.parse(data.expiresAt) <= Date.now() + 5_000)
      throw new ApiError(
        502,
        "The machine connection ticket is invalid or expired",
        "INVALID_TICKET",
      );
    return data;
  }
  /** The native host owns this credential. Never put it in renderer state, logs or a URL. */
  async getMachineAccessToken(machineId: string): Promise<MachineAccessToken> {
    const { data } = await this.#request(
      "POST",
      `/api/v1/machines/${encodeURIComponent(machineId)}/token`,
      { body: {}, schema: MachineAccessTokenSchema },
    );
    if (data.machineId !== machineId || Date.parse(data.expiresAt) <= Date.now() + 5_000)
      throw new ApiError(
        502,
        "The machine access token is invalid or expired",
        "INVALID_MACHINE_TOKEN",
      );
    return data;
  }
  async registerPushDevice(device: PushDevice): Promise<void> {
    await this.#request("POST", "/api/v1/mobile/devices", {
      body: PushDeviceSchema.parse(device),
      schema: null,
    });
  }
  async unregisterPushDevice(installationId: string): Promise<void> {
    await this.#request("DELETE", `/api/v1/mobile/devices/${encodeURIComponent(installationId)}`, {
      schema: null,
    });
  }
  async getAccountDeletionPlan() {
    return (
      await this.#request("GET", "/api/v1/account/deletion", { schema: AccountDeletionPlanSchema })
    ).data;
  }
  async deleteAccount(input: { confirmation: "DELETE"; planToken: string }) {
    const { data } = await this.#request("POST", "/api/v1/account/deletion", {
      body: input,
      schema: AccountDeletionReceiptSchema,
    });
    return data;
  }
  async getAccountDeletionStatus(receipt: string) {
    return (
      await this.#request("POST", "/api/v1/account/deletion/status", {
        body: { receipt },
        schema: AccountDeletionStatusSchema,
      })
    ).data;
  }
  async reportContent(input: {
    category: "ai-content" | "bug" | "privacy" | "security" | "other";
    message: string;
    machineId?: string;
  }) {
    const response = await this.#request("POST", "/api/v1/support/reports", {
      body: input,
      schema: SupportReportReceiptSchema,
    });
    return response.data;
  }
  async githubStatus() {
    return (await this.#request("GET", "/api/v1/github/", { schema: GitHubStatusSchema })).data;
  }
  async connectGitHub() {
    return (await this.#request("POST", "/api/v1/github/connect", { schema: RedirectSchema })).data;
  }
  async disconnectGitHub() {
    await this.#request("DELETE", "/api/v1/github/", { schema: null });
  }
  async githubAccounts(page = 1) {
    return (
      await this.#request("GET", `/api/v1/github/accounts?page=${page}`, {
        schema: GitHubAccountsSchema,
      })
    ).data;
  }
  async githubRepositories(installationId: number, page = 1) {
    return (
      await this.#request(
        "GET",
        `/api/v1/github/repositories?installationId=${installationId}&page=${page}`,
        { schema: GitHubRepositoriesSchema },
      )
    ).data;
  }
  async prepareGitHubMachine(machineId: string, repository: string) {
    return (
      await this.#request(
        "POST",
        `/api/v1/github/machines/${encodeURIComponent(machineId)}/prepare`,
        { body: { repository }, schema: GitHubPreparedSchema },
      )
    ).data;
  }
  async #request<T>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    options: { readonly body?: unknown; readonly schema: z.ZodType<T> | null },
  ): Promise<{ data: T; response: Response }> {
    const headers = new Headers({ accept: "application/json" });
    const token = this.tokens.get();
    if (token !== null) headers.set("authorization", `Bearer ${token}`);
    const init: RequestInit = { method, headers, credentials: "include" };
    if (options.body !== undefined) {
      headers.set("content-type", "application/json");
      init.body = JSON.stringify(options.body);
    }

    let response: Response;
    try {
      response = await this.#fetch(`${this.baseUrl}${path}`, init);
    } catch (cause) {
      throw new ApiNetworkError(this.baseUrl, cause);
    }

    if (!response.ok) throw await describeFailure(response);
    if (options.schema === null) return { data: undefined as T, response };

    const parsed = options.schema.safeParse(await readJson(response));
    if (!parsed.success) {
      throw new ApiError(
        response.status,
        `Unexpected response from ${method} ${path}`,
        "INVALID_RESPONSE",
      );
    }
    return { data: parsed.data, response };
  }
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  return new ApiClient(options);
}

/** Appends `?organizationId=…` when a scope names one. */
function withScope(path: string, scope: OrganizationScope): string {
  if (scope.organizationId === undefined) return path;
  return `${path}?${new URLSearchParams({ organizationId: scope.organizationId }).toString()}`;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

async function describeFailure(response: Response): Promise<ApiError> {
  const parsed = ErrorBodySchema.safeParse(await readJson(response));
  if (parsed.success) return new ApiError(response.status, parsed.data.message, parsed.data.code);
  return new ApiError(response.status, `Request failed with HTTP ${response.status}`);
}
