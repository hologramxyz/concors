import { readFileSync, renameSync, writeFileSync } from "node:fs";

/**
 * Which tabs a teammate made. The machine's owner arranges the workspace as before; someone it is
 * shared with makes tabs of their own and rearranges only those, so nobody moves, splits or closes
 * another person's tabs. Tabs nobody claimed are the owner's. Kept in a small file beside the
 * workspace so a restart does not hand a teammate's tabs to the owner.
 *
 * This is the first step toward fully personal desks (each person their own tabs from empty);
 * docs/sharing.md says what that still needs.
 */
export class Desks {
  private readonly owners = new Map<string, string>();
  private readonly path: string | null;

  constructor(path: string | null) {
    this.path = path;
    if (!path) return;
    try {
      const saved = JSON.parse(readFileSync(path, "utf8")) as unknown;
      if (saved && typeof saved === "object")
        for (const [tabId, personId] of Object.entries(saved))
          if (typeof personId === "string") this.owners.set(tabId, personId);
    } catch {
      /* Nothing claimed yet. */
    }
  }

  owner(tabId: string): string | undefined {
    return this.owners.get(tabId);
  }

  /** Records a teammate's new tab, forgetting tabs that no longer exist. */
  claim(tabId: string, personId: string, liveTabs: ReadonlySet<string>) {
    for (const id of [...this.owners.keys()]) if (!liveTabs.has(id)) this.owners.delete(id);
    this.owners.set(tabId, personId);
    if (!this.path) return;
    try {
      writeFileSync(`${this.path}.tmp`, JSON.stringify(Object.fromEntries(this.owners)), {
        mode: 0o600,
      });
      renameSync(`${this.path}.tmp`, this.path);
    } catch {
      /* Kept in memory; a restart then shows the tab as the owner's. */
    }
  }
}
