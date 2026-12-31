import { useAtomValue } from "@effect/atom-react";
import { useAtomCommand } from "~/state/use-atom-command";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { localEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { serverEnvironment } from "~/state/server";
import type { EnvironmentId } from "@t3tools/contracts";
import { useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { getAppModalReturnSearchStr, isAppModalPage } from "../sidebar/mainAppLocation";
import { SidebarChromeFooter } from "../sidebar/SidebarChrome";
import { useSidebarMobile } from "../ui/sidebar";
import { adaptBotSnapshot } from "./adaptBotSnapshot";
import { DeleteChannelDialog } from "./DeleteChannelDialog";
import { isLobbyRoom } from "./Faces";
import { MessengerList, type MessengerMachineSpace } from "./MessengerList";
import { parseMessengerSearch, type MessengerSearch } from "./MessengerPage";
import { useNow } from "./messengerHooks";
import { ME, type MxRoom, type MxSpace } from "./messengerModel";
import {
  clearMarkUnreadRoom,
  clearMarkUnreadTopic,
  dismissUndoToast,
  getLoadedAt,
  getMessengerUiState,
  isSessionPath,
  setLastRoomId,
  showUndoToast,
  triggerModeSlide,
  unsolveRoom,
  updateMockSpace,
  useMessengerUiState,
} from "./messengerUiStore";
import { useBotSpace, useMultiBotSnapshots } from "./useBotSpace";

function parseSpaceSearch(searchStr: string): MessengerSearch {
  const params = new URLSearchParams(searchStr);
  const raw: Record<string, unknown> = {};
  for (const [key, value] of params.entries()) {
    if (key === "thread" || key === "chain") {
      raw[key] = Number(value);
      continue;
    }
    try {
      raw[key] = JSON.parse(value);
    } catch {
      raw[key] = value;
    }
  }
  return parseMessengerSearch(raw);
}

export function BotSidebar(props: { readonly isElectron: boolean; readonly hidden?: boolean }) {
  const hidden = props.hidden === true;
  const navigate = useNavigate();
  const router = useRouter();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const location = useLocation({
    select: (loc) => ({ pathname: loc.pathname, search: loc.search }),
  });
  const modalOpen = isAppModalPage(location.pathname);
  const routeSearch = parseMessengerSearch(location.search as Record<string, unknown>);
  const [lastSpaceSearch, setLastSpaceSearch] = useState<MessengerSearch>(() =>
    modalOpen ? parseSpaceSearch(getAppModalReturnSearchStr()) : routeSearch,
  );
  if (
    !modalOpen &&
    (lastSpaceSearch.env !== routeSearch.env ||
      lastSpaceSearch.channel !== routeSearch.channel ||
      lastSpaceSearch.thread !== routeSearch.thread ||
      lastSpaceSearch.solo !== routeSearch.solo ||
      lastSpaceSearch.mock !== routeSearch.mock)
  ) {
    setLastSpaceSearch(routeSearch);
  }
  const parsed = modalOpen ? lastSpaceSearch : routeSearch;
  const isMock = parsed.mock === "1";

  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const localEnvironmentId = useAtomValue(localEnvironmentIdAtom);
  const { environments } = useEnvironments();
  const requestedEnv =
    parsed.env !== undefined
      ? environments.find((env) => env.environmentId === parsed.env)
      : undefined;
  const activeEnvironmentId = requestedEnv?.environmentId ?? primaryEnvironmentId;
  const hasMultiMachines = !isMock && environments.length >= 2;
  const connectedEnvIds = environments
    .filter((env) => env.connection.phase === "connected")
    .map((env) => env.environmentId);
  const multiSnapshots = useMultiBotSnapshots(connectedEnvIds, hasMultiMachines);
  const runBotCommandOnEnv = useAtomCommand(serverEnvironment.botCommand, {
    label: "bot space change",
    reportFailure: false,
  });

  const botSpace = useBotSpace(!isMock, activeEnvironmentId);
  const ui = useMessengerUiState();

  const liveTicking = isMock
    ? ui.mockSpace.messages.some((message) => message.state === "working")
    : botSpace.snapshot !== null &&
      (botSpace.snapshot.messages.some((message) => message.card?.state === "working") ||
        botSpace.snapshot.tasks.some(
          (task) => task.status === "running" || task.status === "waiting",
        ));

  const now = useNow(getLoadedAt(), liveTicking);

  const space: MxSpace | null = isMock
    ? ui.mockSpace
    : botSpace.snapshot === null
      ? null
      : adaptBotSnapshot(botSpace.snapshot, now);

  const machineSpaces: ReadonlyArray<MessengerMachineSpace> = hasMultiMachines
    ? environments.map((env) => {
        const snap =
          env.environmentId === activeEnvironmentId && botSpace.snapshot !== null
            ? botSpace.snapshot
            : (multiSnapshots.get(env.environmentId) ?? null);
        return {
          environmentId: env.environmentId,
          label: env.label,
          connected: env.connection.phase === "connected",
          isLocal: env.environmentId === localEnvironmentId,
          space: snap === null ? null : adaptBotSnapshot(snap, now),
        };
      })
    : [];

  const savedRoomId = parsed.channel ?? ui.lastRoomId;
  const mostRecentRoom =
    space === null
      ? undefined
      : [...space.rooms].toSorted((left, right) => right.lastAt - left.lastAt)[0];
  const activeRoom: MxRoom | undefined =
    space === null
      ? undefined
      : (space.rooms.find((item) => item.id === savedRoomId) ?? mostRecentRoom ?? space.rooms[0]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- auto-reopens solved rooms when new unread messages arrive
  useEffect(() => {
    if (space === null) return;
    for (const room of space.rooms) {
      if (room.unread > 0 && ui.solvedRoomIds.includes(room.id)) {
        unsolveRoom(room.id);
      }
    }
  }, [space, ui.solvedRoomIds]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one-time migration of legacy local pin/mute/flag preferences to the connected server
  useEffect(() => {
    if (isMock || activeEnvironmentId === null || botSpace.snapshot === null) return;
    const migrationKey = `t3code:messenger:channel-prefs-migrated:v1:${activeEnvironmentId}`;
    try {
      if (window.localStorage.getItem(migrationKey) === "1") return;
      window.localStorage.setItem(migrationKey, "1");
    } catch {
      return;
    }
    const currentUi = getMessengerUiState();
    const isLocal = activeEnvironmentId === localEnvironmentId;
    const envPrefix = `${activeEnvironmentId}::`;
    const localPinned = new Set<string>([
      ...currentUi.pinnedRoomKeys
        .filter((k) => k.startsWith(envPrefix))
        .map((k) => k.slice(envPrefix.length)),
      ...(isLocal ? currentUi.pinnedRoomIds : []),
    ]);
    const localMuted = new Set<string>(isLocal ? currentUi.mutedRoomIds : []);
    const localFlagged = new Set<string>(isLocal ? currentUi.flaggedRoomIds : []);
    for (const ch of botSpace.snapshot.channels) {
      const wantPinned = localPinned.has(ch.id) && ch.pinned !== true;
      const wantMuted = localMuted.has(ch.id) && ch.muted !== true;
      const wantFlagged = localFlagged.has(ch.id) && ch.flagged !== true;
      if (!wantPinned && !wantMuted && !wantFlagged) continue;
      void botSpace.command({
        type: "setChannelPrefs",
        channelId: ch.id,
        ...(wantPinned ? { pinned: true } : {}),
        ...(wantMuted ? { muted: true } : {}),
        ...(wantFlagged ? { flagged: true } : {}),
      });
    }
  }, [activeEnvironmentId, botSpace, isMock, localEnvironmentId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- binds Cmd+1/Cmd+2 mode switch shortcuts while in Bot mode
  useEffect(() => {
    if (hidden) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isAppModalPage(router.state.location.pathname)) return;
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.isComposing)
        return;
      if (event.key !== "1" && event.key !== "2") return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest("input, textarea, select, [contenteditable]")
      ) {
        return;
      }
      if (event.key === "2") {
        event.preventDefault();
        const currentUi = getMessengerUiState();
        triggerModeSlide("to-sessions");
        if (isSessionPath(currentUi.lastSessionPath) && currentUi.lastSessionPath !== "/") {
          void router.navigate({ href: currentUi.lastSessionPath });
        } else {
          void navigate({ to: "/", search: { mode: "sessions" } });
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hidden, navigate, router]);

  const navigateSpace = (next: {
    env?: EnvironmentId;
    channel?: string;
    thread?: number;
    solo?: "1";
    settings?: "1";
    create?: "assistant";
    edit?: string;
  }) => {
    const targetEnv =
      next.env ?? (hasMultiMachines ? (activeEnvironmentId ?? undefined) : undefined);
    if (next.channel) {
      setLastRoomId(next.channel);
      clearMarkUnreadRoom(next.channel);
      if (next.thread !== undefined) {
        clearMarkUnreadTopic(`${next.channel}:${next.thread}`);
      }
    }
    if (isMobile) {
      setOpenMobile(false);
    }
    const { env: nextEnv, ...restNext } = next;
    const effectiveEnv = nextEnv ?? targetEnv;
    void navigate({
      to: "/space",
      search: {
        ...(isMock ? { mock: "1" as const } : {}),
        ...(effectiveEnv !== undefined && effectiveEnv !== primaryEnvironmentId
          ? { env: effectiveEnv }
          : {}),
        ...restNext,
      },
      resetScroll: false,
    });
  };

  const handleSwitchMachine = (envId: EnvironmentId) => {
    if (envId === activeEnvironmentId) return;
    navigateSpace({ env: envId });
  };

  const handleOpenRoom = (roomId: string, envId?: EnvironmentId) => {
    const targetEnv = envId ?? activeEnvironmentId;
    const isOtherEnv = targetEnv !== null && targetEnv !== activeEnvironmentId;
    if (isOtherEnv) {
      unsolveRoom(roomId);
      navigateSpace({ env: targetEnv, channel: roomId });
      return;
    }
    if (space !== null && !space.rooms.some((candidate) => candidate.id === roomId)) {
      const assistant = space.assistants.find((item) => `dm-${item.id}` === roomId);
      if (assistant !== undefined) {
        if (isMock) {
          updateMockSpace((current) => ({
            ...current,
            rooms: [
              {
                id: roomId,
                kind: "dm",
                title: assistant.name,
                assistantId: assistant.id,
                members: [ME, assistant.id],
                lastAt: Date.now(),
                unread: 0,
              },
              ...current.rooms,
            ],
          }));
        } else {
          void botSpace.command({ type: "openDm", assistantId: assistant.id }).then((err) => {
            if (err !== null) showUndoToast(err);
          });
        }
      }
    }
    unsolveRoom(roomId);
    navigateSpace({ channel: roomId });
  };

  const handleOpenThread = (roomId: string, seq: number, envId?: EnvironmentId) => {
    const targetEnv = envId ?? activeEnvironmentId ?? undefined;
    unsolveRoom(roomId);
    navigateSpace({
      ...(targetEnv !== undefined ? { env: targetEnv } : {}),
      channel: roomId,
      thread: seq,
      solo: "1",
    });
  };

  const handleOpenSettingsForRoom = (roomId: string) => {
    unsolveRoom(roomId);
    navigateSpace({ channel: roomId, settings: "1" });
  };

  const handleCreateAssistant = (envId?: EnvironmentId) => {
    const targetEnv = envId ?? activeEnvironmentId ?? undefined;
    const sameEnv = targetEnv === activeEnvironmentId;
    navigateSpace({
      ...(targetEnv !== undefined ? { env: targetEnv } : {}),
      ...(sameEnv && activeRoom !== undefined ? { channel: activeRoom.id } : {}),
      settings: "1",
      create: "assistant",
    });
  };

  const handleCreateChannel = (
    name: string,
    memberIds: ReadonlyArray<string>,
    envId?: EnvironmentId,
  ) => {
    if (isMock) {
      const id = `ch-${Date.now().toString(36)}`;
      updateMockSpace((current) => ({
        ...current,
        rooms: [
          {
            id,
            kind: "channel",
            title: name,
            members: [ME, ...memberIds],
            lastAt: Date.now(),
            unread: 0,
          },
          ...current.rooms,
        ],
      }));
      navigateSpace({ channel: id });
      showUndoToast(`已创建频道「${name}」`);
      return;
    }
    if (envId !== undefined && envId !== activeEnvironmentId) {
      void runBotCommandOnEnv({
        environmentId: envId,
        input: { type: "createChannel", name, memberIds },
      }).then((result) => {
        if (result._tag === "Success") {
          showUndoToast(`已创建频道「${name}」`);
          const created = [...result.value.channels].toReversed().find((ch) => ch.name === name);
          if (created !== undefined) {
            navigateSpace({ env: envId, channel: created.id });
          } else {
            navigateSpace({ env: envId });
          }
        } else {
          showUndoToast("创建频道失败，请稍后重试");
        }
      });
      return;
    }
    void botSpace.command({ type: "createChannel", name, memberIds }).then((err) => {
      if (err !== null) showUndoToast(err);
      else showUndoToast(`已创建频道「${name}」`);
    });
  };

  const handleArchiveTask = (taskId: string, archived: boolean) => {
    if (isMock) {
      updateMockSpace((current) => ({
        ...current,
        messages: current.messages.map((message) =>
          message.task?.id === taskId
            ? { ...message, task: { ...message.task, archived } }
            : message,
        ),
      }));
      if (!archived) {
        showUndoToast("已恢复", () => {
          updateMockSpace((current) => ({
            ...current,
            messages: current.messages.map((message) =>
              message.task?.id === taskId
                ? { ...message, task: { ...message.task, archived: true } }
                : message,
            ),
          }));
        });
      }
      return;
    }
    void botSpace.command({ type: "archiveTask", taskId, archived }).then((err) => {
      if (err !== null) showUndoToast(err);
      else if (!archived) {
        showUndoToast("已恢复", () => {
          void botSpace.command({ type: "archiveTask", taskId, archived: true });
        });
      }
    });
  };

  const applyMockArchiveTopic = (roomId: string, seq: number, archived: boolean) => {
    const key = `${roomId}:${seq}`;
    updateMockSpace((current) => {
      const nextArchivedTopics = { ...current.archivedTopics };
      if (archived) {
        nextArchivedTopics[key] = true;
      } else {
        delete nextArchivedTopics[key];
      }
      return {
        ...current,
        archivedTopics: nextArchivedTopics,
        messages: current.messages.map((message) => {
          if (message.task === undefined) return message;
          const recordSeq = message.task.recordSeq ?? message.thread ?? message.seq;
          if (message.task.roomId !== roomId || recordSeq !== seq) return message;
          return { ...message, task: { ...message.task, archived } };
        }),
      };
    });
  };

  const handleArchiveTopic = (roomId: string, seq: number, archived: boolean) => {
    if (archived) {
      clearMarkUnreadTopic(`${roomId}:${seq}`);
    }
    if (isMock) {
      applyMockArchiveTopic(roomId, seq, archived);
      if (!archived) {
        showUndoToast("已恢复", () => {
          applyMockArchiveTopic(roomId, seq, true);
        });
      }
      return;
    }
    void botSpace
      .command({ type: "archiveTopic", channelId: roomId, thread: seq, archived })
      .then((err) => {
        if (err !== null) showUndoToast(err);
        else if (!archived) {
          showUndoToast("已恢复", () => {
            void botSpace.command({
              type: "archiveTopic",
              channelId: roomId,
              thread: seq,
              archived: true,
            });
          });
        }
      });
  };

  const handleSetChannelPrefs = (
    roomId: string,
    patch: { readonly pinned?: boolean; readonly muted?: boolean; readonly flagged?: boolean },
    envId?: EnvironmentId,
  ) => {
    if (isMock) {
      updateMockSpace((current) => ({
        ...current,
        rooms: current.rooms.map((room) =>
          room.id === roomId
            ? {
                ...room,
                ...(patch.pinned !== undefined
                  ? { pinned: patch.pinned, ...(patch.pinned ? { pinnedAt: Date.now() } : {}) }
                  : {}),
                ...(patch.muted !== undefined ? { muted: patch.muted } : {}),
                ...(patch.flagged !== undefined ? { flagged: patch.flagged } : {}),
              }
            : room,
        ),
      }));
      return;
    }
    if (envId !== undefined && envId !== activeEnvironmentId) {
      void runBotCommandOnEnv({
        environmentId: envId,
        input: { type: "setChannelPrefs", channelId: roomId, ...patch },
      });
      return;
    }
    void botSpace.command({ type: "setChannelPrefs", channelId: roomId, ...patch }).then((err) => {
      if (err !== null) showUndoToast(err);
    });
  };

  const handleDeleteRoom = (room: MxRoom) => {
    if (room.kind === "dm" && room.assistantId) {
      if (isMock) {
        updateMockSpace((current) => ({
          ...current,
          assistants: current.assistants.filter((a) => a.id !== room.assistantId),
          rooms: current.rooms.filter((r) => r.id !== room.id),
        }));
        showUndoToast(`已删除「${room.title}」`);
        return;
      }
      void botSpace.command({ type: "deleteAssistant", id: room.assistantId }).then((err) => {
        if (err !== null) showUndoToast(err);
        else showUndoToast(`已删除「${room.title}」`);
      });
      return;
    }
    if (room.kind === "channel" && !isLobbyRoom(room)) {
      setDeletingChannel(room);
      return;
    }
    showUndoToast("默认大厅不能删除");
  };

  const [deletingChannel, setDeletingChannel] = useState<MxRoom | null>(null);

  const confirmDeleteChannel = () => {
    if (deletingChannel === null) return;
    const target = deletingChannel;
    if (isMock) {
      updateMockSpace((current) => ({
        ...current,
        rooms: current.rooms.filter((r) => r.id !== target.id),
        messages: current.messages.filter((m) => m.roomId !== target.id),
      }));
      showUndoToast(`已删除「${target.title}」`);
      if (activeRoom?.id === target.id) navigateSpace({ channel: "general" });
      return;
    }
    void botSpace.command({ type: "deleteChannel", channelId: target.id }).then((err) => {
      if (err !== null) {
        showUndoToast(err);
        return;
      }
      showUndoToast(`已删除「${target.title}」`);
      if (activeRoom?.id === target.id) navigateSpace({ channel: "general" });
    });
  };

  const standaloneTopic =
    activeRoom !== undefined &&
    parsed.thread !== undefined &&
    parsed.solo === "1" &&
    space !== null &&
    space.messages.some(
      (message) => message.roomId === activeRoom.id && message.seq === parsed.thread,
    );

  return (
    <div className="mx-bot-sidebar flex min-h-0 flex-1 flex-col">
      {space === null ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-xs text-muted-foreground">
          <span>{botSpace.error !== null ? `连接失败：${botSpace.error}` : "正在连接空间…"}</span>
          {hasMultiMachines &&
            primaryEnvironmentId !== null &&
            activeEnvironmentId !== primaryEnvironmentId && (
              <button
                type="button"
                className="rounded-md px-2.5 py-1 text-xs text-foreground/80 hover:bg-accent hover:text-foreground"
                onClick={() => handleSwitchMachine(primaryEnvironmentId)}
              >
                返回默认机器
              </button>
            )}
        </div>
      ) : (
        <MessengerList
          space={space}
          now={now}
          roomId={standaloneTopic ? undefined : activeRoom?.id}
          activeThreadKey={
            activeRoom !== undefined && parsed.thread !== undefined
              ? `${activeRoom.id}:${parsed.thread}`
              : undefined
          }
          standaloneTopic={standaloneTopic}
          machines={machineSpaces}
          activeEnvironmentId={activeEnvironmentId}
          onSwitchMachine={handleSwitchMachine}
          onOpenRoom={handleOpenRoom}
          onOpenThread={handleOpenThread}
          onOpenSettings={handleOpenSettingsForRoom}
          onCreateChannel={handleCreateChannel}
          onCreateAssistant={handleCreateAssistant}
          onArchiveTask={handleArchiveTask}
          onArchiveTopic={handleArchiveTopic}
          onSetChannelPrefs={handleSetChannelPrefs}
          onDeleteRoom={handleDeleteRoom}
        />
      )}
      <SidebarChromeFooter />
      <DeleteChannelDialog
        open={deletingChannel !== null}
        channelName={deletingChannel?.title ?? ""}
        onClose={() => setDeletingChannel(null)}
        onConfirm={confirmDeleteChannel}
      />
      {ui.undoToast !== null && (
        <div className="mx-undo-toast" key={ui.undoToast.at} role="status">
          <span>{ui.undoToast.text}</span>
          {ui.undoToast.onUndo && (
            <button
              type="button"
              className="mx-undo-btn"
              onClick={() => {
                ui.undoToast?.onUndo?.();
                dismissUndoToast();
              }}
            >
              撤销
            </button>
          )}
        </div>
      )}
    </div>
  );
}
