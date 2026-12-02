import {
  PAGE_EDIT_LEASE_MS,
  normalizeWorkspacePath,
  type PageEditor,
  type Person,
} from "@concors/protocol";

/*
 * Who is editing which page (docs/pages.md). A person claims a page when they start editing it
 * and keeps the claim by renewing it; it ends when they stop, when their connection closes, or
 * when it is not renewed in time (a laptop that went to sleep). While someone holds a page, the
 * machine refuses anyone else's save of it, so nobody overwrites them unseen.
 *
 * The claim is a person's, not a device's: the same person opening the page on another device
 * takes their claim along. The machine's owner is one person whichever way they connect (the app
 * on this computer, or their token). Agents never claim pages, and their edit tools write to disk
 * whatever is claimed; the person editing is shown the change and decides (the app's "changed on
 * disk" choice).
 */

export interface PageTarget {
  projectId: string;
  path: string;
  directory?: string | undefined;
}

interface Claim {
  editor: PageEditor;
  connection: string;
  expires: number;
}

/** The owner is the same person on every connection; anyone else is their user id. */
function personKey(person: Person): string {
  return person.owner ? "owner" : `user:${person.id}`;
}

function targetKey(target: PageTarget): string {
  return `${target.projectId}\0${target.directory ?? ""}\0${normalizeWorkspacePath(target.path)}`;
}

export class PageEditing {
  readonly #claims = new Map<string, Claim>();
  readonly #changed: () => void;
  readonly #lease: number;
  readonly #now: () => number;
  readonly #timer: ReturnType<typeof setInterval>;

  constructor(changed: () => void, options: { leaseMs?: number; now?: () => number } = {}) {
    this.#changed = changed;
    this.#lease = options.leaseMs ?? PAGE_EDIT_LEASE_MS;
    this.#now = options.now ?? Date.now;
    this.#timer = setInterval(() => this.sweep(), Math.min(5_000, this.#lease));
    this.#timer.unref();
  }

  close(): void {
    clearInterval(this.#timer);
  }

  /** Claims or renews a page; answers whoever else holds it instead. */
  claim(
    target: PageTarget,
    person: Person,
    connection: string,
  ): { ok: true } | { ok: false; holder: PageEditor } {
    this.sweep();
    const key = targetKey(target);
    const held = this.#claims.get(key);
    if (held && personKey(held.editor.person) !== personKey(person))
      return { ok: false, holder: held.editor };
    const fresh = !held || held.connection !== connection;
    this.#claims.set(key, {
      editor: held?.editor ?? {
        projectId: target.projectId,
        ...(target.directory ? { directory: target.directory } : {}),
        path: normalizeWorkspacePath(target.path),
        person,
        since: new Date(this.#now()).toISOString(),
      },
      connection,
      expires: this.#now() + this.#lease,
    });
    if (fresh) this.#changed();
    return { ok: true };
  }

  /** Lets a page go, if this person holds it. */
  release(target: PageTarget, person: Person): void {
    const key = targetKey(target);
    const held = this.#claims.get(key);
    if (!held || personKey(held.editor.person) !== personKey(person)) return;
    this.#claims.delete(key);
    this.#changed();
  }

  /** A connection closed: what it held is free again. */
  releaseConnection(connection: string): void {
    let changed = false;
    for (const [key, claim] of this.#claims)
      if (claim.connection === connection) {
        this.#claims.delete(key);
        changed = true;
      }
    if (changed) this.#changed();
  }

  /** Someone other than this person editing the page, whose save would be refused. */
  heldByOther(target: PageTarget, person: Person): PageEditor | undefined {
    this.sweep();
    const held = this.#claims.get(targetKey(target));
    return held && personKey(held.editor.person) !== personKey(person) ? held.editor : undefined;
  }

  list(): PageEditor[] {
    return [...this.#claims.values()].map((claim) => claim.editor).slice(0, 200);
  }

  /** Drops claims nobody renewed in time. */
  sweep(): void {
    const now = this.#now();
    let changed = false;
    for (const [key, claim] of this.#claims)
      if (claim.expires <= now) {
        this.#claims.delete(key);
        changed = true;
      }
    if (changed) this.#changed();
  }
}
