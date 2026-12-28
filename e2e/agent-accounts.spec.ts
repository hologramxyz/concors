import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";
import { tab } from "./support/tabs.ts";

for (const result of ["connected", "disconnected", "error"] as const) {
  test(`initial account check stays quiet until ${result} response`, async ({ page }) => {
    const directory = await mkdtemp(join(tmpdir(), "concors-account-loading-"));
    let requestId: string | undefined;
    let release: (() => void) | undefined;
    let delivered = false;
    let providerLists = 0;
    let reads = 0;
    await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
      const server = socket.connectToServer();
      socket.onMessage((raw) => {
        const event = JSON.parse(String(raw));
        if (event.type === "provider.request" && event.operation.kind === "list") providerLists++;
        if (
          event.type === "agent.request" &&
          event.operation.kind === "account" &&
          event.operation.action.type === "read"
        )
          reads++;
        if (
          !delivered &&
          event.type === "agent.request" &&
          event.operation.kind === "account" &&
          event.operation.action.type === "read"
        )
          requestId = event.requestId;
        server.send(raw);
      });
      server.onMessage((raw) => {
        const event = JSON.parse(String(raw));
        if (requestId && event.requestId === requestId) {
          requestId = undefined;
          release = () => {
            release = undefined;
            delivered = true;
            if (result === "error") {
              event.outcome = { status: "error", message: "Could not check this account." };
            } else {
              event.outcome.account.status = result;
            }
            socket.send(JSON.stringify(event));
          };
        } else socket.send(raw);
      });
    });
    try {
      await signedIn(page);
      await page.goto("/");
      await seedProject(page, "Account loading", directory);
      await page.getByRole("button", { name: "New tab options", exact: true }).click();
      await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
      await chooseProvider(page);
      // Choosing the chat's provider lists them once; the account check must not list again.
      providerLists = 0;
      const prompt = page.getByRole("region", { name: "Codex account connection", exact: true });
      await expect.poll(() => !!release).toBe(true);
      await expect(page.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();
      await expect(prompt).toHaveCount(0);
      release?.();
      if (result === "connected") {
        // Synchronize with rendering after delivery, rather than checking before React updates.
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
        );
        await expect(prompt).toHaveCount(0);
      } else if (result === "disconnected") {
        await expect(prompt.getByRole("button", { name: "Sign in with ChatGPT" })).toBeEnabled();
      } else {
        // Only a failed check asks whether the CLI is installed; listing holds up the daemon.
        await expect.poll(() => providerLists).toBe(1);
        // A failed check is no evidence the account is missing, so nothing asks to connect one,
        // and its error is not shown. Coming back to the window checks again.
        await expect(prompt).toHaveCount(0);
        await expect(page.getByText("Could not check this account.")).toHaveCount(0);
        const before = reads;
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await expect.poll(() => reads).toBeGreaterThan(before);
      }
      if (result !== "error") expect(providerLists).toBe(0);
    } finally {
      release?.();
      await rm(directory, { recursive: true, force: true });
    }
  });
}

test("the first sign-in click survives a background focus refresh", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-account-focus-"));
  let holdNextRead = false;
  let heldRequest: string | undefined;
  let release: (() => void) | undefined;
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      if (
        holdNextRead &&
        event.type === "agent.request" &&
        event.operation.kind === "account" &&
        event.operation.action.type === "read"
      ) {
        holdNextRead = false;
        heldRequest = event.requestId;
      }
      server.send(raw);
    });
    server.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      if (heldRequest && event.requestId === heldRequest) {
        heldRequest = undefined;
        release = () => {
          release = undefined;
          socket.send(raw);
        };
      } else socket.send(raw);
    });
  });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "First-click sign-in", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const prompt = page.getByRole("region", { name: "Codex account connection", exact: true });
    const signIn = prompt.getByRole("button", { name: "Sign in with ChatGPT", exact: true });
    await expect(signIn).toBeEnabled();
    holdNextRead = true;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect.poll(() => !!release).toBe(true);
    await expect(signIn).toBeEnabled();
    await signIn.click();
    release?.();
    await expect(prompt).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();
    await expect(page.getByText(/Codex connected|fixture-account@example\.test/)).toHaveCount(0);
  } finally {
    release?.();
    await rm(directory, { recursive: true, force: true });
  }
});

for (const [provider, label] of [
  ["codex", "Codex"],
  ["claude", "Claude Code"],
  ["opencode", "OpenCode"],
] as const) {
  test(`${label}: dismiss sign-in, connect and keep account identity out of chat`, async ({
    page,
  }) => {
    const directory = await mkdtemp(join(tmpdir(), "concors-account-ui-"));
    try {
      await signedIn(page);
      await page.goto("/");
      await seedProject(page, "Agent accounts", directory);
      await page.getByRole("button", { name: "New tab options", exact: true }).click();
      await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
      await chooseProvider(page);
      await expect(page.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();
      if (provider !== "codex") {
        await page.getByRole("button", { name: "Agent and model", exact: true }).click();
        await page.getByRole("button", { name: "Back to providers", exact: true }).click();
        await page
          .getByRole("option", {
            name: label,
            exact: true,
          })
          .click();
        await page.getByRole("option", { name: `Fixture ${provider} model`, exact: true }).click();
      }
      const prompt = page.getByRole("region", { name: `${label} account connection` });
      const composer = page.getByRole("textbox", { name: `Message ${label}` });
      await expect(prompt).toBeVisible();
      await expect(composer).toBeEnabled();
      const promptBox = await prompt.boundingBox();
      const inputBox = await composer.boundingBox();
      if (!promptBox || !inputBox) throw new Error("Missing account prompt or composer");
      expect(promptBox.y).toBeLessThan(inputBox.y);
      await prompt.getByRole("button", { name: "Dismiss account connection" }).click();
      await expect(prompt).toHaveCount(0);
      await composer.fill("Continue without connecting an account");
      await page.getByRole("button", { name: "Send message", exact: true }).click();
      await expect(page.getByRole("log")).toContainText("Hello from");
      await page.reload();
      await expect(composer).toBeEnabled();
      await expect(prompt).toHaveCount(0);
      // The link that used to stay above the composer is gone; the model menu offers it instead.
      await expect(page.getByRole("button", { name: "Connect account", exact: true })).toHaveCount(
        0,
      );
      const openModelMenu = () =>
        page.getByRole("button", { name: "Agent and model", exact: true }).click();
      const signsInto =
        provider === "codex" ? "ChatGPT" : provider === "claude" ? "Claude" : "model provider";
      const footer = page.getByRole("button", {
        name: `Connect ${signsInto} account`,
        exact: true,
      });
      await openModelMenu();
      await footer.click();
      const signIn = page.getByRole("dialog", {
        name: `Sign in to ${provider === "opencode" ? "your model provider" : signsInto}`,
      });
      await expect(signIn).toBeVisible();
      await expect(signIn).not.toContainText("Sign in on this machine");
      // The menu gets out of the way, and with one way in the sign-in has already started.
      await expect(page.getByRole("option")).toHaveCount(0);
      await expect(signIn.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
      // A code or API key needs user input. Only an external sign-in is waiting.
      if (provider === "codex") await expect(signIn).toContainText("Waiting for sign-in…");
      else await expect(signIn.getByRole("status")).toHaveCount(0);
      await signIn.screenshot({ path: test.info().outputPath("account-dialog.png") });
      if (provider === "codex") {
        await expect(signIn).toContainText("TEST-CODE");
        await expect(signIn.getByRole("button", { name: "Open sign-in page" })).toBeVisible();
      } else {
        // Password inputs have no implicit textbox role.
        await signIn
          .getByLabel(provider === "claude" ? "Authorization code" : "Provider API key", {
            exact: true,
          })
          .fill("test-private-credential");
        await signIn.getByRole("button", { name: "Connect", exact: true }).click();
      }
      await expect(signIn).toContainText("Connected");
      await signIn.getByRole("button", { name: "Done", exact: true }).click();
      await expect(signIn).toHaveCount(0);
      // Signing in ends the dismissal, so a login that expires later is offered again.
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem("concors.dismissed-account-prompts")))
        .not.toContain(`:${provider}"`);
      // Signed in, the footer is gone.
      await openModelMenu();
      await expect(page.getByRole("option").first()).toBeVisible();
      await expect(footer).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("status").filter({ hasText: `${label} connected` })).toHaveCount(
        0,
      );
      await expect(page.getByText("fixture-account@example.test", { exact: false })).toHaveCount(0);
      await expect(page.getByRole("log")).not.toContainText("test-private-credential");
      await expect(page.getByRole("log")).not.toContainText("TEST-CODE");
      await expect(composer).toBeEnabled();
      await composer.fill("Continue after connecting an account");
      await page.getByRole("button", { name: "Send message", exact: true }).click();
      await expect(page.getByRole("log")).toContainText("Continue after connecting an account");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
}

test("a missing CLI is offered as a one-click install instead of an account check", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-account-install-"));
  // The test daemon's CLIs are fixtures, so a missing Codex and its install are played here.
  let cli: "missing" | "installing" | "installed" = "missing";
  let installs = 0;
  const accountReads = new Set<string>();
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      if (event.type === "agent.request" && event.operation.kind === "account")
        accountReads.add(event.requestId);
      if (event.type === "provider.request" && event.operation.kind === "install") {
        installs++;
        cli = "installing";
        event.operation = { kind: "list" };
        server.send(JSON.stringify(event));
        return;
      }
      server.send(raw);
    });
    server.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      if (event.type === "provider.result" && event.outcome.status === "ok") {
        const state = cli;
        // The first check after starting reports the install as still running.
        if (cli === "installing") cli = "installed";
        event.outcome.providers = event.outcome.providers.map((p: { id: string }) =>
          p.id === "codex"
            ? {
                ...p,
                installed: state === "installed",
                installStatus: state === "missing" ? "idle" : state,
              }
            : p,
        );
        socket.send(JSON.stringify(event));
        return;
      }
      if (accountReads.delete(event.requestId) && cli !== "installed") {
        event.outcome = { status: "error", message: "Codex is not installed on this machine." };
        socket.send(JSON.stringify(event));
        return;
      }
      socket.send(raw);
    });
  });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Missing CLI", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const install = page.getByRole("region", { name: "Codex installation", exact: true });
    const account = page.getByRole("region", { name: "Codex account connection", exact: true });
    await expect(install).toBeVisible();
    await expect(account).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Check account" })).toHaveCount(0);
    await expect(page.getByText("Codex is not installed on this machine.")).toHaveCount(0);
    await expect(install.getByRole("button", { name: "Installation guide" })).toBeVisible();
    await install.screenshot({ path: test.info().outputPath("install-prompt.png") });
    await install.getByRole("button", { name: "Install Codex", exact: true }).click();
    await expect.poll(() => installs).toBe(1);
    // Once installed, the usual sign-in takes its place.
    await expect(install).toHaveCount(0, { timeout: 10_000 });
    await expect(account.getByRole("button", { name: "Sign in with ChatGPT" })).toBeEnabled();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a chat moved to a missing Antigravity offers its install and can still switch back", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-account-antigravity-"));
  // Whether this machine has `agy` varies, so a missing one is played here, as for Codex above.
  const accountReads = new Set<string>();
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      if (event.type === "agent.request" && event.operation.kind === "account")
        accountReads.add(event.requestId);
      server.send(raw);
    });
    server.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      const missing = <T extends { id: string }>(p: T) =>
        p.id === "antigravity" ? { ...p, installed: false, models: [], installStatus: "idle" } : p;
      if (event.type === "provider.result" && event.outcome.status === "ok") {
        event.outcome.providers = event.outcome.providers.map(missing);
        socket.send(JSON.stringify(event));
        return;
      }
      if (event.type === "agent.result" && event.outcome.providers) {
        event.outcome.providers = event.outcome.providers.map(missing);
        socket.send(JSON.stringify(event));
        return;
      }
      if (accountReads.delete(event.requestId)) {
        event.outcome = {
          status: "error",
          message: "Antigravity is not installed on this machine.",
        };
        socket.send(JSON.stringify(event));
        return;
      }
      socket.send(raw);
    });
  });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Missing Antigravity", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await expect(page.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();
    const menu = page.getByRole("button", { name: "Agent and model", exact: true });
    await menu.click();
    await page.getByRole("button", { name: "Back to providers", exact: true }).click();
    await page.getByRole("option", { name: /^Antigravity/ }).click();
    await page.getByRole("option", { name: "Install Antigravity", exact: true }).click();
    // Antigravity runs on the shared ACP engine; its install is still found by its own name.
    const install = page.getByRole("region", { name: "Antigravity installation", exact: true });
    await expect(install).toBeVisible();
    await expect(install).toContainText("Install Antigravity");
    // The chat is not stuck on it: every provider is still offered.
    await menu.click();
    const back = page.getByRole("button", { name: "Back to providers", exact: true });
    if (await back.isVisible()) await back.click();
    await expect(page.getByRole("option", { name: /^Claude Code( |$)/ })).toBeVisible();
    await expect(page.getByRole("option", { name: /^Codex( |$)/ })).toBeVisible();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a dismissed sign-in prompt comes back once a login made elsewhere has expired", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-account-expiry-"));
  let loggedIn = false;
  const accountReads = new Set<string>();
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      if (event.type === "agent.request" && event.operation.kind === "account")
        accountReads.add(event.requestId);
      server.send(raw);
    });
    server.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      if (accountReads.delete(event.requestId) && loggedIn) {
        event.outcome.account = { ...event.outcome.account, status: "connected" };
        socket.send(JSON.stringify(event));
        return;
      }
      socket.send(raw);
    });
  });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Account expiry", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const prompt = page.getByRole("region", { name: "Codex account connection", exact: true });
    const focus = () => page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const dismissals = () =>
      page.evaluate(() => localStorage.getItem("concors.dismissed-account-prompts") ?? "[]");
    await prompt.getByRole("button", { name: "Dismiss account connection" }).click();
    await expect(prompt).toHaveCount(0);
    expect(await dismissals()).toContain(":codex");

    // Still not signed in: a dismissal stays dismissed, however often the app checks.
    await focus();
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();
    await expect(prompt).toHaveCount(0);

    // Signed in from a terminal: the app notices next time it checks, and there is nothing to ask.
    loggedIn = true;
    await focus();
    await expect.poll(dismissals).not.toContain(":codex");
    await expect(prompt).toHaveCount(0);

    // That login expires: this is a new question, so the prompt is back.
    loggedIn = false;
    await focus();
    await expect(prompt).toBeVisible();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("dismissing the install offer lasts until a restart, or until the CLI is installed", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-account-install-dismiss-"));
  let installed = false;
  const accountReads = new Set<string>();
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      if (event.type === "agent.request" && event.operation.kind === "account")
        accountReads.add(event.requestId);
      server.send(raw);
    });
    server.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      if (event.type === "provider.result" && event.outcome.status === "ok") {
        event.outcome.providers = event.outcome.providers.map((p: { id: string }) =>
          p.id === "codex" ? { ...p, installed, installStatus: "idle" } : p,
        );
        socket.send(JSON.stringify(event));
        return;
      }
      if (accountReads.delete(event.requestId) && !installed) {
        event.outcome = { status: "error", message: "Codex is not installed on this machine." };
        socket.send(JSON.stringify(event));
        return;
      }
      socket.send(raw);
    });
  });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Install dismissal", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const install = page.getByRole("region", { name: "Codex installation", exact: true });
    const account = page.getByRole("region", { name: "Codex account connection", exact: true });
    const dismiss = install.getByRole("button", { name: "Dismiss installation", exact: true });
    await dismiss.click();
    await expect(install).toHaveCount(0);
    await page.reload();
    await expect(install).toBeVisible();

    // Installed from elsewhere while dismissed: the watch notices, and sign-in is offered next.
    await dismiss.click();
    await expect(install).toHaveCount(0);
    installed = true;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(account.getByRole("button", { name: "Sign in with ChatGPT" })).toBeEnabled();
    await expect(install).toHaveCount(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("Codex sign-in keeps its code across a tab switch and copies it for the sign-in page", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-account-code-"));
  let cancels = 0;
  let connected = false;
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      if (
        event.type === "agent.request" &&
        event.operation.kind === "account" &&
        event.operation.action.type === "cancel"
      )
        cancels++;
      server.send(raw);
    });
    server.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      if (event.type === "agent.result" && event.outcome?.account?.status === "connected")
        connected = true;
      socket.send(raw);
    });
  });
  try {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await signedIn(page);
    await page.goto("/");
    // The sign-in page itself is out of scope; only the code handed to it matters here.
    await page.evaluate(() => {
      window.open = () => null;
    });
    await seedProject(page, "Sign-in code", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const prompt = page.getByRole("region", { name: "Codex account connection", exact: true });
    await prompt.getByRole("button", { name: "Sign in with ChatGPT", exact: true }).click();
    await expect(prompt).toContainText("TEST-CODE");
    await prompt.getByRole("button", { name: "Open sign-in page", exact: true }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("TEST-CODE");
    // Leaving the tab while entering the code in the browser must not cancel the sign-in: the
    // fixture approves it a moment later, and the chat comes back connected.
    await tab(page, 0).click();
    await expect(prompt).toHaveCount(0);
    await tab(page, 1).click();
    await expect.poll(() => connected, { timeout: 10_000 }).toBe(true);
    await expect(prompt).toHaveCount(0);
    expect(cancels).toBe(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("another provider's page of the model menu connects it without switching the chat", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-account-footer-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Model menu footer", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await expect(composer).toBeEnabled();
    await page.getByRole("button", { name: "Agent and model", exact: true }).click();
    await page.getByRole("button", { name: "Back to providers", exact: true }).click();
    await page
      .getByRole("option", {
        name: "Claude Code",
        exact: true,
      })
      .click();
    await page.getByRole("button", { name: "Connect Claude account", exact: true }).click();
    const signIn = page.getByRole("dialog", { name: "Sign in to Claude" });
    await expect(signIn.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
    await signIn.getByRole("button", { name: "Close" }).click();
    await expect(signIn).toHaveCount(0);
    await expect(composer).toBeEnabled();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
