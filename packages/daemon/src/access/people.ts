import {
  roleAtLeast,
  sessionRole,
  type AccessGrant,
  type AgentInfo,
  type DaemonMessage,
  type Person,
  type WorkspaceSnapshot,
} from "@concors/protocol";

import type { Identity } from "./identity.ts";

/**
 * The people on this machine right now, and what is each person's own rather than the machine's:
 * which workspace they have open, and which "needs you" marks they have seen. The owner's devices
 * keep sharing the workspace's stored selection and seen marks, as before sharing; everyone else
 * gets their own, kept in memory (a restart clears a teammate's seen marks, never the owner's).
 */
export class People {
  private readonly connected = new Map<object, Identity>();
  private readonly selections = new Map<string, NonNullable<WorkspaceSnapshot["selection"]>>();
  private readonly seenMarks = new Map<string, Set<string>>();
  private owner: Person | null = null;
  /** Everyone let in since the daemon started, as their latest token described them. */
  private readonly known = new Map<string, Identity>();

  /** Returns whether who is here changed. */
  join(connection: object, identity: Identity): boolean {
    if (this.connected.has(connection)) return false;
    const before = this.key();
    this.connected.set(connection, identity);
    if (identity.owner && identity.person.name) this.owner = identity.person;
    if (!identity.owner) {
      this.known.delete(identity.person.id);
      this.known.set(identity.person.id, identity);
      const oldest = this.known.keys().next().value;
      if (this.known.size > 64 && oldest !== undefined) this.known.delete(oldest);
    }
    return this.key() !== before;
  }

  leave(connection: object): boolean {
    const before = this.key();
    if (!this.connected.delete(connection)) return false;
    return this.key() !== before;
  }

  /** Each person once, however many devices they are on. */
  present(): Person[] {
    const byId = new Map<string, Person>();
    for (const identity of this.connected.values()) byId.set(identity.person.id, identity.person);
    return [...byId.values()].slice(0, 64);
  }

  machineOwner(): Person | null {
    return this.owner;
  }

  /**
   * The teammates someone may know about: the owner hears of everyone; anyone else of the people
   * sharing a workspace with them, with only the grants on workspaces they can see themselves.
   */
  membersFor(identity: Identity): { person: Person; grants: AccessGrant[] }[] {
    const visible = new Set(identity.grants.map((grant) => grant.p));
    const members: { person: Person; grants: AccessGrant[] }[] = [];
    for (const member of this.known.values()) {
      const grants = identity.owner
        ? [...member.grants]
        : member.grants.filter((grant) => visible.has(grant.p));
      if (grants.length) members.push({ person: member.person, grants });
    }
    return members;
  }

  /**
   * Whether a teammate may open a chat's secret files: Admin on it by the grants of the latest
   * token they connected with. Someone not seen since the daemon started may not.
   */
  mayOpenSecrets(personId: string, agent: Pick<AgentInfo, "id" | "projectId">): boolean {
    const member = this.known.get(personId);
    return !!member && roleAtLeast(sessionRole(member.grants, agent.projectId, agent.id), "admin");
  }

  select(personId: string, selection: NonNullable<WorkspaceSnapshot["selection"]>) {
    this.selections.set(personId, selection);
  }

  selection(personId: string): WorkspaceSnapshot["selection"] {
    return this.selections.get(personId) ?? null;
  }

  seen(personId: string, attentionId: string) {
    const marks = this.seenMarks.get(personId) ?? new Set<string>();
    if (marks.size > 2048) marks.clear();
    marks.add(attentionId);
    this.seenMarks.set(personId, marks);
  }

  /** A teammate's copy of a chat carries their own seen mark. */
  personalize(identity: Identity, message: DaemonMessage): DaemonMessage {
    if (identity.owner) return message;
    const marks = this.seenMarks.get(identity.person.id);
    const own = (agent: AgentInfo): AgentInfo =>
      agent.attention
        ? { ...agent, attention: { ...agent.attention, seen: !!marks?.has(agent.attention.id) } }
        : agent;
    if (message.type === "agent.state") return { ...message, agent: own(message.agent) };
    if (message.type === "agent.list") return { ...message, agents: message.agents.map(own) };
    return message;
  }

  private key(): string {
    return this.present()
      .map((person) => `${person.id}:${person.name}`)
      .sort()
      .join("|");
  }
}
