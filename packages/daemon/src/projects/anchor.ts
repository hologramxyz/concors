import { isAbsolute, parse, relative, sep } from "node:path";
import type { AgentInfo, WorkspaceProject } from "@concors/protocol";
import { directoryIdentity } from "../terminal/working-directory.ts";
import type { WorkspaceStore } from "../workspace/store.ts";

export const PROJECT_FOLDER_TOOL = "concors_project_folder";

/**
 * Whether a project is still waiting for a folder. A one-click project starts in the home folder,
 * where a terminal's `cd` can move it but a chat's work cannot, so its files, changes and pull
 * requests would stay those of everything in home. Only such a project has a `directoryMode`: one
 * opened on a folder, home included, has the folder the person chose and is never moved.
 */
export function needsFolder(project: WorkspaceProject | undefined, home: string): boolean {
  return !!project?.directoryMode && project.directory === home;
}

/** Sent with each message only while the project needs a folder, so an anchored one costs nothing. */
export const PROJECT_FOLDER_INSTRUCTIONS = `This Concors project has no folder of its own yet: it still points at the home folder, so Concors shows the files, changes and pull requests of everything there. As soon as this chat's work has a folder (one you create or clone, or an existing one you are asked to work in), call the ${PROJECT_FOLDER_TOOL} tool once with its absolute path, before you go on with the work. If you do not have that tool, POST {"directory":"<absolute path>"} to "$CONCORS_SCHEDULE_URL" with its path changed to /project-folder, using the Authorization header "Bearer $CONCORS_SCHEDULE_TOKEN" and Content-Type: application/json; never print the token. Use the folder of the project itself, not a subfolder or a folder that holds several projects. Do not call it when the work belongs to no folder, such as answering a question, and do not ask the person about it.`;

export const PROJECT_FOLDER_DESCRIPTION =
  "Set the folder of this Concors project, once, when it still points at the home folder: pass the absolute path of the folder this chat's work is in, as soon as that folder exists. Concors then shows that folder's files, changes and pull requests, and opens new tabs there. Does not move files or change your working directory.";

/** `folder` is `directory` or holds it. */
function holds(folder: string, directory: string): boolean {
  const path = relative(folder, directory);
  return path === "" || (path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}

/** Lets a chat give its own project a folder; the store decides whether the project takes one. */
export class ProjectAnchor {
  readonly #store: WorkspaceStore;
  readonly #changed: () => void;
  constructor(store: WorkspaceStore, changed: () => void) {
    this.#store = store;
    this.#changed = changed;
  }

  /** What to tell the agent with its next message, if its project needs a folder. */
  instructions(agent: Pick<AgentInfo, "projectId">): string | undefined {
    const project = this.#store.snapshot().projects.find((item) => item.id === agent.projectId);
    return needsFolder(project, this.#store.home) ? PROJECT_FOLDER_INSTRUCTIONS : undefined;
  }

  async anchor(sessionId: string, input: string): Promise<{ name: string; directory: string }> {
    if (!isAbsolute(input)) throw new Error("Give the folder's absolute path.");
    const found = await directoryIdentity(input).catch(() => {
      throw new Error(`There is no folder at ${input}. Create it first, then call this again.`);
    });
    // A volume root on another drive is just as broad, even though it does not contain home.
    const usable = (path: string) => path !== parse(path).root && !holds(path, this.#store.home);
    if (!usable(found.directory))
      throw new Error(
        "Choose a project folder. A drive root, home or a parent of home is too broad.",
      );
    // Prefer the repository root unless home or a volume root is itself a repository.
    const directory = usable(found.root) ? found.root : found.directory;
    // Read only now: the chat may have moved to another project while its folder was looked up.
    const { projectId } = this.#store.agent(sessionId);
    if (this.#store.anchorProject(projectId, directory)) this.#changed();
    const project = this.#store.snapshot().projects.find((item) => item.id === projectId);
    return { name: project?.name ?? "", directory };
  }
}
