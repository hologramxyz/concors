export type { BotJob, StartBotJob, UpdateBotJob } from "./bot-jobs.ts";
/**
 * @concors/api-client
 *
 * Talks to the Concors control plane (accounts, organizations, machines, SSH keys, billing) using
 * nothing but WHATWG `fetch`. Works unchanged in the Tauri desktop app, a browser, React Native
 * and Node. It knows nothing about daemons; that is `@concors/daemon-client`.
 */

export {
  ApiClient,
  createApiClient,
  type AddSshKeyInput,
  type SaveProviderSubscriptionInput,
  type ApiClientOptions,
  type CreateExternalMachineInput,
  type CreateMachineInput,
  type NativeSignInChoice,
  type NativeSignInTarget,
  type OrganizationScope,
  type SignInMethod,
} from "./client.ts";
export { ApiError, ApiNetworkError } from "./errors.ts";
export {
  ApiSessionSchema,
  DesktopUpdateSchema,
  type DesktopUpdate,
  ApiUserSchema,
  BillingStatusSchema,
  SetupCheckoutSchema,
  SetupConfirmationSchema,
  SubscriptionListSchema,
  MachineSubscriptionSchema,
  type SetupCheckout,
  type MachineSubscription,
  CardSummarySchema,
  DaemonUpdateSchema,
  type DaemonUpdate,
  InvoiceListSchema,
  InvoiceSchema,
  MACHINE_STATUSES,
  MachineCatalogSchema,
  MachineCostsSchema,
  MachineListSchema,
  MachineRegionSchema,
  MachineResponseSchema,
  ConnectCommandSchema,
  type ConnectCommand,
  MachineSchema,
  MachineTokenSchema,
  type MachineToken,
  MachineSizeSchema,
  MachineStatusSchema,
  MeSchema,
  MoneySchema,
  OrganizationListSchema,
  OrganizationSchema,
  RedirectSchema,
  SshKeyListSchema,
  SshKeyResponseSchema,
  SshKeySchema,
  ProviderSubscriptionListSchema,
  ProviderSubscriptionResponseSchema,
  ProviderSubscriptionSchema,
  type ApiSession,
  type ApiUser,
  type SignInProviders,
  type BillingStatus,
  type CardSummary,
  type Invoice,
  type Machine,
  type MachineCatalog,
  type MachineCosts,
  type MachineRegion,
  type MachineSize,
  type MachineStatus,
  type Me,
  type Money,
  type Organization,
  type SshKey,
  type ProviderSubscription,
} from "./schemas.ts";
export { memoryTokenStore, type TokenStore } from "./token-store.ts";
export {
  MobileCapabilitiesSchema,
  MachineConnectionTicketSchema,
  MachineAccessTokenSchema,
  PushDeviceSchema,
  NO_MOBILE_CAPABILITIES,
  AccountDeletionSchema,
  AccountDeletionPlanSchema,
  AccountDeletionReceiptSchema,
  AccountDeletionStatusSchema,
  SupportReportReceiptSchema,
  type AccountDeletionPlan,
  type MobileCapabilities,
  type MachineConnectionTicket,
  type MachineAccessToken,
  type PushDevice,
} from "./mobile.ts";

export {
  DevelopmentToolsSchema,
  DevelopmentToolsSetupSchema,
  type DevelopmentTools,
} from "./schemas.ts";

export {
  GitHubStatusSchema,
  GitHubAccountsSchema,
  GitHubRepositoriesSchema,
  type GitHubStatus,
  type GitHubRepository,
} from "./github.ts";

export { MachineIconSchema } from "./machine-icon.ts";
export { botTasks, devinSessions, grokTasks } from "./team.ts";
export type {
  DevinSession,
  GrokTask,
  BotTask,
  TeamHome,
  TeamAutomation,
  TeamAutomationCommand,
  TeamView,
  TeamRoomView,
  TeamMessage,
  TeamReaction,
  TeamBinding,
  TeamCommand,
  TeamOperation,
  TeamAction,
  TeamCard,
  TaskStage,
  TeamTask,
  TeamTaskTurn,
} from "./team.ts";

export {
  TASK_ACTIVITIES,
  teamTask,
  devinOrganizationIdSchema,
  teamAutomationCommandSchema,
  teamCommandSchema,
  botSetupInputSchema,
} from "./team.ts";
export type { BotSetup, BotSetupInput } from "./team.ts";

export { chatSnapshot, shareAccess } from "./chat-shares.ts";
export type {
  ChatTurn,
  ChatSnapshot,
  ChatShare,
  HostShare,
  ShareAccess,
  ShareTo,
  SteerMessage,
  ShareArtifact,
  StartChatShare,
} from "./chat-shares.ts";
