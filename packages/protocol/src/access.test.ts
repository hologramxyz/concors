import { describe, expect, it } from "vitest";

import { isSecretPath } from "./access.ts";

describe("secret files", () => {
  it.each([
    ".env",
    "./.env",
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
    ".git/config",
    ".git/hooks/pre-commit",
    "packages/lib/.git/config",
    "/srv/site/.git/HEAD",
    ".GIT/config",
    "Prod.ENV",
  ])("treats %s as a secret", (path) => {
    expect(isSecretPath(path)).toBe(true);
  });

  it.each([
    "README.md",
    "src/env.ts",
    "src/environment.ts",
    "docs/environment.md",
    "docs/secrets.md",
    "docs/secrets-guide.md",
    ".env.example",
    "prod.env.example",
    ".gitignore",
    ".gitattributes",
    ".github/workflows/ci.yml",
    "id_rsa.pub",
    "package.json",
    "config.json",
    "docker/config.json",
    "kube/config",
    "src/keyboard.ts",
    "terraform/main.tf",
    "monkey",
  ])("reads %s as an ordinary file", (path) => {
    expect(isSecretPath(path)).toBe(false);
  });
});
