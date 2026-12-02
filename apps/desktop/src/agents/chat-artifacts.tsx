import { useContext, useMemo } from "react";
import { ExternalLink, PanelRightOpen, X } from "lucide-react";
import { pageEditor, type AgentInfo } from "@concors/protocol";
import { Button } from "@/components/ui/button";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { FileTypeIcon } from "@/files/file-type-icon";
import { FileDocument } from "@/files/document";
import { FileTab } from "@/files/file-tab";
import { fileScope, knownWorkspace, type OpenFile } from "@/files/context";
import { useFileActivity } from "@/files/page-activity";
import { discoveredPreviews } from "@/host/discovered-previews";
import { useProcesses } from "@/host/use-processes";
import { openPreview } from "@/tauri/open-external";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { isMachineOwner, isMe, personName, useTeamAccess } from "@/team/access";
import { shortAge } from "@/lib/format-date";
import {
  chatArtifacts,
  closeArtifactBeside,
  openArtifactBeside,
  useArtifactBeside,
  type ArtifactBeside,
} from "./artifact-beside";

/*
 * What a chat made, kept in view above its composer (docs/artifacts.md): the pages and tables its
 * edit tools wrote, files it wrote that someone pinned, and the previews its commands started.
 * Each updates as the machine reports it: a page someone is editing says who, a preview that
 * stopped leaves. A page opens beside the chat; a preview opens in the browser, as from Artifacts.
 */

/** How many of a chat's artifacts the card lists, newest first. */
const SHOWN = 4;

export function ChatArtifacts({ agent }: { agent: AgentInfo }) {
  const connection = useContext(TerminalConnectionContext);
  const access = useTeamAccess();
  const activity = useFileActivity();
  const beside = useArtifactBeside(agent.id);
  // Previews are the machine's processes, which only its owner may list.
  const { snapshot } = useProcesses(isMachineOwner(access));
  const project = knownWorkspace(connection)?.projects.find((item) => item.id === agent.projectId);
  const files = chatArtifacts(activity?.origins ?? [], agent.id, project).slice(0, SHOWN);
  const previews = connection
    ? discoveredPreviews(snapshot?.processes ?? [], connection).filter(
        (preview) => preview.preview.sessionId === agent.id,
      )
    : [];
  if (!files.length && !previews.length) return null;
  return (
    <section
      aria-label="Made in this chat"
      className="chat-scroll max-h-40 divide-y overflow-y-auto rounded-xl border bg-muted/50"
    >
      {files.map((origin) => {
        const selected = beside?.path === origin.path && beside.projectId === origin.projectId;
        const editor = pageEditor(activity?.editing ?? [], origin.projectId, origin.path);
        const name = origin.path.split("/").pop() ?? origin.path;
        const status = editor
          ? isMe(editor.person, access)
            ? "You are editing"
            : `${personName(editor.person, access)} is editing`
          : `Updated ${shortAge(origin.at) === "now" ? "now" : `${shortAge(origin.at)} ago`}`;
        return (
          <SidebarTooltip
            key={origin.path}
            place="above"
            content={selected ? "Close" : `Open ${origin.path} beside this chat`}
          >
            <button
              type="button"
              aria-pressed={selected}
              data-chat-artifact={origin.path}
              onClick={() =>
                selected
                  ? closeArtifactBeside(agent.id)
                  : openArtifactBeside(agent.id, { projectId: origin.projectId, path: origin.path })
              }
              className={`flex w-full min-w-0 items-center gap-2 px-3 py-1.5 text-left text-xs ${selected ? "bg-muted" : "hover:bg-muted/70"}`}
            >
              <FileTypeIcon path={origin.path} className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
              <span className="shrink-0 text-muted-foreground">{status}</span>
              <PanelRightOpen aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          </SidebarTooltip>
        );
      })}
      {previews.map((preview) => (
        <SidebarTooltip key={preview.id} place="above" content="Open in the browser">
          <button
            type="button"
            data-chat-preview={preview.port}
            onClick={() => void openPreview(preview.preview, preview.url).catch(() => undefined)}
            className="flex w-full min-w-0 items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-muted/70"
          >
            <ExternalLink aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate font-medium">{preview.name}</span>
            <span className="shrink-0 text-muted-foreground">Running</span>
          </button>
        </SidebarTooltip>
      ))}
    </section>
  );
}

/** A page or file the chat made, open beside it, the same file tab as anywhere else. */
export function ArtifactBesidePanel({
  sessionId,
  artifact,
}: {
  sessionId: string;
  artifact: ArtifactBeside;
}) {
  const connection = useContext(TerminalConnectionContext);
  const workspace = knownWorkspace(connection);
  const project = workspace?.projects.find((item) => item.id === artifact.projectId);
  const epoch = workspace?.epoch;
  const machineId = workspace?.machineId ?? "";
  const directory = project?.directory;
  const file = useMemo<OpenFile | null>(
    () =>
      epoch && directory
        ? {
            id: `beside:${sessionId}:${artifact.path}`,
            scope: fileScope(machineId, epoch, artifact.projectId),
            projectId: artifact.projectId,
            directory,
            path: artifact.path,
            document: new FileDocument({
              projectId: artifact.projectId,
              epoch,
              path: artifact.path,
            }),
            location: { path: artifact.path },
            navigation: 0,
          }
        : null,
    [sessionId, artifact.projectId, artifact.path, epoch, directory, machineId],
  );
  const close = () => closeArtifactBeside(sessionId);
  const name = artifact.path.split("/").pop() ?? artifact.path;
  return (
    <aside
      aria-label={`${name} beside this chat`}
      data-artifact-beside={artifact.path}
      className="sub-agent-panel flex min-h-0 min-w-0 flex-col border-l bg-background"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}
    >
      <header className="flex min-w-0 shrink-0 items-center gap-2.5 px-3 py-2">
        <FileTypeIcon path={artifact.path} className="size-4 shrink-0" />
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium" title={artifact.path}>
          {name}
        </h2>
        <SidebarTooltip place="title-bar" content="Close" keys="Esc">
          <Button variant="ghost" size="icon" aria-label={`Close ${name}`} onClick={close}>
            <X className="size-4" />
          </Button>
        </SidebarTooltip>
      </header>
      {file ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <FileTab file={file} />
        </div>
      ) : (
        <p role="status" className="p-4 text-sm text-muted-foreground">
          This workspace is not open on this machine.
        </p>
      )}
    </aside>
  );
}
