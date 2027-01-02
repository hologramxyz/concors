import { botJobs, type StartBotJob, type UpdateBotJob } from "./bot-jobs.ts";
import {
  hostShares,
  chatSnapshot,
  shareIndex,
  snapshotReceipt,
  type ShareAccess,
  type ChatSnapshot,
  type StartChatShare,
} from "./chat-shares.ts";
import {
  teamHome,
  devinSessions,
  grokTasks,
  botTasks,
  teamAutomations,
  type TeamAutomationCommand,
  teamView,
  replyFrame,
  type replySnapshot,
  roomView,
  teamReceipt,
  teamTaskReceipt,
  teamOperation,
  type TeamCommand,
  botSetupSchema,
  type BotSetupInput,
  type TeamBinding,
  type TASK_ACTIVITIES,
} from "./team.ts";
import { MachineIconSchema } from "./machine-icon.ts";
import {
  GitHubStatusSchema,
  GitHubAccountsSchema,
  GitHubRepositoriesSchema,
  GitHubPreparedSchema,
} from "./github.ts";
import type { DesktopUpdate, DevelopmentTools } from "./schemas.ts";
import { z } from "zod";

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
  /**
   * Tells the signed-in person's phones that a chat on their own computer finished or needs
   * them. Machines report their own chats; this is for the desktop app's local daemon.
   */
  async reportOwnAttention(event: {
    eventId: string;
    kind: "done" | "needs_input";
    reminder?: true;
  }): Promise<void> {
    await this.#request("POST", "/api/v1/mobile/attention", { body: event, schema: null });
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
  async teamHome() {
    return (await this.#request("GET", "/api/v1/team/", { schema: teamHome })).data;
  }
  async ensurePersonalSpace() {
    return (await this.#request("POST", "/api/v1/team/personal", { body: {}, schema: teamReceipt }))
      .data;
  }
  async createTeam(name: string) {
    return (await this.#request("POST", "/api/v1/team/", { body: { name }, schema: teamReceipt }))
      .data;
  }
  async joinTeam(id: string) {
    return (await this.#request("POST", "/api/v1/team/join", { body: { id }, schema: teamReceipt }))
      .data;
  }
  async teamView(id: string) {
    return (
      await this.#request("GET", "/api/v1/team/" + encodeURIComponent(id), { schema: teamView })
    ).data;
  }
  async devinSessions(team: string) {
    return (
      await this.#request("GET", "/api/v1/team/" + encodeURIComponent(team) + "/devin-sessions", {
        schema: devinSessions,
      })
    ).data;
  }
  async grokTasks(team: string) {
    return (
      await this.#request("GET", "/api/v1/team/" + encodeURIComponent(team) + "/grok-tasks", {
        schema: grokTasks,
      })
    ).data;
  }
  async botTasks(team: string) {
    return (
      await this.#request("GET", "/api/v1/team/" + encodeURIComponent(team) + "/bot-tasks", {
        schema: botTasks,
      })
    ).data;
  }
  async botJobs(team: string) {
    return (
      await this.#request("GET", "/api/v1/team/" + encodeURIComponent(team) + "/jobs", {
        schema: botJobs,
      })
    ).data;
  }
  async hostJobs() {
    return (await this.#request("GET", "/api/v1/team/host-jobs", { schema: botJobs })).data.jobs;
  }
  async assignSession(
    team: string,
    body: Omit<StartBotJob, "roomId" | "threadId" | "provider"> & {
      sessionId: string;
      provider: string;
    },
  ) {
    return (
      await this.#request("POST", "/api/v1/team/" + encodeURIComponent(team) + "/session-jobs", {
        body,
        schema: teamReceipt,
      })
    ).data;
  }
  async startBotJob(team: string, body: StartBotJob) {
    return (
      await this.#request("POST", "/api/v1/team/" + encodeURIComponent(team) + "/jobs", {
        body,
        schema: teamReceipt,
      })
    ).data;
  }
  async updateBotJob(team: string, id: string, body: UpdateBotJob) {
    return (
      await this.#request(
        "POST",
        "/api/v1/team/" + encodeURIComponent(team) + "/jobs/" + encodeURIComponent(id),
        { body, schema: teamReceipt },
      )
    ).data;
  }
  /** Changes a bot task from its message. Only its host may. */
  async updateTeamTask(
    team: string,
    id: string,
    body: UpdateBotJob | { kind: "retry"; binding: TeamBinding | null },
  ) {
    return (
      await this.#request(
        "POST",
        "/api/v1/team/" + encodeURIComponent(team) + "/tasks/" + encodeURIComponent(id),
        { body, schema: teamTaskReceipt },
      )
    ).data;
  }
  /** What a task's coding chat is doing, in fixed words. Never what it wrote. */
  async teamActionProgress(
    id: string,
    body: {
      machine: string;
      project: string;
      sessionId: string;
      state: "working" | "needs_input";
      waiting?: "question" | "approval";
      activity?: (typeof TASK_ACTIVITIES)[number];
      step?: { now: number; total: number };
    },
  ) {
    return (
      await this.#request("POST", "/api/v1/team/actions/" + encodeURIComponent(id) + "/progress", {
        body,
        schema: teamReceipt,
      })
    ).data;
  }
  async hostShares() {
    return (await this.#request("GET", "/api/v1/team/host-shares", { schema: hostShares })).data
      .shares;
  }
  private sharesPath(team: string, id?: string) {
    return (
      "/api/v1/team/" +
      encodeURIComponent(team) +
      "/chat-shares" +
      (id ? "/" + encodeURIComponent(id) : "")
    );
  }
  async chatShares(team: string) {
    return (await this.#request("GET", this.sharesPath(team), { schema: shareIndex })).data;
  }
  async shareChat(team: string, body: StartChatShare) {
    return (await this.#request("POST", this.sharesPath(team), { body, schema: teamReceipt })).data;
  }
  async stopChatShare(team: string, id: string) {
    return (await this.#request("DELETE", this.sharesPath(team, id), { schema: teamReceipt })).data;
  }
  async setShareAccess(team: string, id: string, access: ShareAccess) {
    return (
      await this.#request("PATCH", this.sharesPath(team, id), {
        body: { access },
        schema: teamReceipt,
      })
    ).data;
  }
  /** A message from someone with steer access. The host's app carries it into the chat. */
  async steerChat(team: string, id: string, body: { id: string; text: string }) {
    return (
      await this.#request("POST", this.sharesPath(team, id) + "/steer", {
        body,
        schema: teamReceipt,
      })
    ).data;
  }
  async saveChatShare(team: string, id: string, saved: boolean) {
    return (
      await this.#request("PUT", this.sharesPath(team, id) + "/save", {
        body: { saved },
        schema: teamReceipt,
      })
    ).data;
  }
  async publishChatSnapshot(
    team: string,
    id: string,
    body: ChatSnapshot & {
      machineId: string;
      projectId: string;
      sessionId: string;
      /** Steering delivered since the last snapshot. Sending it asks for what is pending. */
      steered?: string[];
    },
  ) {
    return (
      await this.#request("PUT", this.sharesPath(team, id) + "/snapshot", {
        body,
        schema: snapshotReceipt,
      })
    ).data;
  }
  async watchChat(team: string, id: string) {
    return (
      await this.#request("GET", this.sharesPath(team, id) + "/watch", {
        schema: z.object({ snapshot: chatSnapshot.nullable() }),
      })
    ).data;
  }
  async saveShareArtifact(
    team: string,
    id: string,
    body: {
      id: string;
      title: string;
      audience: "private" | "channel";
      content: { url: string } | { body: string };
    },
  ) {
    return (
      await this.#request("POST", this.sharesPath(team, id) + "/artifacts", {
        body,
        schema: teamReceipt,
      })
    ).data;
  }
  async teamCommand(id: string, body: TeamCommand) {
    return (
      await this.#request("POST", "/api/v1/team/" + encodeURIComponent(id) + "/commands", {
        body,
        schema: teamReceipt.extend({ introduced: z.boolean().optional() }),
      })
    ).data;
  }
  async issueBotReplyKey(team: string, bot: string) {
    const path =
      "/api/v1/team/" + encodeURIComponent(team) + "/bots/" + encodeURIComponent(bot) + "/replies";
    return (
      await this.#request("POST", path, {
        body: {},
        schema: z.object({ url: z.url(), token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }),
      })
    ).data;
  }
  /** Starts a one-time link, inside a prompt, that hands a connected bot its reply connector. */
  async createBotReplySetup(team: string, bot: string) {
    const path =
      "/api/v1/team/" +
      encodeURIComponent(team) +
      "/bots/" +
      encodeURIComponent(bot) +
      "/reply-setups";
    return (
      await this.#request("POST", path, {
        body: {},
        schema: z.object({ prompt: z.string().min(1) }),
      })
    ).data;
  }
  /** Starts a one-time link, inside a prompt, that lets the owner's own bot connect itself. */
  async createBotSetup(team: string, body: BotSetupInput) {
    return (
      await this.#request("POST", "/api/v1/team/" + encodeURIComponent(team) + "/bot-setups", {
        body,
        schema: z.object({ id: z.string().min(1), prompt: z.string().min(1) }),
      })
    ).data;
  }
  async botSetup(team: string, id: string) {
    const path =
      "/api/v1/team/" + encodeURIComponent(team) + "/bot-setups/" + encodeURIComponent(id);
    return (await this.#request("GET", path, { schema: botSetupSchema })).data;
  }
  async cancelBotSetup(team: string, id: string): Promise<void> {
    const path =
      "/api/v1/team/" + encodeURIComponent(team) + "/bot-setups/" + encodeURIComponent(id);
    await this.#request("DELETE", path, { schema: null });
  }
  async teamKanban(id: string, input: unknown) {
    return (
      await this.#request("POST", "/api/v1/team/" + encodeURIComponent(id) + "/kanban", {
        body: input,
        schema: z.record(z.string(), z.unknown()),
      })
    ).data;
  }
  async teamAutomations(team: string, room: string) {
    return (
      await this.#request("GET", this.teamRoomPath(team, room) + "/automations", {
        schema: teamAutomations,
      })
    ).data;
  }
  async changeTeamAutomation(team: string, room: string, body: TeamAutomationCommand) {
    return (
      await this.#request("POST", this.teamRoomPath(team, room) + "/automations", {
        body,
        schema: teamReceipt.extend({ token: z.string().optional() }),
      })
    ).data;
  }
  async teamRoom(id: string, room: string, before?: string | null) {
    return (
      await this.#request(
        "GET",
        this.teamRoomPath(id, room) + (before ? "?before=" + encodeURIComponent(before) : ""),
        { schema: roomView },
      )
    ).data;
  }
  /** A dropped connection is not a completed turn. Reopen it to receive the current snapshot. */
  async streamTeamReply(
    team: string,
    room: string,
    turn: string,
    signal: AbortSignal,
    onText: (snapshot: z.infer<typeof replySnapshot>) => void,
  ): Promise<boolean> {
    const path = this.teamRoomPath(team, room) + "/turns/" + encodeURIComponent(turn) + "/stream";
    const { response } = await this.#request("GET", path, { schema: null, stream: signal });
    if (!response.body) return false;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (!signal.aborted) {
        const chunk = await reader.read();
        if (chunk.done || signal.aborted) return false;
        const lines = (buffer + decoder.decode(chunk.value, { stream: true })).split("\n");
        buffer = lines.pop() ?? "";
        if (buffer.length > 65536) throw new Error("Invalid reply stream");
        for (const line of lines) {
          if (!line.trim()) continue;
          const frame = replyFrame.parse(JSON.parse(line));
          if ("done" in frame) return true;
          onText(frame);
        }
      }
      return false;
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  }
  async sendTeamMessage(
    id: string,
    room: string,
    body: {
      id: string;
      text: string;
      binding: TeamBinding | null;
      threadId?: string | null;
      external?: "devin" | "grok-bot";
      /** Already given to the coding chat that asked, so the bot need not pass it on. */
      answer?: boolean;
    },
  ) {
    return (await this.#request("POST", this.teamRoomPath(id, room), { body, schema: teamReceipt }))
      .data;
  }
  /**
   * Starts a new bot's first turn in the direct message just made for it: the bot opens the
   * conversation itself. Runs once per bot; `turn` is null when it already ran or cannot.
   */
  async kickoffTeamBot(id: string, room: string, binding: TeamBinding | null) {
    return (
      await this.#request("POST", this.teamRoomPath(id, room) + "/kickoff", {
        body: { binding },
        schema: z.object({ turn: z.string().nullable() }),
      })
    ).data;
  }
  async teamAction(
    id: string,
    machine: string,
    project: string,
    state: "claimed" | "manual" | "done" | "failed",
    /** What a read returned, or why it failed, for the agent to answer from. */
    result?: string | null,
    sessionId?: string,
  ) {
    return (
      await this.#request("POST", "/api/v1/team/actions/" + encodeURIComponent(id), {
        body: {
          machine,
          project,
          state,
          ...(result == null ? {} : { result }),
          ...(sessionId ? { sessionId } : {}),
        },
        schema: teamReceipt.extend({
          operation: teamOperation,
          bindSession: z.boolean().optional(),
          jobId: z.uuid().optional(),
          teamId: z.uuid().optional(),
          userId: z.string().optional(),
          botId: z.string().optional(),
          roomId: z.uuid().optional(),
        }),
      })
    ).data;
  }
  async teamSessionCompletion(
    id: string,
    body: {
      machine: string;
      project: string;
      sessionId: string;
      status: "done" | "failed" | "interrupted";
      result?: string;
    },
  ) {
    return (
      await this.#request(
        "POST",
        "/api/v1/team/actions/" + encodeURIComponent(id) + "/completion",
        {
          body,
          schema: teamReceipt,
        },
      )
    ).data;
  }
  private teamRoomPath(id: string, room: string) {
    return "/api/v1/team/" + encodeURIComponent(id) + "/rooms/" + encodeURIComponent(room);
  }
  async #request<T>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    options: {
      readonly body?: unknown;
      readonly schema: z.ZodType<T> | null;
      readonly stream?: AbortSignal;
    },
  ): Promise<{ data: T; response: Response }> {
    const headers = new Headers({ accept: "application/json" });
    const token = this.tokens.get();
    if (token !== null) headers.set("authorization", `Bearer ${token}`);
    const init: RequestInit = { method, headers, credentials: "include" };
    if (options.stream) {
      headers.set("accept", "application/x-ndjson");
      init.signal = options.stream;
    }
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
