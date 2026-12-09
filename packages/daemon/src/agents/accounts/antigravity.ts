import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import { stripVTControlCharacters } from "node:util";
import { ClientSideConnection, ndJsonStream, PROTOCOL_VERSION } from "@agentclientprotocol/sdk";
import { killTree } from "../../host/kill-tree.ts";
import type { launch } from "../providers/launch.ts";
import { browserUrl, type AccountBackend, type AccountChallenge } from "./backend.ts";

const METHODS = [{ id: "google", label: "Sign in with Google", kind: "browser" as const }];

/**
 * `agy` has no status command, and keeps its Google credentials where Concors cannot read them, so
 * the check asks it to open a session: signed out, it refuses with ACP's "authentication
 * required". The check runs in a folder of its own because Resume a chat lists an agent's sessions
 * by folder, and `agy` keeps every session it opens, so the check deletes its own afterwards.
 */
export function accountCheckDirectory() {
  return join(process.env["CONCORS_DATA_DIR"] ?? join(homedir(), ".concors"), "antigravity-check");
}

/** Which Google account `agy` signed in with: no ACP answer says, only its log once auth applies. */
const SIGNED_IN_AS = /applyAuthResult: email=([^\s,@]+@[^\s,]+)/g;

/**
 * Signs `agy` in with Google the way its own ACP terminal sign-in does (`agy acp --login`): it
 * prints a Google link, then waits for the code that page shows. That process holds the PKCE
 * verifier for its link, so it stays alive until the code arrives.
 */
export class AntigravityAccount implements AccountBackend {
  private children = new Set<ChildProcessWithoutNullStreams>();
  private login: ChildProcessWithoutNullStreams | undefined;
  private closed = false;
  private cwd: string;
  private spawn: typeof launch;
  private cli: typeof launch;
  private checkDirectory: string;
  /**
   * `spawn` starts `agy acp` with the provider's own arguments; `cli` starts plain `agy`, for its
   * other commands.
   */
  constructor(
    cwd: string,
    spawn: typeof launch,
    cli: typeof launch,
    checkDirectory = accountCheckDirectory(),
  ) {
    this.cwd = cwd;
    this.spawn = spawn;
    this.cli = cli;
    this.checkDirectory = checkDirectory;
  }
  private child(args: string[], cwd: string, spawn = this.spawn) {
    if (this.closed) throw new Error("Account connection closed");
    const child = spawn("antigravity", args, cwd);
    this.children.add(child);
    child.once("close", () => this.children.delete(child));
    return child;
  }
  async read() {
    await mkdir(this.checkDirectory, { recursive: true });
    // Each check has its own log: Settings checks every Google account on the machine at once.
    const log = `check-${randomUUID()}.log`;
    const child = this.child(["--log-file", join(this.checkDirectory, log)], this.checkDirectory);
    child.stderr.resume();
    const ended = new Promise<void>((resolve) => child.once("close", () => resolve()));
    const connection = new ClientSideConnection(
      () => ({
        sessionUpdate: async () => undefined,
        // Nothing runs in this session, so there is never anything to allow.
        requestPermission: async () => ({ outcome: { outcome: "cancelled" } }),
      }),
      ndJsonStream(
        Writable.toWeb(child.stdin),
        Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
      ),
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      const { agentCapabilities } = await connection.initialize({
        protocolVersion: PROTOCOL_VERSION,
        clientInfo: { name: "concors", version: "0.2.0" },
        clientCapabilities: {},
      });
      try {
        const { sessionId } = await connection.newSession({
          cwd: this.checkDirectory,
          mcpServers: [],
        });
        if (agentCapabilities?.sessionCapabilities?.close)
          await connection.unstable_closeSession({ sessionId }).catch(() => undefined);
        return sessionId;
      } catch {
        // `agy` answered, then would not open a session. Signed out, it answers with ACP's
        // "authentication required" (-32000), but not every build or machine says it that way,
        // and a check that cannot tell shows the person nothing at all. Offering the sign-in is
        // harmless when it was something else: signing in again just works.
        return null;
      }
    };
    let session: string | null;
    try {
      session = await Promise.race([
        check(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Antigravity account check timed out")), 60000);
          child.once("error", () => reject(new Error("Could not check Antigravity account")));
          child.once("close", () =>
            reject(new Error("Antigravity ended during its account check")),
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
      killTree(child);
    }
    // The session is deleted once `agy` has let go of it.
    await Promise.race([ended, new Promise((resolve) => setTimeout(resolve, 5000))]);
    if (session)
      await this.run(["conversations", "clean", "--yes", session]).catch(() => undefined);
    const label = await this.signedInAs(log);
    return { connected: session !== null, ...(label ? { label } : {}), methods: METHODS };
  }
  /** Runs one of `agy`'s own commands to its end. */
  private run(args: string[]) {
    const child = this.child(args, this.checkDirectory, this.cli);
    child.stdout.resume();
    child.stderr.resume();
    child.stdin.end();
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        killTree(child);
        reject(new Error("Antigravity did not finish"));
      }, 15000);
      child.once("error", () => {
        clearTimeout(timer);
        reject(new Error("Could not run Antigravity"));
      });
      child.once("close", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error("Antigravity failed"));
      });
    });
  }
  /** Reads the check's logs (each worker writes its own beside the first) and removes them. */
  private async signedInAs(log: string) {
    let label: string | undefined;
    const logs = (await readdir(this.checkDirectory).catch(() => [])).filter((name) =>
      name.startsWith(log),
    );
    for (const name of logs) {
      const path = join(this.checkDirectory, name);
      const text = await readFile(path, "utf8").catch(() => "");
      for (const match of text.matchAll(SIGNED_IN_AS)) label = match[1]?.slice(0, 250);
      await rm(path, { force: true }).catch(() => undefined);
    }
    return label;
  }
  start(methodId: string, done: (error?: Error) => void): Promise<AccountChallenge> {
    if (methodId !== "google") throw new Error("Unknown sign-in method");
    const child = this.child(["--login"], this.cwd);
    this.login = child;
    return new Promise((resolve, reject) => {
      let output = "";
      let found = false;
      const timer = setTimeout(() => {
        killTree(child);
        reject(new Error("Antigravity did not provide a sign-in link. Try again."));
      }, 20000);
      const read = (data: Buffer) => {
        output = (output + data.toString()).slice(-16000);
        if (found) return;
        const match = /https:\/\/\S+(?=\s)/.exec(stripVTControlCharacters(output));
        if (!match) return;
        try {
          const url = browserUrl(match[0]);
          if (new URL(url).hostname !== "accounts.google.com")
            throw new Error("Antigravity returned an unexpected sign-in domain");
          found = true;
          clearTimeout(timer);
          resolve({
            url,
            input: "code",
            instructions:
              "Sign in with Google in your browser, then paste the code it shows, or the address of the page you land on.",
          });
        } catch {
          killTree(child);
          reject(new Error("Could not read Antigravity's sign-in link"));
        }
      };
      child.stdout.on("data", read);
      child.stderr.on("data", read);
      child.stdin.on("error", () => done(new Error("Antigravity sign-in closed. Try again.")));
      child.once("error", () => {
        clearTimeout(timer);
        reject(new Error("Could not start Antigravity sign-in"));
      });
      child.once("close", (code) => {
        clearTimeout(timer);
        if (!found) reject(new Error("Antigravity sign-in ended before providing a link"));
        else if (!this.closed)
          done(
            code === 0
              ? undefined
              : new Error(
                  /token exchange failed/.test(output)
                    ? "Google did not accept that code. Start again and paste the newest one."
                    : "Antigravity sign-in did not complete. Try again.",
                ),
          );
      });
    });
  }
  async complete(value: string) {
    if (
      !this.login ||
      this.login.exitCode !== null ||
      /[\r\n]/.test(value) ||
      value.includes(String.fromCharCode(0))
    )
      throw new Error("Invalid or expired authorization code");
    this.login.stdin.write(value.trim() + "\n");
  }
  async close() {
    this.closed = true;
    await Promise.all(
      [...this.children].map(
        (child) =>
          new Promise<void>((resolve) => {
            if (child.exitCode !== null || child.signalCode !== null) return resolve();
            const timer = setTimeout(() => killTree(child, "SIGKILL"), 2000);
            child.once("close", () => {
              clearTimeout(timer);
              resolve();
            });
            killTree(child);
          }),
      ),
    );
  }
}
