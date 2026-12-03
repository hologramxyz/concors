/*
 * How Codex runs a turn sent by a teammate below Admin (docs/sharing.md): in a permission profile
 * like the sandbox the chat's mode picks, with secret files hidden from every command it runs. A
 * command that needs one then fails in the sandbox, and Codex asks to run it outside, which is a
 * command approval only an Admin may answer (agents/admin-approvals.ts).
 *
 * The profiles are given to the teammate's `codex app-server` as config overrides (`-c`), since
 * Codex loads its config again when a turn picks a profile and a thread's own config is not part of
 * that; they are chosen per turn (`permissions` on `turn/start`, in place of `sandboxPolicy`), so
 * an Admin's turn on the same login keeps the chat's sandbox. Codex reads `deny` entries as
 * git-style globs under the workspace's folders (on Linux, expanded to `glob_scan_max_depth`
 * folders deep), and exact paths elsewhere; deny wins over read and write. The list follows `isSecretPath`, with two limits a glob cannot avoid:
 * `.env.example` is hidden with the other `.env.*` files, and `.git/` is not hidden, since every git
 * command reads it. `teammate-permissions.test.ts` checks the list against `isSecretPath`.
 *
 * It only works where Codex's own sandbox runs (bubblewrap on Linux, Seatbelt on macOS).
 */

/** Secret files under a workspace's folders, as globs. */
export const SECRET_GLOBS = [
  "**/.env",
  "**/.env.*",
  "**/*.env",
  "**/.envrc",
  "**/.dev.vars",
  "**/.dev.vars.*",
  "**/.npmrc",
  "**/.pypirc",
  "**/.netrc",
  "**/.git-credentials",
  "**/credentials",
  "**/credentials.json",
  "**/.credentials.json",
  "**/auth.json",
  "**/secrets.json",
  "**/service-account.json",
  "**/kubeconfig",
  "**/secrets.[!m]*",
  "**/*.pem",
  "**/*.key",
  "**/*.p12",
  "**/*.pfx",
  "**/*.keystore",
  "**/*.jks",
  "**/*.tfvars",
  "**/*.tfvars.json",
  "**/*.kubeconfig",
  "**/*.tfstate",
  "**/terraform.tfstate.*",
  "**/id_rsa",
  "**/id_dsa",
  "**/id_ecdsa",
  "**/id_ed25519",
  "**/id_*_sk",
  "**/.docker/config.json",
  "**/.kube/config",
] as const;

/** The same kinds of files in the machine user's home, where sign-ins and keys live. */
export const HOME_SECRETS = [
  "~/.ssh",
  "~/.aws",
  "~/.kube",
  "~/.docker/config.json",
  "~/.netrc",
  "~/.npmrc",
  "~/.pypirc",
  "~/.git-credentials",
  "~/.codex/auth.json",
  "~/.claude/.credentials.json",
  "~/.claude.json",
] as const;

export const TEAMMATE_PROFILE = "concors_teammate";
export const TEAMMATE_READ_PROFILE = "concors_teammate_read";
export const TEAMMATE_FULL_PROFILE = "concors_teammate_full";

/** How many folders deep Linux expands a `**` glob; Codex warns about an unbounded one. */
export const GLOB_SCAN_MAX_DEPTH = 8;

/**
 * The profiles, as Codex's `permissions` table. `hidden` adds folders of the daemon's own that
 * hold sign-ins (each person's AI login on this machine).
 */
export function teammatePermissions(hidden: readonly string[] = []): Record<string, unknown> {
  const deny = Object.fromEntries(
    [...HOME_SECRETS, ...hidden].map((path) => [path, "deny"] as const),
  );
  const workspace = (access: "read" | "write") => ({
    ".": access,
    ...Object.fromEntries(SECRET_GLOBS.map((glob) => [glob, "deny"] as const)),
  });
  return {
    // Default and auto-review: the workspace-write sandbox.
    [TEAMMATE_PROFILE]: {
      filesystem: {
        glob_scan_max_depth: GLOB_SCAN_MAX_DEPTH,
        ":root": "read",
        ":tmpdir": "write",
        ":slash_tmp": "write",
        ":workspace_roots": workspace("write"),
        ...deny,
      },
      network: { enabled: false },
    },
    // Plan mode: read-only.
    [TEAMMATE_READ_PROFILE]: {
      filesystem: {
        glob_scan_max_depth: GLOB_SCAN_MAX_DEPTH,
        ":root": "read",
        ":workspace_roots": workspace("read"),
        ...deny,
      },
      network: { enabled: false },
    },
    // Full access, with secrets still hidden.
    [TEAMMATE_FULL_PROFILE]: {
      filesystem: {
        glob_scan_max_depth: GLOB_SCAN_MAX_DEPTH,
        ":root": "write",
        ":workspace_roots": workspace("write"),
        ...deny,
      },
      network: { enabled: true },
    },
  };
}

/** The profile in place of the sandbox a turn names. */
export function teammateProfile(sandboxPolicy: unknown): string {
  const type =
    sandboxPolicy && typeof sandboxPolicy === "object"
      ? (sandboxPolicy as { type?: unknown }).type
      : undefined;
  if (type === "readOnly") return TEAMMATE_READ_PROFILE;
  if (type === "dangerFullAccess") return TEAMMATE_FULL_PROFILE;
  return TEAMMATE_PROFILE;
}

/** A value as an inline TOML table, every key quoted. */
function inlineToml(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  const entries = Object.entries(value as Record<string, unknown>).map(
    ([key, each]) => `${JSON.stringify(key)}=${inlineToml(each)}`,
  );
  return `{${entries.join(",")}}`;
}

/**
 * The arguments that give a teammate's `codex app-server` the profiles. Codex requires a default
 * profile once any is defined: the teammate one, so a thread or turn naming no sandbox hides
 * secrets too. Every thread and turn Concors starts names one.
 */
export function teammateCodexArgs(hidden: readonly string[] = []): string[] {
  return [
    "-c",
    `permissions=${inlineToml(teammatePermissions(hidden))}`,
    "-c",
    `default_permissions=${JSON.stringify(TEAMMATE_PROFILE)}`,
  ];
}
