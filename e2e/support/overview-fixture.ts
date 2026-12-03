import { expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  DaemonConnection,
  describeDaemonEndpoint,
} from "../../packages/daemon-client/src/index.ts";

/**
 * Overview's page with one session at every stage, in two workspaces: Changelog page waits for an
 * approval (after changing a file), Launch post asks a question, Growthooor holds a paused queue,
 * QA Engineer works, Pricing page fix is ready for review with four files changed, and Hiring
 * notes is done. Concors site is a Git checkout, so its sessions' changes are counted. Cleaning up
 * stops and deletes every chat it started, as the Supervisor fixture does, so the shared daemon
 * keeps its places for later specs.
 */
export async function seedOverview(url: string) {
  const directory = await mkdtemp(join(tmpdir(), "concors-overview-fixture-"));
  const transport = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "overview fixture", version: "0.0.0" },
  });
  const off = transport.subscribeWorkspace(() => undefined);
  const started: string[] = [];
  const workspace = () => {
    if (!transport.workspace) throw new Error("Fixture workspace disconnected");
    return transport.workspace;
  };
  const command = async (
    operation: Parameters<typeof transport.executeWorkspace>[0]["operation"],
  ) => {
    const result = await transport.executeWorkspace({
      type: "workspace.command",
      commandId: crypto.randomUUID(),
      epoch: workspace().epoch,
      operation,
    });
    if (result.outcome.status !== "accepted") throw new Error(result.outcome.message);
    const revision = result.outcome.revision;
    await expect.poll(() => workspace().revision).toBeGreaterThanOrEqual(revision);
  };
  const addProject = async (name: string, slug: string, git: boolean) => {
    const projectId = crypto.randomUUID();
    const path = join(directory, slug);
    await mkdir(path);
    if (git) {
      const run = (...args: string[]) => execFileSync("git", ["-C", path, ...args]);
      run("init", "-q", "-b", "main");
      run("config", "user.email", "e2e@example.com");
      run("config", "user.name", "E2E");
      await writeFile(join(path, "README.md"), "# Concors site\n");
      run("add", ".");
      run("commit", "-q", "-m", "First");
    }
    await command({ kind: "project.add", projectId, name, directory: path });
    return projectId;
  };
  const chat = async (projectId: string, name: string) => {
    const tabId = crypto.randomUUID(),
      paneId = crypto.randomUUID();
    const project = workspace().projects.find((item) => item.id === projectId);
    if (!project) throw new Error("Fixture project missing");
    await command({
      kind: "tab.create",
      projectId,
      expectedVersion: project.version,
      tabId,
      paneId,
      name,
      profile: "chat",
    });
    const result = await transport.requestAgent(
      {
        kind: "start",
        provider: "codex",
        epoch: workspace().epoch,
        projectId,
        tabId,
        paneId,
        expectedVersion: project.version + 1,
      },
      crypto.randomUUID(),
    );
    if (result.outcome.status !== "ok") throw new Error(result.outcome.message);
    const id = result.outcome.conversation.agent.id;
    started.push(id);
    await expect.poll(() => transport.agents.find((a) => a.id === id)?.threadId).toBeTruthy();
    return id;
  };
  const send = async (sessionId: string, text: string, status?: string) => {
    const result = await transport.requestAgent(
      { kind: "send", sessionId, text },
      crypto.randomUUID(),
    );
    expect(result.outcome.status).toBe("ok");
    if (status)
      await expect
        .poll(() => transport.agents.find((a) => a.id === sessionId)?.status)
        .toBe(status);
  };
  try {
    await transport.connect();
    await expect.poll(() => transport.workspace).not.toBeNull();
    const site = await addProject("Concors site", "concors-site", true);
    const marketing = await addProject("Marketing", "marketing", false);
    const hiring = await chat(site, "Hiring notes");
    await send(hiring, "Write up the hiring notes", "done");
    const pricing = await chat(site, "Pricing page fix");
    await send(pricing, "edit-files src/pricing.ts src/plans.ts src/badges.ts src/copy.ts", "done");
    const qa = await chat(site, "QA Engineer");
    await send(qa, "Run the pricing checks and hold", "working");
    const growth = await chat(marketing, "Growthooor");
    await send(growth, "Draft the launch thread and hold", "working");
    const queued = await transport.requestAgent(
      {
        kind: "queue-add",
        sessionId: growth,
        text: "Then draft the signup email for Thursday, in the same plain words",
      },
      crypto.randomUUID(),
    );
    expect(queued.outcome.status).toBe("ok");
    await expect.poll(() => transport.agents.find((a) => a.id === growth)?.queue?.length).toBe(1);
    const paused = await transport.requestAgent(
      { kind: "queue-pause", sessionId: growth, paused: true },
      crypto.randomUUID(),
    );
    expect(paused.outcome.status).toBe("ok");
    const launch = await chat(marketing, "Launch post");
    await send(launch, "Ask me a question about the headline", "needs_input");
    const changelog = await chat(site, "Changelog page");
    await send(changelog, "edit-file src/changelog.md", "done");
    await expect
      .poll(() => transport.agents.find((a) => a.id === changelog)?.changes?.files)
      .toBe(1);
    await send(changelog, "Please approve the described command", "needs_input");
    await expect.poll(() => transport.agents.find((a) => a.id === pricing)?.changes?.files).toBe(4);
    return {
      ids: { hiring, pricing, qa, growth, launch, changelog },
      projects: { site, marketing },
      cleanup: async () => {
        for (const sessionId of started) {
          const agent = transport.agents.find((item) => item.id === sessionId);
          if (agent?.turnId && ["starting", "working", "needs_input"].includes(agent.status))
            await transport.requestAgent(
              { kind: "interrupt", sessionId, turnId: agent.turnId },
              crypto.randomUUID(),
            );
          await transport.requestAgent({ kind: "delete", sessionId }, crypto.randomUUID());
        }
        for (const projectId of [site, marketing]) {
          const version = workspace().projects.find((item) => item.id === projectId)?.version;
          if (version !== undefined)
            await command({ kind: "project.remove", projectId, expectedVersion: version }).catch(
              () => undefined,
            );
        }
        off();
        transport.disconnect();
        await rm(directory, { recursive: true, force: true });
      },
    };
  } catch (error) {
    off();
    transport.disconnect();
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
