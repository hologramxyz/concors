import { MachineIconSchema } from "./machine-icon.ts";
import { z } from "zod";

/**
 * Response shapes of the Concors control-plane API, validated at the boundary so a server change
 * shows up as a clear error instead of `undefined` deep inside the UI.
 *
 * Dates are ISO-8601 strings, exactly as they arrive in JSON.
 */

export const ApiUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
  teamPilot: z.boolean().optional(),
  image: z
    .string()
    .nullish()
    .transform((value) => value ?? null),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ApiUser = z.infer<typeof ApiUserSchema>;

export const ApiSessionSchema = z.object({
  id: z.string(),
  expiresAt: z.string(),
  /** Organization the session currently acts within; null only for legacy sessions. */
  activeOrganizationId: z.string().nullable(),
});
export type ApiSession = z.infer<typeof ApiSessionSchema>;

/** `GET /api/v1/me` */
export const MeSchema = z.object({
  user: ApiUserSchema,
  session: ApiSessionSchema,
});
export type Me = z.infer<typeof MeSchema>;

/** `POST /api/v1/native-auth/exchange`: the session token a native client uses as its bearer token. */
export const NativeSignInResponseSchema = z.object({ token: z.string().min(1) });

/**
 * `GET /api/v1/native-auth/providers`: sign-in methods this environment has configured. A missing
 * method reads as unavailable, so an older API that only reports `github` still parses.
 */
export const SignInProvidersSchema = z.object({
  apple: z.boolean().default(false),
  github: z.boolean().default(false),
  google: z.boolean().default(false),
  email: z.boolean().default(false),
});
export type SignInProviders = z.infer<typeof SignInProvidersSchema>;

/**
 * `GET /api/v1/releases/desktop/:platform/:arch/:version`: the published build newer than the
 * caller's, when there is one. The field names are the ones `tauri-plugin-updater` expects from a
 * dynamic endpoint, so one document serves both the in-app badge and the updater plugin.
 */
export const DesktopUpdateSchema = z.object({
  version: z.string().min(1),
  pub_date: z.string().min(1),
  notes: z.string(),
  url: z.string().min(1),
  signature: z.string(),
  /**
   * The release format (`pacman`, `tarball`, `appimage`, `dmg`, `nsis`, …). Any name is accepted:
   * the control plane only offers formats the caller asked for, and the native side refuses to
   * install one its installation cannot apply. A closed list here once made every Mac discard its
   * `dmg` update as an invalid response, so no badge appeared.
   */
  format: z.string().min(1),
  size: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

/** As the client hands it to the UI, with the wire's `pub_date` renamed. */
export type DesktopUpdate = Omit<z.infer<typeof DesktopUpdateSchema>, "pub_date"> & {
  publishedAt: string;
};

export const OrganizationSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  logo: z
    .string()
    .nullish()
    .transform((value) => value ?? null),
  /** Created automatically for every user; cannot be deleted or shared. */
  isPersonal: z.boolean(),
  /** The current user's role in this organization (owner | admin | member). */
  role: z.string(),
  createdAt: z.string(),
});
export type Organization = z.infer<typeof OrganizationSchema>;

/** `GET /api/v1/organizations` */
export const OrganizationListSchema = z.object({
  organizations: z.array(OrganizationSchema),
});

/** Error bodies: Fastify sends `{ statusCode, error, message }`; some routes add a `code`. */
export const ErrorBodySchema = z.object({
  message: z.string(),
  code: z.string().optional(),
});

// --- machines ---------------------------------------------------------------

/** An amount in a currency's major units, e.g. `{ amount: 6.99, currency: "USD" }`. */
export const MoneySchema = z.object({
  amount: z.number(),
  currency: z.string(),
});
export type Money = z.infer<typeof MoneySchema>;

export const MACHINE_STATUSES = [
  "deleting",
  "provisioning",
  "running",
  "stopped",
  "error",
  "deleted",
  "unknown",
] as const;
export const MachineStatusSchema = z.enum(MACHINE_STATUSES);
export type MachineStatus = z.infer<typeof MachineStatusSchema>;

const ResourceCapacitySchema = z
  .object({
    totalBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    availableBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  })
  .refine((value) => value.availableBytes <= value.totalBytes);
export const MachineResourceUsageSchema = z.object({
  memory: ResourceCapacitySchema.nullable(),
  disk: ResourceCapacitySchema.nullable(),
  sampledAt: z.iso.datetime(),
});
export type MachineResourceUsage = z.infer<typeof MachineResourceUsageSchema>;

/**
 * A daemon version rolled out but not yet installed on a machine. Installing restarts the
 * machine's agents, so it waits until none is working or waiting, or until its owner asks for it
 * (`updateMachineDaemon`); `installing` is true from then until the new version reports in.
 */
export const DaemonUpdateSchema = z.object({
  version: z.string(),
  installing: z.boolean(),
});
export type DaemonUpdate = z.infer<typeof DaemonUpdateSchema>;

export const DevelopmentToolsSchema = z.object({
  node: z.enum(["lts", "24", "22"]).nullable(),
  docker: z.boolean(),
  python: z.boolean().optional(),
  go: z.boolean().optional(),
  rust: z.boolean().optional(),
});
export type DevelopmentTools = z.infer<typeof DevelopmentToolsSchema>;
export const DevelopmentToolsSetupSchema = z.object({
  status: z.enum(["pending", "installing", "ready", "error"]),
  updatedAt: z.iso.datetime(),
  error: z.string().nullable(),
  versions: z.record(z.string(), z.string()),
});

export const MachineSchema = z.object({
  icon: MachineIconSchema.optional(),
  id: z.string(),
  organizationId: z.string(),
  createdByUserId: z.string().nullable(),
  name: z.string(),
  /**
   * `ovh`: a VPS Concors ordered and bills for. `external`: the person's own server, connected with
   * a setup command (see `createExternalMachine`). Absent from control planes that predate it.
   */
  provider: z.string().optional(),
  /**
   * `relay`: an own server the internet cannot reach directly (behind a router or firewall),
   * reached through the Concors relay. It has no `ipv4` and plain `ssh` does not reach it.
   * Absent from control planes that predate it.
   */
  connection: z.string().optional(),
  /** Catalog region id, e.g. `US-EAST-VA`; `external` for the person's own server. */
  region: z.string(),
  /** Catalog size id, e.g. `small`. */
  size: z.string(),
  /** OVH service name once the VPS exists. */
  serviceName: z.string().nullable(),
  /** OVH order that bought the VPS; null for a reused one. */
  orderId: z.string().nullable(),
  /** `provisioning` until the machine accepts SSH, even once the VPS runs. */
  status: MachineStatusSchema,
  /** Raw OVH state; `order:<status>` while the order is in flight. */
  ovhState: z.string().nullable(),
  lastError: z.string().nullable(),
  ipv4: z.string().nullable(),
  ipv6: z.string().nullable(),
  /** Managed daemon fields; optional for older control planes. */
  hostname: z.string().nullable().optional(),
  certificateExpiresAt: z.string().nullable().optional(),
  agentInstalledAt: z.string().nullable().optional(),
  agentVersion: z.string().nullable().optional(),
  agentSeenAt: z.string().nullable().optional(),
  /** Null when the daemon is current; optional for older control planes. */
  daemonUpdate: DaemonUpdateSchema.nullable().optional(),
  resourceUsage: MachineResourceUsageSchema.nullable().optional(),
  developmentTools: DevelopmentToolsSchema.nullable().optional(),
  developmentToolsSetup: DevelopmentToolsSetupSchema.nullable().optional(),
  certificateError: z.string().nullable().optional(),
  agentError: z.string().nullable().optional(),
  /** Login user; connect with `ssh <sshUser>@<ipv4>`. */
  sshUser: z.string(),
  /** Set once the machine accepts SSH. */
  accessReadyAt: z.string().nullable(),
  reinstallTaskId: z.string().nullable(),
  /** What the organization pays per month; null when the server has no billing. */
  monthlyPrice: MoneySchema.nullable(),
  /** End of the paid month; a cancelled machine runs until then. */
  paidUntil: z.string().nullable(),
  /** Set once the machine was cancelled; it ends at `paidUntil` unless resumed. */
  cancelledAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
});
export type Machine = z.infer<typeof MachineSchema>;

/** `GET/POST/DELETE /api/v1/machines[/:id]` and `POST /api/v1/machines/:id/resume` */
export const MachineResponseSchema = z.object({ machine: MachineSchema });

/** `POST /api/v1/machines/external` and `POST /api/v1/machines/:id/connect-command` */
export const ConnectCommandSchema = z.object({
  machine: MachineSchema,
  /** `curl … | sudo bash`, to run on the server. Works once. */
  command: z.string().min(1),
});
export type ConnectCommand = z.infer<typeof ConnectCommandSchema>;

/** `POST /api/v1/machines/:id/token` */
export const MachineTokenSchema = z.object({ token: z.string().min(1) });
export type MachineToken = z.infer<typeof MachineTokenSchema>;

/** `GET /api/v1/machines` */
export const MachineListSchema = z.object({ machines: z.array(MachineSchema) });

export const MachineRegionSchema = z.object({
  id: z.string(),
  location: z.string(),
  countryCode: z.string(),
});
export type MachineRegion = z.infer<typeof MachineRegionSchema>;

export const MachineSizeSchema = z.object({
  id: z.string(),
  vcpus: z.number(),
  ramGb: z.number(),
  diskGb: z.number(),
  monthlyPrice: MoneySchema.nullable(),
  /** Region ids where this size is sold out right now; absent from servers that predate it. */
  soldOutRegions: z.array(z.string()).default([]),
});
export type MachineSize = z.infer<typeof MachineSizeSchema>;

/** `GET /api/v1/machines/catalog` */
export const MachineCatalogSchema = z.object({
  developmentTools: z
    .object({
      nodeVersions: z.array(z.enum(["lts", "24", "22"])),
      additionalTools: z.array(z.enum(["python", "go", "rust"])).optional(),
    })
    .nullable()
    .optional(),
  regions: z.array(MachineRegionSchema),
  sizes: z.array(MachineSizeSchema),
  /** OS image every machine runs. */
  image: z.string(),
  sshUser: z.string(),
});
export type MachineCatalog = z.infer<typeof MachineCatalogSchema>;

/** `GET /api/v1/machines/costs` */
export const MachineCostsSchema = z.object({
  machines: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      region: z.string(),
      size: z.string(),
      status: MachineStatusSchema,
      monthlyPrice: MoneySchema.nullable(),
      createdAt: z.string(),
    }),
  ),
  /** Sum of the known monthly prices; null when nothing is priced. */
  monthlyTotal: MoneySchema.nullable(),
  unpricedMachines: z.number(),
});
export type MachineCosts = z.infer<typeof MachineCostsSchema>;

// --- ssh keys ---------------------------------------------------------------

export const SshKeySchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  createdByUserId: z.string().nullable(),
  name: z.string(),
  /** `ssh-ed25519`, `ssh-rsa`, `ecdsa-sha2-nistp256`, … */
  type: z.string(),
  /** `<type> <base64>`, comment stripped. */
  publicKey: z.string(),
  /** `SHA256:…` as printed by `ssh-keygen -lf`. */
  fingerprint: z.string(),
  createdAt: z.string(),
});
export type SshKey = z.infer<typeof SshKeySchema>;

/** `POST /api/v1/ssh-keys` */
export const SshKeyResponseSchema = z.object({ sshKey: SshKeySchema });

/** `GET /api/v1/ssh-keys` */
export const SshKeyListSchema = z.object({ sshKeys: z.array(SshKeySchema) });

// --- provider subscriptions -------------------------------------------------

/**
 * An agent provider account in the person's library (Settings → Subscriptions). Public fields only:
 * sign-in tokens stay on each machine.
 */
export const ProviderSubscriptionSchema = z.object({
  /** The daemon's provider configuration id. */
  id: z.string(),
  /** Claude, ChatGPT (Codex) or Google (Antigravity). */
  engine: z.enum(["claude", "codex", "antigravity"]),
  /** The name given when it was added; the daemon's `subscription.nickname`. */
  nickname: z.string(),
  /** A display name chosen instead of the account's email. */
  accountNickname: z.string().nullable(),
  /** The signed-in account as the provider reports it, normally an email. */
  accountLabel: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ProviderSubscription = z.infer<typeof ProviderSubscriptionSchema>;

/** `PUT /api/v1/subscriptions/:id` */
export const ProviderSubscriptionResponseSchema = z.object({
  subscription: ProviderSubscriptionSchema,
});

/** `GET /api/v1/subscriptions`, `POST /api/v1/subscriptions/import` */
export const ProviderSubscriptionListSchema = z.object({
  // An account of a kind this client does not know yet is left out, not a failed list.
  subscriptions: z.array(z.unknown()).transform((rows) =>
    rows.flatMap((row) => {
      const parsed = ProviderSubscriptionSchema.safeParse(row);
      return parsed.success ? [parsed.data] : [];
    }),
  ),
});

// --- billing ----------------------------------------------------------------

export const CardSummarySchema = z.object({
  brand: z.string(),
  last4: z.string(),
  expMonth: z.number(),
  expYear: z.number(),
});
export type CardSummary = z.infer<typeof CardSummarySchema>;

/** `GET /api/v1/billing` */
export const BillingStatusSchema = z.object({
  /** False when the server runs without Stripe: machines are then free. */
  configured: z.boolean(),
  /**
   * This organization is not charged although the server has Stripe: no card is needed, and
   * `prices` still says what a machine would cost.
   */
  waived: z.boolean().default(false),
  testMode: z.boolean().default(false),
  hasPaymentMethod: z.boolean(),
  card: CardSummarySchema.nullable(),
  /** Set while the last invoice payment failed. */
  paymentFailedAt: z.string().nullable(),
  prices: z.array(z.object({ size: z.string(), monthlyPrice: MoneySchema })),
});
export type BillingStatus = z.infer<typeof BillingStatusSchema>;

/** `POST /api/v1/billing/setup`, `POST /api/v1/billing/portal` */
export const RedirectSchema = z.object({ url: z.string() });

export const InvoiceSchema = z.object({
  id: z.string(),
  number: z.string().nullable(),
  status: z.string().nullable(),
  amountDue: MoneySchema,
  amountPaid: MoneySchema,
  createdAt: z.string(),
  periodStart: z.string(),
  periodEnd: z.string(),
  hostedInvoiceUrl: z.string().nullable(),
  invoicePdf: z.string().nullable(),
});
export type Invoice = z.infer<typeof InvoiceSchema>;

/** `GET /api/v1/billing/invoices` */
export const InvoiceListSchema = z.object({ invoices: z.array(InvoiceSchema) });

export const SetupCheckoutSchema = RedirectSchema.extend({ sessionId: z.string() });
export type SetupCheckout = z.infer<typeof SetupCheckoutSchema>;
export const SetupConfirmationSchema = z.object({
  status: z.enum(["open", "complete", "expired"]),
});
export const MachineSubscriptionSchema = z.object({
  id: z.string(),
  machineId: z.string(),
  machineName: z.string(),
  region: z.string(),
  size: z.string(),
  status: z.string(),
  monthlyPrice: MoneySchema.nullable(),
  currentPeriodEnd: z.string().nullable(),
  cancelAtPeriodEnd: z.boolean(),
});
export type MachineSubscription = z.infer<typeof MachineSubscriptionSchema>;
export const SubscriptionListSchema = z.object({
  subscriptions: z.array(MachineSubscriptionSchema),
});
