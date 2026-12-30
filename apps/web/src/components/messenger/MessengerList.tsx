import type { EnvironmentId } from "@t3tools/contracts";
import {
  ArchiveIcon,
  ArrowLeftIcon,
  AtSignIcon,
  BellOffIcon,
  BotIcon,
  CheckCircle2Icon,
  CheckIcon,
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
import { AssistantFace, isLobbyRoom, RoomFace, TopicFace } from "./Faces";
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
  setGroupRailOpen,
  solveRoom,
  toggleFlagRoom,
  toggleFlagTopic,
  toggleMachineCollapsed,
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
    }
  | {
      readonly kind: "topic";
      readonly x: number;
      readonly y: number;
      readonly topic: MxSubscribedTopic;
    };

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
  readonly onOpenRoom: (roomId: string, environmentId?: EnvironmentId) => void;
  readonly onOpenThread: (roomId: string, seq: number) => void;
  readonly onOpenSettings: (roomId: string) => void;
  readonly onCreateChannel: (
    name: string,
    memberIds: ReadonlyArray<string>,
    environmentId?: EnvironmentId,
  ) => void;
  readonly onCreateAssistant: (environmentId?: EnvironmentId) => void;
  readonly onArchiveTask?: ((taskId: string, archived: boolean) => void) | undefined;
  readonly onArchiveTopic?: ((roomId: string, seq: number, archived: boolean) => void) | undefined;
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
  const [machineMenuEnvId, setMachineMenuEnvId] = useState<EnvironmentId | null>(null);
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
    if (!contextMenu && !tabFilterOpen && newMenu === null && machineMenuEnvId === null) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.closest("[data-mx-popover]")) return;
      setContextMenu(null);
      setTabFilterOpen(false);
      setNewMenu(null);
      setMachineMenuEnvId(null);
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [contextMenu, tabFilterOpen, newMenu, machineMenuEnvId]);

  const effectiveScope: ScopeTab = scope !== "all" && !ui.visibleTabs[scope] ? "all" : scope;

  const createChannel = (envId?: EnvironmentId) => {
    setNewMenu(null);
    setMachineMenuEnvId(null);
    setCreatingEnvId(envId ?? activeEnvironmentId ?? null);
    setCreating(true);
  };

  const createAssistant = (envId?: EnvironmentId) => {
    setNewMenu(null);
    setMachineMenuEnvId(null);
    props.onCreateAssistant(envId);
  };

  const workingInRoom = (roomId: string) =>
    space.messages.some(
      (message) =>
        message.roomId === roomId &&
        message.thread === undefined &&
        message.kind !== "dispatch" &&
        message.kind !== "task-mirror" &&
        message.task === undefined &&
        message.state === "working" &&
        message.by !== "me",
    );
  const liveWaitingInRoom = (roomId: string) =>
    space.messages.some(
      (message) =>
        message.roomId === roomId &&
        !(
          message.thread !== undefined &&
          space.archivedTopics?.[`${roomId}:${message.thread}`] === true
        ) &&
        (message.waiting === true ||
          (message.task !== undefined &&
            message.task.archived !== true &&
            message.task.status === "waiting")),
    );
  const needle = query.trim().toLowerCase();
  const matches = (haystack: string) => needle === "" || haystack.toLowerCase().includes(needle);
  const latest = (room: MxRoom) => roomMessages(space, room.id).at(-1)?.at ?? room.lastAt;

  const pinnedRooms = ui.pinnedRoomIds
    .map((id) => space.rooms.find((room) => room.id === id))
    .filter((room): room is MxRoom => room !== undefined);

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
    (room) =>
      ui.flaggedRoomIds.includes(room.id) &&
      (matches(room.title) || matches(roomPreview(space, room))),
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
          return active !== undefined ? [active, ...baseMessageTopics] : baseMessageTopics;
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

  const openRoomContextMenu = (event: ReactMouseEvent, room: MxRoom) => {
    event.preventDefault();
    event.stopPropagation();
    const x = Math.min(event.clientX, window.innerWidth - 196);
    const y = Math.min(event.clientY, window.innerHeight - 250);
    setContextMenu({ kind: "room", x, y, room });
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

  const renderRoomRow = (room: MxRoom, options: { readonly allowSolve: boolean }) => {
    const isSelected = room.id === props.roomId;
    const isSolved = ui.solvedRoomIds.includes(room.id);
    const isFlagged = ui.flaggedRoomIds.includes(room.id);
    const isMuted = ui.mutedRoomIds.includes(room.id);
    const isMarkedUnread = ui.markedUnreadRoomIds.includes(room.id);
    const unreadCount = room.unread > 0 ? room.unread : isMarkedUnread ? 1 : 0;
    const hasUnreadMentionMe = (room.unreadMentions ?? 0) > 0;
    const assistant = room.kind === "dm" ? anyAssistantOf(space, room.assistantId) : undefined;
    const isDepartedDm = room.kind === "dm" && isDepartedAssistant(space, room.assistantId);

    const isWorking = workingInRoom(room.id);
    const isWaiting = !isWorking && liveWaitingInRoom(room.id);

    return (
      <div
        key={room.id}
        className="mx-v2-row group"
        data-on={isSelected || undefined}
        data-unread={unreadCount > 0 || undefined}
        data-flagged={isFlagged || undefined}
        data-mention-me={hasUnreadMentionMe || undefined}
        data-muted={isMuted || undefined}
        onClick={() => props.onOpenRoom(room.id)}
        onContextMenu={(event) => openRoomContextMenu(event, room)}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            props.onOpenRoom(room.id);
          }
        }}
      >
        <div className="mx-v2-row-avatar">
          {room.kind === "dm" ? (
            <AssistantFace assistant={assistant} size={36} working={isWorking} animate />
          ) : (
            <RoomFace size={36} room={room} assistants={space.assistants} />
          )}
          {isWorking ? (
            <span className="mx-felt-badge mx-felt-working" aria-label="后台执行中">
              <i />
              <i />
              <i />
            </span>
          ) : isWaiting ? (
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
            <span className="mx-v2-row-time">{listTime(latest(room), now)}</span>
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
            {roomPreview(space, room)}
          </div>
        </div>
      </div>
    );
  };

  const renderFreshAssistantRow = (assistant: MxAssistant) => (
    <div
      key={`fresh-${assistant.id}`}
      className="mx-v2-row"
      onClick={() => props.onOpenRoom(`dm-${assistant.id}`)}
      role="button"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          props.onOpenRoom(`dm-${assistant.id}`);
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

  const renderTopicRow = (topic: MxSubscribedTopic) => {
    const { key, roomId, recordSeq, title, root, task, topicState, effectiveStatus, lastAt } =
      topic;
    const isSelected = props.activeThreadKey === key;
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
      .map((id) => assistantOf(space, id))
      .filter((assistant): assistant is MxAssistant => assistant !== undefined);

    const actor =
      assistantOf(space, topicState.activeActorId ?? task?.doerId ?? last?.by ?? root?.by) ??
      participants[0];

    const previewLine =
      last !== undefined
        ? `${speakerName(space, last.by, "你")}：${oneLine(last.text)}`
        : isWorking
          ? `${actor?.name ?? "助手"}：工作中`
          : oneLine(root?.text ?? "");

    const canArchive = canArchiveTopic(topic);

    const toggleTopicArchive = (event: ReactMouseEvent) => {
      event.stopPropagation();
      archiveTopicRow(topic);
    };

    return (
      <div
        key={key}
        className="mx-v2-row"
        data-kind="topic"
        data-settled={isSettled || undefined}
        data-on={isSelected || undefined}
        data-unread={isMarkedUnread || undefined}
        data-flagged={isFlagged || undefined}
        data-muted={isMuted || undefined}
        onClick={() => props.onOpenThread(roomId, recordSeq)}
        onContextMenu={(event) => openTopicContextMenu(event, topic)}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            props.onOpenThread(roomId, recordSeq);
          }
        }}
      >
        <div className="mx-v2-row-avatar">
          <TopicFace size={36} settled={isSettled} />
          {isWorking ? (
            <span className="mx-felt-badge mx-felt-working" aria-label="后台执行中">
              <i />
              <i />
              <i />
            </span>
          ) : isWaiting ? (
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
            <span className="mx-v2-row-time">{listTime(lastAt, now)}</span>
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
    waiting:
      sortedRooms.filter((room) => ui.flaggedRoomIds.includes(room.id)).length +
      allFlaggedTopics.length,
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
              {!ui.groupRailOpen ? (
                <button
                  type="button"
                  className="mx-v2-group-toggle"
                  aria-label="展开分组"
                  aria-expanded={false}
                  onClick={() => setGroupRailOpen(true)}
                >
                  <GroupRailToggleIcon open={false} />
                  <span>{activeGroupLabel}</span>
                  {effectiveScope !== "all" && <span className="mx-v2-group-active-dot" />}
                </button>
              ) : (
                <span className="mx-v2-head-title">{activeGroupLabel}</span>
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

          {pinnedRooms.length > 0 && effectiveScope === "all" && (
            <section className="mx-v2-pinned" aria-label="置顶">
              <div className="mx-v2-pinned-label">置顶</div>
              <div className="mx-v2-pinned-grid">
                {pinnedRooms.map((room) => {
                  const assistant =
                    room.kind === "dm" ? anyAssistantOf(space, room.assistantId) : undefined;
                  const isSelected = room.id === props.roomId;
                  return (
                    <button
                      key={room.id}
                      type="button"
                      className="mx-v2-pinned-tile"
                      data-on={isSelected || undefined}
                      onClick={() => props.onOpenRoom(room.id)}
                      onContextMenu={(event) => openRoomContextMenu(event, room)}
                      aria-label={room.title}
                    >
                      <span className="mx-v2-pinned-avatar">
                        {room.kind === "dm" ? (
                          <AssistantFace
                            assistant={assistant}
                            size={30}
                            working={workingInRoom(room.id)}
                            animate
                          />
                        ) : (
                          <RoomFace size={30} room={room} assistants={space.assistants} />
                        )}
                      </span>
                      <span className="mx-v2-pinned-name">{room.title}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        <div className="mx-v2-scroll">
          {effectiveScope === "all" && hasMultiMachines && (
            <div className="mx-v2-machine-groups">
              {machines.map((machine) => {
                const isActiveMachine = machine.environmentId === activeEnvironmentId;
                const isCollapsed = ui.collapsedMachineIds.includes(machine.environmentId);
                const mSpace = machine.space;
                const mRooms =
                  mSpace === null
                    ? []
                    : [...mSpace.rooms]
                        .filter((room) => matches(room.title))
                        .toSorted((a, b) => {
                          const aAt = roomMessages(mSpace, a.id).at(-1)?.at ?? a.lastAt;
                          const bAt = roomMessages(mSpace, b.id).at(-1)?.at ?? b.lastAt;
                          return bAt - aAt;
                        });
                const unreadSum = mSpace
                  ? mSpace.rooms.reduce((sum, r) => sum + (r.unread ?? 0), 0)
                  : 0;
                const menuOpen = machineMenuEnvId === machine.environmentId;

                return (
                  <section
                    key={machine.environmentId}
                    className="mx-v2-machine-section"
                    data-active={isActiveMachine || undefined}
                  >
                    <div className="mx-v2-machine-head">
                      <button
                        type="button"
                        className="mx-v2-machine-toggle"
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleMachineCollapsed(machine.environmentId)}
                      >
                        <ChevronRightIcon
                          className="mx-v2-machine-chevron"
                          data-open={!isCollapsed || undefined}
                          aria-hidden="true"
                        />
                        <span
                          className="mx-v2-machine-dot"
                          data-status={machine.connected ? "connected" : "offline"}
                          aria-hidden="true"
                        />
                        <span className="mx-v2-machine-label">{machine.label}</span>
                        {unreadSum > 0 && (
                          <span className="mx-v2-machine-badge">
                            {unreadSum > 99 ? "99+" : unreadSum}
                          </span>
                        )}
                      </button>
                      <div className="mx-v2-popover-anchor" data-mx-popover="">
                        <button
                          type="button"
                          className="mx-v2-machine-add"
                          aria-label={`在 ${machine.label} 上新建`}
                          data-tip={menuOpen ? undefined : `在 ${machine.label} 上新建`}
                          data-tip-pos="below"
                          onClick={(event) => {
                            event.stopPropagation();
                            setMachineMenuEnvId((current) =>
                              current === machine.environmentId ? null : machine.environmentId,
                            );
                          }}
                        >
                          <PlusIcon className="size-3.5" />
                        </button>
                        {menuOpen && (
                          <div className="mx-v2-menu-popover mx-v2-machine-menu" role="menu">
                            <button
                              type="button"
                              role="menuitem"
                              className="mx-v2-menu-item"
                              onClick={() => createAssistant(machine.environmentId)}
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
                              onClick={() => createChannel(machine.environmentId)}
                            >
                              <span className="mx-v2-menu-ico">
                                <HashIcon className="size-3.5" />
                              </span>
                              <span className="mx-v2-menu-text">创建频道</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {!isCollapsed && (
                      <div className="mx-v2-machine-body">
                        {mSpace === null ? (
                          <div className="mx-v2-machine-empty">
                            {machine.connected ? "正在加载…" : "离线"}
                          </div>
                        ) : isActiveMachine ? (
                          <>
                            {allMessageRows.map((row) =>
                              row.kind === "room"
                                ? renderRoomRow(row.room, { allowSolve: true })
                                : renderTopicRow(row.topic),
                            )}
                            {allMessageRows.length === 0 && (
                              <div className="mx-v2-machine-empty">
                                {needle !== "" ? "没有匹配的对话" : "暂无消息"}
                              </div>
                            )}
                          </>
                        ) : mRooms.length === 0 ? (
                          <div className="mx-v2-machine-empty">
                            {needle !== "" ? "没有匹配的对话" : "暂无消息"}
                          </div>
                        ) : (
                          mRooms.map((room) => {
                            const assistant =
                              room.kind === "dm"
                                ? anyAssistantOf(mSpace, room.assistantId)
                                : undefined;
                            const lastMsg = roomMessages(mSpace, room.id).at(-1);
                            const timeAt = lastMsg?.at ?? room.lastAt;
                            const preview = roomPreview(mSpace, room);
                            return (
                              <button
                                key={`${machine.environmentId}:${room.id}`}
                                type="button"
                                className="mx-v2-row mx-v2-machine-row"
                                onClick={() => props.onOpenRoom(room.id, machine.environmentId)}
                              >
                                <span className="mx-v2-row-avatar">
                                  {room.kind === "dm" ? (
                                    <AssistantFace assistant={assistant} size={32} />
                                  ) : (
                                    <RoomFace
                                      size={32}
                                      room={room}
                                      assistants={mSpace.assistants}
                                    />
                                  )}
                                </span>
                                <span className="mx-v2-row-main">
                                  <span className="mx-v2-row-top">
                                    <span className="mx-v2-row-title">{room.title}</span>
                                    <span className="mx-v2-row-time">{listTime(timeAt, now)}</span>
                                  </span>
                                  <span className="mx-v2-row-preview">{oneLine(preview)}</span>
                                </span>
                                {room.unread > 0 && (
                                  <span className="mx-v2-machine-badge">
                                    {room.unread > 99 ? "99+" : room.unread}
                                  </span>
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}

          {effectiveScope === "all" && !hasMultiMachines && (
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
                  {freshAssistants.map(renderFreshAssistantRow)}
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
              {dmFresh.map(renderFreshAssistantRow)}
              {dmRooms.length === 0 && dmFresh.length === 0 && (
                <div className="mx-v2-empty-hint">没有匹配的助手</div>
              )}
            </>
          )}

          {effectiveScope === "channel" && (
            <>
              {channelRooms.map((room) => renderRoomRow(room, { allowSolve: false }))}
              {channelRooms.length === 0 && <div className="mx-v2-empty-hint">没有匹配的频道</div>}
            </>
          )}

          {effectiveScope === "topic" && (
            <>
              {topics.map(renderTopicRow)}
              {topics.length === 0 && <div className="mx-v2-empty-hint">暂无未收尾话题</div>}
            </>
          )}

          {effectiveScope === "settled" && (
            <>
              {settledTopics.map(renderTopicRow)}
              {settledTopics.length === 0 && <div className="mx-v2-empty-hint">暂无已收尾话题</div>}
            </>
          )}

          {effectiveScope === "solved" && (
            <>
              {solvedRooms.map((room) => renderRoomRow(room, { allowSolve: false }))}
              {solvedRooms.length === 0 && <div className="mx-v2-empty-hint">暂无已完成会话</div>}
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
                  const isPinned = ui.pinnedRoomIds.includes(r.id);
                  const isSolved = ui.solvedRoomIds.includes(r.id);
                  const isFlagged = ui.flaggedRoomIds.includes(r.id);
                  const isMuted = ui.mutedRoomIds.includes(r.id);
                  const isUnread = r.unread > 0 || ui.markedUnreadRoomIds.includes(r.id);
                  return (
                    <>
                      <button
                        type="button"
                        className="mx-v2-ctx-item"
                        onClick={() => {
                          togglePinRoom(r.id);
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
                          toggleFlagRoom(r.id);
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
                          toggleMuteRoom(r.id);
                          setContextMenu(null);
                        }}
                      >
                        <BellOffIcon className="size-3.5" />
                        <span>{isMuted ? "取消免打扰" : "免打扰"}</span>
                      </button>
                      {!(r.kind === "dm" && isDepartedAssistant(space, r.assistantId)) && (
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
                      {((r.kind === "dm" && !isDepartedAssistant(space, r.assistantId)) ||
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
