import {
  COLOR_THEMES,
  DEFAULT_COLOR_THEME,
  customColorTheme,
  mobileThemeBackground,
} from "@concors/protocol";
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  Alert,
  AppState,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  useColorScheme,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import * as Clipboard from "expo-clipboard";
import * as Crypto from "expo-crypto";
import Constants from "expo-constants";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, MachineSchema, NO_MOBILE_CAPABILITIES, type Machine } from "@concors/api-client";
import {
  createProtocolRelay,
  machineAvailability,
  newRequestId,
  parseMobileRendererMessage,
  MobileTargetSchema,
  type MobileAction,
  type MobileHostMessage,
  type MobileState,
  connectionNotice,
  previewPageUrl,
} from "@concors/client-core";
import { createProtocolError, PREVIEW_LOGIN_PATH } from "@concors/protocol";
import { useAuth } from "../auth/provider";
import { api } from "../auth/runtime";
import { MachineSession, useMachine } from "../connection/provider";
import { RECOVER_MS, useCapabilities, useMachines } from "../queries";
import { config } from "../config";
import { useAppearance } from "../appearance-provider";
import { disablePush, enablePush, pushEnabled } from "../platform/notifications";
import { Button, Copy } from "../ui";
import { readMachineIndex } from "./machine-index";
import { WorkspaceRenderer } from "./renderer";
import { afterRendererFailure, keepDraft } from "./renderer-recovery";
import { attachmentReceiver } from "./attachment-transfer";
import { AttachmentDemo, saveAttachment } from "./attachment-actions";
import { openPreviewInApp } from "./open-preview";
import { AISharingDrawer } from "./ai-sharing-drawer";
import { useAISharingPrompt } from "./use-ai-sharing-prompt";
import type { WorkspaceRendererHandle } from "./renderer-types";
import { dispatchMobileApi } from "./api";
import { createTeamSharingPermission, teamSharingDisclosure } from "./team-sharing";
import { assertWorkspaceActionAllowed } from "./access";
import { deviceStorage } from "../platform/storage";
import {
  SAVED_DRAFTS_KEY,
  parseSavedDrafts,
  saveDraft,
  serializeSavedDrafts,
  type SavedDrafts,
} from "./saved-drafts";
import {
  createAISharingPermission,
  createAISharingStore,
  requiresAISharingPermission,
} from "./ai-sharing";
import {
  LAST_TARGETS_KEY,
  lastChatKey,
  lastTargetKey,
  lastWorkspaceTargets,
  parseLastTargets,
  rememberVisit,
  type LastTargets,
} from "./last-target";

type InventoryItem = NonNullable<MobileState["inventory"]>[number];

function IndexMachine({
  id,
  record,
}: {
  id: string;
  record: (id: string, item: InventoryItem | null) => void;
}) {
  const { connection, scope } = useMachine();
  const { agents, phase, workspace, transport } = connection;
  const index = useQuery({
    queryKey: [
      "machine-index",
      scope,
      id,
      workspace?.epoch,
      workspace?.projects.map((p) => [p.id, p.directory]),
    ],
    enabled: phase === "ready" && !!workspace && !!transport,
    queryFn: () => (transport ? readMachineIndex(transport) : {}),
    refetchInterval: 60000,
    gcTime: 0,
    retry: false,
  });
  // Send only the latest metadata during a burst of streaming updates.
  const latest = useRef<InventoryItem | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    latest.current =
      phase === "ready" && workspace
        ? { machineId: id, workspace, agents: [...agents], ...index.data }
        : null;
    timer.current ??= setTimeout(() => {
      timer.current = undefined;
      record(id, latest.current);
    }, 250);
  }, [id, phase, workspace, agents, record, index.data]);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      timer.current = undefined;
      record(id, null);
    },
    [id, record],
  );
  return null;
}

/** Copies in a browser, with the older command where the clipboard is missing or refuses. */
async function copyInBrowser(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const field = document.createElement("textarea");
    field.value = text;
    document.body.appendChild(field);
    field.select();
    try {
      if (!document.execCommand("copy")) throw new Error("Clipboard access is unavailable.");
    } finally {
      field.remove();
    }
  }
}

export function WorkspaceHost() {
  const auth = useAuth();
  // A fresh renderer/session nonce on account or organization change rejects stale bridge actions.
  if (!auth.me && !auth.direct) return null;
  return (
    <SignedInWorkspace
      key={auth.direct ? "direct" : `${auth.me?.user.id}:${auth.me?.session.activeOrganizationId}`}
    />
  );
}

async function openExternalLink(value: string, hideFragment = false) {
  const url = new URL(value);
  if (!["https:", "mailto:"].includes(url.protocol) || url.username || url.password)
    throw new Error("Only secure web and email links can be opened");
  const display = new URL(url);
  if (hideFragment) display.hash = "";
  const approved =
    Platform.OS === "web"
      ? window.confirm(`Open external link?\n${display.href}`)
      : await new Promise<boolean>((resolve) =>
          Alert.alert(
            "Open external link?",
            display.href,
            [
              { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
              { text: "Open", onPress: () => resolve(true) },
            ],
            { cancelable: true, onDismiss: () => resolve(false) },
          ),
        );
  if (approved) await Linking.openURL(url.href);
}

function askTeamSharing() {
  return new Promise<boolean>((resolve) =>
    Alert.alert(
      "Share with team bots?",
      teamSharingDisclosure,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: "Allow sharing", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );
}

function SignedInWorkspace() {
  const insets = useSafeAreaInsets();
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      () => setKeyboardVisible(true),
    );
    const hide = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setKeyboardVisible(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const auth = useAuth();
  const query = useQueryClient();
  const machines = useMachines();
  const capabilities = useCapabilities();
  const {
    machineId,
    selectMachine,
    connection,
    retry,
    scope: accountScope,
    enabled,
  } = useMachine();
  // A saved selection can reach discovery before the list has loaded. Retry only that machine
  // once per fresh listing, even if the detail endpoint and the list briefly disagree.
  const lastRetry = useRef<{ id: string; at: number } | null>(null);
  useEffect(() => {
    if (!enabled || !machineId || !connection.waitingForMachine || machines.isError) return;
    const at = machines.dataUpdatedAt;
    const selected = machines.data?.find((machine) => machine.id === machineId);
    if (!selected || machineAvailability(selected, at) !== "connectable") return;
    if (lastRetry.current?.id === machineId && lastRetry.current.at === at) return;
    lastRetry.current = { id: machineId, at };
    retry();
  }, [
    connection.waitingForMachine,
    enabled,
    machineId,
    machines.data,
    machines.dataUpdatedAt,
    machines.isError,
    retry,
  ]);
  const [inventory, updateInventory] = useState(new Map<string, InventoryItem>());
  const record = useCallback(
    (id: string, item: InventoryItem | null) =>
      updateInventory((old) => {
        if (!item && !old.has(id)) return old;
        const next = new Map(old);
        if (item) next.set(id, item);
        else next.delete(id);
        return next;
      }),
    [],
  );
  const background =
    auth.direct || !auth.me || !enabled || !machineId || config.developmentDaemon
      ? []
      : (machines.data ?? []).filter(
          (m) =>
            m.id !== machineId && machineAvailability(m, machines.dataUpdatedAt) === "connectable",
        );
  const params = useLocalSearchParams();
  const systemDark = useColorScheme() === "dark";
  const [scope] = useState(newRequestId);
  const { preferences, setPreferences } = useAppearance();
  const [push, setPush] = useState(false);
  const [failed, setFailed] = useState(false);
  const [rendererKey, setRendererKey] = useState(0);
  const [aiSharingGrant, setAISharingGrant] = useState<{
    connectionId: string | null;
    status: "ask" | "allowed" | "blocked";
  }>({ connectionId: null, status: "ask" });
  const aiPermission = useRef<ReturnType<typeof createAISharingPermission> | null>(null);
  const renderer = useRef<WorkspaceRendererHandle>(null);
  const ready = useRef(false);
  const restarts = useRef<number[]>([]);
  const restartDrafts = useRef(new Map<string, string>());
  const restartRenderer = useCallback(() => {
    ready.current = false;
    setRendererKey((value) => value + 1);
  }, []);
  const alive = useRef(true);
  const [teamSharing, setTeamSharing] = useState(false);
  const [teamPermission] = useState(() =>
    createTeamSharingPermission(askTeamSharing, setTeamSharing),
  );
  useEffect(() => teamPermission.invalidate, [teamPermission]);
  const nativeTeams = Platform.OS !== "web" && !config.demo && !auth.direct;
  const pending = useRef(new Set<string>());
  const [receiveAttachment] = useState(attachmentReceiver);
  const [demo, setDemo] = useState<string | null>(null);
  const fileGuard = useRef(false);
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const guard = (event: BeforeUnloadEvent) => {
      if (fileGuard.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, []);
  const organizations = useQuery({
    queryKey: ["organizations", auth.me?.user.id],
    queryFn: () => api.listOrganizations(),
    enabled: !!auth.me && !auth.direct,
    refetchInterval: (query) => (query.state.status === "error" ? RECOVER_MS : false),
  });
  // A machine reached again means the network is back: lists that failed while it was away are
  // asked for now, not at their next turn.
  const reached = connection.phase === "ready";
  useEffect(() => {
    if (!reached) return;
    void query.refetchQueries({
      predicate: (item) =>
        item.state.status === "error" &&
        (item.queryKey[0] === "machines" || item.queryKey[0] === "organizations"),
    });
  }, [reached, query]);
  const transport = connection.phase === "ready" && !failed ? connection.transport : null;
  const connectionId = useMemo(
    () => (transport ? `${rendererKey}:${newRequestId()}` : null),
    [transport, rendererKey],
  );
  const requiresAISharing = requiresAISharingPermission(Platform.OS, config.demo);
  const {
    prompt: sharingPrompt,
    ask: askAISharing,
    answer: answerAISharing,
  } = useAISharingPrompt(connectionId);
  const sharingUser = auth.direct ? "direct" : auth.me?.user.id;
  const sharingOrganization = auth.me?.session.activeOrganizationId;
  const sharingStore = useMemo(() => {
    if (!requiresAISharing) return undefined;
    const key = Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      JSON.stringify([config.apiUrl, sharingUser, sharingOrganization, machineId]),
    ).then((digest) => `ai-sharing.v1.${digest}`);
    return createAISharingStore({
      read: async () => deviceStorage.get(await key),
      write: async (value) => deviceStorage.set(await key, value),
    });
  }, [sharingUser, sharingOrganization, machineId, requiresAISharing]);
  const relay = useRef<ReturnType<typeof createProtocolRelay> | null>(null);
  const aiSharing = requiresAISharing
    ? aiSharingGrant.connectionId === connectionId
      ? aiSharingGrant.status
      : "ask"
    : undefined;
  useEffect(() => {
    const permission =
      transport && requiresAISharing
        ? createAISharingPermission(
            transport,
            askAISharing,
            (status) => setAISharingGrant({ connectionId, status }),
            sharingStore,
          )
        : null;
    aiPermission.current = permission;
    const current =
      transport && connectionId
        ? createProtocolRelay(
            transport,
            (message) => renderer.current?.send({ type: "protocol", connectionId, message }),
            permission?.beforeSend,
          )
        : null;
    relay.current = current;
    // Asked on connecting, not on the first message: agents need it, and so does opening a chat.
    void permission?.ensure();
    return () => {
      current?.dispose();
      permission?.dispose();
      aiPermission.current = null;
      relay.current = null;
    };
  }, [transport, connectionId, sharingStore, requiresAISharing, askAISharing]);
  const userId = auth.me?.user.id;
  useEffect(() => {
    alive.current = true;
    if (userId)
      void pushEnabled(userId)
        .then((value) => {
          if (alive.current) setPush(value);
        })
        .catch(() => undefined);
    return () => {
      alive.current = false;
    };
  }, [userId]);
  // Read once per account; this component remounts when the account or organization changes.
  const [lastTargets, setLastTargets] = useState<LastTargets | null>(null);
  const lastTargetsRef = useRef<LastTargets | null>(null);
  useEffect(() => {
    let cancelled = false;
    void deviceStorage
      .get(LAST_TARGETS_KEY)
      .catch(() => null)
      .then((raw) => {
        if (cancelled || lastTargetsRef.current) return;
        lastTargetsRef.current = parseLastTargets(raw);
        setLastTargets(lastTargetsRef.current);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const account = auth.direct ? "direct" : (auth.me?.user.id ?? "");
  // Unsent chat drafts. The browser preview's frame has no localStorage, so a page reload would
  // lose them; the host keeps them instead. The native apps' storage is for small values, so
  // there they still last only as long as the renderer does. The renderer reads these once, at
  // launch, and holds the current ones itself from then on, so typing never re-renders the host.
  const [drafts, setDrafts] = useState<SavedDrafts | null>(null);
  const draftsRef = useRef<SavedDrafts | null>(null);
  useEffect(() => {
    if (Platform.OS !== "web") return;
    let cancelled = false;
    void deviceStorage
      .get(SAVED_DRAFTS_KEY)
      .catch(() => null)
      .then((raw) => {
        if (cancelled || draftsRef.current) return;
        draftsRef.current = parseSavedDrafts(raw, account);
        setDrafts(draftsRef.current);
      });
    return () => {
      cancelled = true;
    };
  }, [account]);
  const target = MobileTargetSchema.safeParse(params);
  const state: MobileState | null =
    auth.me || auth.direct
      ? {
          scope,
          me: auth.me,
          profile:
            auth.direct && auth.profile
              ? { name: auth.profile.name, email: auth.profile.email, image: auth.profile.image }
              : null,
          direct: auth.direct,
          organizations: organizations.data ?? [],
          machines: machines.data ?? [],
          inventory: background.flatMap((m) => inventory.get(m.id) ?? []),
          machineId,
          connectionId,
          phase: connection.phase,
          verifying: connection.verifying,
          waitingForMachine: connection.waitingForMachine,
          message: connectionNotice(connection, {
            machines: machines.isError,
            organizations: organizations.isError,
          }),
          capabilities: {
            ...(capabilities.data ?? NO_MOBILE_CAPABILITIES),
            remoteAccess: !!auth.me || auth.direct,
            accountDeletion: capabilities.data?.accountDeletionFlow === "reauth-plan-v1",
            pushNotifications:
              !config.personalTeam && (capabilities.data?.pushNotifications ?? false),
          },
          demo: config.demo,
          native: Platform.OS !== "web",
          nativeChrome: Platform.OS === "ios",
          safeArea: { ...insets, bottom: keyboardVisible ? 0 : insets.bottom },
          systemDark,
          preferences,
          pushEnabled: push,
          aiSharing,
          ...(nativeTeams && auth.me?.user.teamPilot ? { teamSharing } : {}),
          target: target.success ? target.data : {},
          ...(drafts ? { drafts } : {}),
          ...(machineId && lastTargets
            ? {
                lastChatTarget: lastTargets[lastChatKey(account, machineId)] ?? null,
                lastTarget: lastTargets[lastTargetKey(account, machineId)] ?? null,
                lastWorkspaceTargets: lastWorkspaceTargets(lastTargets, account, machineId),
              }
            : {}),
          supportUrl: config.supportUrl,
          privacyUrl: config.privacyUrl,
          apiUrl: config.apiUrl,
          app: {
            version: Constants.nativeAppVersion ?? Constants.expoConfig?.version ?? "unknown",
            build: Constants.nativeBuildVersion ?? null,
            personalTeam: config.personalTeam,
          },
          endpointLabel: auth.direct
            ? `This computer${config.developmentDaemon ? ` (${new URL(config.developmentDaemon).host})` : ""}`
            : config.demo
              ? "In-memory demo"
              : transport
                ? "Authenticated native gateway"
                : "Not connected",
        }
      : null;
  const latest = useRef({
    state,
    action: async (_action: MobileAction): Promise<unknown> => undefined,
  });
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active" && ready.current) renderer.current?.send({ type: "foreground", scope });
    });
    return () => subscription.remove();
  }, [scope]);
  const action = async (action: MobileAction): Promise<unknown> => {
    assertWorkspaceActionAllowed(auth.direct, !!auth.me, action);
    switch (action.kind) {
      case "open-profile":
        if (auth.direct) auth.openProfile();
        return;
      case "dismiss-keyboard":
        Keyboard.dismiss();
        return;
      case "file-guard":
        fileGuard.current = action.active;
        return;
      case "api": {
        const call = action.call;
        const editsMachine = call.method === "renameMachine" || call.method === "updateMachineIcon";
        if (
          editsMachine ||
          call.method === "prepareGitHubMachine" ||
          call.method === "updateMachineDaemon"
        ) {
          if (!machines.data?.some((machine) => machine.id === call.args[0]))
            throw new Error("Machine is unavailable in this organization");
        }
        const machineKey = ["machines", auth.me?.user.id, auth.me?.session.activeOrganizationId];
        if (editsMachine) await query.cancelQueries({ queryKey: machineKey, exact: true });
        if (nativeTeams) await teamPermission.authorize(call, api);
        const result = await dispatchMobileApi(api, call);
        if (editsMachine && alive.current) {
          const updated = MachineSchema.parse(result);
          // The renderer and native pickers share the host list. Do not wait for the poll,
          // or let an older in-flight list overwrite a successful metadata save.
          await query.cancelQueries({ queryKey: machineKey, exact: true });
          if (alive.current)
            query.setQueryData<Machine[]>(machineKey, (current) =>
              current?.map((machine) => (machine.id === updated.id ? updated : machine)),
            );
        }
        return result;
      }
      case "select-machine":
        if (auth.direct) {
          if (action.machineId !== machineId)
            throw new Error("This is not the connected desktop daemon.");
          return;
        }
        {
          const machine = machines.data?.find((item) => item.id === action.machineId);
          if (!machine) throw new Error("Machine is unavailable in this organization");
          const availability = machineAvailability(machine);
          if (!config.demo && availability !== "connectable")
            throw new Error(`This machine is ${availability}.`);
        }
        // Opening the machine already selected asks it again: the way back once access is restored.
        if (action.machineId === machineId && connection.phase === "error") retry();
        selectMachine(action.machineId);
        return;
      case "retry":
        retry();
        return;
      case "refresh":
        await query.invalidateQueries();
        return;
      case "sign-out":
        // Leaving discards unsent input, as it did when drafts lived only in the renderer.
        draftsRef.current = {};
        await deviceStorage.set(SAVED_DRAFTS_KEY, null).catch(() => undefined);
        await auth.signOut();
        return;
      case "switch-organization":
        if (!organizations.data?.some((org) => org.id === action.organizationId))
          throw new Error("Organization is unavailable");
        await auth.switchOrganization(action.organizationId);
        return;
      case "push":
        if (!auth.me) throw new Error("Sign in again");
        if (!capabilities.data?.pushNotifications)
          throw new Error("Push is not available on this server");
        if (action.enabled) await enablePush(api, auth.me.user.id);
        else await disablePush(api);
        if (alive.current) setPush(action.enabled);
        return;
      case "delete-account":
        if (capabilities.data?.accountDeletionFlow !== "reauth-plan-v1")
          throw new Error("Account deletion is not available on this server");
        router.push("/account/delete");
        return;
      case "team-sharing":
        if (!nativeTeams || !auth.me?.user.teamPilot) return;
        if (action.action === "withdraw") teamPermission.withdraw();
        else await teamPermission.review();
        return;
      case "ai-sharing":
        if (!requiresAISharing) return;
        if (aiPermission.current) {
          // Sharing is required to use agents: withdrawing asks again straight away.
          if (action.action === "withdraw") {
            const permission = aiPermission.current;
            await permission.withdraw();
            void permission.ensure();
          } else void aiPermission.current.review();
        } else {
          // Settings can remain open while the transport is reconnecting.
          const blocked = action.action === "withdraw";
          setAISharingGrant({ connectionId, status: blocked ? "blocked" : "ask" });
          await sharingStore?.write({ blocked, grant: null });
        }
        return;
      case "report-content":
        router.push({ pathname: "/support/report", params: machineId ? { machineId } : {} });
        return;
      case "clipboard":
        // In a browser the page must hear of a refusal, to offer the text to copy by hand.
        // expo-clipboard reports a copy there even when the browser's older command copied nothing.
        if (Platform.OS === "web") await copyInBrowser(action.text);
        else await Clipboard.setStringAsync(action.text);
        return;
      // Only asking whether there is an image does not show iOS's "pasted from" notice.
      case "clipboard-has-image":
        return await Clipboard.hasImageAsync();
      case "clipboard-image":
        return (await Clipboard.getImageAsync({ format: "png" }))?.data ?? null;
      case "preferences":
        await setPreferences(action.preferences);
        return;
      case "remember-target": {
        // A pick on a machine the phone has since switched away from is not that machine's.
        if (!machineId || action.target.machineId !== machineId) return;
        const stored =
          lastTargetsRef.current ??
          parseLastTargets(await deviceStorage.get(LAST_TARGETS_KEY).catch(() => null));
        const next = rememberVisit(stored, account, machineId, action.target);
        lastTargetsRef.current = next;
        setLastTargets(next);
        await deviceStorage.set(LAST_TARGETS_KEY, JSON.stringify(next));
        return;
      }
      case "draft": {
        if (Platform.OS !== "web") return;
        const stored =
          draftsRef.current ??
          parseSavedDrafts(await deviceStorage.get(SAVED_DRAFTS_KEY).catch(() => null), account);
        const next = saveDraft(stored, action.key, action.value);
        draftsRef.current = next;
        await deviceStorage.set(SAVED_DRAFTS_KEY, serializeSavedDrafts(next, account));
        return;
      }
      case "open-url": {
        await openExternalLink(action.url);
        return;
      }
      case "attachment-part": {
        const file = receiveAttachment(action);
        if (!file) return;
        if (file.mode === "demo") setDemo(file.data);
        else await saveAttachment(file.name, file.data);
        return;
      }
      case "open-preview": {
        // Not checked against the machine's process list first: that list is empty off Linux and
        // lags a server that just started, so links to running previews were refused. The gateway
        // answers for a port nothing listens on, with a way to restart it.
        if (!transport) throw new Error("Machine disconnected.");
        const address = transport.previewUrl(action.preview);
        if (!address) throw new Error("This machine connection does not support browser previews.");
        const url = action.path
          ? previewPageUrl(address, action.path, PREVIEW_LOGIN_PATH)
          : address;
        if (Platform.OS === "web") await openExternalLink(url, true);
        else openPreviewInApp(url);
        return;
      }
    }
  };
  useEffect(() => {
    latest.current = { state, action };
    if (ready.current && state) renderer.current?.send({ type: "state", state });
  });
  const onMessage = useCallback((raw: unknown) => {
    const message = parseMobileRendererMessage(raw);
    const current = latest.current;
    if (!message || !alive.current || !current.state) return;
    if (message.type === "ready") {
      ready.current = true;
      renderer.current?.send({ type: "drafts", drafts: Object.fromEntries(restartDrafts.current) });
      renderer.current?.send({ type: "state", state: current.state });
      return;
    }
    // Native surface messages are handled by the renderer's UI layer, not the action/API relay.
    if (message.type === "native-surfaces") return;
    if (message.type === "draft") {
      if (message.scope === current.state.scope)
        keepDraft(restartDrafts.current, message.key, message.value);
      return;
    }
    if (message.type === "protocol") {
      if (message.connectionId !== current.state.connectionId || !relay.current) return;
      void relay.current.receive(message.message).catch((cause: unknown) => {
        if (alive.current && latest.current.state?.connectionId === message.connectionId)
          renderer.current?.send({
            type: "protocol",
            connectionId: message.connectionId,
            message: {
              type: "error",
              error: createProtocolError(
                "INTERNAL_ERROR",
                cause instanceof Error ? cause.message : "Connection failed",
              ),
            },
          });
      });
      return;
    }
    if (
      message.scope !== current.state.scope ||
      pending.current.has(message.requestId) ||
      pending.current.size >= 16
    )
      return;
    pending.current.add(message.requestId);
    const reply = (
      value: Pick<Extract<MobileHostMessage, { type: "result" }>, "result" | "error">,
    ) => {
      if (alive.current && latest.current.state?.scope === message.scope)
        renderer.current?.send({
          type: "result",
          scope: message.scope,
          requestId: message.requestId,
          ...value,
        });
    };
    void current
      .action(message.action)
      .then(
        (result) => reply({ result }),
        (cause: unknown) =>
          reply({
            error: {
              message: cause instanceof Error ? cause.message : "Request failed",
              ...(cause instanceof ApiError ? { status: cause.status, code: cause.code } : {}),
            },
          }),
      )
      .finally(() => pending.current.delete(message.requestId));
  }, []);
  const dark = preferences.theme === "dark" || (preferences.theme === "system" && systemDark);
  const colorTheme = preferences.colorTheme?.custom
    ? customColorTheme(preferences.colorTheme.custom)
    : (COLOR_THEMES.find((theme) => theme.id === preferences.colorTheme?.id) ??
      DEFAULT_COLOR_THEME);
  const backgroundColor = mobileThemeBackground(colorTheme, dark ? "dark" : "light");
  return (
    <View testID="workspace-safe-area" style={{ flex: 1, backgroundColor }}>
      {background.map((m) => (
        <MachineSession
          key={m.id}
          scope={accountScope}
          machineId={m.id}
          selectMachine={selectMachine}
          enabled={enabled}
          direct={false}
        >
          <IndexMachine id={m.id} record={record} />
        </MachineSession>
      ))}
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <View style={{ flex: 1, minHeight: 0 }}>
          {failed ? (
            <SafeAreaView
              style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}
            >
              <View
                accessibilityRole="alert"
                style={{ alignItems: "center", gap: 8, maxWidth: 320 }}
              >
                <Copy
                  size={20}
                  weight="500"
                  accessibilityRole="header"
                  style={{ textAlign: "center" }}
                >
                  Couldn't load your project
                </Copy>
                <Copy muted size={14} style={{ textAlign: "center" }}>
                  Your machine sessions are still running.
                </Copy>
                <View style={{ alignSelf: "stretch", marginTop: 8 }}>
                  <Button
                    testID="reload-project"
                    onPress={() => {
                      restarts.current = [];
                      restartRenderer();
                      setFailed(false);
                    }}
                  >
                    Reload
                  </Button>
                </View>
              </View>
            </SafeAreaView>
          ) : (
            <WorkspaceRenderer
              key={rendererKey}
              ref={renderer}
              backgroundColor={backgroundColor}
              onMessage={onMessage}
              onError={() => {
                const next = afterRendererFailure(restarts.current, Date.now());
                restarts.current = next.restarts;
                if (next.restart) restartRenderer();
                else setFailed(true);
              }}
            />
          )}
        </View>
      </KeyboardAvoidingView>
      {demo !== null && <AttachmentDemo html={demo} close={() => setDemo(null)} />}
      {requiresAISharing && sharingPrompt && (
        <AISharingDrawer
          key={sharingPrompt.id}
          disclosure={sharingPrompt.disclosure}
          onAnswer={(allowed) => answerAISharing(sharingPrompt.id, allowed)}
        />
      )}
    </View>
  );
}
