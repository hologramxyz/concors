import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import { stripVTControlCharacters } from "node:util";
import { ClientSideConnection, ndJsonStream, PROTOCOL_VERSION } from "@agentclientprotocol/sdk";
import { killTree } from "../../host/kill-tree.ts";
import type { launch } from "../providers/launch.ts";
import { browserUrl, type AccountBackend, type AccountChallenge } from "./backend.ts";

/** ACP's "authentication required" error, which `agy` answers `session/new` with when signed out. */
const AUTH_REQUIRED = -32000;
const METHODS = [{ id: "google", label: "Sign in with Google", kind: "browser" as const }];

/**
 * `agy` has no status command, and keeps its Google credentials where Concors cannot read them, so
 * the check asks it to open a session: signed out, it refuses with ACP's "authentication
 * required". The check runs in a folder of its own because Resume a chat lists an agent's sessions
 * by folder, and the session is closed again at once.
 */
export function accountCheckDirectory() {
  return join(process.env["CONCORS_DATA_DIR"] ?? join(homedir(), ".concors"), "antigravity-check");
}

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
  private checkDirectory: string;
  constructor(cwd: string, spawn: typeof launch, checkDirectory = accountCheckDirectory()) {
    this.cwd = cwd;
    this.spawn = spawn;
    this.checkDirectory = checkDirectory;
  }
  private child(args: string[], cwd: string) {
    if (this.closed) throw new Error("Account connection closed");
    const child = this.spawn("antigravity", args, cwd);
    this.children.add(child);
    child.once("close", () => this.children.delete(child));
    return child;
  }
  async read() {
    await mkdir(this.checkDirectory, { recursive: true });
    const child = this.child([], this.checkDirectory);
    child.stderr.resume();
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
        return true;
      } catch (error) {
        // The SDK rejects with the bare JSON-RPC error object, not an Error instance.
        if (typeof error === "object" && error !== null && "code" in error)
          if (error.code === AUTH_REQUIRED) return false;
        throw error;
      }
    };
    try {
      const connected = await Promise.race([
        check(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Antigravity account check timed out")), 30000);
          child.once("error", () => reject(new Error("Could not check Antigravity account")));
          child.once("close", () =>
            reject(new Error("Antigravity ended during its account check")),
          );
        }),
      ]);
      return { connected, methods: METHODS };
    } finally {
      clearTimeout(timer);
      killTree(child);
    }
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
