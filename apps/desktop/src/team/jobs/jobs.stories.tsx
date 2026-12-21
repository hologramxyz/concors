import { useState, type ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fireEvent, userEvent, waitFor, within } from "storybook/test";

import { TeamContext } from "../state";
import { ids, storyTeam, view } from "../story-fixtures";
import {
  done,
  drivenChat,
  needsYou,
  paused,
  proposed,
  rileyMachines,
  samChat,
  stuck,
  teammates,
  working,
} from "./job-fixtures";
import type { Job, JobMessage, JobRole } from "./job-model";
import { ForkedChat, ForkPicker, type ForkChoice } from "./fork-views";
import { JobsPrototype } from "./prototype";
import {
  JobCard,
  JobChatPanel,
  JobProposal,
  JobsSidebar,
  JobThread,
  ThreadMessage,
  ThreadReplies,
} from "./job-views";

/**
 * Mockups of bot jobs (docs/bots-chats-and-channels.md): a bot drives chats on the asking
 * person's machine toward a deliverable. The job lives in the thread that asked for it, and the
 * channel can watch and fork its chats. Nothing here is wired to the server yet.
 */
const meta: Meta = { title: "Team/Jobs (mockup)" };
export default meta;
type Story = StoryObj;

const noop = () => undefined;
const scout = { bot: working.bot };

function Channel({ children, width = 640 }: { children: ReactNode; width?: number }) {
  return (
    <TeamContext.Provider value={storyTeam()}>
      <div
        role="log"
        aria-label="Messages"
        className="flex flex-col gap-ds-2 bg-surface px-ds-2 py-ds-3"
        style={{ width }}
      >
        {children}
      </div>
    </TeamContext.Provider>
  );
}

const say = (id: string, time: string, text: string, who?: "riley" | "sam"): JobMessage => ({
  id,
  time,
  text,
  author:
    who === "riley"
      ? { kind: "person", id: ids.you, name: "Riley Park" }
      : who === "sam"
        ? { kind: "person", id: ids.sam, name: "Sam Okafor" }
        : { kind: "bot" },
});

/** The bot's first reply: what done means, before anything runs. No cost estimate. */
export const Proposal: Story = {
  render: () => (
    <Channel>
      <ThreadMessage
        message={say("p1", "10:00", "@scout can you prepare the 2.4 website release?", "riley")}
        job={scout}
        view={view}
      />
      <ThreadMessage
        message={say(
          "p2",
          "10:00",
          "I’ll cut a release branch, bump the version and open a pull request, on your machine with Claude Code.",
        )}
        job={scout}
        view={view}
      >
        <JobProposal job={proposed} role="host" />
      </ThreadMessage>
    </Channel>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: "Start" })).toBeVisible();
    await expect(canvasElement.textContent).not.toContain("$");
    await expect(canvasElement.textContent).not.toContain("·");
  },
};

/** The same proposal as a teammate sees it: they can read it but not start or change it. */
export const ProposalAsTeammate: Story = {
  render: () => (
    <Channel>
      <ThreadMessage
        message={say("p2", "10:00", "I’ll cut a release branch, bump the version and open a PR.")}
        job={scout}
        view={view}
      >
        <JobProposal job={proposed} role="viewer" />
      </ThreadMessage>
    </Channel>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole("button", { name: "Start" })).toBeNull();
  },
};

/** The job card in the channel, as the host, a teammate and someone without access see it. */
export const ChannelCards: Story = {
  render: () => (
    <Channel>
      <ThreadMessage message={say("c1", "10:02", "Working on it.")} job={scout} view={view}>
        <div className="mt-ds-2">
          <JobCard job={working} role="host" />
        </div>
      </ThreadMessage>
      <ThreadMessage
        message={say("c2", "10:31", "The build chat needs your approval to continue.")}
        job={scout}
        view={view}
      >
        <div className="mt-ds-2">
          <JobCard job={needsYou} role="host" />
        </div>
      </ThreadMessage>
      <ThreadMessage
        message={say("c3", "10:41", "Looking into the checkout timeout for Sam.")}
        job={scout}
        view={view}
      >
        <div className="mt-ds-2">
          <JobCard job={teammates} role="viewer" />
        </div>
      </ThreadMessage>
      <ThreadMessage message={say("c4", "10:44", "Started a job.")} job={scout} view={view}>
        <div className="mt-ds-2">
          <JobCard job={teammates} role="none" />
        </div>
      </ThreadMessage>
      <ThreadMessage
        message={say("c5", "11:06", "Done. #412 is open and reviewed.")}
        job={scout}
        view={view}
      >
        <div className="mt-ds-2">
          <JobCard job={done} role="host" />
        </div>
      </ThreadMessage>
    </Channel>
  ),
  play: async ({ canvasElement }) => {
    // Attention only where it needs the person looking: the host's Needs you, once.
    await expect(canvasElement.querySelectorAll(".bg-attention").length).toBe(1);
    await expect(canvasElement.querySelector('[data-job-card="private"]')).not.toBeNull();
    await expect(canvasElement.textContent).not.toContain("·");
  },
};

function Thread({ job, role }: { job: Job; role: JobRole }) {
  return (
    <TeamContext.Provider value={storyTeam()}>
      <div className="flex h-[820px] w-md bg-surface">
        <JobThread job={job} role={role} view={view} onClose={noop} />
      </div>
    </TeamContext.Provider>
  );
}

/** The job is its thread: a pinned summary, the bot's updates and replies, and the composer. */
export const ThreadWorking: Story = {
  render: () => <Thread job={working} role="host" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // The done-when list opens from its count.
    await expect(canvas.queryByRole("list", { name: "Done when" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: /1 of 3 done/ }));
    await expect(canvas.getByRole("list", { name: "Done when" })).toBeVisible();
    await expect(canvasElement.textContent).not.toContain("$");
  },
};

/**
 * What needs the host is pinned above the composer and answered there, laid out as the Tasks
 * review: the same title, command and one-time choices, with the primary last.
 */
export const ThreadNeedsYou: Story = {
  render: () => <Thread job={needsYou} role="host" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const region = within(canvas.getByRole("region", { name: "Needs you" }));
    await expect(region.getByRole("heading", { name: "Wants to run a command" })).toBeVisible();
    const buttons = region.getAllByRole("button").map((b) => b.textContent);
    await expect(buttons.slice(-3)).toEqual(["Open chat", "Decline", "Allow once"]);
    await expect(canvasElement.querySelectorAll(".bg-attention").length).toBe(1);
  },
};

/** Only when the bot reaches its quiet limit does the host see what it used. */
export const ThreadPaused: Story = {
  render: () => <Thread job={paused} role="host" />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: "Continue" })).toBeVisible();
    await expect(canvasElement.querySelector('[data-job-output="pr"]')).not.toBeNull();
  },
};

export const ThreadStuck: Story = { render: () => <Thread job={stuck} role="host" /> };

export const ThreadDone: Story = { render: () => <Thread job={done} role="host" /> };

/** A teammate's job: they can reply to the bot, but nothing waits on them. */
export const ThreadAsTeammate: Story = {
  render: () => <Thread job={{ ...teammates, state: "needs-you" }} role="viewer" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("region", { name: "Needs you" })).toBeNull();
    await expect(canvas.getByText("Waiting for Sam")).toBeVisible();
    await expect(canvasElement.querySelectorAll(".bg-attention").length).toBe(0);
  },
};

function ChatPanel({ job, role }: { job: Job; role: JobRole }) {
  const chat = job.chats[0];
  if (!chat) return null;
  return (
    <TeamContext.Provider value={storyTeam()}>
      <div className="flex h-[760px] w-md bg-surface">
        <JobChatPanel
          job={job}
          chat={chat}
          items={role === "host" ? drivenChat : samChat}
          role={role}
          onClose={noop}
        />
      </div>
    </TeamContext.Provider>
  );
}

/** The host checks in on a chat the bot drives: the bot's prompts are marked, and typing takes over. */
export const DrivenChatAsHost: Story = {
  render: () => <ChatPanel job={working} role="host" />,
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelectorAll("[data-driver-prompt]").length).toBe(2);
    await expect(within(canvasElement).getByRole("textbox", { name: "Message" })).toBeVisible();
  },
};

/** A teammate watches the same chat live and can fork it to their machine; there is no composer. */
export const WatchAsTeammate: Story = {
  render: () => <ChatPanel job={teammates} role="viewer" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("textbox")).toBeNull();
    // Secondary while the bot works: replying in the thread is how to change its direction.
    await expect(canvas.getByRole("button", { name: "Fork" })).toHaveAttribute(
      "data-variant",
      "outline",
    );
  },
};

/** Once the chat has ended, forking is the only way to carry it on, so it is the primary. */
export const WatchEndedAsTeammate: Story = {
  render: () => (
    <ChatPanel
      job={{
        ...teammates,
        state: "done",
        chats: teammates.chats.map((chat) => ({ ...chat, status: "done" as const })),
      }}
      role="viewer"
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: "Fork" })).toHaveAttribute(
      "data-variant",
      "default",
    );
  },
};

// A chat from Sam's earlier job, saved by Riley: it stays after its job ended.
const savedChat = {
  id: "chat-8",
  name: "Trace slow search query",
  provider: "claude" as const,
  machine: "Sam’s desktop",
};

const sidebarJobs = [
  { job: needsYou, role: "host" as const },
  { job: teammates, role: "viewer" as const },
  { job: done, role: "host" as const },
];

const channelChats = [
  {
    room: "launch",
    chats: [
      {
        chat: {
          id: "chat-9",
          name: "Draft launch post",
          provider: "claude" as const,
          status: "working" as const,
          machine: "Ana’s laptop",
          activity: "Writing",
        },
        host: { id: ids.ana, name: "Ana Lima" },
      },
      {
        chat: { ...savedChat, status: "done" as const, activity: "Found the slow query" },
        host: teammates.host,
        saved: true,
      },
    ],
  },
];

/**
 * Each thing once, where it lives: jobs under the channel whose thread they are, with the live and
 * chats people started there and the ones this person saved; this person's chats under their project.
 */
export const Sidebar: Story = {
  render: () => (
    <TeamContext.Provider value={storyTeam()}>
      <div className="h-[640px]">
        <JobsSidebar jobs={sidebarJobs} channelChats={channelChats} selected={needsYou.id} />
      </div>
    </TeamContext.Provider>
  ),
  play: async ({ canvasElement }) => {
    // Finished jobs leave the sidebar; a saved chat stays.
    await expect(canvasElement.querySelectorAll("[data-sidebar-job]").length).toBe(2);
    await expect(canvasElement.querySelector('[data-sidebar-chat="saved"]')).not.toBeNull();
    // A bot's chat appears once, under its project.
    await expect(within(canvasElement).getAllByText("Build release branch").length).toBe(1);
  },
};

/** The whole picture: the sidebar, #launch with the job cards, and the job's thread beside it. */
export const Overview: Story = {
  parameters: { layout: "fullscreen" },
  render: () => (
    <TeamContext.Provider value={storyTeam()}>
      <div className="flex h-[860px] w-[1360px] bg-canvas">
        <JobsSidebar jobs={sidebarJobs} channelChats={channelChats} selected={needsYou.id} />
        <main className="flex min-w-0 flex-1 bg-surface">
          <div className="min-w-0 flex-1 overflow-hidden">
            <header className="flex h-11 items-center px-ds-4 ds-page-title"># launch</header>
            <div
              role="log"
              aria-label="Messages"
              className="flex flex-col gap-ds-2 px-ds-2 py-ds-3"
            >
              <ThreadMessage
                message={say(
                  "o1",
                  "10:00",
                  "@scout can you prepare the 2.4 website release?",
                  "riley",
                )}
                job={scout}
                view={view}
              >
                <div className="mt-ds-2">
                  <JobCard job={needsYou} role="host" />
                </div>
                <ThreadReplies job={needsYou} />
              </ThreadMessage>
              <ThreadMessage
                message={say(
                  "o2",
                  "10:40",
                  "@scout checkout times out under load, can you look?",
                  "sam",
                )}
                job={scout}
                view={view}
              >
                <div className="mt-ds-2">
                  <JobCard job={teammates} role="viewer" />
                </div>
                <ThreadReplies job={teammates} />
              </ThreadMessage>
            </div>
          </div>
          <JobThread job={needsYou} role="host" view={view} onClose={noop} />
        </main>
      </div>
    </TeamContext.Provider>
  ),
};

/**
 * How Riley gets to Sam's chat: the job card in #launch opens the job's thread, the chat in its
 * summary opens the chat, read live from Sam's machine, with Save for later in its header and
 * Fork below.
 */
function TeammateFlow() {
  const [step, setStep] = useState<"channel" | "thread" | "chat">("channel");
  const [forked, setForked] = useState<ForkChoice | null>(null);
  const chat = teammates.chats[0];
  if (forked && chat)
    return (
      <TeamContext.Provider value={storyTeam()}>
        <div className="flex h-[760px] w-[1040px] bg-surface">
          <ForkedChat chat={chat} host={teammates.host} choice={forked} />
        </div>
      </TeamContext.Provider>
    );
  return (
    <TeamContext.Provider value={storyTeam()}>
      <div className="flex h-[760px] w-[1040px] bg-surface">
        <div role="log" aria-label="Messages" className="min-w-0 flex-1 px-ds-2 py-ds-3">
          <ThreadMessage
            message={say(
              "f1",
              "10:40",
              "@scout checkout times out under load, can you look?",
              "sam",
            )}
            job={scout}
            view={view}
          >
            <div className="mt-ds-2">
              <JobCard job={teammates} role="viewer" onOpen={() => setStep("thread")} />
            </div>
          </ThreadMessage>
        </div>
        {step === "thread" && (
          <JobThread
            job={teammates}
            role="viewer"
            view={view}
            onClose={() => setStep("channel")}
            onOpenChat={() => setStep("chat")}
          />
        )}
        {step === "chat" && chat && (
          <JobChatPanel
            job={teammates}
            chat={chat}
            items={samChat}
            role="viewer"
            onClose={() => setStep("thread")}
            onFork={setForked}
          />
        )}
      </div>
    </TeamContext.Provider>
  );
}

export const ForkTeammateChat: Story = {
  parameters: { layout: "fullscreen" },
  render: () => <TeammateFlow />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /Fix checkout timeout/ }));
    await userEvent.click(canvas.getByRole("button", { name: /Reproduce checkout timeout/ }));
    await expect(canvas.getByRole("button", { name: "Fork" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Save for later" }));
    await expect(canvas.getByRole("button", { name: "Remove from saved" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  },
};

const samsChat = teammates.chats[0] ?? working.chats[0];

function Picker({ machine }: { machine?: string }) {
  if (!samsChat) return null;
  return (
    <div className="w-80 rounded-ds-lg ds-glass p-ds-4">
      <ForkPicker chat={samsChat} {...(machine ? { machine } : {})} />
    </div>
  );
}

/**
 * Where a fork goes. The checkout repo is on this MacBook, so the project and Sam's agent are
 * already chosen and Fork is one click.
 */
export const ForkPickerReady: Story = {
  render: () => <Picker />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("combobox", { name: "Project" })).toHaveTextContent("checkout");
    await expect(canvas.getByRole("combobox", { name: "Agent" })).toHaveTextContent("Claude Code");
    await expect(canvas.getByRole("button", { name: "Fork" })).toBeEnabled();
  },
};

/** On a machine without the repo, the person chooses a project or clones it there first. */
export const ForkPickerNoProject: Story = {
  render: () => <Picker machine={rileyMachines[1]?.id ?? ""} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("acme/checkout isn’t on riley-cloud")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Fork" })).toBeDisabled();
  },
};

/** The fork on Riley's machine: where it came from, Sam's turns as a reference, and the composer. */
export const ForkToMyMachine: Story = {
  parameters: { layout: "fullscreen" },
  render: () => <TeammateFlow />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: /Fix checkout timeout/ }));
    await userEvent.click(canvas.getByRole("button", { name: /Reproduce checkout timeout/ }));
    await userEvent.click(canvas.getByRole("button", { name: "Fork" }));
    const picker = within(await page.findByRole("dialog"));
    await userEvent.click(picker.getByRole("button", { name: "Fork" }));
    await expect(
      canvas.getByRole("region", { name: "Reproduce checkout timeout (fork)" }),
    ).toBeVisible();
    await expect(canvasElement.querySelector("[data-fork-reference]")).not.toBeNull();
  },
};

/** Everything together, clickable: Riley's job through its states, Sam's job to watch and fork. */
export const Prototype: Story = {
  parameters: { layout: "fullscreen" },
  render: () => <JobsPrototype />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const region = within(canvas.getByRole("region", { name: "Needs you" }));
    await userEvent.click(region.getByRole("button", { name: "Allow once" }));
    await expect(canvas.queryByRole("region", { name: "Needs you" })).toBeNull();
  },
};

/** The prototype's #launch on its Artifacts tab: each artifact says who made it, in which job. */
export const PrototypeArtifacts: Story = {
  parameters: { layout: "fullscreen" },
  render: () => <JobsPrototype />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("tab", { name: "Artifacts" }));
    await expect(canvas.getByRole("button", { name: "Checkout load test results" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Search index plan" }));
    await expect(canvasElement.querySelector("[data-artifact-panel]")).not.toBeNull();
  },
};

/** Riley's own chat, shared from who can see it in its header: the card lands in #launch and the header says so. */
export const ShareFromChat: Story = {
  parameters: { layout: "fullscreen" },
  render: () => <JobsPrototype openThread={false} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await fireEvent.click(canvas.getByRole("button", { name: /Batch tax quotes/ }));
    await expect(canvasElement.querySelector("[data-chat-audience]")).toBeNull();
    await fireEvent.click(canvas.getByRole("button", { name: "Only you" }));
    const picker = within(await page.findByRole("dialog"));
    await expect(picker.getByText("Share the whole chat to #launch")).toBeInTheDocument();
    await fireEvent.change(picker.getByRole("textbox", { name: /Message/ }), {
      target: { value: "Close to done" },
    });
    await fireEvent.click(picker.getByRole("button", { name: "Share" }));
    await expect(canvasElement.querySelector('[data-chat-visibility="shared"]')).not.toBeNull();
    await expect(canvas.queryByRole("button", { name: "Only you" })).toBeNull();
    await fireEvent.click(canvas.getByRole("button", { name: "launch" }));
    await expect(canvasElement.querySelector('[data-chat-card="working"]')).not.toBeNull();
  },
};

/** The same from the channel: + → Share a chat, then send it with a message. */
export const ShareFromChannel: Story = {
  parameters: { layout: "fullscreen" },
  render: () => <JobsPrototype openThread={false} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await fireEvent.click(canvas.getByRole("button", { name: "Add" }));
    const list = within(await page.findByRole("list", { name: "Your chats" }));
    const row = list.getByRole("button", { name: /Batch tax quotes/ });
    // A background test tab can hold the opening animation at opacity zero.
    // Finish only this picker’s entrance before checking its actual visibility.
    const picker = row.closest('[data-slot="popover-content"]');
    for (const animation of picker?.getAnimations() ?? []) animation.finish();
    await expect(row).toBeVisible();
    await fireEvent.click(row);
    await waitFor(
      () => expect(canvasElement.querySelector("[data-composer-chat]")).not.toBeNull(),
      { timeout: 5000 },
    );
    const input = canvas.getByRole("textbox", { name: "Message #launch" });
    await fireEvent.change(input, { target: { value: "Take a look" } });
    await fireEvent.keyDown(input, { key: "Enter" });
    await expect(await canvas.findByText("Take a look")).toBeVisible();
  },
};
