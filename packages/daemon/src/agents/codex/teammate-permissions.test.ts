import { isSecretPath } from "@concors/protocol";
import { describe, expect, it } from "vitest";
import {
  SECRET_GLOBS,
  teammateCodexArgs,
  teammatePermissions,
  teammateProfile,
} from "./teammate-permissions.ts";

/**
 * A git-style glob as Codex reads one: `**\/` any folders (dot folders too), `*` any name part,
 * `[!m]` any one character but m.
 */
function globRegExp(glob: string): RegExp {
  let source = "";
  for (let i = 0; i < glob.length; i++) {
    const char = glob.charAt(i);
    if (glob.startsWith("**/", i)) {
      source += "(?:.*/)?";
      i += 2;
    } else if (char === "*") source += "[^/]*";
    else if (glob.startsWith("[!", i)) {
      const end = glob.indexOf("]", i);
      source += `[^${glob.slice(i + 2, end)}]`;
      i = end;
    } else source += char.replace(/[.+?^${}()|\\]/g, "\\$&");
  }
  return new RegExp(`^${source}$`);
}
const hidden = (path: string) => SECRET_GLOBS.some((glob) => globRegExp(glob).test(path));

describe("the files a teammate's Codex turn cannot read", () => {
  it.each([
    ".env",
    ".env.local",
    "apps/web/.env.production",
    ".envrc",
    "prod.env",
    "config/staging.env",
    ".dev.vars",
    ".dev.vars.production",
    ".streamlit/secrets.toml",
    "secrets.yaml",
    "secrets.json",
    "infra/prod.tfvars",
    "infra/prod.auto.tfvars.json",
    "terraform.tfstate",
    "infra/terraform.tfstate.backup",
    "infra/state/prod.tfstate",
    ".docker/config.json",
    "kubeconfig",
    "deploy/staging.kubeconfig",
    ".kube/config",
    ".npmrc",
    ".netrc",
    ".pypirc",
    ".git-credentials",
    "credentials.json",
    ".aws/credentials",
    "id_rsa",
    "keys/id_ed25519",
    "id_ecdsa_sk",
    "certs/server.pem",
    "certs/server.key",
  ])("hides %s, a secret", (path) => {
    expect(isSecretPath(path)).toBe(true);
    expect(hidden(path)).toBe(true);
  });

  it.each([
    "README.md",
    "src/env.ts",
    "docs/environment.md",
    "docs/secrets.md",
    "docs/secrets-guide.md",
    "prod.env.example",
    ".gitignore",
    "id_rsa.pub",
    "package.json",
    "config.json",
    "docker/config.json",
    "kube/config",
    "src/keyboard.ts",
    "terraform/main.tf",
  ])("leaves %s, an ordinary file", (path) => {
    expect(isSecretPath(path)).toBe(false);
    expect(hidden(path)).toBe(false);
  });

  it("hides .env.example with the other .env files, a glob's limit", () => {
    expect(hidden(".env.example")).toBe(true);
  });

  it("picks the profile like the sandbox the chat's mode names", () => {
    expect(teammateProfile({ type: "workspaceWrite" })).toBe("concors_teammate");
    expect(teammateProfile({ type: "readOnly" })).toBe("concors_teammate_read");
    expect(teammateProfile({ type: "dangerFullAccess" })).toBe("concors_teammate_full");
    expect(teammateProfile(undefined)).toBe("concors_teammate");
  });

  it("hides the home folder's keys and the given folders in every profile", () => {
    for (const profile of Object.values(teammatePermissions(["/data/accounts"])))
      expect((profile as { filesystem: Record<string, unknown> }).filesystem).toMatchObject({
        "~/.ssh": "deny",
        "~/.codex/auth.json": "deny",
        "/data/accounts": "deny",
      });
  });

  it("gives them to Codex as config overrides, the teammate profile the default", () => {
    const [flag, permissions, flag2, fallback] = teammateCodexArgs(["/data/accounts"]);
    expect([flag, flag2, fallback]).toEqual(["-c", "-c", 'default_permissions="concors_teammate"']);
    expect(permissions).toMatch(/^permissions=\{"concors_teammate"=\{"filesystem"=\{/);
    expect(permissions).toContain('"glob_scan_max_depth"=8');
    expect(permissions).toContain('"**/.env"="deny"');
    expect(permissions).toContain('"/data/accounts"="deny"');
    expect(permissions).toContain('"network"={"enabled"=false}');
  });
});
