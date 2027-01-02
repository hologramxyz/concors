import { botInstruction } from "./bot-instruction";
import { TeamContext } from "@/team/state";
import { useAssignment } from "@/team/host-jobs";
import { takeOverJob } from "@/team/job-control";
import {
  AgentDraftScopeContext,
  useAgentDraft,
  type ComposerAttempt,
  type InputDraft as Draft,
} from "./draft";
import { NO_RECALL, recallStep, type PromptRecall } from "./prompt-history";
import { useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUp,
  Brain,
  SlidersHorizontal,
  ListTodo,
  Zap,
  LoaderCircle,
  Mic,
  Plus,
  Shield,
  ShieldCheck,
  ShieldOff,
  Square,
  X,
  File as FileIcon,
  RotateCw,
  CircleAlert,
  ClipboardPaste,
} from "lucide-react";
import {
  agentProviderName,
  providerPresets,
  AgentAttachmentSchema,
  MAX_AGENT_IMAGE_BYTES,
  MAX_MESSAGE_ATTACHMENTS,
  MAX_UPLOAD_BYTES,
  type AgentInfo,
  type AgentSettings,
  type AgentAttachment,
  type AgentProviderId,
  type AgentOperation,
  type AgentCommand,
} from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { submitAgentInput } from "./paseo/submit";
import { ControlPicker } from "./control-picker";
import { Popover } from "radix-ui";
import { BillingBadge } from "./billing-badge";
import { billingView } from "./billing";
import { ContextMeter } from "./context-meter";
import { usageView } from "./context-window";
import { usePlanUsage } from "./use-plan-usage";
import { AgentModelPicker } from "./model-picker";
import { useModelMenuActions } from "./model-menu-actions";
import { modelMenuFooter, nativeComposerControls } from "./native-composer-controls";
import { accountName } from "./account-name";
import { useProviderUpdate } from "./provider-update-state";
import { openExternal } from "@/tauri/open-external";
import { ControlTooltip } from "./control-tooltip";
import { useClippedControls } from "./use-clipped-controls";
import { useComposerWheel } from "./composer-wheel";
import { useTextareaAutosize } from "./use-textarea-autosize";
import { FastModeToggle } from "./fast-mode-toggle";
import { codexPermissionModes, effortName, hasComposerOptions } from "./composer-options";
import { hasConversation } from "./provider-switch";
import { isNewChatStarting, WelcomePromptContext } from "./context";
import { AgentModePicker } from "./agent-mode-picker";
import { findAgentModel } from "@concors/protocol";
import { useAgentModelSelection } from "./use-model-selection";
import { useDictation } from "./dictation";
import { appendDictation } from "./dictation-session";
import { DictationRecording } from "./dictation-recording";
import { TabVisibility } from "@/workspace/tab-visibility";
import {
  CompactLayoutContext,
  PANE_TOUCH_EVENT,
  PaneAsideContext,
  SlimComposerContext,
} from "@/components/compact-layout";
import { ComposerSurfaceContext, useComposerExpansion } from "./composer-expansion";
import { useComposerMotion } from "./composer-motion";
import { NativeSurfaceContext, useNativeSurface } from "@/components/native-surface";
import { useShownThroughQuickSave } from "@/workspace/steady-save";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { matchCommands, needsArguments, slashQuery } from "./slash-commands";
import { McpStatusDialog } from "./mcp-status-dialog";
import { SlashCommandMenu } from "./slash-menu";
import { clipboardHasImage, readClipboardImage } from "@/tauri";
import { useFileDrop } from "@/window/use-file-drop";
import { ATTACHMENT_LIMIT_BYTES, fileBase64, fitImage, fitImageFile } from "./image-attachment";
import { AttachmentCard } from "./attachment-card";
import { ImageViewer } from "./attachment-preview";
import { readDraggedFiles } from "@/files/dropped-files";
import { useChatInsert } from "./chat-insert";
import { useFollowUpMode } from "./follow-ups";
import { MOD_KEY } from "@/lib/platform";
import { ShortcutKeys } from "@/shortcuts/shortcut-keys";
import { useCommand } from "@/shortcuts/context";
import { useShortcutLabels } from "@/shortcuts/preferences-context";
import { rememberSentAttachments } from "./attachment-cache";
import {
  filePreview,
  forgetFile,
  hasFile,
  isUpload,
  keepFile,
  messageFiles,
  startUpload,
  stopUpload,
  unsent,
  uploading,
  useUploadProgress,
  useUploadsVersion,
  type DraftAttachment,
  type UploadAttachment,
  type UploadOutcome,
} from "./attachment-uploads";
import { CrossFade, Reveal, RevealInline, RevealList } from "@/components/ui/reveal";
/** What an older machine is told when a file is past its limits; it has no uploads. */
const UPDATE_FOR_MORE = "This machine needs a Concors update to attach more or larger files.";
const UPLOAD_LIMIT = `${MAX_UPLOAD_BYTES / 1024 / 1024} MB`;
const defaults: AgentSettings = { model: null, effort: null, mode: "default" };
function draftLabel(input: Draft) {
  return input.message || input.attachments.map((file) => file.name).join(", ");
}

export function AgentComposer({
  agent,
  connected,
  reachable = connected,
  writable = connected,
  onInterrupt,
  onSend,
  placeholder,
  history = [],
  queueHost = null,
}: {
  agent: AgentInfo;
  connected: boolean;
  /**
   * The machine itself is connected. `connected` is also false while a chat action runs, which
   * must not end dictation or blame the connection.
   */
  reachable?: boolean;
  /**
   * The person may write here: false in a read-only chat or while a chat action runs. Losing the
   * connection does not take it away; typing goes on while the machine reconnects, and only
   * sending waits for it.
   */
  writable?: boolean;
  onInterrupt: () => void;
  /** The user sent or queued a message: show the bottom of the chat. */
  onSend?: () => void;
  /** Replaces the idle prompt, as the start screen does under its own heading. */
  placeholder?: string | undefined;
  /** Draws the queued messages there instead of on the composer, while a question is on it. */
  queueHost?: HTMLElement | null;
  /** The prompts sent in this chat, oldest first, which Up and Down bring back. */
  history?: readonly string[];
}) {
  const connection = useContext(TerminalConnectionContext);
  const compact = useContext(CompactLayoutContext);
  const visible = useContext(TabVisibility);
  const nativeHost = useContext(NativeSurfaceContext);
  const native = compact && !!nativeHost;
  const aside = useContext(PaneAsideContext);
  const slim = useContext(SlimComposerContext);
  const { owner, expanded: webExpanded, expand } = useComposerExpansion(compact && !native);
  const [nativeExpanded, setNativeExpanded] = useState(false);
  const [nativeHeight, setNativeHeight] = useState(66);
  const [editAck, setEditAck] = useState(0);
  const [recall, setRecall] = useState<PromptRecall>(NO_RECALL);
  const nativeEditSequence = useRef(0);
  const nativeField = useRef<HTMLDivElement>(null);
  const expanded = native ? nativeExpanded : webExpanded;
  const [keyboardHelp, setKeyboardHelp] = useState(false);
  const {
    draft,
    setDraft,
    attachments,
    setAttachments,
    queue,
    setQueue,
    uncertain,
    busy,
    attempt,
    beginSend,
    finishSend,
    recovered,
    restoreDraft,
    showAttempt,
    isSending,
  } = useAgentDraft(
    useContext(AgentDraftScopeContext) ?? connection,
    agent.id,
    connection?.workspace?.machineId,
  );
  // How many files are being read; they show as placeholder tiles until they are attached.
  const [reading, setReading] = useState(0);
  // While files are read, before they are attached (and, on a machine with uploads, uploaded).
  const [attaching, setAttaching] = useState(false),
    [configuring, setConfiguring] = useState(false),
    [error, setError] = useState<string | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null),
    picker = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  useClippedControls(toolbar, !compact);
  useComposerWheel(form, !compact);
  const shortcutLabel = useShortcutLabels();
  useLayoutEffect(() => {
    if (!native) return;
    const footer = form.current?.closest<HTMLElement>("[data-chat-footer]");
    const chat = footer?.closest<HTMLElement>('[aria-label="Agent conversation"]');
    if (!footer || !chat) return;
    const reserve = () =>
      chat.style.setProperty(
        "--native-composer-inset",
        `${footer.getBoundingClientRect().height + 16}px`,
      );
    const observer = new ResizeObserver(reserve);
    observer.observe(footer);
    reserve();
    return () => {
      observer.disconnect();
      chat.style.removeProperty("--native-composer-inset");
    };
  }, [native]);
  const advanced =
    connection?.state.status === "ready" &&
    connection.state.daemon.capabilities?.includes("agent-composer");
  const durableQueue =
    connection?.state.status === "ready" &&
    connection.state.daemon.capabilities?.includes("agent-queue");
  const followUps = useFollowUpMode();
  const queueSteer =
    connection?.state.status === "ready" &&
    connection.state.daemon.capabilities?.includes("agent-queue-steer");
  // Files go to the machine as they are attached; an older machine takes three of 1 MB inline.
  const uploads = !!connection?.uploads;
  // Attachments still uploading, or stopped, hold the message back until they are sent or removed.
  const waiting = unsent(attachments);
  // A provider can publish its thread id before it finishes starting. Keep the first
  // message pending until the agent is ready, even if the first snapshot already has an id.
  const preparing = isNewChatStarting(agent);
  const agentStarting = preparing || (!agent.threadId && agent.status === "starting");
  const failedUpload = attachments.find(
    (file): file is UploadAttachment => isUpload(file) && !!file.error,
  );
  // Decides how a message is delivered. What the composer shows follows `looksActive` instead.
  const active = ["starting", "working", "needs_input"].includes(agent.status);
  const looksActive = active && !preparing;
  // A message sent while its attachments upload waits for them. Its text is locked meanwhile, so
  // what goes is what was sent; removing a slow file still sends the rest sooner. "Don't send yet"
  // (or Escape) unlocks it.
  const [deferred, setDeferred] = useState<{ alternate: boolean } | null>(null);
  /**
   * Whether a follow-up can go into the running turn now, as the Codex app's Steer does. One with
   * attachments can when the agent takes them mid-turn (Codex, Claude Code); elsewhere it queues.
   */
  const canSteer = (text: string, files: number) =>
    agent.status === "working" &&
    !!agent.controls?.steer &&
    !!agent.turnId &&
    !agent.turnId.startsWith("pending:") &&
    (!!text.trim() || files > 0) &&
    !text.trim().startsWith("/") &&
    (!files || !!agent.controls.steerAttachments);
  // A quick workspace save leaves a queued message's Steer in place, unusable, rather than hiding it.
  const steerShown = useShownThroughQuickSave(connected);
  const showStop = looksActive && (!compact || (!draft.trim() && !attachments.length));
  const sendLabel = !looksActive
    ? "Send message"
    : followUps === "steer" && canSteer(draft, attachments.length)
      ? "Steer message"
      : "Queue message";
  const settings = agent.settings ?? defaults;
  const dictationBase = useRef("");
  const wasDictating = useRef(false);
  const restoreDictationFocus = useRef(false);
  const dictation = useDictation(
    {
      onTranscript: (text) => setDraft(appendDictation(dictationBase.current, text)),
      onFinish: (text, action) => {
        const message = appendDictation(dictationBase.current, text);
        setDraft(message);
        // Send goes the normal way, steering or queueing behind a running turn; Edit leaves it.
        if (action === "send" && connected && !uncertain) void followUp({ message, attachments });
      },
      onCancel: () => setDraft(dictationBase.current),
    },
    visible,
    reachable,
    connection,
  );
  const canDictate =
    (compact || (dictation.supported && !dictation.preparing)) &&
    connected &&
    !busy &&
    !uncertain &&
    !attaching &&
    !configuring &&
    !deferred &&
    !!agent.threadId &&
    draft.length < 16000;
  // A phone's webview may offer no microphone (Android), and a machine may not transcribe. Then
  // the keyboard's own microphone is the way to dictate; iOS gives apps no way to start that one.
  const dictationHelp = !compact
    ? null
    : dictation.supported && typeof navigator.mediaDevices?.getUserMedia === "function"
      ? dictation.preparing
      : "Use the microphone on your phone’s keyboard to dictate. Review your message before sending.";
  const startDictation = (base = draft) => {
    dictationBase.current = base;
    dictation.start();
  };
  const showDictate = compact && !showStop && !draft.trim() && !attachments.length;
  useCommand(
    "start-dictation",
    visible && !compact && canDictate,
    () => {
      if (!dictation.active) startDictation();
    },
    () => !!form.current?.closest("[data-pane-id]")?.contains(document.activeElement),
  );
  useTextareaAutosize(textarea, draft, visible && !native && !dictation.active, expanded);
  // The dictated words were added at the end, so restore the caret and show the end.
  useLayoutEffect(() => {
    const el = textarea.current;
    if (wasDictating.current && !dictation.active) restoreDictationFocus.current = true;
    wasDictating.current = dictation.active;
    if (!visible || document.hidden || dictation.active) restoreDictationFocus.current = false;
    // Escape can cancel dictation while an interrupt temporarily disables the input. Keep the
    // focus request until it is editable, unless the user has moved to another control or pane.
    if (restoreDictationFocus.current && el && !el.disabled) {
      restoreDictationFocus.current = false;
      if (
        document.activeElement === document.body ||
        form.current?.contains(document.activeElement)
      ) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
        el.scrollTop = el.scrollHeight;
      }
    }
  }, [dictation.active, visible, connected, busy, uncertain, agent.threadId]);
  useComposerMotion(form, compact && !native, expanded);
  const configure = async (next: AgentSettings) => {
    if (!connection || !advanced) return;
    setConfiguring(true);
    setError(null);
    try {
      const result = await connection.requestAgent(
        {
          kind: "configure",
          sessionId: agent.id,
          settings: next,
          expectedRevision: agent.revision,
        },
        crypto.randomUUID(),
      );
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update agent settings");
    } finally {
      setConfiguring(false);
    }
  };
  const team = useContext(TeamContext);
  const assignment = useAssignment(agent);
  const send = async (input: Draft, queued: boolean, steering: boolean) => {
    if (!connection) throw new Error("Machine is disconnected");
    const next: ComposerAttempt = attempt ?? {
      source: queued ? queue.indexOf(input) : "composer",
      id: crypto.randomUUID(),
      draft: input,
      operation: {
        kind: steering
          ? ("steer" as const)
          : active && durableQueue
            ? ("queue-add" as const)
            : ("send" as const),
        turnId: agent.turnId ?? "",
        sessionId: agent.id,
        text: input.message,
        ...messageFiles(input.attachments),
      },
    };
    // In the order the chat lists them: inline files, then uploaded ones.
    const listed = [
      ...input.attachments.filter((file) => !isUpload(file)),
      ...input.attachments.filter(isUpload),
    ];
    rememberSentAttachments(
      agent.id,
      next.id,
      listed.map((file) => (isUpload(file) ? filePreview(file.id) : file)),
    );
    // Store the request ID and release the field together, before the first network wait.
    beginSend(next);
    if ((assignment.active || agent.botStart?.jobId) && team?.home.data?.botJobs) {
      try {
        await takeOverJob(agent, team.user, assignment.active);
        void assignment.index?.refresh();
      } catch {
        finishSend("rejected");
        throw new Error("Couldn’t pause the bot. Check the assignment and try again.");
      }
    }
    let result;
    try {
      result = await connection.requestAgent(next.operation, next.id);
    } catch (error) {
      finishSend("uncertain");
      throw error;
    }
    if (result.outcome.status === "error") {
      finishSend("rejected");
      throw new Error(result.outcome.message);
    }
    finishSend("accepted");
    // The machine has the files now; the bytes kept to upload them are no longer needed.
    for (const file of input.attachments) if (isUpload(file)) forgetFile(file.id);
  };
  // Claude Code's /mcp is an interactive menu, which a chat cannot show: sent, it only printed
  // "Use /mcp in the terminal", and nothing could be picked or signed in to. Here it opens the
  // chat's MCP servers instead, where each server's status and sign-in are.
  const [mcpOpen, setMcpOpen] = useState(false);
  const submit = async (
    input: Draft = { message: draft, attachments },
    queued = false,
    steering = false,
  ) => {
    if (isSending()) return;
    if (
      !queued &&
      input.message.trim() === "/mcp" &&
      !input.attachments.length &&
      agent.controls?.mcpStatus
    ) {
      setDraft("");
      setMcpOpen(true);
      return;
    }
    if (unsent(input.attachments)) {
      setError(
        input.attachments.some((file) => isUpload(file) && file.error)
          ? "Remove or retry the attachments that did not upload."
          : "Wait for the attachments to finish uploading.",
      );
      return;
    }
    const canSubmit = connected && !busy && !attaching && !configuring && !!agent.threadId;
    if (canSubmit && !queued && (input.message.trim() || input.attachments.length)) {
      onSend?.();
      if (!compact && !attempt) textarea.current?.focus();
    }
    return submitAgentInput({
      message: input.message,
      attachments: input.attachments,
      canSubmit,
      isAgentRunning: active && !durableQueue,
      forceSend: !!attempt || steering,
      queueMessage: (value) => {
        setQueue((q) => [...q, value]);
        setDraft("");
        setAttachments([]);
      },
      submitMessage: () => send(input, queued, steering),
      setSendError: setError,
    });
  };
  // Retry with the original receipt ID after the machine reconnects. Changing tabs also changes
  // whether the composer can submit, but the reader should still be able to choose how to recover.
  const wasReachable = useRef(reachable);
  useEffect(() => {
    const reconnected = reachable && !wasReachable.current;
    wasReachable.current = reachable;
    if (reconnected && connected && uncertain && attempt)
      void submit(attempt.draft, attempt.source !== "composer");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, reachable]);
  /**
   * Sends a message the way the Follow-ups setting says, or the other way when `alternate`
   * (⌘/Ctrl+Enter): into the running turn, or onto the queue. Messages that cannot steer queue.
   */
  const followUp = (input: Draft = { message: draft, attachments }, alternate = false) => {
    if (
      (agentStarting && (!!input.message.trim() || !!input.attachments.length)) ||
      (unsent(input.attachments) && !input.attachments.some((f) => isUpload(f) && f.error))
    ) {
      // What goes later is the draft as it is then, so keep the text this press carried.
      setDraft(input.message);
      setDeferred({ alternate });
      return Promise.resolve(undefined);
    }
    const message = input.message;
    return submit(
      { ...input, message },
      false,
      active &&
        (followUps === "steer") !== alternate &&
        canSteer(input.message, input.attachments.length),
    );
  };
  const welcome = useContext(WelcomePromptContext);
  const acceptWelcome = useEffectEvent(() => {
    if (!welcome || !welcome.claim()) return;
    if (
      welcome.send &&
      !hasConversation(agent) &&
      !agent.turnId &&
      (agentStarting || (agent.status === "idle" && agent.threadId)) &&
      !busy &&
      !attempt &&
      !draft &&
      !attachments.length &&
      !attaching &&
      !configuring
    ) {
      void followUp({ message: welcome.message, attachments: [] });
    } else {
      setDraft((prior) => (prior ? prior + "\n" + welcome.message : welcome.message));
    }
  });
  useEffect(() => {
    if (visible && connected && welcome?.sessionId === agent.id) acceptWelcome();
  }, [visible, connected, welcome, agent.id]);
  useEffect(() => {
    if (!deferred || ((waiting || agentStarting || !connected) && !failedUpload)) return;
    // The uploads settled or the agent started outside React (the machine answered); the wait
    // ends with them, once this chat can send again (its tab may be in the background).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDeferred(null);
    if (!failedUpload) void followUp(undefined, deferred.alternate);
    // Runs when the uploads settle; followUp reads the composer as it is then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deferred, waiting, agentStarting, connected, failedUpload]);
  // Escape hides the list for the exact draft it was pressed on; typing brings it back.
  const [slashDismissed, setSlashDismissed] = useState<string | null>(null);
  const [slashActive, setSlashActive] = useState(0);
  const slashTyped = slashQuery(draft);
  const slashCommands =
    slashTyped === null ||
    native ||
    dictation.active ||
    slashDismissed === draft ||
    !connected ||
    busy ||
    uncertain ||
    !agent.threadId
      ? []
      : matchCommands(agent.controls?.commands ?? [], slashTyped);
  const slashIndex = Math.min(slashActive, slashCommands.length - 1);
  const chooseCommand = (command: AgentCommand, complete = false) => {
    setSlashActive(0);
    if (complete || needsArguments(command)) {
      setDraft(`/${command.name} `);
      textarea.current?.focus();
    } else void submit({ message: `/${command.name}`, attachments });
  };
  // Check the latest delivery state without retrying a failed send just because busy cleared.
  const deliverQueued = useEffectEvent((entry: Draft) => {
    if (!busy && !uncertain) void submit(entry, true);
  });
  const queueHead = queue[0];
  useEffect(() => {
    if (durableQueue || active || !queueHead || !connected) return;
    // The machine became idle. Start delivery and record its request ID before another send.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    deliverQueued(queueHead);
  }, [active, queueHead, connected, durableQueue]);
  const queueAction = async (operation: AgentOperation) => {
    try {
      if (!connection) throw new Error("Machine is disconnected");
      const result = await connection.requestAgent(operation, crypto.randomUUID());
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not update the queue");
    }
  };
  /**
   * Attaches files to upload: each starts uploading at once (see the effect below), and one too
   * large is refused on its own. Images are shrunk only past what an agent takes as an image.
   */
  const addUploads = async (files: File[]) => {
    const refused: string[] = [];
    const added: UploadAttachment[] = [];
    // Only a sanity bound, so one message cannot be made enormous.
    const room = MAX_MESSAGE_ATTACHMENTS - attachments.length;
    if (files.length > room) {
      refused.push(`A message can carry up to ${MAX_MESSAGE_ATTACHMENTS} files.`);
      files = files.slice(0, Math.max(0, room));
    }
    for (const original of files) {
      const file = await fitImageFile(original, MAX_AGENT_IMAGE_BYTES).catch(() => original);
      if (file.size > MAX_UPLOAD_BYTES) {
        refused.push(`${original.name} is larger than ${UPLOAD_LIMIT}.`);
        continue;
      }
      const id = crypto.randomUUID();
      await keepFile(id, file);
      const mime = file.type || "application/octet-stream";
      added.push({ id, name: file.name, mime, size: file.size, upload: null });
    }
    if (added.length) setAttachments((value) => [...value, ...added]);
    if (refused.length) setError(refused.join(" "));
  };
  const attachFiles = async (load: () => Promise<File[]>) => {
    if (attaching || !advanced) return;
    setAttaching(true);
    setReading(1);
    setError(null);
    try {
      const files = await load();
      setReading(files.length);
      if (uploads) return await addUploads(files);
      if (attachments.length + files.length > 3)
        throw new Error(`Attach up to three files per message. ${UPDATE_FOR_MORE}`);
      const incoming: AgentAttachment[] = [];
      for (const original of files) {
        const file = await fitImageFile(original);
        if (file.size > ATTACHMENT_LIMIT_BYTES)
          throw new Error(`${file.name} is larger than 1 MB. ${UPDATE_FOR_MORE}`);
        const data = await fileBase64(file);
        incoming.push({ name: file.name, mime: file.type || "application/octet-stream", data });
      }
      setAttachments((value) => [...value, ...incoming].slice(0, 3));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not attach files");
    } finally {
      setAttaching(false);
      setReading(0);
    }
  };
  const settleUpload = (id: string, outcome: UploadOutcome) => {
    if ("interrupted" in outcome) return;
    setAttachments((list) =>
      list.map((file) =>
        !isUpload(file) || file.id !== id
          ? file
          : "upload" in outcome
            ? { id, name: file.name, mime: file.mime, size: file.size, upload: outcome.upload }
            : { ...file, error: outcome.error },
      ),
    );
  };
  // Uploads attached files, and starts again those a dropped connection or a closed composer
  // stopped. One whose bytes are gone (the app reloaded) has to be attached again.
  const uploadsVersion = useUploadsVersion();
  useEffect(() => {
    if (!connection?.uploads || !reachable) return;
    for (const file of attachments) {
      if (!isUpload(file) || file.upload || file.error || uploading(file.id)) continue;
      if (hasFile(file.id))
        startUpload(connection, file, (outcome) => settleUpload(file.id, outcome));
      else settleUpload(file.id, { error: "Attach this file again." });
    }
    // settleUpload only writes to the draft store, which is the same for this agent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, uploads, reachable, attachments, uploadsVersion]);
  const shown = useRef(attachments);
  useEffect(() => {
    shown.current = attachments;
  }, [attachments]);
  useEffect(
    () => () => {
      // Closing the composer stops its uploads; the draft keeps the files, to upload on return.
      for (const file of shown.current) if (isUpload(file) && !file.upload) stopUpload(file.id);
    },
    [],
  );
  const removeAttachment = (index: number) => {
    const removed = attachments[index];
    setAttachments((list) => list.filter((_, i) => i !== index));
    if (!removed || !isUpload(removed)) return;
    forgetFile(removed.id);
    // An uploaded file nothing will send is removed from the machine now, not days later.
    if (removed.upload && connection?.uploads)
      void connection
        .requestUpload({ kind: "cancel", uploadId: removed.upload.uploadId }, crypto.randomUUID())
        .catch(() => undefined);
  };
  const retryUpload = (id: string) =>
    setAttachments((list) =>
      list.map((file) =>
        isUpload(file) && file.id === id
          ? { id, name: file.name, mime: file.mime, size: file.size, upload: null }
          : file,
      ),
    );
  const addFiles = (files: FileList | File[]) => attachFiles(async () => Array.from(files));
  // Only when the paste event carried nothing: see readClipboardImage for why.
  const pasteNativeImage = () =>
    attachFiles(async () => {
      const image = await readClipboardImage();
      return image
        ? [
            await fitImage(
              image,
              "Pasted image",
              uploads ? MAX_AGENT_IMAGE_BYTES : ATTACHMENT_LIMIT_BYTES,
            ),
          ]
        : [];
    });
  // A phone's text field offers no Paste for an image, so the composer does while the clipboard
  // holds one (see readClipboardImage in the mobile platform). Checked as it opens and on return.
  const [clipboardImage, setClipboardImage] = useState(false);
  useEffect(() => {
    // iOS's own composer offers Paste Image in its attach sheet.
    if (!compact || native || !expanded) return;
    let live = true;
    const check = () =>
      void clipboardHasImage().then(
        (has) => live && setClipboardImage(has),
        () => undefined,
      );
    check();
    window.addEventListener("concors-foreground", check);
    return () => {
      live = false;
      window.removeEventListener("concors-foreground", check);
    };
  }, [compact, native, expanded]);
  const nativeModels = useAgentModelSelection(
    agent,
    (model) =>
      void configure({ ...settings, model, effort: null, serviceTier: null, features: {} }),
    native && !!advanced && connected && !busy,
  );
  const [nativeProviderPage, setNativeProviderPage] = useState<AgentProviderId | undefined>(
    agent.provider,
  );
  useEffect(() => {
    if (native && connected) void nativeModels.load();
    // Preload the catalog so the native picker can display it immediately.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [native, connected, agent.id]);
  const planUsage = usePlanUsage(agent.provider);
  const nativeProvider = nativeModels.providers.find(
    (provider) => provider.id === nativeProviderPage,
  );
  const nativeProviderLabel = nativeProvider
    ? (nativeProvider.label ?? agentProviderName(nativeProvider.id))
    : "";
  const nativeMenu = useModelMenuActions(agent, nativeModels.providers, nativeModels.choose);
  const nativeUpdate = useProviderUpdate(
    nativeProvider?.id ?? agent.provider,
    nativeProviderLabel,
    nativeProvider?.version,
  );
  const nativeGuide = nativeProvider
    ? providerPresets.find((preset) => preset.id === nativeMenu.engineOf(nativeProvider.id))
        ?.installLink
    : undefined;
  const effortModel = findAgentModel(nativeModels.currentModels, nativeModels.selection.value);
  const controlsDisabled = !advanced || !connected || busy || configuring;
  // Same conditions as the attach button; while they fail, the window refuses the drop.
  const canDrop =
    !!advanced &&
    connected &&
    !busy &&
    !attaching &&
    !uncertain &&
    !deferred &&
    !dictation.active &&
    !native;
  // A path named from the file tree, by its menu or by dragging a row here.
  const canInsert = writable && !uncertain && !deferred && !dictation.active && !!agent.threadId;
  const insertPaths = (directory: string, paths: readonly string[]) => {
    const names = paths
      .map((path) => (agent.directory === directory ? path : `${directory}/${path}`))
      .map((path) => (/\s/.test(path) ? `"${path}"` : path))
      .join(" ");
    setDraft((prior) => `${prior}${!prior || /\s$/.test(prior) ? "" : " "}${names} `);
    requestAnimationFrame(() => textarea.current?.focus());
  };
  useChatInsert(form, agent.projectId, visible, canInsert, insertPaths);
  const dropArea = useFileDrop(form, canDrop, (data) => {
    const { files, folders } = droppedFiles(data);
    if (files.length) void addFiles(files);
    else if (folders) setError("Folders cannot be attached. Drop the files inside instead.");
  });
  const pathArea = useFileDrop(
    form,
    canInsert,
    (data) => {
      const dragged = readDraggedFiles(data);
      if (dragged) insertPaths(dragged.directory, dragged.paths);
    },
    "paths",
  );
  // One value for the textarea, collapsed or expanded, and the native composer.
  // Said where the person is about to type: sending waits, the draft does not.
  const prompt = !reachable
    ? "Reconnecting…"
    : looksActive
      ? followUps === "steer" && canSteer("steer", 0)
        ? "Steer the current turn…"
        : "Add a follow-up to the queue…"
      : (placeholder ?? "Reply…");
  useNativeSurface(
    nativeField,
    {
      kind: "composer",
      aside,
      slim,
      draft,
      editAck,
      expanded,
      editable: writable && !uncertain && !deferred && (!!agent.threadId || agentStarting),
      placeholder: prompt,
      active: looksActive,
      canSend:
        connected &&
        !attaching &&
        !failedUpload &&
        !deferred &&
        !busy &&
        !configuring &&
        !uncertain &&
        (!!agent.threadId || agentStarting),
      canStop: connected && !!agent.turnId && !agent.turnId.startsWith("pending:"),
      canDictate,
      hasAttachments: !!attachments.length,
      attachEnabled: !!advanced && connected && !busy && !attaching && !uncertain,
      uploads,
      controls: nativeComposerControls({
        agent,
        settings,
        effortModel,
        disabled: controlsDisabled,
        modeDisabled: agentStarting,
        modelDisabled: controlsDisabled || agent.status === "starting" || nativeModels.switching,
        providers: nativeModels.providers,
        page: nativeProvider,
        selection: nativeModels.selection,
        footer: nativeProvider
          ? modelMenuFooter({
              provider: nativeProvider,
              version: nativeUpdate.version,
              error: nativeUpdate.error,
              guide: nativeGuide,
              account: nativeMenu.accounts[nativeProvider.id],
              accountName: accountName(
                nativeMenu.engineOf(nativeProvider.id),
                nativeProviderLabel,
                nativeProvider.id,
              ),
            })
          : [],
      }),
      mention: false,
      dictationHelp,
      usage: usageView(agent, planUsage),
      billing: billingView(agent.controls?.billing),
    },
    (event) => {
      if (event.kind === "text") {
        if (
          writable &&
          !uncertain &&
          !deferred &&
          (agent.threadId || agentStarting) &&
          event.sequence > nativeEditSequence.current
        ) {
          nativeEditSequence.current = event.sequence;
          setDraft(event.text);
          setEditAck(event.sequence);
        }
      } else if (event.kind === "focus") {
        setNativeExpanded(event.focused);
      } else if (event.kind === "height") setNativeHeight(event.height);
      else if (event.kind === "attachments") {
        if (!advanced || !connected || busy || attaching || uncertain) return;
        if (uploads)
          void addUploads(
            event.attachments.map(
              (file) => new File([fromBase64(file.data)], file.name, { type: file.mime }),
            ),
          ).catch((cause: unknown) =>
            setError(cause instanceof Error ? cause.message : "Could not attach files"),
          );
        else if (attachments.length + event.attachments.length > 3)
          setError(`Attach up to three files per message. ${UPDATE_FOR_MORE}`);
        else if (!event.attachments.every((file) => AgentAttachmentSchema.safeParse(file).success))
          setError(`Each file can be at most 1 MB. ${UPDATE_FOR_MORE}`);
        else setAttachments((value) => [...value, ...event.attachments].slice(0, 3));
      } else if (event.kind === "press") {
        // A native control takes its tap itself, so the pane hears of it here: pressing one in
        // the composer beside the selected pane selects this one, as a touch on the page does.
        if (aside)
          nativeField.current?.dispatchEvent(new CustomEvent(PANE_TOUCH_EVENT, { bubbles: true }));
        if (event.control === "send") {
          // Carry the native field's current value: a final keystroke can race a React render.
          if (!uncertain) void followUp({ message: event.text ?? draft, attachments });
        } else if (event.control === "stop") {
          if (connected && agent.turnId && !agent.turnId.startsWith("pending:")) onInterrupt();
        } else if (event.control === "dictate") {
          if (canDictate && !dictationHelp) {
            // The recording replaces the field, which takes the keyboard with it.
            setNativeExpanded(false);
            startDictation(event.text ?? draft);
          }
        } else if (event.control === "context" || event.control === "context-refresh") {
          // Like the desktop popover: plan usage is read while the sheet is open, not before.
          planUsage.refresh(agent.id, event.control === "context-refresh");
        } else if (event.control === "model-open") {
          // Like the desktop menu: it opens on the current provider, and asks then if it's signed in.
          setNativeProviderPage(agent.provider);
          void nativeModels.load();
          nativeMenu.readAccount(agent.provider);
        } else if (!controlsDisabled) {
          const value = event.value ?? "";
          if (event.control === "model:providers") {
            // Back on the sheet's first page, this shows the provider's models; only choosing one
            // of them switches.
            const provider = nativeModels.providers.find(
              (entry) => entry.id === value && !entry.error,
            );
            if (provider) {
              setNativeProviderPage(provider.id);
              void nativeModels.load(provider.id);
              nativeMenu.readAccount(provider.id);
            }
          } else if (event.control === "model" || event.control === "model:older") {
            if (value === "__update__" && nativeProvider) {
              if (nativeUpdate.version?.updateCommand) void nativeUpdate.update();
              else if (nativeGuide) void openExternal(nativeGuide).catch(() => undefined);
            } else if (value === "__connect__" && nativeProvider) {
              nativeMenu.connect({
                id: nativeProvider.id,
                label: nativeProviderLabel,
                engine: nativeMenu.engineOf(nativeProvider.id),
              });
            } else if (
              nativeProvider &&
              (!value || nativeProvider.models.some((model) => model.id === value))
            ) {
              nativeMenu.choose(value, nativeProvider.id);
            }
          } else if (
            event.control === "effort" &&
            (!value || effortModel?.efforts?.includes(value))
          )
            void configure({ ...settings, effort: value || null });
          else if (
            event.control === "mode" &&
            (agent.engine ?? agent.provider) === "codex" &&
            ["default", "auto-review", "full-access"].includes(value)
          )
            void configure({ ...settings, mode: value as AgentSettings["mode"] });
          else if (
            event.control === "mode" &&
            !agentStarting &&
            agent.controls?.modes.some((m) => m.id === value)
          )
            void configure({ ...settings, nativeMode: value });
          else if (
            event.control === "options" ||
            event.control === "speed" ||
            event.control.startsWith("feature:")
          ) {
            if (value.startsWith("feature:")) {
              const [id, next] = JSON.parse(value.slice(8)) as [string, boolean | string];
              if (agent.controls?.features.some((f) => f.id === id))
                void configure({ ...settings, features: { ...settings.features, [id]: next } });
              return;
            }
            if (value === "plan" && agent.supportsPlan)
              void configure({ ...settings, planMode: !settings.planMode });
            else if (
              value.startsWith("speed:") &&
              (!value.slice(6) ||
                effortModel?.serviceTiers?.some((tier) => tier.id === value.slice(6)))
            )
              void configure({ ...settings, serviceTier: value.slice(6) || null });
          }
        }
      }
    },
  );
  const extraControls = (
    <>
      {agent.supportsPlan && (
        <ControlTooltip
          text={`Plan mode${settings.planMode ? " (on)" : ""}: explore and plan with read-only access`}
        >
          <button
            type="button"
            aria-label="Plan mode"
            aria-pressed={!!settings.planMode}
            className={`agent-control ${settings.planMode ? "bg-primary/10 text-primary!" : ""}`}
            disabled={!connected || busy || configuring}
            onClick={() => void configure({ ...settings, planMode: !settings.planMode })}
          >
            <ListTodo className="size-ds-icon-sm" />
          </button>
        </ControlTooltip>
      )}
      {(agent.engine ?? agent.provider) === "codex" && !!effortModel?.serviceTiers?.length && (
        <ControlPicker
          label="Speed"
          showValue={!!compact}
          value={settings.serviceTier ?? ""}
          icon={
            <Zap
              className={`size-ds-icon-sm ${settings.serviceTier ? "text-status-warning-mark" : ""}`}
            />
          }
          disabled={!connected || busy || configuring}
          options={[
            { id: "", label: "Default speed", icon: <Zap className="size-ds-icon-sm" /> },
            ...effortModel.serviceTiers.map((tier) => ({
              ...tier,
              icon: <Zap className="size-ds-icon-sm" />,
            })),
          ]}
          onSelect={(serviceTier) =>
            void configure({ ...settings, serviceTier: serviceTier || null })
          }
        />
      )}
    </>
  );
  const settingControls = (
    <>
      {!!effortModel?.efforts.length && (
        <ControlPicker
          label="Thinking effort"
          showValue
          value={settings.effort ?? ""}
          icon={<Brain className="size-ds-icon-sm" />}
          disabled={!advanced || !connected || busy || configuring}
          options={[
            {
              id: "",
              label: `Default (${effortModel?.defaultEffort ?? "automatic"})`,
              icon: <Brain className="size-ds-icon-sm" />,
            },
            ...(effortModel?.efforts ?? []).map((effort) => ({
              id: effort,
              label: effortName(effort),
              icon: <Brain className="size-ds-icon-sm" />,
            })),
          ]}
          onSelect={(effort) => void configure({ ...settings, effort: effort || null })}
        />
      )}
      <AgentModePicker
        agent={agent}
        disabled={controlsDisabled || agentStarting}
        onSelect={(nativeMode) => void configure({ ...settings, nativeMode })}
      />
      {(agent.controls?.features ?? []).map((feature) =>
        feature.id === "fast_mode" ? (
          <FastModeToggle
            key={feature.id}
            on={(settings.features?.[feature.id] ?? feature.value) === true}
            showLabel={!compact}
            disabled={controlsDisabled}
            onToggle={() =>
              void configure({
                ...settings,
                features: {
                  ...settings.features,
                  [feature.id]: (settings.features?.[feature.id] ?? feature.value) !== true,
                },
              })
            }
          />
        ) : (
          <ControlPicker
            key={feature.id}
            label={feature.label}
            showValue
            value={String(settings.features?.[feature.id] ?? feature.value)}
            icon={<SlidersHorizontal className="size-ds-icon-sm" />}
            searchable={!!feature.options}
            disabled={controlsDisabled}
            options={
              feature.options ?? [
                { id: "true", label: "On" },
                { id: "false", label: "Off" },
              ]
            }
            onSelect={(value) =>
              void configure({
                ...settings,
                features: {
                  ...settings.features,
                  [feature.id]: feature.options ? value : value === "true",
                },
              })
            }
          />
        ),
      )}
      {(agent.engine ?? agent.provider) === "codex" && (
        <ControlPicker
          label="Permission mode"
          shortcut="Shift+Tab"
          showValue
          value={settings.mode}
          icon={
            settings.mode === "auto-review" ? (
              <ShieldCheck className="size-ds-icon-sm" />
            ) : settings.mode === "full-access" ? (
              <ShieldOff className="size-ds-icon-sm text-status-warning-mark" />
            ) : (
              <Shield className="size-ds-icon-sm" />
            )
          }
          disabled={!advanced || !connected || busy || configuring}
          options={[
            ...codexPermissionModes.map((mode) => ({
              ...mode,
              icon:
                mode.id === "auto-review" ? (
                  <ShieldCheck className="size-ds-icon-sm" />
                ) : mode.id === "full-access" ? (
                  <ShieldOff className="size-ds-icon-sm text-status-warning-mark" />
                ) : (
                  <Shield className="size-ds-icon-sm" />
                ),
            })),
          ]}
          onSelect={(mode) => void configure({ ...settings, mode: mode as AgentSettings["mode"] })}
        />
      )}
    </>
  );
  const microphone = (primary = false) => (
    <ControlTooltip
      text={
        compact
          ? (dictationHelp ?? "Dictate a message")
          : (dictation.preparing ??
            (dictation.supported
              ? "Dictate a message"
              : "Dictation is not supported by this browser."))
      }
      shortcut={
        !compact && shortcutLabel("start-dictation") !== "Unassigned"
          ? shortcutLabel("start-dictation")
          : undefined
      }
    >
      <button
        type="button"
        aria-label="Start dictation"
        disabled={!canDictate}
        onClick={() => {
          if (dictationHelp) {
            textarea.current?.focus();
            setKeyboardHelp((value) => !value);
          } else {
            startDictation();
          }
        }}
        className={
          primary
            ? "rounded-lg bg-primary p-2 text-primary-foreground disabled:opacity-30"
            : "agent-control text-muted-foreground hover:bg-muted"
        }
      >
        <Mic className="size-ds-icon-sm" />
      </button>
    </ControlTooltip>
  );
  const utilityControls = (
    <>
      <BillingBadge agent={agent} />
      <ContextMeter agent={agent} />
      {!showDictate && microphone()}
    </>
  );
  const durableRows = agent.queue?.map((entry, i, all) => (
    <div
      key={entry.id}
      // On desktop the rows share the dock's surface; the phone draws each as its own card.
      className={`mobile-queue-row flex items-center gap-2 text-xs ${compact ? "rounded-lg border bg-muted/50 px-3 py-2" : "py-ds-1"}`}
    >
      <span className="text-muted-foreground">Queued</span>
      <span className="min-w-0 flex-1 truncate">
        {/* A bot's instruction shows as the host's note, as it does once sent. */}
        {botInstruction(entry.text)?.note ||
          entry.text ||
          entry.attachments.map((a) => a.name).join(", ")}
      </span>
      {compact && <QueuePosition index={i} count={all.length} />}
      {queueSteer && canSteer(entry.text, entry.attachments.length) && (
        <SidebarTooltip
          place="above"
          content="Send it into the current turn now instead of after it"
        >
          <button
            type="button"
            className="mobile-tap-target text-primary"
            disabled={!connected}
            onClick={() =>
              void queueAction({
                kind: "queue-steer",
                sessionId: agent.id,
                id: entry.id,
                turnId: agent.turnId ?? "",
              })
            }
          >
            Steer
          </button>
        </SidebarTooltip>
      )}
      <button
        type="button"
        aria-label="Remove queued message"
        className="mobile-tap-target flex items-center justify-center"
        disabled={!connected}
        onClick={() =>
          void queueAction({ kind: "queue-remove", sessionId: agent.id, id: entry.id })
        }
      >
        <X className="size-ds-icon-xs" />
      </button>
    </div>
  ));
  const stopButton = (
    <ControlTooltip text="Stop agent" shortcut="Esc">
      <button
        type="button"
        aria-label="Interrupt agent"
        disabled={!connected || !agent.turnId || agent.turnId.startsWith("pending:")}
        onClick={onInterrupt}
        // A phone's composer has one button whose work changes, so Stop is filled like Send
        // there, as the native composer draws it.
        className={
          compact
            ? "rounded-lg bg-primary p-2 text-primary-foreground disabled:bg-surface-disabled disabled:text-fg-disabled"
            : "rounded-lg border p-2"
        }
      >
        <Square className="size-ds-icon-sm" />
      </button>
    </ControlTooltip>
  );
  // Keep the tooltip anchored while the send button is disabled between turns.
  const sendDisabled =
    !connected ||
    attaching ||
    !!failedUpload ||
    !!deferred ||
    busy ||
    configuring ||
    uncertain ||
    (!draft.trim() && !attachments.length) ||
    (!agent.threadId && !agentStarting);
  const sendButton = (
    <ControlTooltip
      disabled={sendDisabled}
      text={
        failedUpload
          ? "Remove or retry the attachments that did not upload"
          : waiting
            ? `${sendLabel} once the attachments finish uploading`
            : agentStarting
              ? `${sendLabel} once ${agentProviderName(agent.provider)} is ready`
              : sendLabel
      }
      shortcut={compact ? `${MOD_KEY}+Enter` : "Enter"}
    >
      <button
        type="submit"
        aria-label={sendLabel}
        disabled={sendDisabled}
        className="rounded-lg bg-primary p-2 text-primary-foreground disabled:bg-surface-disabled disabled:text-fg-disabled"
      >
        {busy || deferred ? (
          <LoaderCircle className="size-ds-icon-sm animate-spin" />
        ) : (
          <ArrowUp className="size-ds-icon-sm" />
        )}
      </button>
    </ControlTooltip>
  );
  // A message on its way into the queue is shown with the queue, which a question moves above itself.
  const queuing = busy &&
    attempt?.operation.kind === "queue-add" &&
    !agent.queue?.some((entry) => entry.id === attempt.id) && (
      <p role="status" className="truncate text-xs text-muted-foreground">
        Queuing… {draftLabel(attempt.draft)}
      </p>
    );
  const queued = (
    <>
      {queueHost && queuing}
      {durableQueue && !!agent.queue?.length && (
        <div
          data-composer-queue
          className={
            compact
              ? "space-y-2"
              : "max-h-28 overflow-y-auto rounded-ds-md bg-surface-raised px-ds-3 py-ds-1"
          }
        >
          <div
            className={`flex items-center justify-between text-xs text-muted-foreground ${compact ? "" : "py-ds-1"}`}
          >
            <span>{agent.queuePaused ? "Queue paused" : "Follow-ups run on this machine"}</span>
            <button
              type="button"
              disabled={!connected}
              onClick={() =>
                void queueAction({
                  kind: "queue-pause",
                  sessionId: agent.id,
                  paused: !agent.queuePaused,
                })
              }
            >
              {agent.queuePaused ? "Resume queue" : "Pause queue"}
            </button>
          </div>
          {/* The phone shows its rows one at a time, under the status line, in a list of their own. */}
          {compact ? <div className="mobile-queue-list">{durableRows}</div> : durableRows}
        </div>
      )}
      {!durableQueue && !!queue.length && (
        <div data-composer-queue className={compact ? "mobile-queue-list" : "space-y-2"}>
          {queue.map((entry, i) => (
            <div
              key={i}
              className="mobile-queue-row flex items-center gap-2 rounded-lg border bg-muted/50 px-3 py-2 text-xs"
            >
              <span className="text-muted-foreground">Queued</span>
              <span className="min-w-0 flex-1 truncate">
                {entry.message || entry.attachments.map((a) => a.name).join(", ")}
              </span>
              {compact && <QueuePosition index={i} count={queue.length} />}
              {!active && !busy && !uncertain && (
                <button
                  type="button"
                  className="mobile-tap-target text-primary"
                  onClick={() => void submit(entry, true)}
                >
                  Send now
                </button>
              )}
              {steerShown &&
                !busy &&
                !uncertain &&
                canSteer(entry.message, entry.attachments.length) && (
                  <SidebarTooltip
                    place="above"
                    content="Send it into the current turn now instead of after it"
                  >
                    <button
                      type="button"
                      className="mobile-tap-target text-primary"
                      disabled={!connected}
                      onClick={() => void submit(entry, true, true)}
                    >
                      Steer
                    </button>
                  </SidebarTooltip>
                )}
              <button
                type="button"
                aria-label="Remove queued message"
                className="mobile-tap-target flex items-center justify-center"
                disabled={busy || uncertain}
                onClick={() => setQueue((q) => q.filter((_, index) => index !== i))}
              >
                <X className="size-ds-icon-xs" />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
  return (
    <ComposerSurfaceContext value={owner}>
      <div className="space-y-2">
        {queueHost ? createPortal(queued, queueHost) : queued}
        {!dictation.active && !compact && active && canSteer(draft, attachments.length) && (
          <p data-follow-up-hint className="px-2 text-xs text-muted-foreground">
            {followUps === "steer"
              ? "Enter steers the current turn. "
              : "Enter queues it for after this turn. "}
            <ShortcutKeys text={`${MOD_KEY}+Enter`} plain />
            {followUps === "steer" ? " queues it for after" : " steers the current turn"}
          </p>
        )}
        {(error || dictation.error || nativeModels.error || failedUpload) && (
          <p role="alert" className="text-xs text-destructive">
            {error ??
              dictation.error ??
              nativeModels.error ??
              (failedUpload && `${failedUpload.name}: ${failedUpload.error}`)}
          </p>
        )}
        {deferred && (
          <div data-composer-deferred className="flex items-center gap-2 text-xs">
            <span role="status">
              {agentStarting
                ? `Sending once ${agentProviderName(agent.provider)} is ready…`
                : waiting
                  ? "Sending once the attachments finish uploading…"
                  : "Sending…"}
            </span>
            <button className="text-primary" onClick={() => setDeferred(null)}>
              Don’t send yet
            </button>
          </div>
        )}
        {!queueHost && queuing}
        {!!recovered.length && (
          <div className="max-h-28 space-y-2 overflow-y-auto">
            {recovered.map((input, index) => (
              <div key={index} className="flex items-center gap-2 text-xs">
                <span className="min-w-0 flex-1 truncate">Unsent: {draftLabel(input)}</span>
                <button
                  type="button"
                  className="text-primary"
                  disabled={
                    busy || uncertain || attaching || waiting || !!deferred || dictation.active
                  }
                  onClick={() => {
                    restoreDraft(index);
                    setError(null);
                    textarea.current?.focus();
                  }}
                >
                  {draft || attachments.length ? "Swap drafts" : "Restore draft"}
                </button>
              </div>
            ))}
          </div>
        )}
        {uncertain && attempt && (
          <div data-composer-delivery className="flex items-center gap-2 text-xs">
            <span>Your message may not have arrived.</span>
            {!showAttempt && (
              <span className="min-w-0 flex-1 truncate">{draftLabel(attempt.draft)}</span>
            )}
            <button
              className="text-primary"
              onClick={() => void submit(attempt.draft, attempt.source !== "composer")}
            >
              Send again
            </button>
            {/* Without this, a retry that keeps failing would leave the message locked for good. */}
            <button
              className="text-primary"
              onClick={() => {
                finishSend("rejected");
                setError(null);
              }}
            >
              {attempt.source === "composer" && !showAttempt ? "Keep both drafts" : "Edit message"}
            </button>
          </div>
        )}
        <form
          ref={form}
          data-native-composer={native || undefined}
          data-aside={aside || undefined}
          data-composer-surface={owner}
          data-new-chat-starting={preparing || undefined}
          data-expanded={compact ? expanded : undefined}
          onSubmit={(e) => {
            e.preventDefault();
            if (!uncertain) {
              if (dictation.active) dictation.stop();
              else void followUp();
            }
          }}
          data-dropping={!!(dropArea || pathArea) || undefined}
          className={`relative rounded-2xl border bg-background p-2 shadow-sm focus-within:border-primary/40 data-[dropping]:border-primary ${compact ? "mobile-composer" : "agent-composer-form"}`}
        >
          {pathArea && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-(--ds-composer-radius) bg-background/90 text-sm font-medium text-fg-primary"
            >
              Drop to add the path
            </div>
          )}
          {dropArea &&
            createPortal(
              // Keep the original drop target under the pointer even on an immediate release.
              <div
                aria-hidden
                data-chat-drop
                className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-background/90 text-sm font-medium text-fg-primary ring-1 ring-focus ring-inset"
              >
                Drop files to attach
              </div>,
              dropArea,
            )}
          <Reveal show={attachments.length > 0 || reading > 0}>
            <div
              data-composer-attachments
              className={
                compact
                  ? "flex flex-wrap gap-2 px-2 pt-1 pb-2"
                  : "flex flex-wrap gap-ds-2 overflow-y-auto pb-ds-2"
              }
            >
              <RevealList inline>
                {[
                  ...attachments.map((file, i) => (
                    <AttachmentChip
                      key={isUpload(file) ? file.id : i}
                      file={file}
                      compact={!!compact}
                      disabled={busy || uncertain}
                      onRemove={() => removeAttachment(i)}
                      {...(isUpload(file) && file.error && hasFile(file.id)
                        ? { onRetry: () => retryUpload(file.id) }
                        : {})}
                    />
                  )),
                  ...Array.from({ length: reading }, (_, i) => (
                    <div
                      key={`reading-${i}`}
                      role="status"
                      aria-label="Reading attachment"
                      data-composer-attachment-reading
                      className="flex size-ds-12 shrink-0 items-center justify-center rounded-lg border bg-muted/50 text-muted-foreground"
                    >
                      <LoaderCircle className="size-ds-icon-sm animate-spin" aria-hidden="true" />
                    </div>
                  )),
                ]}
              </RevealList>
            </div>
          </Reveal>
          {/* A draft covers the placeholder, so with one the wait for Send is said beside it. */}
          <Reveal show={!reachable && !!draft}>
            <p
              role="status"
              className={`pb-1 text-xs text-muted-foreground ${compact ? "px-3" : "px-2"}`}
            >
              Reconnecting…
            </p>
          </Reveal>
          {dictation.active ? (
            <DictationRecording
              state={dictation}
              onStop={dictation.stop}
              onCancel={dictation.cancel}
              canSend={
                connected && !busy && !uncertain && !attaching && !configuring && !!agent.threadId
              }
              queued={looksActive}
              levels={!compact}
            />
          ) : native ? (
            <>
              <div ref={nativeField} aria-hidden="true" style={{ height: nativeHeight }} />
              {nativeMenu.dialogs}
            </>
          ) : (
            <>
              <textarea
                ref={textarea}
                data-agent-composer
                aria-label={`Message ${agentProviderName(agent.provider)}`}
                placeholder={prompt}
                value={draft}
                rows={compact && expanded ? 2 : 1}
                onFocus={compact ? expand : undefined}
                onClick={compact ? expand : undefined}
                enterKeyHint={compact ? "enter" : "send"}
                maxLength={16000}
                disabled={!writable || uncertain || (!agent.threadId && !agentStarting)}
                // Read-only, not disabled, so focus stays here for Escape and for typing after.
                readOnly={!!deferred}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setSlashActive(0);
                  dictation.dismissError();
                }}
                onPaste={(e) => {
                  if (deferred) return;
                  if (e.clipboardData.files.length) {
                    e.preventDefault();
                    void addFiles(e.clipboardData.files);
                    // A web view can paste an image as no text and no file: read it natively.
                  } else if (!e.clipboardData.getData("text/plain")) void pasteNativeImage();
                }}
                onKeyDown={(e) => {
                  if (deferred) {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      setDeferred(null);
                    } else if (e.key === "Enter") e.preventDefault();
                    return;
                  }
                  const command = slashCommands[slashIndex];
                  if (command && !e.nativeEvent.isComposing) {
                    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                      e.preventDefault();
                      // The list stacks upward from the best match, so Up reaches further ones.
                      const step = e.key === "ArrowUp" ? 1 : -1;
                      setSlashActive(
                        (slashIndex + step + slashCommands.length) % slashCommands.length,
                      );
                      return;
                    }
                    if ((e.key === "Enter" && !e.shiftKey) || (e.key === "Tab" && !e.shiftKey)) {
                      e.preventDefault();
                      if (!uncertain) chooseCommand(command, e.key === "Tab");
                      return;
                    }
                    if (e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      setSlashDismissed(draft);
                      return;
                    }
                  }
                  if (
                    (e.key === "ArrowUp" || e.key === "ArrowDown") &&
                    !e.shiftKey &&
                    !e.altKey &&
                    !e.metaKey &&
                    !e.ctrlKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    const field = e.currentTarget;
                    const step = recallStep({
                      key: e.key,
                      history,
                      recall,
                      // The box itself, not the draft store, which can trail a key just typed.
                      draft: field.value,
                      selectionStart: field.selectionStart,
                      selectionEnd: field.selectionEnd,
                    });
                    if (step) {
                      e.preventDefault();
                      setRecall(step.recall);
                      // Replacing a text box's value puts the caret at its end, as a shell does.
                      setDraft(step.draft);
                      return;
                    }
                  }
                  if (
                    e.key === "Tab" &&
                    e.shiftKey &&
                    !e.ctrlKey &&
                    !e.metaKey &&
                    !e.altKey &&
                    !e.nativeEvent.isComposing &&
                    !e.repeat &&
                    !configuring &&
                    advanced &&
                    (agent.engine ?? agent.provider) === "codex"
                  ) {
                    e.preventDefault();
                    const modes: AgentSettings["mode"][] = [
                      "default",
                      "auto-review",
                      "full-access",
                    ];
                    void configure({
                      ...settings,
                      mode: modes[(modes.indexOf(settings.mode) + 1) % modes.length] ?? "default",
                    });
                  }
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing &&
                    (!compact || e.metaKey || e.ctrlKey)
                  ) {
                    e.preventDefault();
                    // On a phone ⌘/Ctrl+Enter is how a keyboard sends at all, not the other way.
                    if (!uncertain) void followUp(undefined, !compact && (e.metaKey || e.ctrlKey));
                  }
                }}
                className={`agent-composer-input relative ${compact ? "max-h-48 min-h-16 px-3 py-3" : "max-h-[min(40cqh,26rem)] ds-composer-text"} block w-full resize-none bg-transparent outline-none ${preparing ? "" : "read-only:opacity-50 disabled:opacity-50"}`}
              />
              <div
                ref={toolbar}
                className={`flex items-center gap-1 ${compact ? "mobile-composer-toolbar px-1" : "agent-composer-toolbar"}`}
              >
                <input
                  ref={picker}
                  type="file"
                  multiple
                  className="hidden"
                  aria-label="Upload files"
                  onChange={(e) => {
                    if (e.target.files) void addFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                <div className={compact ? "contents" : "agent-composer-controls"}>
                  <ControlTooltip
                    text={
                      uploads
                        ? `Attach files: up to ${UPLOAD_LIMIT} each`
                        : "Attach files: up to three, 1 MB each"
                    }
                  >
                    <button
                      type="button"
                      aria-label="Attach files"
                      className="agent-control mobile-composer-attach"
                      disabled={
                        !advanced || !connected || busy || attaching || uncertain || !!deferred
                      }
                      onClick={() => picker.current?.click()}
                    >
                      <Plus className="size-ds-icon-sm" />
                    </button>
                  </ControlTooltip>
                  {compact && clipboardImage && (
                    <button
                      type="button"
                      aria-label="Paste image"
                      className="agent-control"
                      disabled={
                        !advanced || !connected || busy || attaching || uncertain || !!deferred
                      }
                      onClick={() => void pasteNativeImage()}
                    >
                      <ClipboardPaste className="size-ds-icon-sm" />
                    </button>
                  )}
                  <div
                    className={compact ? "mobile-composer-settings" : "contents"}
                    hidden={compact && !expanded}
                  >
                    <AgentModelPicker
                      agent={agent}
                      showValue={!compact}
                      disabled={controlsDisabled}
                      onSelect={(model) =>
                        void configure({
                          ...settings,
                          model,
                          effort: null,
                          serviceTier: null,
                          features: {},
                        })
                      }
                    />
                    {!compact && settingControls}
                    {!compact ? (
                      extraControls
                    ) : hasComposerOptions(agent, effortModel) ? (
                      <Popover.Root>
                        <ControlTooltip text="More options">
                          <Popover.Trigger
                            type="button"
                            className="agent-control"
                            aria-label="More composer options"
                          >
                            <SlidersHorizontal className="size-ds-icon-sm" />
                          </Popover.Trigger>
                        </ControlTooltip>
                        <Popover.Portal>
                          <Popover.Content
                            data-composer-surface={owner}
                            side="top"
                            align="start"
                            sideOffset={8}
                            collisionPadding={12}
                            className="mobile-composer-options"
                          >
                            <div className="mobile-composer-options-grid">
                              {settingControls}
                              {extraControls}
                            </div>
                          </Popover.Content>
                        </Popover.Portal>
                      </Popover.Root>
                    ) : null}
                  </div>
                </div>
                {/* Utilities and the primary action stay together when a narrow pane wraps the row. */}
                <div className={compact ? "mobile-composer-trailing" : "contents"}>
                  {compact && (
                    <div className="mobile-composer-utilities" hidden={!expanded}>
                      {utilityControls}
                    </div>
                  )}
                  <div className="mobile-composer-primary ml-auto flex shrink-0 items-center gap-1">
                    {!compact && <div className="agent-composer-utilities">{utilityControls}</div>}
                    {compact ? (
                      // One button, whose work changes: the old one fades into the new.
                      <CrossFade id={showStop ? "stop" : showDictate ? "dictate" : "send"}>
                        {showStop ? stopButton : showDictate ? microphone(true) : sendButton}
                      </CrossFade>
                    ) : (
                      <>
                        <RevealInline show={showStop}>{stopButton}</RevealInline>
                        {sendButton}
                      </>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </form>
        <SlashCommandMenu
          anchor={form}
          commands={slashCommands}
          active={slashIndex}
          surface={owner}
          onActive={setSlashActive}
          onChoose={(command) => chooseCommand(command)}
          onDismiss={() => setSlashDismissed(draft)}
        />
        {compact && expanded && keyboardHelp && dictationHelp && (
          <p role="status" className="px-2 text-xs text-muted-foreground">
            {dictationHelp}
          </p>
        )}
        {/* The shell delays connection notices across a brief foreground reconnect. */}
        {compact && configuring && (
          <p role="status" className="px-2 text-xs text-muted-foreground">
            Updating agent settings…
          </p>
        )}
      </div>
      {mcpOpen && <McpStatusDialog agent={agent} open={mcpOpen} onOpenChange={setMcpOpen} />}
    </ComposerSurfaceContext>
  );
}

/** Dropped folders arrive as empty files that cannot be read, so they are left out and counted. */
function droppedFiles(data: DataTransfer) {
  const files: File[] = [];
  let folders = 0;
  for (const item of Array.from(data.items)) {
    if (item.kind !== "file") continue;
    if (item.webkitGetAsEntry()?.isDirectory) folders++;
    else {
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  return { files, folders };
}

/** A file the native picker read, as bytes again, to upload like any other. */
function fromBase64(data: string): Uint8Array<ArrayBuffer> {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * An attached file in the composer: the image itself when there is one to show, otherwise its
 * name. An uploading file shows how much of it the machine has; one that failed offers a retry
 * when its bytes are still here. Removing it stops its upload.
 */
function AttachmentChip({
  file,
  compact,
  disabled,
  onRemove,
  onRetry,
}: {
  file: DraftAttachment;
  compact: boolean;
  disabled: boolean;
  onRemove: () => void;
  onRetry?: () => void;
}) {
  const upload = isUpload(file) ? file : null;
  const progress = useUploadProgress(upload?.id ?? "");
  const [broken, setBroken] = useState<DraftAttachment | null>(null);
  const image =
    broken === file
      ? null
      : isUpload(file)
        ? filePreview(file.id)
        : file.mime.startsWith("image/")
          ? file
          : null;
  const state = !upload
    ? undefined
    : upload.upload
      ? "uploaded"
      : upload.error
        ? "failed"
        : "uploading";
  const percent =
    upload && upload.size ? Math.min(100, Math.round((progress.received / upload.size) * 100)) : 0;
  const card = !compact && !image;
  const label = upload?.error ? `${file.name}: ${upload.error}` : file.name;
  const remove = (
    <SidebarTooltip place="above" content="Remove">
      <button
        type="button"
        aria-label={`Remove ${file.name}`}
        disabled={disabled}
        onClick={onRemove}
        className={`flex shrink-0 items-center justify-center rounded-full focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50 ${compact ? "mobile-attachment-remove absolute -top-1.5 -left-1.5 size-5 border bg-background text-foreground shadow-sm" : card ? "size-(--ds-size-control) text-muted-foreground hover:bg-fill-hover hover:text-foreground" : "absolute top-0 right-0 size-(--ds-size-control-sm) bg-background/80 text-foreground hover:bg-background"}`}
      >
        <X className="size-ds-icon-sm" />
      </button>
    </SidebarTooltip>
  );
  return (
    <div
      data-composer-attachment
      data-upload={state}
      className={`group relative shrink-0 ${compact ? "size-12" : card ? "h-ds-12 w-64 max-w-[100cqw]" : "h-ds-12 w-[calc(var(--ds-space-8)*2)]"}`}
    >
      <div
        className={`relative size-full overflow-hidden rounded-lg bg-muted/50 ${card ? "flex items-center pr-ds-1" : "border"}`}
      >
        {image ? (
          <ImageViewer
            file={image}
            name={file.name}
            description="Image attached to the message you are writing."
            downloadable={false}
            tooltip={label}
          >
            <button
              type="button"
              aria-label={`Open ${file.name}`}
              className="block size-full cursor-pointer focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none"
            >
              <img
                className="size-full object-cover"
                alt={file.name}
                onError={() => setBroken(file)}
                src={`data:${image.mime};base64,${image.data}`}
              />
            </button>
          </ImageViewer>
        ) : card ? (
          <AttachmentCard file={file} error={upload?.error} />
        ) : (
          <SidebarTooltip place="above" content={label}>
            <div className="flex size-full flex-col items-center justify-center gap-0.5 px-1 text-muted-foreground">
              <FileIcon className="size-ds-icon-sm shrink-0" aria-hidden="true" />
              <span className="w-full truncate text-center text-[9px]">{file.name}</span>
            </div>
          </SidebarTooltip>
        )}
        {state === "uploading" && (
          <div
            role="progressbar"
            aria-label={`Uploading ${file.name}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="pointer-events-none absolute inset-0 flex items-end bg-background/50"
          >
            <div
              className="h-1 bg-primary transition-[width]"
              style={{ width: `${Math.max(percent, progress.running ? 4 : 0)}%` }}
            />
          </div>
        )}
        {state === "failed" && (
          <div
            className={`flex items-center justify-center text-destructive ${card ? "size-(--ds-size-control) shrink-0" : "absolute inset-0 bg-background/80"}`}
          >
            {onRetry ? (
              <SidebarTooltip
                place="above"
                content={upload?.error ? `Retry: ${upload.error}` : "Retry"}
              >
                <button
                  type="button"
                  aria-label={`Retry uploading ${file.name}`}
                  className="flex size-full items-center justify-center hover:bg-muted/60"
                  onClick={onRetry}
                >
                  <RotateCw className="size-ds-icon-sm" />
                </button>
              </SidebarTooltip>
            ) : (
              <SidebarTooltip place="above" content={label}>
                <CircleAlert
                  className="size-ds-icon-sm"
                  aria-label={`${file.name} did not upload`}
                />
              </SidebarTooltip>
            )}
          </div>
        )}
        {card && remove}
      </div>
      {!card && remove}
    </div>
  );
}

/**
 * Where a queued message stands, muted as desktop's pane count on a tab is: the phone shows one
 * queued message at a time, so the others are counted rather than peeking out under it.
 */
function QueuePosition({ index, count }: { index: number; count: number }) {
  if (count < 2) return null;
  return (
    <span className="shrink-0 text-muted-foreground tabular-nums">
      {index + 1} of {count}
    </span>
  );
}
