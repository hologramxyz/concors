import type { WorkspaceProject } from "@concors/protocol";
import { ArtifactsSidebar } from "@/host/artifacts-sidebar";

/**
 * A workspace's own page, opened from its name at the start of the tab row: what belongs to the
 * workspace rather than to one session in it. For now that is its Artifacts, the files pinned in it
 * and the previews its servers run; a file opens as a file tab, as from the sidebar.
 */
export function WorkspacePage({
  project,
  onOpenFile,
}: {
  project: WorkspaceProject;
  onOpenFile: (path: string) => void;
}) {
  return (
    <div
      data-testid="workspace-page"
      aria-label={`${project.name} workspace`}
      role="region"
      className="chat-scroll h-full overflow-y-auto"
    >
      <div className="mx-auto w-full max-w-3xl px-3 py-3 text-ui">
        <ArtifactsSidebar projectId={project.id} onOpenFile={(_, path) => onOpenFile(path)} />
      </div>
    </div>
  );
}
