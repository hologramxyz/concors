import type { DaemonConnection } from "@concors/daemon-client";
import type { MachineProcess, ProcessPreview, WorkspaceProject } from "@concors/protocol";

export interface DiscoveredPreview {
  id: string;
  name: string;
  projectName: string | undefined;
  personal: boolean;
  port: number;
  preview: ProcessPreview;
  url: string;
  /** The listener, which stopping the preview stops. */
  process: MachineProcess;
}

type PreviewConnection = Pick<DaemonConnection, "previewUrl">;

// A parent and its worker can report the same port. Prefer the explicit preview name,
// then a known project, before falling back to an unrelated listener on the machine.
function priority(preview: ProcessPreview, projectName: string | undefined) {
  return preview.name?.trim() ? 2 : projectName !== undefined ? 1 : 0;
}

export function discoveredPreviews(
  processes: readonly MachineProcess[],
  connection: PreviewConnection,
  projects: readonly Pick<WorkspaceProject, "id" | "name">[],
): DiscoveredPreview[] {
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const items = new Map<number, DiscoveredPreview>();
  for (const process of processes) {
    const projectName = process.projectId ? names.get(process.projectId) : undefined;
    for (const preview of process.previews) {
      const existing = items.get(preview.port);
      const rank = priority(preview, projectName);
      if (existing && priority(existing.preview, existing.projectName) >= rank) continue;
      const url = connection.previewUrl(preview);
      if (!url) continue;
      items.set(preview.port, {
        id: `${process.id}:${preview.port}`,
        projectName,
        personal: rank > 0,
        name:
          preview.name?.trim() ||
          (process.previews.length > 1
            ? `${undotted(process.name)} :${preview.port}`
            : undotted(process.name)),
        port: preview.port,
        preview,
        url,
        process,
      });
    }
  }
  return [...items.values()].sort((a, b) => a.port - b.port || a.name.localeCompare(b.name));
}

/**
 * A name the daemon joined with "·" (`Weekly · Opus`, `node · cli.js`), as the app writes it: the
 * parts a space apart. Older daemons send the joined form too, so it is taken out where the name
 * is drawn rather than expected gone.
 */
export const undotted = (name: string) => name.replace(/\s*·\s*/g, " ").trim();
