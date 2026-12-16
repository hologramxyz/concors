import { discoveredPreviews, newRequestId, type MobileState } from "@concors/client-core";
import type { DaemonConnection } from "@concors/daemon-client";
import { PULL_REQUESTS_CAPABILITY, RESOURCES_CAPABILITY } from "@concors/protocol";

type Entry = NonNullable<MobileState["inventory"]>[number];

// Send display metadata to the renderer. A preview URL can carry credentials,
// and belongs only to the foreground connection after the user opens it.
export async function readMachineIndex(
  connection: Pick<
    DaemonConnection,
    "workspace" | "state" | "previewUrl" | "requestResource" | "requestPullRequests"
  >,
): Promise<Pick<Entry, "previews" | "pulls">> {
  const { workspace, state } = connection;
  if (!workspace || state.status !== "ready") return {};
  const projects = workspace.projects.map((p) => ({ projectId: p.id, directory: p.directory }));
  const capabilities = state.daemon.capabilities ?? [];
  const [previews, pulls] = await Promise.all([
    capabilities.includes(RESOURCES_CAPABILITY)
      ? connection
          .requestResource({ kind: "processes" }, newRequestId())
          .then(({ outcome }) => {
            if (outcome.status !== "processes") return;
            return discoveredPreviews(outcome.snapshot.processes, connection, workspace.projects)
              .filter((item) => item.personal)
              .map(({ name, port, process, projectName }) => ({
                name,
                port,
                ...(projectName !== undefined && process.projectId
                  ? { projectId: process.projectId }
                  : {}),
              }));
          })
          .catch(() => undefined)
      : undefined,
    projects.length > 0 && capabilities.includes(PULL_REQUESTS_CAPABILITY)
      ? connection
          .requestPullRequests({ kind: "list", epoch: workspace.epoch, projects }, newRequestId())
          .then(({ outcome }) =>
            outcome.status === "listed"
              ? {
                  viewer: outcome.viewer,
                  fetchedAt: outcome.fetchedAt,
                  workspaces: outcome.workspaces,
                }
              : undefined,
          )
          .catch(() => undefined)
      : undefined,
  ]);
  return { previews, pulls };
}
