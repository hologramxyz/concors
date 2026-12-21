import type { ReactNode } from "react";
import { FileText, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SidePanel, SidePanelClose, SidePanelTitle } from "@/components/ui/side-panel";
import { BotAvatar, PersonAvatar } from "../avatars";
import {
  firstName,
  jobIsLive,
  type Job,
  type JobChat,
  type JobPerson,
  type JobRole,
} from "./job-model";
import { JobCard } from "./job-views";
import { ChatCard } from "./share-views";

/*
 * Mockup of a channel's tabs beside Messages, as Slack has Files & links and Pins: the channel's
 * chats, live and finished, and the artifacts made in it, each saying who made it and in which job.
 * The team-wide Artifacts page stays the place for everything; these are one channel's.
 */

/** A saved note or link, with where it came from (the server's artifact has none of this yet). */
export interface ChannelArtifact {
  id: string;
  title: string;
  kind: "note" | "link";
  body?: string;
  url?: string;
  /** A bot made it for the person who asked, or a person saved it. */
  by: { kind: "bot"; bot: string; for: JobPerson } | { kind: "person"; person: JobPerson };
  /** The job it came from, which opens its thread. */
  job?: { id: string; title: string };
  time: string;
}

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="px-ds-2 text-xs font-medium text-fg-secondary">{children}</h3>;
}

/** A chat in a channel's Chats tab: a bot's request with its chats, or one person's chat. */
export type ChannelChat =
  | { kind: "job"; job: Job; role: JobRole }
  | { kind: "chat"; chat: JobChat; host: JobPerson; viewer: boolean; onOpen: () => void };

const liveChat = (chat: JobChat) =>
  chat.status === "working" || chat.status === "needs_input" || chat.status === "starting";

/**
 * The channel's chats, live first: what a bot was asked for shows as its card with its chats under
 * it, and a chat someone started or shared shows on its own, as each does in Messages.
 */
export function ChannelChats({
  items,
  onOpenJob,
}: {
  items: ChannelChat[];
  onOpenJob: (job: Job) => void;
}) {
  const isLive = (item: ChannelChat) =>
    item.kind === "job" ? jobIsLive(item.job) : liveChat(item.chat);
  const card = (item: ChannelChat) =>
    item.kind === "job" ? (
      <JobCard job={item.job} role={item.role} onOpen={() => onOpenJob(item.job)} />
    ) : (
      <ChatCard chat={item.chat} host={item.host} viewer={item.viewer} onOpen={item.onOpen} />
    );
  const list = (group: ChannelChat[]) => (
    <ul className="flex flex-col gap-ds-3 px-ds-2">
      {group.map((item) => (
        <li key={item.kind === "job" ? item.job.id : item.chat.id}>{card(item)}</li>
      ))}
    </ul>
  );
  const live = items.filter(isLive);
  const finished = items.filter((item) => !isLive(item));
  return (
    <div data-channel-chats="" className="flex flex-col gap-ds-group py-ds-3">
      {!!live.length && (
        <section aria-label="Live" className="flex flex-col gap-ds-2">
          <Heading>Live</Heading>
          {list(live)}
        </section>
      )}
      {!!finished.length && (
        <section aria-label="Finished" className="flex flex-col gap-ds-2">
          <Heading>Finished</Heading>
          {list(finished)}
        </section>
      )}
    </div>
  );
}

/** Who made an artifact, and the job it came from. */
function Source({
  artifact,
  onOpenJob,
}: {
  artifact: ChannelArtifact;
  onOpenJob?: ((id: string) => void) | undefined;
}) {
  const { by, job } = artifact;
  return (
    <p className="flex min-w-0 flex-wrap items-center gap-x-ds-1 text-xs text-fg-secondary">
      {by.kind === "bot" ? (
        <>
          <BotAvatar name={by.bot} size={16} />
          <span>
            @{by.bot} for {firstName(by.for)}
          </span>
        </>
      ) : (
        <>
          <PersonAvatar id={by.person.id} name={by.person.name} size={16} />
          <span>{firstName(by.person)}</span>
        </>
      )}
      {job && (
        <>
          <span>in</span>
          <button
            type="button"
            role="link"
            className="rounded-ds-sm text-fg-primary underline-offset-2 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-focus"
            onClick={() => onOpenJob?.(job.id)}
          >
            {job.title}
          </button>
        </>
      )}
      <time className="ml-ds-2">{artifact.time}</time>
    </p>
  );
}

function ArtifactIcon({ artifact }: { artifact: ChannelArtifact }) {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-ds-md bg-fill-control text-fg-secondary [&_svg]:size-ds-icon-sm">
      {artifact.kind === "link" ? <Link2 /> : <FileText />}
    </span>
  );
}

/** The channel's artifacts, newest first, each with who made it and the job it came from. */
export function ChannelArtifacts({
  artifacts,
  onOpen,
  onOpenJob,
}: {
  artifacts: ChannelArtifact[];
  onOpen: (artifact: ChannelArtifact) => void;
  onOpenJob: (id: string) => void;
}) {
  return (
    <ul aria-label="Artifacts" data-channel-artifacts="" className="flex flex-col py-ds-2">
      {artifacts.map((artifact) => (
        <li
          key={artifact.id}
          className="flex items-center gap-ds-3 rounded-ds-md px-ds-2 py-ds-2 hover:bg-fill-hover"
        >
          <ArtifactIcon artifact={artifact} />
          <div className="min-w-0 flex-1">
            <button
              type="button"
              className="block max-w-full truncate rounded-ds-sm text-left text-ui font-medium outline-none hover:underline focus-visible:ring-1 focus-visible:ring-focus"
              onClick={() => onOpen(artifact)}
            >
              {artifact.title}
            </button>
            <Source artifact={artifact} onOpenJob={onOpenJob} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** A note opened beside the channel, saying where it came from. */
export function ArtifactPanel({
  artifact,
  room,
  onClose,
  onOpenJob,
}: {
  artifact: ChannelArtifact;
  room: string;
  onClose: () => void;
  onOpenJob: (id: string) => void;
}) {
  return (
    <SidePanel
      label={artifact.title}
      data-artifact-panel=""
      className="h-full w-full max-w-md shrink-0 bg-surface"
      header={
        <>
          <SidePanelTitle
            icon={artifact.kind === "link" ? <Link2 /> : <FileText />}
            detail={`#${room}`}
          >
            {artifact.title}
          </SidePanelTitle>
          <SidePanelClose label="Close artifact" onClick={onClose} />
        </>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-ds-4 overflow-y-auto px-ds-gutter py-ds-group">
        <Source artifact={artifact} onOpenJob={onOpenJob} />
        {artifact.body && <p className="selectable text-ui whitespace-pre-wrap">{artifact.body}</p>}
        {artifact.url && (
          <div>
            <Button size="sm" variant="outline">
              <Link2 />
              Open link
            </Button>
          </div>
        )}
      </div>
    </SidePanel>
  );
}
