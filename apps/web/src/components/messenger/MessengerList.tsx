import type { EnvironmentId } from "@t3tools/contracts";
import {
  ArchiveIcon,
  ArrowLeftIcon,
  AtSignIcon,
  BellOffIcon,
  BotIcon,
  CheckCircle2Icon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleDotIcon,
  EyeIcon,
  EyeOffIcon,
  FlagIcon,
  HashIcon,
  MessageCircleIcon,
  MessageSquareIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchIcon,
  SettingsIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { createPortal } from "react-dom";

import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarInput } from "../ui/sidebar";
import { SidebarSearchField } from "../sidebar/SidebarSearchField";
import { CreateChannelDialog } from "./CreateChannelDialog";
import { AssistantFace, isLobbyRoom, RoomFace, TopicChannelBadge, TopicFace } from "./Faces";
import {
  anyAssistantOf,
  assistantOf,
  isDepartedAssistant,
  listTime,
  oneLine,
  roomMessages,
  roomPreview,
  spaceAllTopics,
  spaceMessageTopics,
  speakerName,
  type MxAssistant,
  type MxRoom,
  type MxSpace,
  type MxSubscribedTopic,
} from "./messengerModel";
import {
  clearMarkUnreadTopic,
  isRoomPinnedInState,
  roomPinKey,
  setGroupRailOpen,
  solveRoom,
  toggleCollapsedMachine,
  toggleFlagRoom,
  toggleFlagTopic,
  toggleMarkUnreadRoom,
  toggleMarkUnreadTopic,
  toggleMuteRoom,
  toggleMuteTopic,
  togglePinRoom,
  toggleVisibleTab,
  unsolveRoom,
  useMessengerUiState,
  type BotSidebarTabKey,
} from "./messengerUiStore";

export interface MessengerMachineSpace {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly connected: boolean;
  readonly isLocal?: boolean | undefined;
  readonly space: MxSpace | null;
}

type ScopeTab = "all" | BotSidebarTabKey;

type MessageListRow =
  | { readonly kind: "room"; readonly key: string; readonly at: number; readonly room: MxRoom }
  | {
      readonly kind: "topic";
      readonly key: string;
      readonly at: number;
      readonly topic: MxSubscribedTopic;
    };

type ContextMenuState =
  | {
      readonly kind: "room";
      readonly x: number;
      readonly y: number;
      readonly room: MxRoom;
      readonly environmentId?: EnvironmentId | undefined;
      readonly space?: MxSpace | undefined;
    }
  | {
      readonly kind: "topic";
      readonly x: number;
      readonly y: number;
      readonly topic: MxSubscribedTopic;
    };

interface PinnedTileEntry {
  readonly key: string;
  readonly room: MxRoom;
  readonly space: MxSpace;
  readonly environmentId?: EnvironmentId | undefined;
  readonly machineLabel?: string | undefined;
  readonly machineColor?: string | undefined;
  readonly machineConnected?: boolean | undefined;
}

const PRIMARY_GROUP_KEYS: ReadonlyArray<BotSidebarTabKey> = ["unread", "waiting", "mention"];
const CATEGORY_GROUP_KEYS: ReadonlyArray<BotSidebarTabKey> = [
  "dm",
  "channel",
  "topic",
  "settled",
  "solved",
];

const GROUP_LABELS: Readonly<Record<ScopeTab, string>> = {
  all: "消息",
  unread: "未读",
  waiting: "标记",
  mention: "@我",
  dm: "助手",
  channel: "频道",
  topic: "话题",
  settled: "已收尾",
  solved: "已完成",
};

const CUSTOMIZABLE_TABS: ReadonlyArray<{ readonly key: BotSidebarTabKey; readonly label: string }> =
  [...PRIMARY_GROUP_KEYS, ...CATEGORY_GROUP_KEYS].map((key) => ({
    key,
    label: GROUP_LABELS[key],
  }));

const MACHINE_ACCENT_COLORS = [
  "#22c55e",
  "#3b82f6",
  "#d97706",
  "#8b5cf6",
  "#0ea5e9",
  "#ec4899",
] as const;

function machineAccentColor(index: number): string {
  return MACHINE_ACCENT_COLORS[index % MACHINE_ACCENT_COLORS.length]!;
}

function GroupRailToggleIcon({ open }: { readonly open: boolean }) {
  return (
    <svg
      className="mx-v2-group-toggle-ico"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {open ? <path d="M5 4L2 8l3 4" /> : <path d="M2 4l3 4-3 4" />}
      <path d="M8 4h6M8 8h6M8 12h6" />
    </svg>
  );
}

export function MessengerList(props: {
  readonly space: MxSpace;
  readonly now: number;
  readonly roomId: string | undefined;
  readonly activeThreadKey?: string | undefined;
  readonly standaloneTopic?: boolean | undefined;
  readonly machines?: ReadonlyArray<MessengerMachineSpace> | undefined;
  readonly activeEnvironmentId?: EnvironmentId | null | undefined;
  readonly onSwitchMachine?: ((environmentId: EnvironmentId) => void) | undefined;
  readonly onOpenRoom: (roomId: string, environmentId?: EnvironmentId) => void;
  readonly onOpenThread: (roomId: string, seq: number, environmentId?: EnvironmentId) => void;
  readonly onOpenSettings: (roomId: string) => void;
  readonly onCreateChannel: (
    name: string,
    memberIds: ReadonlyArray<string>,
    environmentId?: EnvironmentId,
  ) => void;
  readonly onCreateAssistant: (environmentId?: EnvironmentId) => void;
  readonly onArchiveTask?: ((taskId: string, archived: boolean) => void) | undefined;
  readonly onArchiveTopic?: ((roomId: string, seq: number, archived: boolean) => void) | undefined;
  readonly onSetChannelPrefs?:
    | ((
        roomId: string,
        patch: { readonly pinned?: boolean; readonly muted?: boolean; readonly flagged?: boolean },
        environmentId?: EnvironmentId,
      ) => void)
    | undefined;
  readonly onDeleteRoom: (room: MxRoom) => void;
}) {
  const { space, now, machines, activeEnvironmentId } = props;
  const hasMultiMachines = machines !== undefined && machines.length >= 2;
  const ui = useMessengerUiState();
  const [scope, setScope] = useState<ScopeTab>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [creatingEnvId, setCreatingEnvId] = useState<EnvironmentId | null>(null);
  const [machineMenuOpen, setMachineMenuOpen] = useState(false);
  const [showAllMachines, setShowAllMachines] = useState(true);
  const [tabFilterOpen, setTabFilterOpen] = useState(false);
  const [newMenu, setNewMenu] = useState<"root" | "chat" | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const searchVisible = searchOpen || query !== "";

  const openAndFocusSearch = () => {
    setSearchOpen(true);
    window.requestAnimationFrame(() => {
      searchRef.current?.focus();
    });
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener for Cmd+K search focus and Escape dismissal
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setContextMenu(null);
        setTabFilterOpen(false);
        setMachineMenuOpen(false);
        setNewMenu((current) => (current === "chat" ? "root" : null));
        if (document.activeElement === searchRef.current) {
          setQuery("");
          setSearchOpen(false);
        }
        return;
      }
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k" || event.isComposing)
        return;
      const editable =
        event.target instanceof HTMLElement &&
        event.target.closest("input, textarea, [contenteditable]");
      if (editable) return;
      event.preventDefault();
      setSearchOpen(true);
      window.requestAnimationFrame(() => {
        searchRef.current?.focus();
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes floating popovers on outside click
  useEffect(() => {
    if (!contextMenu && !tabFilterOpen && newMenu === null && !machineMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.closest("[data-mx-popover]")) return;
      setContextMenu(null);
      setTabFilterOpen(false);
      setNewMenu(null);
      setMachineMenuOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [contextMenu, tabFilterOpen, newMenu, machineMenuOpen]);

  const effectiveScope: ScopeTab = scope !== "all" && !ui.visibleTabs[scope] ? "all" : scope;
  const activeMachine = hasMultiMachines
    ? (machines.find((m) => m.environmentId === activeEnvironmentId) ?? machines[0])
    : undefined;
  const otherMachinesHaveUnread =
    hasMultiMachines && activeMachine !== undefined
      ? machines.some(
          (m) =>
            m.environmentId !== activeMachine.environmentId &&
            (m.space?.rooms.some((r) => (r.unread ?? 0) > 0) ?? false),
        )
      : false;

  const createChannel = (envId?: EnvironmentId) => {
    setNewMenu(null);
    setMachineMenuOpen(false);
    setCreatingEnvId(envId ?? activeEnvironmentId ?? null);
    setCreating(true);
  };

  const createAssistant = (envId?: EnvironmentId) => {
    setNewMenu(null);
    setMachineMenuOpen(false);
    props.onCreateAssistant(envId);
  };

  const workingInRoom = (roomId: string, targetSpace: MxSpace = space) =>
    targetSpace.messages.some(
      (message) =>
        message.roomId === roomId &&
        message.thread === undefined &&
        message.kind !== "dispatch" &&
        message.kind !== "task-mirror" &&
        message.task === undefined &&
        message.state === "working" &&
        message.by !== "me",
    );
  const needle = query.trim().toLowerCase();
  const matches = (haystack: string) => needle === "" || haystack.toLowerCase().includes(needle);
  const latest = (room: MxRoom) => roomMessages(space, room.id).at(-1)?.at ?? room.lastAt;

  const hasExplicitLocalMachine = hasMultiMachines && machines.some((m) => m.isLocal === true);
  const isLegacyPinEnv = (envId: EnvironmentId | undefined): boolean => {
    if (!hasMultiMachines || envId === undefined) return true;
    const machine = machines.find((m) => m.environmentId === envId);
    if (!machine) return false;
    return hasExplicitLocalMachine
      ? machine.isLocal === true
      : machine.environmentId === machines[0]?.environmentId;
  };

  const useServerPrefs = props.onSetChannelPrefs !== undefined;
  const isRoomPinned = (room: MxRoom, envId?: EnvironmentId) =>
    useServerPrefs
      ? room.pinned === true
      : isRoomPinnedInState(ui, room.id, envId, { legacyFallback: isLegacyPinEnv(envId) });
  const isRoomMuted = (room: MxRoom) =>
    useServerPrefs ? room.muted === true : ui.mutedRoomIds.includes(room.id);
  const isRoomFlagged = (room: MxRoom) =>
    useServerPrefs ? room.flagged === true : ui.flaggedRoomIds.includes(room.id);

  const pinnedEntries: ReadonlyArray<PinnedTileEntry> = (() => {
    if (!hasMultiMachines) {
      if (useServerPrefs) {
        return space.rooms
          .filter((room) => room.pinned === true)
          .toSorted((a, b) => (a.pinnedAt ?? 0) - (b.pinnedAt ?? 0))
          .map((room) => ({
            key: room.id,
            room,
            space,
          }));
      }
      return ui.pinnedRoomIds
        .map((id) => space.rooms.find((room) => room.id === id))
        .filter((room): room is MxRoom => room !== undefined)
        .map((room) => ({
          key: room.id,
          room,
          space,
        }));
    }

    const entries: PinnedTileEntry[] = [];
    const seen = new Set<string>();
    const addEntry = (machine: MessengerMachineSpace, machineIndex: number, room: MxRoom) => {
      if (!machine.space) return;
      const key = roomPinKey(machine.environmentId, room.id);
      if (seen.has(key)) return;
      seen.add(key);
      entries.push({
        key,
        room,
        space: machine.space,
        environmentId: machine.environmentId,
        machineLabel: machine.label,
        machineColor: machineAccentColor(machineIndex),
        machineConnected: machine.connected,
      });
    };

    const candidateMachines = showAllMachines
      ? machines.map((machine, idx) => ({ machine, idx }))
      : activeMachine !== undefined
        ? [
            {
              machine: activeMachine,
              idx: Math.max(
                0,
                machines.findIndex((m) => m.environmentId === activeMachine.environmentId),
              ),
            },
          ]
        : [];

    if (useServerPrefs) {
      const serverPinned: Array<{
        machine: MessengerMachineSpace;
        idx: number;
        room: MxRoom;
      }> = [];
      for (const { machine, idx } of candidateMachines) {
        if (!machine.space) continue;
        for (const room of machine.space.rooms) {
          if (room.pinned === true) {
            serverPinned.push({ machine, idx, room });
          }
        }
      }
      serverPinned.sort((a, b) => (a.room.pinnedAt ?? 0) - (b.room.pinnedAt ?? 0));
      for (const item of serverPinned) {
        addEntry(item.machine, item.idx, item.room);
      }
      return entries;
    }

    for (const key of ui.pinnedRoomKeys) {
      for (const { machine, idx } of candidateMachines) {
        if (!machine.space) continue;
        const prefix = `${machine.environmentId}::`;
        if (!key.startsWith(prefix)) continue;
        const targetRoomId = key.slice(prefix.length);
        const found = machine.space.rooms.find((room) => room.id === targetRoomId);
        if (found) {
          addEntry(machine, idx, found);
        }
      }
    }

    for (const legacyRoomId of ui.pinnedRoomIds) {
      for (const { machine, idx } of candidateMachines) {
        if (!machine.space || !isLegacyPinEnv(machine.environmentId)) continue;
        const found = machine.space.rooms.find((room) => room.id === legacyRoomId);
        if (found) {
          addEntry(machine, idx, found);
        }
      }
    }

    return entries;
  })();

  const sortedRooms = [...space.rooms].toSorted((left, right) => latest(right) - latest(left));

  const allActiveRooms = sortedRooms.filter((room) => {
    const isSolved = ui.solvedRoomIds.includes(room.id);
    if (needle === "") {
      return !isSolved;
    }
    return matches(room.title) || matches(roomPreview(space, room));
  });

  const talkedTo = new Set(
    space.rooms.filter((room) => room.kind === "dm").map((room) => room.assistantId),
  );
  const freshAssistants = space.assistants.filter((assistant) => !talkedTo.has(assistant.id));

  const isActiveDmRoom = (room: MxRoom) =>
    room.kind === "dm" && assistantOf(space, room.assistantId) !== undefined;

  const dmRooms = sortedRooms.filter(
    (room) => isActiveDmRoom(room) && (matches(room.title) || matches(roomPreview(space, room))),
  );
  const dmFresh = freshAssistants.filter(
    (assistant) =>
      matches(assistant.name) ||
      matches(assistant.tagline) ||
      (assistant.remote !== undefined && matches(assistant.remote.environmentLabel)),
  );

  const channelRooms = sortedRooms.filter(
    (room) => room.kind === "channel" && (matches(room.title) || matches(roomPreview(space, room))),
  );

  const unreadRooms = sortedRooms.filter(
    (room) =>
      !ui.solvedRoomIds.includes(room.id) &&
      (room.unread > 0 || ui.markedUnreadRoomIds.includes(room.id)) &&
      (matches(room.title) || matches(roomPreview(space, room))),
  );

  const flaggedRooms = sortedRooms.filter(
    (room) => isRoomFlagged(room) && (matches(room.title) || matches(roomPreview(space, room))),
  );

  const mentionRooms = sortedRooms.filter(
    (room) =>
      !ui.solvedRoomIds.includes(room.id) &&
      (room.unreadMentions ?? 0) > 0 &&
      (matches(room.title) || matches(roomPreview(space, room))),
  );

  const solvedRooms = sortedRooms.filter(
    (room) =>
      ui.solvedRoomIds.includes(room.id) &&
      (matches(room.title) || matches(roomPreview(space, room))),
  );

  const allTopics = spaceAllTopics(space);
  const baseMessageTopics = spaceMessageTopics(space);
  const allMessageTopics =
    props.standaloneTopic &&
    props.activeThreadKey !== undefined &&
    !baseMessageTopics.some((topic) => topic.key === props.activeThreadKey)
      ? (() => {
          const active = allTopics.find((topic) => topic.key === props.activeThreadKey);
          return active !== undefined && !active.topicState.archived
            ? [active, ...baseMessageTopics]
            : baseMessageTopics;
        })()
      : baseMessageTopics;
  const allOpenTopics = allTopics.filter((topic) => !topic.topicState.archived);
  const allSettledTopics = allTopics.filter((topic) => topic.topicState.archived);
  const allFlaggedTopics = allTopics.filter((topic) => ui.flaggedTopicKeys.includes(topic.key));
  const matchesTopic = ({ title, roomId }: MxSubscribedTopic) => {
    if (matches(title)) return true;
    const originRoom = space.rooms.find((room) => room.id === roomId);
    return originRoom !== undefined && matches(originRoom.title);
  };
  const messageTopics = allMessageTopics.filter(matchesTopic);
  const unreadTopics = allMessageTopics.filter(
    (topic) => ui.markedUnreadTopicKeys.includes(topic.key) && matchesTopic(topic),
  );
  const flaggedTopics = allFlaggedTopics.filter(matchesTopic);
  const topics = allOpenTopics.filter(matchesTopic);
  const settledTopics = allSettledTopics.filter(matchesTopic);

  const unreadMessageRows: ReadonlyArray<MessageListRow> = [
    ...unreadRooms.map((room): MessageListRow => ({
      kind: "room",
      key: room.id,
      at: latest(room),
      room,
    })),
    ...unreadTopics.map((topic): MessageListRow => ({
      kind: "topic",
      key: topic.key,
      at: topic.lastAt,
      topic,
    })),
  ].toSorted((left, right) => right.at - left.at);

  const flaggedMessageRows: ReadonlyArray<MessageListRow> = [
    ...flaggedRooms.map((room): MessageListRow => ({
      kind: "room",
      key: room.id,
      at: latest(room),
      room,
    })),
    ...flaggedTopics.map((topic): MessageListRow => ({
      kind: "topic",
      key: topic.key,
      at: topic.lastAt,
      topic,
    })),
  ].toSorted((left, right) => right.at - left.at);

  const openRoomContextMenu = (
    event: ReactMouseEvent,
    room: MxRoom,
    options?: {
      readonly environmentId?: EnvironmentId | undefined;
      readonly space?: MxSpace | undefined;
    },
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const x = Math.min(event.clientX, window.innerWidth - 196);
    const y = Math.min(event.clientY, window.innerHeight - 250);
    setContextMenu({
      kind: "room",
      x,
      y,
      room,
      environmentId: options?.environmentId,
      space: options?.space,
    });
  };

  const openTopicContextMenu = (event: ReactMouseEvent, topic: MxSubscribedTopic) => {
    event.preventDefault();
    event.stopPropagation();
    const x = Math.min(event.clientX, window.innerWidth - 196);
    const y = Math.min(event.clientY, window.innerHeight - 180);
    setContextMenu({ kind: "topic", x, y, topic });
  };

  const canArchiveTopic = (topic: MxSubscribedTopic) => {
    const isSettled = topic.topicState.archived;
    return (
      !topic.topicState.inProgress &&
      (props.onArchiveTopic !== undefined ||
        (props.onArchiveTask !== undefined &&
          topic.topicState.tasks.length > 0 &&
          (isSettled
            ? topic.topicState.tasks.some((item) => item.archived === true)
            : topic.topicState.tasks.some((item) => item.archived !== true))))
    );
  };

  const archiveTopicRow = (topic: MxSubscribedTopic) => {
    if (topic.topicState.inProgress) return;
    const nextArchived = !topic.topicState.archived;
    if (nextArchived) {
      clearMarkUnreadTopic(topic.key);
    }
    if (props.onArchiveTopic !== undefined) {
      props.onArchiveTopic(topic.roomId, topic.recordSeq, nextArchived);
      return;
    }
    if (props.onArchiveTask === undefined || topic.topicState.tasks.length === 0) return;
    const targets = topic.topicState.tasks.filter((item) =>
      nextArchived ? item.archived !== true : item.archived === true,
    );
    for (const target of targets.length > 0 ? targets : topic.topicState.tasks) {
      props.onArchiveTask(target.id, nextArchived);
    }
  };

  const renderRoomRow = (
    room: MxRoom,
    options: {
      readonly allowSolve: boolean;
      readonly space?: MxSpace;
      readonly environmentId?: EnvironmentId;
    },
  ) => {
    const targetSpace = options.space ?? space;
    const targetEnvId = options.environmentId;
    const isSameEnv =
      !hasMultiMachines || targetEnvId === undefined || targetEnvId === activeEnvironmentId;
    const isSelected = isSameEnv && room.id === props.roomId;
    const isSolved = ui.solvedRoomIds.includes(room.id);
    const isFlagged = isRoomFlagged(room);
    const isMuted = isRoomMuted(room);
    const isMarkedUnread = ui.markedUnreadRoomIds.includes(room.id);
    const unreadCount = room.unread > 0 ? room.unread : isMarkedUnread ? 1 : 0;
    const hasUnreadMentionMe = (room.unreadMentions ?? 0) > 0;
    const assistant =
      room.kind === "dm" ? anyAssistantOf(targetSpace, room.assistantId) : undefined;
    const isDepartedDm = room.kind === "dm" && isDepartedAssistant(targetSpace, room.assistantId);

    const isWorking = targetSpace.messages.some(
      (message) =>
        message.roomId === room.id &&
        message.thread === undefined &&
        message.kind !== "dispatch" &&
        message.kind !== "task-mirror" &&
        message.task === undefined &&
        message.state === "working" &&
        message.by !== "me",
    );
    const isWaiting =
      !isWorking &&
      targetSpace.messages.some(
        (message) =>
          message.roomId === room.id &&
          !(
            message.thread !== undefined &&
            targetSpace.archivedTopics?.[`${room.id}:${message.thread}`] === true
          ) &&
          (message.waiting === true ||
            (message.task !== undefined &&
              message.task.archived !== true &&
              message.task.status === "waiting")),
      );
    const roomLatest = roomMessages(targetSpace, room.id).at(-1)?.at ?? room.lastAt;
    const openThisRoom = () =>
      targetEnvId !== undefined
        ? props.onOpenRoom(room.id, targetEnvId)
        : props.onOpenRoom(room.id);

    return (
      <div
        key={targetEnvId !== undefined ? `${targetEnvId}:${room.id}` : room.id}
        className="mx-v2-row group"
        data-on={isSelected || undefined}
        data-unread={unreadCount > 0 || undefined}
        data-flagged={isFlagged || undefined}
        data-mention-me={hasUnreadMentionMe || undefined}
        data-muted={isMuted || undefined}
        onClick={openThisRoom}
        onContextMenu={(event) =>
          openRoomContextMenu(event, room, {
            environmentId:
              targetEnvId ?? (hasMultiMachines ? (activeEnvironmentId ?? undefined) : undefined),
            space: targetSpace,
          })
        }
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openThisRoom();
          }
        }}
      >
        <div className="mx-v2-row-avatar">
          {room.kind === "dm" ? (
            <AssistantFace assistant={assistant} size={36} working={isWorking} animate />
          ) : (
            <RoomFace size={36} room={room} assistants={targetSpace.assistants} />
          )}
          {isWaiting ? (
            <span className="mx-felt-badge mx-felt-waiting" aria-label="等你拍板">
              !
            </span>
          ) : unreadCount > 0 ? (
            <span
              className="mx-felt-badge mx-felt-unread"
              data-muted={isMuted || undefined}
              data-mention-me={hasUnreadMentionMe || undefined}
            >
              {isMuted && !hasUnreadMentionMe ? "" : unreadCount > 99 ? "99+" : unreadCount}
            </span>
          ) : null}
        </div>
        <div className="mx-v2-row-main">
          <div className="mx-v2-row-top">
            <span className="mx-v2-row-title">
              {room.title}
              {isDepartedDm && <span className="mx-departed-tag">已离职</span>}
              {isSolved && <span className="mx-v2-solved-tag">已收起</span>}
              {isFlagged && <FlagIcon className="mx-v2-flagged-ico" aria-label="已标记" />}
              {isMuted && <BellOffIcon className="mx-v2-muted-ico" aria-label="免打扰" />}
            </span>
            {isWorking ? (
              <span className="mx-v2-row-working" aria-label="后台执行中">
                <i />
                <i />
                <i />
              </span>
            ) : (
              <span className="mx-v2-row-time">{listTime(roomLatest, now)}</span>
            )}
            {options.allowSolve && !isSolved && (
              <SharedTooltipTrigger
                side="right"
                label="收尾会话"
                render={
                  <button
                    type="button"
                    className="mx-v2-solve-btn"
                    aria-label="收尾会话"
                    onClick={(event) => {
                      event.stopPropagation();
                      solveRoom(room.id);
                    }}
                  >
                    <CheckIcon className="size-3.5" />
                    <span>收尾</span>
                  </button>
                }
              />
            )}
            {isSolved && (
              <SharedTooltipTrigger
                side="right"
                label="重新打开会话"
                render={
                  <button
                    type="button"
                    className="mx-v2-solve-btn"
                    aria-label="重新打开会话"
                    onClick={(event) => {
                      event.stopPropagation();
                      unsolveRoom(room.id);
                    }}
                  >
                    <RotateCcwIcon className="size-3.5" />
                    <span>恢复</span>
                  </button>
                }
              />
            )}
          </div>
          <div className="mx-v2-row-preview">
            {hasUnreadMentionMe && <span className="mx-v2-mention-me">[有人@我]</span>}
            {roomPreview(targetSpace, room)}
          </div>
        </div>
      </div>
    );
  };

  const renderFreshAssistantRow = (assistant: MxAssistant, targetEnvId?: EnvironmentId) => {
    const openDm = () =>
      targetEnvId !== undefined
        ? props.onOpenRoom(`dm-${assistant.id}`, targetEnvId)
        : props.onOpenRoom(`dm-${assistant.id}`);
    return (
      <div
        key={
          targetEnvId !== undefined
            ? `${targetEnvId}:fresh-${assistant.id}`
            : `fresh-${assistant.id}`
        }
        className="mx-v2-row"
        onClick={openDm}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openDm();
          }
        }}
      >
        <div className="mx-v2-row-avatar">
          <AssistantFace assistant={assistant} size={36} animate />
        </div>
        <div className="mx-v2-row-main">
          <div className="mx-v2-row-top">
            <span className="mx-v2-row-title">{assistant.name}</span>
            {assistant.remote !== undefined && (
              <span className="mx-v2-row-time">@{assistant.remote.environmentLabel}</span>
            )}
          </div>
          <div className="mx-v2-row-preview">{assistant.tagline}</div>
        </div>
      </div>
    );
  };

  const renderTopicRow = (
    topic: MxSubscribedTopic,
    options?: {
      readonly space?: MxSpace;
      readonly environmentId?: EnvironmentId;
    },
  ) => {
    const targetSpace = options?.space ?? space;
    const targetEnvId = options?.environmentId;
    const { key, roomId, recordSeq, title, root, task, topicState, effectiveStatus, lastAt } =
      topic;
    const isSameEnv =
      !hasMultiMachines || targetEnvId === undefined || targetEnvId === activeEnvironmentId;
    const isSelected = isSameEnv && props.activeThreadKey === key;
    const isSettled = topicState.archived;
    const isWorking = !isSettled && effectiveStatus === "running";
    const isWaiting = !isSettled && !isWorking && effectiveStatus === "waiting";
    const isMarkedUnread = !isSettled && ui.markedUnreadTopicKeys.includes(key);
    const isFlagged = ui.flaggedTopicKeys.includes(key);
    const isMuted = ui.mutedTopicKeys.includes(key);
    const last = topicState.replies.at(-1);

    const participantIds = new Set<string>();
    const addParticipant = (id: string | undefined) => {
      if (id !== undefined && id !== "me") participantIds.add(id);
    };
    addParticipant(root?.by);
    for (const item of topicState.tasks) {
      addParticipant(item.requesterId);
      addParticipant(item.doerId);
    }
    addParticipant(task?.doerId);
    for (const reply of topicState.replies) {
      addParticipant(reply.by);
    }
    addParticipant(topicState.activeActorId);

    const participants = [...participantIds]
      .map((id) => assistantOf(targetSpace, id))
      .filter((assistant): assistant is MxAssistant => assistant !== undefined);

    const actor =
      assistantOf(targetSpace, topicState.activeActorId ?? task?.doerId ?? last?.by ?? root?.by) ??
      participants[0];

    const previewLine =
      last !== undefined
        ? `${speakerName(targetSpace, last.by, "你")}：${oneLine(last.text)}`
        : isWorking
          ? `${actor?.name ?? "助手"}：工作中`
          : oneLine(root?.text ?? "");

    const canArchive = canArchiveTopic(topic);
    const originRoom = targetSpace.rooms.find((room) => room.id === roomId);

    const toggleTopicArchive = (event: ReactMouseEvent) => {
      event.stopPropagation();
      archiveTopicRow(topic);
    };

    const openThisTopic = () =>
      targetEnvId !== undefined
        ? props.onOpenThread(roomId, recordSeq, targetEnvId)
        : props.onOpenThread(roomId, recordSeq);

    return (
      <div
        key={targetEnvId !== undefined ? `${targetEnvId}:${key}` : key}
        className="mx-v2-row"
        data-kind="topic"
        data-settled={isSettled || undefined}
        data-on={isSelected || undefined}
        data-unread={isMarkedUnread || undefined}
        data-flagged={isFlagged || undefined}
        data-muted={isMuted || undefined}
        onClick={openThisTopic}
        onContextMenu={(event) => openTopicContextMenu(event, topic)}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openThisTopic();
          }
        }}
      >
        <div className="mx-v2-row-avatar">
          <TopicFace size={36} settled={isSettled} />
          {originRoom !== undefined && (
            <TopicChannelBadge
              room={originRoom}
              assistants={targetSpace.assistants}
              assistant={
                originRoom.kind === "dm"
                  ? anyAssistantOf(targetSpace, originRoom.assistantId)
                  : undefined
              }
              settled={isSettled}
            />
          )}
          {isWaiting ? (
            <span className="mx-felt-badge mx-felt-waiting" aria-label="等你拍板">
              !
            </span>
          ) : isMarkedUnread ? (
            <span className="mx-felt-badge mx-felt-unread" data-muted={isMuted || undefined}>
              {isMuted ? "" : 1}
            </span>
          ) : null}
        </div>
        <div className="mx-v2-row-main">
          <div className="mx-v2-row-top">
            <span className="mx-v2-row-title">
              <span className="mx-v2-row-title-text">{title}</span>
              {isFlagged && <FlagIcon className="mx-v2-flagged-ico" aria-label="已标记" />}
              {isMuted && <BellOffIcon className="mx-v2-muted-ico" aria-label="免打扰" />}
            </span>
            {isWorking ? (
              <span className="mx-v2-row-working" aria-label="后台执行中">
                <i />
                <i />
                <i />
              </span>
            ) : (
              <span className="mx-v2-row-time">{listTime(lastAt, now)}</span>
            )}
            {canArchive && (
              <SharedTooltipTrigger
                side="right"
                label={isSettled ? "重新打开话题" : "收尾话题"}
                render={
                  <button
                    type="button"
                    className="mx-v2-solve-btn"
                    aria-label={isSettled ? "重新打开话题" : "收尾话题"}
                    onClick={toggleTopicArchive}
                  >
                    {isSettled ? (
                      <>
                        <RotateCcwIcon className="size-3.5" />
                        <span>恢复</span>
                      </>
                    ) : (
                      <>
                        <CheckIcon className="size-3.5" />
                        <span>收尾</span>
                      </>
                    )}
                  </button>
                }
              />
            )}
          </div>
          <div className="mx-v2-row-preview">{previewLine}</div>
        </div>
      </div>
    );
  };

  const allMessageRows: ReadonlyArray<MessageListRow> = [
    ...allActiveRooms.map((room): MessageListRow => ({
      kind: "room",
      key: room.id,
      at: latest(room),
      room,
    })),
    ...messageTopics.map((topic): MessageListRow => ({
      kind: "topic",
      key: topic.key,
      at: topic.lastAt,
      topic,
    })),
  ].toSorted((left, right) => right.at - left.at);

  const groupCounts: Readonly<Record<ScopeTab, number>> = {
    all: allMessageRows.length,
    unread:
      sortedRooms.filter(
        (room) =>
          !ui.solvedRoomIds.includes(room.id) &&
          (room.unread > 0 || ui.markedUnreadRoomIds.includes(room.id)),
      ).length +
      allMessageTopics.filter((topic) => ui.markedUnreadTopicKeys.includes(topic.key)).length,
    waiting: sortedRooms.filter((room) => isRoomFlagged(room)).length + allFlaggedTopics.length,
    mention: sortedRooms.filter(
      (room) => !ui.solvedRoomIds.includes(room.id) && (room.unreadMentions ?? 0) > 0,
    ).length,
    dm: sortedRooms.filter(isActiveDmRoom).length + freshAssistants.length,
    channel: sortedRooms.filter((room) => room.kind === "channel").length,
    topic: allOpenTopics.length,
    settled: allSettledTopics.length,
    solved: sortedRooms.filter((room) => ui.solvedRoomIds.includes(room.id)).length,
  };

  const renderGroupIcon = (key: ScopeTab) => {
    switch (key) {
      case "all":
        return <MessageSquareIcon className="mx-v2-group-ico" />;
      case "unread":
        return <CircleDotIcon className="mx-v2-group-ico" />;
      case "waiting":
        return <FlagIcon className="mx-v2-group-ico" />;
      case "mention":
        return <AtSignIcon className="mx-v2-group-ico" />;
      case "dm":
        return <BotIcon className="mx-v2-group-ico" />;
      case "channel":
        return <HashIcon className="mx-v2-group-ico" />;
      case "topic":
        return <MessageCircleIcon className="mx-v2-group-ico" />;
      case "settled":
        return <ArchiveIcon className="mx-v2-group-ico" />;
      case "solved":
        return <CheckCircle2Icon className="mx-v2-group-ico" />;
    }
  };

  const renderGroupTab = (key: ScopeTab) => {
    const count = groupCounts[key];
    const isAlert = (key === "unread" || key === "mention") && count > 0;
    return (
      <button
        key={key}
        type="button"
        role="tab"
        aria-selected={effectiveScope === key}
        className="mx-v2-group-item"
        data-on={effectiveScope === key || undefined}
        onClick={() => setScope(key)}
      >
        {renderGroupIcon(key)}
        <span className="mx-v2-group-item-label">{GROUP_LABELS[key]}</span>
        {key !== "all" && count > 0 && (
          <span className="mx-v2-group-count" data-alert={isAlert || undefined}>
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>
    );
  };

  const renderMachineDropdownLabel = () => {
    if (showAllMachines) return "全部环境";
    return activeMachine?.label ?? "";
  };

  const renderMachineGroupList = () => {
    if (!hasMultiMachines) return null;
    return (
      <div className="mx-v2-machine-groups" aria-label="按机器分组">
        {machines.map((machine, idx) => {
          const mSpace = machine.space;
          const isCollapsed = ui.collapsedMachineIds.includes(machine.environmentId);
          const color = machineAccentColor(idx);
          const unreadSum = mSpace ? mSpace.rooms.reduce((sum, r) => sum + (r.unread ?? 0), 0) : 0;

          if (!mSpace) {
            return (
              <section key={machine.environmentId} className="mx-v2-machine-group">
                <button
                  type="button"
                  className="mx-v2-machine-group-head"
                  aria-expanded={!isCollapsed}
                  onClick={() => toggleCollapsedMachine(machine.environmentId)}
                >
                  <ChevronDownIcon
                    className="mx-v2-machine-group-chev"
                    data-collapsed={isCollapsed || undefined}
                    aria-hidden="true"
                  />
                  <span
                    className="mx-v2-machine-option-dot"
                    data-status={machine.connected ? "connected" : "offline"}
                    style={machine.connected ? { background: color } : undefined}
                    aria-hidden="true"
                  />
                  <span className="mx-v2-machine-group-name">{machine.label}</span>
                  <span className="mx-v2-machine-group-role">
                    {machine.connected ? "连接中" : "离线"}
                  </span>
                </button>
                {!isCollapsed && (
                  <div className="mx-v2-machine-group-empty">
                    {machine.connected ? "正在加载…" : "当前离线"}
                  </div>
                )}
              </section>
            );
          }

          const mLatest = (room: MxRoom) => roomMessages(mSpace, room.id).at(-1)?.at ?? room.lastAt;
          const mSortedRooms = [...mSpace.rooms].toSorted(
            (left, right) => mLatest(right) - mLatest(left),
          );
          const mTalkedTo = new Set(
            mSpace.rooms.filter((r) => r.kind === "dm").map((r) => r.assistantId),
          );
          const mFreshAssistants = mSpace.assistants.filter((a) => !mTalkedTo.has(a.id));
          const mIsActiveDm = (r: MxRoom) =>
            r.kind === "dm" && assistantOf(mSpace, r.assistantId) !== undefined;
          const mAllTopics = spaceAllTopics(mSpace);
          const mMessageTopics = spaceMessageTopics(mSpace);
          const mMatchesTopic = ({ title, roomId }: MxSubscribedTopic) => {
            if (matches(title)) return true;
            const origin = mSpace.rooms.find((r) => r.id === roomId);
            return origin !== undefined && matches(origin.title);
          };

          const mRows: ReadonlyArray<MessageListRow> = (() => {
            switch (effectiveScope) {
              case "all": {
                const activeRooms = mSortedRooms.filter((r) => {
                  const isSolved = ui.solvedRoomIds.includes(r.id);
                  if (needle === "") return !isSolved;
                  return matches(r.title) || matches(roomPreview(mSpace, r));
                });
                const topicsForAll = mMessageTopics.filter(mMatchesTopic);
                return [
                  ...activeRooms.map((room): MessageListRow => ({
                    kind: "room",
                    key: room.id,
                    at: mLatest(room),
                    room,
                  })),
                  ...topicsForAll.map((topic): MessageListRow => ({
                    kind: "topic",
                    key: topic.key,
                    at: topic.lastAt,
                    topic,
                  })),
                ].toSorted((left, right) => right.at - left.at);
              }
              case "unread":
                return [
                  ...mSortedRooms
                    .filter(
                      (r) =>
                        !ui.solvedRoomIds.includes(r.id) &&
                        (r.unread > 0 || ui.markedUnreadRoomIds.includes(r.id)) &&
                        (matches(r.title) || matches(roomPreview(mSpace, r))),
                    )
                    .map((room): MessageListRow => ({
                      kind: "room",
                      key: room.id,
                      at: mLatest(room),
                      room,
                    })),
                  ...mMessageTopics
                    .filter((t) => ui.markedUnreadTopicKeys.includes(t.key) && mMatchesTopic(t))
                    .map((topic): MessageListRow => ({
                      kind: "topic",
                      key: topic.key,
                      at: topic.lastAt,
                      topic,
                    })),
                ].toSorted((left, right) => right.at - left.at);
              case "waiting":
                return [
                  ...mSortedRooms
                    .filter(
                      (r) =>
                        isRoomFlagged(r) && (matches(r.title) || matches(roomPreview(mSpace, r))),
                    )
                    .map((room): MessageListRow => ({
                      kind: "room",
                      key: room.id,
                      at: mLatest(room),
                      room,
                    })),
                  ...mAllTopics
                    .filter((t) => ui.flaggedTopicKeys.includes(t.key) && mMatchesTopic(t))
                    .map((topic): MessageListRow => ({
                      kind: "topic",
                      key: topic.key,
                      at: topic.lastAt,
                      topic,
                    })),
                ].toSorted((left, right) => right.at - left.at);
              case "mention":
                return mSortedRooms
                  .filter(
                    (r) =>
                      !ui.solvedRoomIds.includes(r.id) &&
                      (r.unreadMentions ?? 0) > 0 &&
                      (matches(r.title) || matches(roomPreview(mSpace, r))),
                  )
                  .map((room): MessageListRow => ({
                    kind: "room",
                    key: room.id,
                    at: mLatest(room),
                    room,
                  }));
              case "dm":
                return mSortedRooms
                  .filter(
                    (r) => mIsActiveDm(r) && (matches(r.title) || matches(roomPreview(mSpace, r))),
                  )
                  .map((room): MessageListRow => ({
                    kind: "room",
                    key: room.id,
                    at: mLatest(room),
                    room,
                  }));
              case "channel":
                return mSortedRooms
                  .filter(
                    (r) =>
                      r.kind === "channel" && (matches(r.title) || matches(roomPreview(mSpace, r))),
                  )
                  .map((room): MessageListRow => ({
                    kind: "room",
                    key: room.id,
                    at: mLatest(room),
                    room,
                  }));
              case "topic":
                return mAllTopics
                  .filter((t) => !t.topicState.archived && mMatchesTopic(t))
                  .map((topic): MessageListRow => ({
                    kind: "topic",
                    key: topic.key,
                    at: topic.lastAt,
                    topic,
                  }));
              case "settled":
                return mAllTopics
                  .filter((t) => t.topicState.archived && mMatchesTopic(t))
                  .map((topic): MessageListRow => ({
                    kind: "topic",
                    key: topic.key,
                    at: topic.lastAt,
                    topic,
                  }));
              case "solved":
                return mSortedRooms
                  .filter(
                    (r) =>
                      ui.solvedRoomIds.includes(r.id) &&
                      (matches(r.title) || matches(roomPreview(mSpace, r))),
                  )
                  .map((room): MessageListRow => ({
                    kind: "room",
                    key: room.id,
                    at: mLatest(room),
                    room,
                  }));
            }
          })();

          const mFreshFiltered =
            effectiveScope === "dm"
              ? mFreshAssistants.filter(
                  (a) =>
                    matches(a.name) ||
                    matches(a.tagline) ||
                    (a.remote !== undefined && matches(a.remote.environmentLabel)),
                )
              : effectiveScope === "all" && needle === ""
                ? mFreshAssistants
                : [];

          const isEmpty = mRows.length === 0 && mFreshFiltered.length === 0;
          if (isEmpty && needle !== "") return null;

          return (
            <section
              key={machine.environmentId}
              className="mx-v2-machine-group"
              data-env-id={machine.environmentId}
            >
              <button
                type="button"
                className="mx-v2-machine-group-head"
                aria-expanded={!isCollapsed}
                onClick={() => toggleCollapsedMachine(machine.environmentId)}
              >
                <ChevronDownIcon
                  className="mx-v2-machine-group-chev"
                  data-collapsed={isCollapsed || undefined}
                  aria-hidden="true"
                />
                <span
                  className="mx-v2-machine-option-dot"
                  data-status={machine.connected ? "connected" : "offline"}
                  style={machine.connected ? { background: color } : undefined}
                  aria-hidden="true"
                />
                <span className="mx-v2-machine-group-name">{machine.label}</span>
                {unreadSum > 0 && (
                  <span className="mx-v2-machine-group-unread">
                    {unreadSum > 99 ? "99+" : unreadSum}
                  </span>
                )}
                <span className="mx-v2-machine-group-role">
                  {!machine.connected ? "离线" : machine.isLocal ? "本机" : "远端"}
                </span>
              </button>
              {!isCollapsed && (
                <div className="mx-v2-machine-group-body">
                  {mRows.map((row) =>
                    row.kind === "room"
                      ? renderRoomRow(row.room, {
                          allowSolve:
                            effectiveScope === "all" ||
                            effectiveScope === "unread" ||
                            effectiveScope === "waiting" ||
                            effectiveScope === "mention",
                          space: mSpace,
                          environmentId: machine.environmentId,
                        })
                      : renderTopicRow(row.topic, {
                          space: mSpace,
                          environmentId: machine.environmentId,
                        }),
                  )}
                  {effectiveScope === "all" && mFreshFiltered.length > 0 && needle === "" && (
                    <>
                      {mRows.length > 0 && <div className="mx-v2-section-label">还没聊过</div>}
                      {mFreshFiltered.map((assistant) =>
                        renderFreshAssistantRow(assistant, machine.environmentId),
                      )}
                    </>
                  )}
                  {effectiveScope === "dm" &&
                    mFreshFiltered.map((assistant) =>
                      renderFreshAssistantRow(assistant, machine.environmentId),
                    )}
                  {isEmpty && <div className="mx-v2-machine-group-empty">暂无会话</div>}
                </div>
              )}
            </section>
          );
        })}
      </div>
    );
  };

  const hasVisibleCategoryGroups = CATEGORY_GROUP_KEYS.some((key) => ui.visibleTabs[key]);
  const activeGroupLabel = GROUP_LABELS[effectiveScope];

  return (
    <aside
      className="mx-v2-side"
      data-group-rail-open={ui.groupRailOpen || undefined}
      aria-label="Trima 列表"
    >
      <div
        className="mx-v2-group-rail"
        aria-hidden={!ui.groupRailOpen || undefined}
        inert={!ui.groupRailOpen || undefined}
      >
        <div className="mx-v2-group-rail-inner">
          <div className="mx-v2-group-rail-head">
            <button
              type="button"
              className="mx-v2-group-toggle"
              aria-label="收起分组"
              onClick={() => {
                setGroupRailOpen(false);
                setTabFilterOpen(false);
              }}
            >
              <GroupRailToggleIcon open />
              <span>分组</span>
            </button>

            <div className="mx-v2-popover-anchor" data-mx-popover="">
              <button
                type="button"
                className="mx-v2-icon-btn mx-v2-group-settings-btn"
                data-tip={tabFilterOpen ? undefined : "自定义显示的分组"}
                data-tip-pos="below"
                aria-label="自定义显示的分组"
                aria-haspopup="menu"
                aria-expanded={tabFilterOpen || undefined}
                onClick={() => setTabFilterOpen((open) => !open)}
              >
                <SettingsIcon className="size-3.5" />
              </button>
              {tabFilterOpen && (
                <div className="mx-v2-menu-popover mx-v2-group-settings-popover" role="menu">
                  <div className="mx-v2-menu-title">显示的分组</div>
                  {CUSTOMIZABLE_TABS.map((tab) => {
                    const checked = ui.visibleTabs[tab.key];
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        className="mx-v2-menu-item"
                        data-on={checked || undefined}
                        onClick={() => toggleVisibleTab(tab.key)}
                      >
                        <span className="mx-v2-menu-box">{checked ? "✓" : ""}</span>
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div
            className="mx-v2-group-list"
            role="tablist"
            aria-orientation="vertical"
            aria-label="列表分类"
          >
            {renderGroupTab("all")}
            {PRIMARY_GROUP_KEYS.filter((key) => ui.visibleTabs[key]).map(renderGroupTab)}
            {hasVisibleCategoryGroups && <div className="mx-v2-group-sep" />}
            {CATEGORY_GROUP_KEYS.filter((key) => ui.visibleTabs[key]).map(renderGroupTab)}
          </div>
        </div>
      </div>

      <div className="mx-v2-main-pane">
        <div className="mx-v2-fixed-top">
          <div className="mx-v2-head-row">
            <div className="mx-v2-head-left">
              {!ui.groupRailOpen && (
                <button
                  type="button"
                  className="mx-v2-group-toggle"
                  aria-label="展开分组"
                  aria-expanded={false}
                  onClick={() => setGroupRailOpen(true)}
                >
                  <GroupRailToggleIcon open={false} />
                  {!hasMultiMachines && <span>{activeGroupLabel}</span>}
                  {effectiveScope !== "all" && <span className="mx-v2-group-active-dot" />}
                </button>
              )}
              {hasMultiMachines && activeMachine !== undefined ? (
                <div className="mx-v2-popover-anchor mx-v2-machine-anchor" data-mx-popover="">
                  <button
                    type="button"
                    className="mx-v2-machine-title-switch"
                    aria-label="切换机器空间"
                    aria-haspopup="menu"
                    aria-expanded={machineMenuOpen}
                    onClick={() => setMachineMenuOpen((open) => !open)}
                  >
                    {showAllMachines ? (
                      <span className="mx-v2-machine-trio" aria-hidden="true">
                        {machines.slice(0, 3).map((m, idx) => (
                          <i
                            key={m.environmentId}
                            style={{
                              background: m.connected
                                ? machineAccentColor(idx)
                                : "color-mix(in oklab, var(--mx-fg) 26%, transparent)",
                            }}
                          />
                        ))}
                      </span>
                    ) : (
                      <span
                        className="mx-v2-machine-option-dot"
                        data-status={activeMachine.connected ? "connected" : "offline"}
                        style={
                          activeMachine.connected
                            ? {
                                background: machineAccentColor(
                                  Math.max(
                                    0,
                                    machines.findIndex(
                                      (m) => m.environmentId === activeMachine.environmentId,
                                    ),
                                  ),
                                ),
                              }
                            : undefined
                        }
                        aria-hidden="true"
                      />
                    )}
                    <span className="mx-v2-machine-title-text">{renderMachineDropdownLabel()}</span>
                    {!showAllMachines && otherMachinesHaveUnread && (
                      <span className="mx-v2-machine-unread-dot" aria-label="其他机器有未读消息" />
                    )}
                    <ChevronDownIcon
                      className="mx-v2-machine-title-chev"
                      data-open={machineMenuOpen || undefined}
                      aria-hidden="true"
                    />
                  </button>
                  {machineMenuOpen && (
                    <div
                      className="mx-v2-menu-popover mx-v2-machine-dropdown"
                      role="menu"
                      aria-label="切换机器空间"
                    >
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={showAllMachines}
                        className="mx-v2-machine-option"
                        data-active={showAllMachines || undefined}
                        onClick={() => {
                          setMachineMenuOpen(false);
                          setShowAllMachines(true);
                        }}
                      >
                        <span className="mx-v2-machine-trio" aria-hidden="true">
                          {machines.slice(0, 3).map((m, idx) => (
                            <i
                              key={m.environmentId}
                              style={{
                                background: m.connected
                                  ? machineAccentColor(idx)
                                  : "color-mix(in oklab, var(--mx-fg) 26%, transparent)",
                              }}
                            />
                          ))}
                        </span>
                        <span className="mx-v2-machine-option-name">全部环境</span>
                        {showAllMachines && (
                          <CheckIcon className="mx-v2-machine-option-check" aria-hidden="true" />
                        )}
                      </button>
                      <div className="mx-v2-machine-dd-sep" />
                      {machines.map((machine, idx) => {
                        const isActive =
                          !showAllMachines && machine.environmentId === activeMachine.environmentId;
                        const unreadSum = machine.space
                          ? machine.space.rooms.reduce((sum, r) => sum + (r.unread ?? 0), 0)
                          : 0;
                        const color = machineAccentColor(idx);
                        return (
                          <button
                            key={machine.environmentId}
                            type="button"
                            role="menuitemradio"
                            aria-checked={isActive}
                            className="mx-v2-machine-option"
                            data-active={isActive || undefined}
                            onClick={() => {
                              setMachineMenuOpen(false);
                              setShowAllMachines(false);
                              props.onSwitchMachine?.(machine.environmentId);
                            }}
                          >
                            <span
                              className="mx-v2-machine-option-dot"
                              data-status={machine.connected ? "connected" : "offline"}
                              style={machine.connected ? { background: color } : undefined}
                              aria-hidden="true"
                            />
                            <span className="mx-v2-machine-option-name">{machine.label}</span>
                            {isActive ? (
                              <CheckIcon
                                className="mx-v2-machine-option-check"
                                aria-hidden="true"
                              />
                            ) : unreadSum > 0 ? (
                              <span className="mx-v2-machine-option-unread">
                                {unreadSum > 99 ? "99+" : unreadSum}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                ui.groupRailOpen && <span className="mx-v2-head-title">{activeGroupLabel}</span>
              )}
              {effectiveScope !== "all" && (
                <button
                  type="button"
                  className="mx-v2-group-reset"
                  aria-label="返回全部消息"
                  onClick={() => setScope("all")}
                >
                  <span>全部</span>
                  <XIcon className="size-2.5" />
                </button>
              )}
            </div>

            <div className="mx-v2-head-actions">
              <button
                type="button"
                className="mx-v2-icon-btn"
                data-active={searchVisible || undefined}
                data-tip={searchVisible ? undefined : "搜索 (⌘K)"}
                data-tip-pos="below"
                aria-label="搜索会话"
                aria-expanded={searchVisible || undefined}
                onClick={() => {
                  if (searchVisible) {
                    setQuery("");
                    setSearchOpen(false);
                  } else {
                    openAndFocusSearch();
                  }
                }}
              >
                <SearchIcon className="size-3.5" />
              </button>

              <div className="mx-v2-popover-anchor" data-mx-popover="">
                <button
                  type="button"
                  className="mx-v2-icon-btn"
                  data-tip={newMenu === null ? "新建" : undefined}
                  data-tip-pos="below"
                  aria-label="新建"
                  aria-haspopup="menu"
                  aria-expanded={newMenu !== null || undefined}
                  onClick={() => setNewMenu((current) => (current === null ? "root" : null))}
                >
                  <PlusIcon className="size-4" />
                </button>
                {newMenu === "root" && (
                  <div className="mx-v2-menu-popover" role="menu" aria-label="新建">
                    <button
                      type="button"
                      role="menuitem"
                      className="mx-v2-menu-item"
                      onClick={() => setNewMenu("chat")}
                    >
                      <span className="mx-v2-menu-ico">
                        <MessageCircleIcon className="size-3.5" />
                      </span>
                      <span className="mx-v2-menu-text">发起聊天</span>
                      <ChevronRightIcon className="mx-v2-menu-more" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="mx-v2-menu-item"
                      onClick={() => createAssistant()}
                    >
                      <span className="mx-v2-menu-ico">
                        <BotIcon className="size-3.5" />
                      </span>
                      <span className="mx-v2-menu-text">创建助手</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="mx-v2-menu-item"
                      onClick={() => createChannel()}
                    >
                      <span className="mx-v2-menu-ico">
                        <HashIcon className="size-3.5" />
                      </span>
                      <span className="mx-v2-menu-text">创建频道</span>
                    </button>
                  </div>
                )}
                {newMenu === "chat" && (
                  <div
                    className="mx-v2-menu-popover mx-v2-new-menu"
                    role="menu"
                    aria-label="发起聊天"
                  >
                    <div className="mx-v2-new-head">
                      <button
                        type="button"
                        className="mx-v2-icon-btn"
                        aria-label="返回"
                        onClick={() => setNewMenu("root")}
                      >
                        <ArrowLeftIcon className="size-3.5" />
                      </button>
                      <span className="mx-v2-menu-title">发起聊天</span>
                    </div>
                    <div className="mx-v2-new-list">
                      {space.assistants.map((assistant) => (
                        <button
                          key={assistant.id}
                          type="button"
                          role="menuitem"
                          className="mx-v2-new-pick"
                          onClick={() => {
                            setNewMenu(null);
                            props.onOpenRoom(`dm-${assistant.id}`);
                          }}
                        >
                          <AssistantFace assistant={assistant} size={28} />
                          <span className="mx-v2-new-pick-main">
                            <span className="mx-v2-new-pick-name">
                              {assistant.name}
                              {assistant.remote !== undefined
                                ? ` · @${assistant.remote.environmentLabel}`
                                : ""}
                            </span>
                            <span className="mx-v2-new-pick-tagline">{assistant.tagline}</span>
                          </span>
                        </button>
                      ))}
                      {space.assistants.length === 0 && (
                        <>
                          <div className="mx-v2-menu-title">还没有助手</div>
                          <button
                            type="button"
                            role="menuitem"
                            className="mx-v2-menu-item"
                            onClick={() => createAssistant()}
                          >
                            <span className="mx-v2-menu-ico">
                              <BotIcon className="size-3.5" />
                            </span>
                            <span className="mx-v2-menu-text">创建助手</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {searchVisible && (
            <div className="mx-v2-search-row">
              <SidebarSearchField>
                <SidebarInput
                  ref={searchRef}
                  nativeInput
                  type="search"
                  value={query}
                  placeholder="搜索"
                  aria-label="搜索"
                  onChange={(event) => setQuery(event.currentTarget.value)}
                  className="min-w-0 flex-1"
                />
                <Button
                  type="button"
                  size="icon-micro"
                  variant="ghost-muted"
                  className="shrink-0"
                  aria-label="关闭搜索"
                  onClick={() => {
                    setQuery("");
                    setSearchOpen(false);
                  }}
                >
                  <XIcon className="size-3" />
                </Button>
              </SidebarSearchField>
            </div>
          )}

          <CreateChannelDialog
            open={creating}
            assistants={space.assistants}
            machines={
              hasMultiMachines
                ? machines.map((m) => ({
                    environmentId: m.environmentId,
                    label: m.label,
                    connected: m.connected,
                    assistants: m.space?.assistants ?? [],
                  }))
                : undefined
            }
            defaultEnvironmentId={creatingEnvId ?? activeEnvironmentId}
            onClose={() => setCreating(false)}
            onCreate={(name, memberIds, envId) => {
              if (envId !== undefined) props.onCreateChannel(name, memberIds, envId);
              else props.onCreateChannel(name, memberIds);
            }}
          />

          {pinnedEntries.length > 0 && effectiveScope === "all" && (
            <section className="mx-v2-pinned" aria-label="置顶">
              <div className="mx-v2-pinned-label">置顶</div>
              <div className="mx-v2-pinned-grid">
                {pinnedEntries.map((entry) => {
                  const { room, space: targetSpace, environmentId: targetEnvId } = entry;
                  const assistant =
                    room.kind === "dm" ? anyAssistantOf(targetSpace, room.assistantId) : undefined;
                  const isSameEnv =
                    !hasMultiMachines ||
                    targetEnvId === undefined ||
                    targetEnvId === activeEnvironmentId;
                  const isSelected = isSameEnv && room.id === props.roomId;
                  const showEnvBadge =
                    hasMultiMachines && showAllMachines && entry.machineColor !== undefined;
                  const tileLabel =
                    showEnvBadge && entry.machineLabel !== undefined
                      ? `${room.title} · ${entry.machineLabel}`
                      : room.title;
                  return (
                    <SharedTooltipTrigger
                      key={entry.key}
                      side="bottom"
                      label={tileLabel}
                      render={
                        <button
                          type="button"
                          className="mx-v2-pinned-tile min-w-0 gap-1.5 px-0.5 pt-2 pb-1.75"
                          data-on={isSelected || undefined}
                          data-env-id={targetEnvId}
                          onClick={() =>
                            targetEnvId !== undefined
                              ? props.onOpenRoom(room.id, targetEnvId)
                              : props.onOpenRoom(room.id)
                          }
                          onContextMenu={(event) =>
                            openRoomContextMenu(event, room, {
                              environmentId: targetEnvId,
                              space: targetSpace,
                            })
                          }
                          aria-label={tileLabel}
                        >
                          <span className="mx-v2-pinned-avatar">
                            {room.kind === "dm" ? (
                              <AssistantFace
                                assistant={assistant}
                                size={44}
                                working={workingInRoom(room.id, targetSpace)}
                                animate
                              />
                            ) : (
                              <RoomFace size={44} room={room} assistants={targetSpace.assistants} />
                            )}
                            {showEnvBadge && (
                              <span
                                className="mx-v2-pinned-env-dot"
                                data-status={entry.machineConnected ? "connected" : "offline"}
                                style={{
                                  background: entry.machineConnected
                                    ? entry.machineColor
                                    : "color-mix(in oklab, var(--mx-fg) 26%, transparent)",
                                }}
                                aria-hidden="true"
                              />
                            )}
                          </span>
                          <span className="mx-v2-pinned-name">{room.title}</span>
                        </button>
                      }
                    />
                  );
                })}
              </div>
            </section>
          )}
        </div>

        <div className="mx-v2-scroll">
          {hasMultiMachines && showAllMachines ? (
            renderMachineGroupList()
          ) : (
            <>
              {effectiveScope === "all" && (
                <>
                  {allMessageRows.map((row) =>
                    row.kind === "room"
                      ? renderRoomRow(row.room, { allowSolve: true })
                      : renderTopicRow(row.topic),
                  )}
                  {allMessageRows.length === 0 && (
                    <div className="mx-v2-empty-hint">
                      {needle !== ""
                        ? "没有匹配的对话"
                        : sortedRooms.length > 0
                          ? "当前活跃对话已全部收起"
                          : "暂无消息"}
                    </div>
                  )}
                  {freshAssistants.length > 0 && needle === "" && (
                    <>
                      <div className="mx-v2-section-label">还没聊过</div>
                      {freshAssistants.map((assistant) => renderFreshAssistantRow(assistant))}
                    </>
                  )}
                </>
              )}

              {effectiveScope === "unread" && (
                <>
                  {unreadMessageRows.map((row) =>
                    row.kind === "room"
                      ? renderRoomRow(row.room, { allowSolve: true })
                      : renderTopicRow(row.topic),
                  )}
                  {unreadMessageRows.length === 0 && (
                    <div className="mx-v2-empty-hint">暂无未读会话</div>
                  )}
                </>
              )}

              {effectiveScope === "waiting" && (
                <>
                  {flaggedMessageRows.map((row) =>
                    row.kind === "room"
                      ? renderRoomRow(row.room, { allowSolve: true })
                      : renderTopicRow(row.topic),
                  )}
                  {flaggedMessageRows.length === 0 && (
                    <div className="mx-v2-empty-hint">暂无标记会话</div>
                  )}
                </>
              )}

              {effectiveScope === "mention" && (
                <>
                  {mentionRooms.map((room) => renderRoomRow(room, { allowSolve: true }))}
                  {mentionRooms.length === 0 && (
                    <div className="mx-v2-empty-hint">暂无 @我 的未读会话</div>
                  )}
                </>
              )}

              {effectiveScope === "dm" && (
                <>
                  {dmRooms.map((room) => renderRoomRow(room, { allowSolve: false }))}
                  {dmFresh.map((assistant) => renderFreshAssistantRow(assistant))}
                  {dmRooms.length === 0 && dmFresh.length === 0 && (
                    <div className="mx-v2-empty-hint">没有匹配的助手</div>
                  )}
                </>
              )}

              {effectiveScope === "channel" && (
                <>
                  {channelRooms.map((room) => renderRoomRow(room, { allowSolve: false }))}
                  {channelRooms.length === 0 && (
                    <div className="mx-v2-empty-hint">没有匹配的频道</div>
                  )}
                </>
              )}

              {effectiveScope === "topic" && (
                <>
                  {topics.map((topic) => renderTopicRow(topic))}
                  {topics.length === 0 && <div className="mx-v2-empty-hint">暂无未收尾话题</div>}
                </>
              )}

              {effectiveScope === "settled" && (
                <>
                  {settledTopics.map((topic) => renderTopicRow(topic))}
                  {settledTopics.length === 0 && (
                    <div className="mx-v2-empty-hint">暂无已收尾话题</div>
                  )}
                </>
              )}

              {effectiveScope === "solved" && (
                <>
                  {solvedRooms.map((room) => renderRoomRow(room, { allowSolve: false }))}
                  {solvedRooms.length === 0 && (
                    <div className="mx-v2-empty-hint">暂无已完成会话</div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>

      {contextMenu &&
        createPortal(
          <div
            className="mx-popover-portal mx-v2-ctx-menu"
            data-mx-popover=""
            style={{ left: contextMenu.x, top: contextMenu.y }}
            role="menu"
          >
            {contextMenu.kind === "room"
              ? (() => {
                  const r = contextMenu.room;
                  const ctxEnvId = contextMenu.environmentId;
                  const ctxSpace = contextMenu.space ?? space;
                  const useLegacyFallback = isLegacyPinEnv(ctxEnvId);
                  const isPinned = isRoomPinned(r, ctxEnvId);
                  const isSolved = ui.solvedRoomIds.includes(r.id);
                  const isFlagged = isRoomFlagged(r);
                  const isMuted = isRoomMuted(r);
                  const isUnread = r.unread > 0 || ui.markedUnreadRoomIds.includes(r.id);
                  return (
                    <>
                      <button
                        type="button"
                        className="mx-v2-ctx-item"
                        onClick={() => {
                          if (props.onSetChannelPrefs) {
                            props.onSetChannelPrefs(r.id, { pinned: !isPinned }, ctxEnvId);
                          } else {
                            togglePinRoom(r.id, ctxEnvId, {
                              legacyFallback: useLegacyFallback,
                            });
                          }
                          setContextMenu(null);
                        }}
                      >
                        {isPinned ? (
                          <PinOffIcon className="size-3.5" />
                        ) : (
                          <PinIcon className="size-3.5" />
                        )}
                        <span>{isPinned ? "取消置顶" : "置顶"}</span>
                      </button>
                      <button
                        type="button"
                        className="mx-v2-ctx-item"
                        onClick={() => {
                          if (props.onSetChannelPrefs) {
                            props.onSetChannelPrefs(r.id, { flagged: !isFlagged }, ctxEnvId);
                          } else {
                            toggleFlagRoom(r.id);
                          }
                          setContextMenu(null);
                        }}
                      >
                        <FlagIcon
                          className={isFlagged ? "size-3.5 mx-v2-ctx-flagged-ico" : "size-3.5"}
                        />
                        <span>{isFlagged ? "取消标记" : "标记"}</span>
                      </button>
                      <button
                        type="button"
                        className="mx-v2-ctx-item"
                        onClick={() => {
                          if (isSolved) unsolveRoom(r.id);
                          else solveRoom(r.id);
                          setContextMenu(null);
                        }}
                      >
                        {isSolved ? (
                          <RotateCcwIcon className="size-3.5" />
                        ) : (
                          <CheckIcon className="size-3.5" />
                        )}
                        <span>{isSolved ? "重新打开" : "完成并收起"}</span>
                      </button>
                      <button
                        type="button"
                        className="mx-v2-ctx-item"
                        onClick={() => {
                          toggleMarkUnreadRoom(r.id, !isUnread);
                          setContextMenu(null);
                        }}
                      >
                        {isUnread ? (
                          <EyeIcon className="size-3.5" />
                        ) : (
                          <EyeOffIcon className="size-3.5" />
                        )}
                        <span>{isUnread ? "标为已读" : "标为未读"}</span>
                      </button>
                      <button
                        type="button"
                        className="mx-v2-ctx-item"
                        onClick={() => {
                          if (props.onSetChannelPrefs) {
                            props.onSetChannelPrefs(r.id, { muted: !isMuted }, ctxEnvId);
                          } else {
                            toggleMuteRoom(r.id);
                          }
                          setContextMenu(null);
                        }}
                      >
                        <BellOffIcon className="size-3.5" />
                        <span>{isMuted ? "取消免打扰" : "免打扰"}</span>
                      </button>
                      {!(r.kind === "dm" && isDepartedAssistant(ctxSpace, r.assistantId)) && (
                        <>
                          <div className="mx-v2-ctx-sep" />
                          <button
                            type="button"
                            className="mx-v2-ctx-item"
                            onClick={() => {
                              props.onOpenSettings(r.id);
                              setContextMenu(null);
                            }}
                          >
                            <PencilIcon className="size-3.5" />
                            <span>编辑</span>
                          </button>
                        </>
                      )}
                      {((r.kind === "dm" && !isDepartedAssistant(ctxSpace, r.assistantId)) ||
                        (r.kind === "channel" && !isLobbyRoom(r))) && (
                        <button
                          type="button"
                          className="mx-v2-ctx-item danger"
                          onClick={() => {
                            props.onDeleteRoom(r);
                            setContextMenu(null);
                          }}
                        >
                          <Trash2Icon className="size-3.5" />
                          <span>删除</span>
                        </button>
                      )}
                    </>
                  );
                })()
              : (() => {
                  const t = contextMenu.topic;
                  const isSettled = t.topicState.archived;
                  const isMarkedUnread = !isSettled && ui.markedUnreadTopicKeys.includes(t.key);
                  const isFlagged = ui.flaggedTopicKeys.includes(t.key);
                  const isMuted = ui.mutedTopicKeys.includes(t.key);
                  const canArchive = canArchiveTopic(t);
                  return (
                    <>
                      {!isSettled && (
                        <button
                          type="button"
                          className="mx-v2-ctx-item"
                          onClick={() => {
                            toggleMarkUnreadTopic(t.key, !isMarkedUnread);
                            setContextMenu(null);
                          }}
                        >
                          {isMarkedUnread ? (
                            <EyeIcon className="size-3.5" />
                          ) : (
                            <EyeOffIcon className="size-3.5" />
                          )}
                          <span>{isMarkedUnread ? "标为已读" : "标为未读"}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="mx-v2-ctx-item"
                        onClick={() => {
                          toggleFlagTopic(t.key);
                          setContextMenu(null);
                        }}
                      >
                        <FlagIcon
                          className={isFlagged ? "size-3.5 mx-v2-ctx-flagged-ico" : "size-3.5"}
                        />
                        <span>{isFlagged ? "取消标记" : "标记"}</span>
                      </button>
                      <button
                        type="button"
                        className="mx-v2-ctx-item"
                        onClick={() => {
                          toggleMuteTopic(t.key);
                          setContextMenu(null);
                        }}
                      >
                        <BellOffIcon className="size-3.5" />
                        <span>{isMuted ? "取消免打扰" : "消息免打扰"}</span>
                      </button>
                      <button
                        type="button"
                        className="mx-v2-ctx-item"
                        disabled={!canArchive}
                        onClick={() => {
                          archiveTopicRow(t);
                          setContextMenu(null);
                        }}
                      >
                        {isSettled ? (
                          <RotateCcwIcon className="size-3.5" />
                        ) : (
                          <CheckIcon className="size-3.5" />
                        )}
                        <span>{isSettled ? "重新打开" : "标为已收尾"}</span>
                      </button>
                    </>
                  );
                })()}
          </div>,
          document.body,
        )}
    </aside>
  );
}
