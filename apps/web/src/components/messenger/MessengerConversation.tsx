import {
  AuthOrchestrationOperateScope,
  type BotRoutine,
  type EnvironmentId,
  type ScheduledTask,
  type ServerProvider,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import {
  ChevronLeftIcon,
  EllipsisIcon,
  ImageIcon,
  ListChecksIcon,
  MegaphoneIcon,
  MessageSquareIcon,
  PanelRightIcon,
  PinIcon,
  PinOffIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  SquareMenuIcon,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { isElectron } from "~/env";
import { useClientSettings } from "~/hooks/useSettings";
import { observeResize } from "~/lib/observeResize";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { readEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";

import {
  ConversationFocusCard,
  collectRoomScheduledEntries,
  groupFocusTopics,
  type FocusScheduledEntry,
} from "./ConversationFocusCard";
import { scheduleLabel } from "../settings/scheduledTasksSettings.logic";
import { useFlash } from "./messengerContext";
import { RoomFace, AssistantFace } from "./Faces";
import { BotSelectionToolbar } from "./BotSelectionToolbar";
import { ChatJumpPills, type JumpAlign, useChatJumpPills } from "./ChatJumpPills";
import { LoadEarlierMessages } from "./LoadEarlierMessages";
import { ForwardMessagesDialog, MultiSelectActionBar } from "./ForwardedBundleCard";
import { MessageItem, Star } from "./MessageItem";
import { MessengerComposer } from "./MessengerComposer";
import { useAutoScroll, useVisibleMessages } from "./messengerHooks";
import {
  ME,
  anyAssistantOf,
  assistantOf,
  dayLabel,
  isDepartedAssistant,
  isGrouped,
  roomMessages,
  spaceTasks,
  stepDoing,
  type MxActions,
  type MxChoice,
  type MxMessage,
  type MxRoom,
  type MxSession,
  type MxSpace,
} from "./messengerModel";
import {
  isRoomPinnedInState,
  toggleFocusRailOpen,
  togglePinRoom,
  useMessengerUiState,
} from "./messengerUiStore";
import { THREAD_DETAILS_CARD_GAP } from "../chat/threadDetailsCardLayout";
import { Popover, PopoverCreateHandle, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Toggle } from "../ui/toggle";
import {
  MobileBottomSheet,
  MobileBottomSheetItem,
  MobileBottomSheetSeparator,
} from "../mobile/MobileBottomSheet";
import type { BotSpaceConnection } from "./useBotSpace";

/**
 * The assistant's card a short message of the person's answers, if any: one card between this
 * message and their previous one. The card then folds under the answer.
 */
function foldChoices(main: ReadonlyArray<MxMessage>): {
  under: Map<number, MxChoice>;
  on: Set<number>;
} {
  const under = new Map<number, MxChoice>();
  const on = new Set<number>();
  let cards: MxMessage[] = [];
  for (const message of main) {
    if (message.by !== ME) {
      if (message.choice !== undefined) cards.push(message);
      continue;
    }
    if (cards.length === 1 && message.text.length <= 16) {
      const card = cards[0];
      if (card !== undefined && card.choice !== undefined) {
        under.set(message.seq, { ...card.choice, answer: card.choice.answer ?? message.text });
        on.add(card.seq);
      }
    }
    cards = [];
  }
  return { under, on };
}

export function MessengerConversation(props: {
  readonly space: MxSpace;
  readonly room: MxRoom;
  readonly environmentId?: EnvironmentId | null | undefined;
  /** The T3 sessions someone can `@` in a message. */
  readonly sessions: ReadonlyArray<MxSession>;
  readonly now: number;
  readonly userName: string;
  readonly actions: MxActions;
  readonly replyTo: MxMessage | null;
  readonly tasksOpen?: boolean | undefined;
  readonly settingsOpen: boolean;
  readonly mediaOpen: boolean;
  readonly noticeOpen?: boolean | undefined;
  readonly searchOpen?: boolean | undefined;
  readonly activeThreadSeq?: number | undefined;
  readonly hasDrawer?: boolean | undefined;
  readonly rightPanelOpen: boolean;
  readonly showRightPanelToggle: boolean;
  readonly rightPanelShortcutLabel: string | null;
  readonly botSpace: BotSpaceConnection;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly onToggleSettings: () => void;
  readonly onToggleMedia: () => void;
  readonly onToggleNotice?: (() => void) | undefined;
  readonly onToggleSearch?: (() => void) | undefined;
  readonly onOpenRoutine?: ((routine: BotRoutine) => void) | undefined;
  readonly onOpenScheduledTask?: ((task: ScheduledTask) => void) | undefined;
  readonly onToggleRightPanel: () => void;
  readonly onBackToList?: (() => void) | undefined;
  readonly onFocusMessageRef?: ((focus: (seq: number) => void) => void) | undefined;
  readonly onRestoreDraftRef?: ((restore: (text: string) => boolean) => void) | undefined;
  /** The page runs on made-up content; the header says so. */
  readonly demo: boolean;
}) {
  const { space, room, now, actions } = props;
  const gt = useGT();
  const messages = useMessages();
  const flash = useFlash();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const scheduledTasksQuery = useEnvironmentQuery(
    props.environmentId != null && !props.demo
      ? serverEnvironment.scheduledTasksLive({ environmentId: props.environmentId, input: {} })
      : null,
    messages,
  );
  const runScheduledTaskNow = useAtomCommand(serverEnvironment.runScheduledTaskNow, {
    label: "messenger focus scheduled task run now",
  });
  const setScheduledTaskEnabled = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "messenger focus scheduled task toggle",
  });
  const ui = useMessengerUiState();
  const isMobileView = props.onBackToList !== undefined;
  const isRoomPinned = isRoomPinnedInState(ui, room.id, props.environmentId);
  const [roomSheetOpen, setRoomSheetOpen] = useState(false);
  const [focusSheetOpen, setFocusSheetOpen] = useState(false);
  const [focusPopoverOpen, setFocusPopoverOpen] = useState(false);
  const [focusPopoverHandle] = useState(PopoverCreateHandle);
  const [convWidth, setConvWidth] = useState(0);
  const convMainRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const quoteRef = useRef<(text: string) => boolean>(() => false);
  const assistantMentionRef = useRef<(assistantId: string) => boolean>(() => false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures conversation pane width before first paint to decide inline vs popover focus card
  useLayoutEffect(() => {
    const el = convMainRef.current;
    if (el === null) return;
    const measure = () => {
      const width = el.clientWidth;
      if (width > 0) setConvWidth(width);
    };
    measure();
    const unobserve = observeResize(el, measure);
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        el.dataset.layoutReady = "true";
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      delete el.dataset.layoutReady;
      unobserve();
    };
  }, []);

  const main = roomMessages(space, room.id);
  const folds = foldChoices(main);
  const {
    attach: scrollRef,
    isAway,
    pauseFollowing,
    scrollToBottom,
    element: scrollElement,
  } = useAutoScroll();
  const serverHiddenCount = space.olderMessageCounts?.[room.id] ?? 0;
  const loadingEarlier = props.botSpace.loadingEarlierChannelId === room.id;
  const {
    visible: visibleMain,
    hiddenCount,
    step: loadStep,
    loadEarlier,
    revealSeq,
  } = useVisibleMessages(room.id, main, {
    scrollElement,
    onBeforeLoadEarlier: pauseFollowing,
    serverHiddenCount,
    ...(props.botSpace.loadEarlierMessages === undefined
      ? {}
      : {
          onFetchEarlier: async (beforeSeq: number, limit: number) => {
            const result = await props.botSpace.loadEarlierMessages?.({
              channelId: room.id,
              beforeSeq,
              limit,
            });
            if (result === null || result === undefined) return null;
            return { oldestSeq: result.messages[0]?.seq, remaining: result.remaining };
          },
        }),
  });
  const [selectingRoomId, setSelectingRoomId] = useState<string | null>(null);
  const [selectedSeqs, setSelectedSeqs] = useState<ReadonlyArray<number>>([]);
  const [forwardOpen, setForwardOpen] = useState(false);
  const [forwarding, setForwarding] = useState(false);
  const selecting = selectingRoomId === room.id;
  const activeSelectedSeqs = selecting ? selectedSeqs : [];
  const canMultiSelect = actions.forwardMessages !== undefined;
  const exitSelect = () => {
    setSelectingRoomId(null);
    setSelectedSeqs([]);
    setForwardOpen(false);
  };
  const startSelectWith = (seq: number) => {
    setSelectingRoomId(room.id);
    setSelectedSeqs([seq]);
  };
  const toggleSelectSeq = (seq: number) => {
    setSelectedSeqs((current) =>
      current.includes(seq) ? current.filter((item) => item !== seq) : [...current, seq],
    );
  };
  const selectUpToSeq = (seq: number) => {
    const idx = main.findIndex((item) => item.seq === seq);
    if (idx < 0) return;
    setSelectingRoomId(room.id);
    setSelectedSeqs(main.slice(0, idx + 1).map((item) => item.seq));
  };
  const handleOpenNewTopic = () => {
    if (actions.forwardMessages === undefined || activeSelectedSeqs.length === 0 || forwarding) {
      return;
    }
    setForwarding(true);
    void actions
      .forwardMessages({
        mode: "new_topic",
        sourceChannelId: room.id,
        messageSeqs: activeSelectedSeqs,
      })
      .then(
        (err) => {
          setForwarding(false);
          if (err === null) exitSelect();
        },
        () => {
          setForwarding(false);
        },
      );
  };
  const dayGroups: Array<{
    readonly key: string;
    readonly label: string;
    readonly items: ReactNode[];
  }> = [];
  visibleMain.forEach((message, index) => {
    const label = dayLabel(message.at, now);
    let currentGroup = dayGroups.at(-1);
    if (currentGroup === undefined || currentGroup.label !== label) {
      currentGroup = {
        key: `day-${label}-${message.seq}`,
        label,
        items: [],
      };
      dayGroups.push(currentGroup);
    }
    currentGroup.items.push(
      <MessageItem
        key={message.seq}
        space={space}
        environmentId={props.environmentId}
        sessions={props.sessions}
        message={message}
        now={now}
        userName={props.userName}
        actions={actions}
        grouped={isGrouped(message, visibleMain[index - 1])}
        joined={isGrouped(visibleMain[index + 1], message)}
        foldedChoice={folds.under.get(message.seq)}
        choiceFolded={folds.on.has(message.seq)}
        onExpandBody={pauseFollowing}
        threadActive={
          props.activeThreadSeq ===
          (message.kind === "report" ? (message.task?.recordSeq ?? message.seq) : message.seq)
        }
        activeThreadSeq={props.activeThreadSeq}
        onOpenThread={(seq) => actions.openThread(room.id, seq)}
        onMentionAssistant={
          room.kind === "dm" ? undefined : (assistantId) => assistantMentionRef.current(assistantId)
        }
        selecting={selecting}
        selected={activeSelectedSeqs.includes(message.seq)}
        onToggleSelect={() => toggleSelectSeq(message.seq)}
        onStartSelect={canMultiSelect ? () => startSelectWith(message.seq) : undefined}
        onSelectUpToHere={canMultiSelect ? () => selectUpToSeq(message.seq) : undefined}
      />,
    );
  });
  const rows: ReactNode[] = dayGroups.map((group) => (
    <div className="mx-day-group" key={group.key}>
      <div className="mx-day">
        <span>{group.label}</span>
      </div>
      {group.items}
    </div>
  ));
  const assistant = assistantOf(space, room.assistantId);
  const displayAssistant = anyAssistantOf(space, room.assistantId);
  const departedDm = room.kind === "dm" && isDepartedAssistant(space, room.assistantId);
  const live = main.find(
    (message) =>
      message.state === "working" &&
      message.by !== ME &&
      message.kind !== "dispatch" &&
      message.kind !== "task-mirror",
  );
  const liveLast = live?.trail?.at(-1);
  const liveWord =
    live === undefined
      ? ""
      : live.waiting === true
        ? "等你回答"
        : (live.statusText ?? (liveLast === undefined ? "正在思考…" : stepDoing(liveLast)));
  const note = props.demo ? "演示" : null;

  const isDispatcherDm = room.kind === "dm" && assistant?.canDispatch === true;
  const roomTasks = spaceTasks(space).filter(({ task }) =>
    room.kind === "dm" && !isDispatcherDm && room.assistantId !== undefined
      ? task.roomId === room.id || task.doerId === room.assistantId
      : task.roomId === room.id,
  );
  const {
    waitingTopics,
    runningTopics,
    queuedTopics,
    snoozedTopics,
    completedTopics,
    settledTopics,
  } = groupFocusTopics(space, roomTasks, {
    now,
    localSnoozedTasks: ui.snoozedTasks,
  });
  const scheduledEntries = collectRoomScheduledEntries({
    space,
    room,
    routines: props.botSpace.snapshot?.routines ?? [],
    scheduledTasks: scheduledTasksQuery.data?.tasks ?? [],
    formatScheduledTask: (task) =>
      scheduleLabel(
        task.schedule,
        timestampFormat,
        scheduledTasksQuery.data?.timeZone,
        task.nextRunAt,
        messages,
      ),
  });
  const handleOpenScheduled = (entry: FocusScheduledEntry) => {
    if (entry.kind === "routine" && entry.routine !== undefined) {
      props.onOpenRoutine?.(entry.routine);
      return;
    }
    if (entry.kind === "scheduled_task" && entry.scheduledTask !== undefined) {
      props.onOpenScheduledTask?.(entry.scheduledTask);
    }
  };
  const handleRunScheduledNow = (entry: FocusScheduledEntry) => {
    if (entry.kind === "routine" && entry.routine !== undefined) {
      const routine = entry.routine;
      void props.botSpace.command({ type: "runRoutineNow", id: routine.id }).then((err) => {
        if (err !== null) flash(`试跑失败：${err}`);
        else flash(`已开始在独立线程试跑「${routine.name}」`);
      });
      return;
    }
    if (
      entry.kind === "scheduled_task" &&
      entry.scheduledTask !== undefined &&
      props.environmentId != null &&
      readEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope)
    ) {
      const task = entry.scheduledTask;
      void runScheduledTaskNow({
        environmentId: props.environmentId,
        input: { id: task.id },
      }).then((result) => {
        if (result._tag === "Failure") {
          flash(`运行失败：${task.title}`);
        } else {
          flash(`已开始运行「${task.title}」`);
        }
      });
    }
  };
  const handleToggleScheduledEnabled = (entry: FocusScheduledEntry, enabled: boolean) => {
    if (entry.kind === "routine" && entry.routine !== undefined) {
      const routine = entry.routine;
      void props.botSpace
        .command({
          type: "saveRoutine",
          routine: { ...routine, enabled },
        })
        .then((err) => {
          if (err !== null) flash(`更新失败：${err}`);
        });
      return;
    }
    if (
      entry.kind === "scheduled_task" &&
      entry.scheduledTask !== undefined &&
      props.environmentId != null &&
      readEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope)
    ) {
      const task = entry.scheduledTask;
      void setScheduledTaskEnabled({
        environmentId: props.environmentId,
        input: { id: task.id, enabled },
      }).then((result) => {
        if (result._tag === "Failure") {
          flash(`更新失败：${task.title}`);
        }
      });
    }
  };
  const unansweredChoices = main.filter(
    (msg) =>
      msg.by !== ME &&
      msg.choice !== undefined &&
      msg.choice.answer === undefined &&
      !folds.on.has(msg.seq),
  );

  const canPinFocusRail = !props.hasDrawer && convWidth >= 1012;
  const focusMode: "inline" | "popover" = canPinFocusRail ? "inline" : "popover";
  const focusInlineVisible = focusMode === "inline" && ui.focusRailOpen;
  const focusPopoverVisible = focusMode === "popover" && focusPopoverOpen;
  const focusTogglePressed = focusMode === "inline" ? ui.focusRailOpen : focusPopoverOpen;
  const urgentCount = waitingTopics.length + unansweredChoices.length;
  const hasNotice = room.kind === "channel" && (room.notice?.trim() ?? "") !== "";
  const noticeToggleHandler = room.kind === "channel" ? props.onToggleNotice : undefined;
  const collectFocusFaces = (ids: ReadonlyArray<string | undefined>) => {
    const seen = new Set<string>();
    const faces: NonNullable<ReturnType<typeof assistantOf>>[] = [];
    for (const id of ids) {
      if (id === undefined || seen.has(id)) continue;
      seen.add(id);
      const found = assistantOf(space, id);
      if (found !== undefined) faces.push(found);
      if (faces.length >= 3) break;
    }
    return faces;
  };

  const focusSummaryParts: string[] = [];
  if (urgentCount > 0) focusSummaryParts.push(`待处理 ${urgentCount}`);
  if (runningTopics.length > 0) focusSummaryParts.push(`进行中 ${runningTopics.length}`);
  if (queuedTopics.length > 0) focusSummaryParts.push(`排队中 ${queuedTopics.length}`);
  const focusSummaryTip =
    focusSummaryParts.length > 0
      ? `展开对话事项（${focusSummaryParts.join(" · ")}）`
      : "展开 / 收起对话事项";

  const focusPill = focusTogglePressed
    ? null
    : urgentCount > 0
      ? {
          tone: "warn" as const,
          label: "待处理",
          faces: collectFocusFaces([
            ...waitingTopics.flatMap((topic) =>
              topic.tasks
                .filter((task) => task.archived !== true && task.status === "waiting")
                .map((task) => task.doerId),
            ),
            ...unansweredChoices.map((msg) => msg.by),
          ]),
        }
      : runningTopics.length > 0
        ? {
            tone: "run" as const,
            label: "进行中",
            faces: collectFocusFaces(
              runningTopics.flatMap((topic) =>
                topic.tasks
                  .filter((task) => task.archived !== true && task.status === "running")
                  .map((task) => task.doerId),
              ),
            ),
          }
        : queuedTopics.length > 0
          ? {
              tone: "queued" as const,
              label: "排队中",
              faces: collectFocusFaces(
                queuedTopics.flatMap((topic) =>
                  topic.tasks
                    .filter(
                      (task) =>
                        task.archived !== true &&
                        (task.status === "queued" || task.status === "waiting_dependency"),
                    )
                    .map((task) => task.doerId),
                ),
              ),
            }
          : null;

  const focusPillCompact = convWidth > 0 && convWidth < 560;
  const toggleFocusCard = () => {
    if (focusMode === "inline") {
      toggleFocusRailOpen();
    } else {
      setFocusPopoverOpen((open) => !open);
    }
  };

  const pendingJumpSeqRef = useRef<number | null>(null);
  const pendingJumpAlignRef = useRef<JumpAlign>("center");
  const jumpFlashTimerRef = useRef<number | null>(null);
  const jumpFlashElRef = useRef<HTMLElement | null>(null);

  const clearJumpFlash = () => {
    if (jumpFlashTimerRef.current !== null) {
      window.clearTimeout(jumpFlashTimerRef.current);
      jumpFlashTimerRef.current = null;
    }
    if (jumpFlashElRef.current !== null) {
      delete jumpFlashElRef.current.dataset.jumpFlash;
      jumpFlashElRef.current = null;
    }
  };

  const highlightAndScrollTo = (target: HTMLElement, align: JumpAlign = "center") => {
    pauseFollowing();
    target.scrollIntoView({ block: align === "top" ? "start" : "center", behavior: "smooth" });
    clearJumpFlash();
    void target.offsetWidth;
    target.dataset.jumpFlash = "true";
    jumpFlashElRef.current = target;
    jumpFlashTimerRef.current = window.setTimeout(() => {
      delete target.dataset.jumpFlash;
      if (jumpFlashElRef.current === target) jumpFlashElRef.current = null;
      jumpFlashTimerRef.current = null;
    }, 1800);
  };

  const focusMessage = (seq?: number, align: JumpAlign = "center") => {
    if (seq === undefined) {
      scrollToBottom();
      return;
    }
    pauseFollowing();
    const existing = scrollElement?.querySelector<HTMLElement>(`[data-chat-msg="${seq}"]`);
    if (existing !== null && existing !== undefined) {
      pendingJumpSeqRef.current = null;
      highlightAndScrollTo(existing, align);
      return;
    }
    pendingJumpSeqRef.current = seq;
    pendingJumpAlignRef.current = align;
    void revealSeq(seq).then((found) => {
      if (!found && pendingJumpSeqRef.current === seq) {
        pendingJumpSeqRef.current = null;
      }
    });
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- exposes focusMessage imperative callback to parent drawer
  useEffect(() => {
    props.onFocusMessageRef?.(focusMessage);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls to a requested message once it is rendered in the DOM
  useEffect(() => {
    const seq = pendingJumpSeqRef.current;
    if (seq === null || scrollElement === null || visibleMain.length === 0) return;
    const target = scrollElement.querySelector<HTMLElement>(`[data-chat-msg="${seq}"]`);
    if (target === null) return;
    const align = pendingJumpAlignRef.current;
    pendingJumpSeqRef.current = null;
    pauseFollowing();
    target.scrollIntoView({ block: align === "top" ? "start" : "center", behavior: "smooth" });
    if (jumpFlashTimerRef.current !== null) {
      window.clearTimeout(jumpFlashTimerRef.current);
      jumpFlashTimerRef.current = null;
    }
    if (jumpFlashElRef.current !== null) {
      delete jumpFlashElRef.current.dataset.jumpFlash;
      jumpFlashElRef.current = null;
    }
    void target.offsetWidth;
    target.dataset.jumpFlash = "true";
    jumpFlashElRef.current = target;
    jumpFlashTimerRef.current = window.setTimeout(() => {
      delete target.dataset.jumpFlash;
      if (jumpFlashElRef.current === target) jumpFlashElRef.current = null;
      jumpFlashTimerRef.current = null;
    }, 1800);
  }, [scrollElement, visibleMain.length, pauseFollowing]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears any pending jump highlight timer on unmount
  useEffect(() => {
    return () => {
      if (jumpFlashTimerRef.current !== null) {
        window.clearTimeout(jumpFlashTimerRef.current);
        jumpFlashTimerRef.current = null;
      }
      if (jumpFlashElRef.current !== null) {
        delete jumpFlashElRef.current.dataset.jumpFlash;
        jumpFlashElRef.current = null;
      }
    };
  }, []);

  const allRoomMessages = space.messages.filter((candidate) => candidate.roomId === room.id);
  const jumpPills = useChatJumpPills({
    scopeKey: room.id,
    scrollElement,
    isAway,
    messages: main,
    visibleMessages: visibleMain,
    allRoomMessages,
    activeThreadSeq: props.activeThreadSeq,
    initialReadSeq: room.readSeq,
    initialUnreadCount: room.unread,
    assistants: space.assistants,
    foldedChoiceSeqs: folds.on,
    topInset: 56,
    bottomInset: 80,
    onJumpToSeq: (seq, align) => focusMessage(seq, align),
    onScrollToBottom: scrollToBottom,
  });

  let sub: ReactNode;
  if (live !== undefined) {
    sub = (
      <span className="mx-head-live">
        <Star still={live.waiting === true} />
        {liveWord}
      </span>
    );
  } else if (room.kind === "dm") {
    sub = departedDm ? "该助手已离职" : (assistant?.tagline ?? "");
  } else {
    sub = `${room.members.length - 1} 个助手`;
  }

  return (
    <div
      className="mx-conv-main"
      ref={convMainRef}
      data-focus-inline={focusInlineVisible ? "true" : undefined}
    >
      {isMobileView ? (
        <header
          ref={headerRef}
          className="mobile-floating-top pointer-events-none sticky top-0 z-20 shrink-0 px-3.5 pb-2.5"
          data-mobile-back="true"
        >
          <div className="pointer-events-auto grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <button
              type="button"
              className="mobile-glass-circle flex size-11 items-center justify-center justify-self-start rounded-full text-foreground transition-transform active:scale-95"
              aria-label={gt`Back to messages`}
              onClick={props.onBackToList}
            >
              <ChevronLeftIcon className="size-5.5" strokeWidth={2} />
            </button>

            <button
              type="button"
              className="mobile-glass-capsule flex h-11 max-w-[196px] min-w-0 items-center gap-2 justify-self-center rounded-full pr-3.5 pl-1.5 text-foreground transition-transform active:scale-95"
              aria-label={gt`Room actions`}
              onClick={() => setRoomSheetOpen(true)}
            >
              <span className="shrink-0">
                {room.kind === "channel" ? (
                  <RoomFace size={28} room={room} assistants={space.assistants} />
                ) : (
                  <AssistantFace
                    assistant={displayAssistant}
                    size={28}
                    working={live !== undefined}
                  />
                )}
              </span>
              <span className="truncate text-sm font-semibold tracking-tight">{room.title}</span>
              {departedDm ? <span className="mx-departed-tag">已离职</span> : null}
              {note !== null ? <span className="mx-tag">演示</span> : null}
            </button>

            <div className="mobile-glass-capsule flex h-11 items-center gap-0.5 justify-self-end rounded-full px-1">
              {urgentCount > 0 || runningTopics.length > 0 ? (
                <>
                  <button
                    type="button"
                    aria-label={gt`Room tasks`}
                    onClick={() => setFocusSheetOpen(true)}
                    className="flex h-9 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold text-foreground transition-colors active:bg-foreground/[0.06]"
                  >
                    <span
                      className={
                        urgentCount > 0
                          ? "size-2 rounded-full bg-warning-foreground"
                          : "size-2 rounded-full bg-primary"
                      }
                      aria-hidden="true"
                    />
                    <span className="tabular-nums">
                      {urgentCount > 0 ? urgentCount : runningTopics.length}
                    </span>
                  </button>
                  <span className="h-4 w-px bg-border/70" aria-hidden="true" />
                </>
              ) : null}
              <button
                type="button"
                aria-label={gt`More room actions`}
                onClick={() => setRoomSheetOpen(true)}
                className="flex size-9 items-center justify-center rounded-full text-foreground transition-colors active:bg-foreground/[0.06]"
              >
                <EllipsisIcon className="size-5" />
              </button>
            </div>
          </div>
        </header>
      ) : (
        <header
          ref={headerRef}
          className={isElectron ? "mx-head drag-region" : "mx-head"}
          data-mobile-back={undefined}
        >
          <button
            type="button"
            className="mx-head-agent-btn"
            data-on={props.settingsOpen || undefined}
            data-tip={
              departedDm ? "该助手已离职，仅保留历史对话" : sub || "点击展开 / 收起助手或频道设置"
            }
            data-tip-pos="below"
            disabled={departedDm}
            onClick={departedDm ? undefined : props.onToggleSettings}
          >
            {room.kind === "channel" ? (
              <RoomFace size={28} room={room} assistants={space.assistants} />
            ) : (
              <AssistantFace assistant={displayAssistant} size={28} working={live !== undefined} />
            )}
            <span className="mx-head-name">{room.title}</span>
            {departedDm && <span className="mx-departed-tag">已离职</span>}
            {note !== null && <span className="mx-tag">演示</span>}
          </button>

          <div className="mx-head-actions">
            <div className="mx-v2-popover-anchor">
              {(() => {
                const focusTrigger =
                  focusPill !== null ? (
                    <button
                      type="button"
                      className="mx-head-pill"
                      aria-label="展开对话事项"
                      aria-pressed={false}
                      data-focus-card-toggle=""
                      data-tone={focusPill.tone}
                      data-has-faces={focusPill.faces.length > 0 || undefined}
                      data-compact={focusPillCompact || undefined}
                      data-tip={focusSummaryTip}
                      data-tip-pos="below"
                      onClick={focusMode === "popover" ? undefined : toggleFocusCard}
                    >
                      {focusPill.faces.length > 0 && (
                        <span className="mx-head-pill-faces" aria-hidden="true">
                          {focusPill.faces.map((face) => (
                            <span key={face.id} className="mx-head-pill-face">
                              <AssistantFace
                                assistant={face}
                                size={18}
                                working={focusPill.tone === "run"}
                              />
                            </span>
                          ))}
                        </span>
                      )}
                      {focusPill.tone === "run" && (
                        <span className="mx-head-dots" aria-hidden="true">
                          <i />
                          <i />
                          <i />
                        </span>
                      )}
                      {(focusPill.tone === "warn" || focusPill.tone === "queued") && (
                        <span
                          className="mx-head-pill-dot"
                          data-tone={focusPill.tone}
                          aria-hidden="true"
                        />
                      )}
                      <span className="mx-head-pill-label">{focusPill.label}</span>
                    </button>
                  ) : (
                    <Toggle
                      className="relative"
                      variant="ghost"
                      size="sm"
                      pressed={focusTogglePressed}
                      onPressedChange={focusMode === "popover" ? undefined : toggleFocusCard}
                      aria-label="展开 / 收起对话事项"
                      data-focus-card-toggle=""
                      data-tip={focusPopoverVisible ? undefined : focusSummaryTip}
                      data-tip-pos="below"
                    >
                      <SquareMenuIcon className="size-4" />
                    </Toggle>
                  );
                return focusMode === "popover" ? (
                  <PopoverTrigger handle={focusPopoverHandle} render={focusTrigger} />
                ) : (
                  focusTrigger
                );
              })()}
            </div>

            {props.onToggleSearch !== undefined && (
              <button
                type="button"
                className="mx-icon-btn"
                aria-label="搜索聊天记录"
                data-tip={props.searchOpen ? "收起搜索聊天记录" : "搜索聊天记录"}
                data-tip-pos="below"
                data-on={props.searchOpen || undefined}
                data-search-drawer-toggle=""
                onClick={props.onToggleSearch}
              >
                <SearchIcon className="size-4" />
              </button>
            )}

            {props.showRightPanelToggle && (
              <Toggle
                size="sm"
                pressed={props.rightPanelOpen}
                onPressedChange={props.onToggleRightPanel}
                aria-label="展开 / 收起右侧面板"
                data-right-panel-toggle=""
                data-tip={
                  props.rightPanelShortcutLabel
                    ? `展开 / 收起右侧面板 (${props.rightPanelShortcutLabel})`
                    : "展开 / 收起右侧面板"
                }
                data-tip-pos="below"
              >
                <PanelRightIcon className="size-4" />
              </Toggle>
            )}
          </div>
        </header>
      )}
      <div className="mx-scroll-wrap">
        <div className="mx-scroll" key={`scroll-${room.id}`} ref={scrollRef}>
          <div className="mx-scroll-inner">
            <LoadEarlierMessages
              hiddenCount={hiddenCount}
              step={loadStep}
              loading={loadingEarlier}
              onLoad={loadEarlier}
            />
            {rows.length === 0 && (
              <div className="mx-empty">
                <MessageSquareIcon />
                <span>还没有消息</span>
                <span>
                  {room.kind === "channel" ? "@ 一个助手，它会在频道里接活" : "说一句，它就开始"}
                </span>
              </div>
            )}
            {rows}
          </div>
        </div>
        {focusInlineVisible && (
          <ConversationFocusCard
            key={`focus-${room.id}`}
            space={space}
            waitingTopics={waitingTopics}
            unansweredChoices={unansweredChoices}
            runningTopics={runningTopics}
            queuedTopics={queuedTopics}
            snoozedTopics={snoozedTopics}
            completedTopics={completedTopics}
            settledTopics={settledTopics}
            scheduledEntries={scheduledEntries}
            mode="inline"
            actions={actions}
            onFocusMessage={focusMessage}
            onOpenScheduled={handleOpenScheduled}
            onRunScheduledNow={handleRunScheduledNow}
            onToggleScheduledEnabled={handleToggleScheduledEnabled}
            mediaOpen={props.mediaOpen}
            noticeOpen={props.noticeOpen}
            hasNotice={hasNotice}
            onToggleMedia={props.onToggleMedia}
            onToggleNotice={noticeToggleHandler}
          />
        )}
        <Popover
          handle={focusPopoverHandle}
          open={focusPopoverVisible}
          onOpenChange={setFocusPopoverOpen}
        >
          <PopoverPopup
            role="dialog"
            anchor={headerRef}
            align="end"
            alignOffset={THREAD_DETAILS_CARD_GAP - 8}
            collisionAvoidance={{ side: "shift", align: "shift", fallbackAxisSide: "none" }}
            side="bottom"
            sideOffset={0}
            variant="panel"
            padding="none"
          >
            {focusPopoverVisible ? (
              <div className="mx-popover-portal">
                <ConversationFocusCard
                  key={room.id}
                  space={space}
                  waitingTopics={waitingTopics}
                  unansweredChoices={unansweredChoices}
                  runningTopics={runningTopics}
                  queuedTopics={queuedTopics}
                  snoozedTopics={snoozedTopics}
                  completedTopics={completedTopics}
                  settledTopics={settledTopics}
                  scheduledEntries={scheduledEntries}
                  mode="popover"
                  actions={actions}
                  onFocusMessage={focusMessage}
                  onDismissPopover={() => setFocusPopoverOpen(false)}
                  onOpenScheduled={handleOpenScheduled}
                  onRunScheduledNow={handleRunScheduledNow}
                  onToggleScheduledEnabled={handleToggleScheduledEnabled}
                  mediaOpen={props.mediaOpen}
                  noticeOpen={props.noticeOpen}
                  hasNotice={hasNotice}
                  onToggleMedia={props.onToggleMedia}
                  onToggleNotice={noticeToggleHandler}
                />
              </div>
            ) : null}
          </PopoverPopup>
        </Popover>
        <ChatJumpPills controller={jumpPills} />
      </div>
      {selecting ? (
        <MultiSelectActionBar
          count={activeSelectedSeqs.length}
          busy={forwarding}
          onCancel={exitSelect}
          onForward={() => setForwardOpen(true)}
          onNewTopic={() => void handleOpenNewTopic()}
        />
      ) : departedDm ? (
        <div className="mx-departed-composer" role="status">
          该助手已离职，仅可查看历史对话
        </div>
      ) : (
        <MessengerComposer
          space={space}
          room={room}
          environmentId={props.environmentId}
          demo={props.demo}
          actions={actions}
          userName={props.userName}
          replyTo={props.replyTo}
          sessionBusy={space.messages.some(
            (candidate) =>
              candidate.roomId === room.id &&
              candidate.thread === undefined &&
              candidate.state === "working" &&
              candidate.queued !== true,
          )}
          onCancelReply={() => actions.replyTo(room.id, null)}
          onQuoteRef={(quote) => {
            quoteRef.current = quote;
          }}
          onAssistantMentionRef={(mention) => {
            assistantMentionRef.current = mention;
          }}
          {...(props.onRestoreDraftRef === undefined
            ? {}
            : { onRestoreDraftRef: props.onRestoreDraftRef })}
        />
      )}
      <ForwardMessagesDialog
        open={forwardOpen}
        space={space}
        count={activeSelectedSeqs.length}
        sourceChannelId={room.id}
        onClose={() => setForwardOpen(false)}
        onSubmit={async (payload) => {
          if (actions.forwardMessages === undefined || activeSelectedSeqs.length === 0) return;
          const err = await actions.forwardMessages({
            ...payload,
            sourceChannelId: room.id,
            messageSeqs: activeSelectedSeqs,
          });
          if (err === null) exitSelect();
        }}
      />
      {!isMobileView ? (
        <BotSelectionToolbar viewport={scrollElement} onQuote={(text) => quoteRef.current(text)} />
      ) : null}

      {isMobileView ? (
        <>
          <MobileBottomSheet
            open={roomSheetOpen}
            onOpenChange={setRoomSheetOpen}
            title={room.title}
          >
            <MobileBottomSheetItem
              icon={
                isRoomPinned ? <PinOffIcon className="size-5" /> : <PinIcon className="size-5" />
              }
              label={isRoomPinned ? <T>Unpin conversation</T> : <T>Pin conversation</T>}
              onClick={() => {
                togglePinRoom(room.id, props.environmentId);
                setRoomSheetOpen(false);
              }}
            />
            <MobileBottomSheetItem
              icon={<ListChecksIcon className="size-5" />}
              label={<T>Room tasks</T>}
              trailing={
                waitingTopics.length +
                  unansweredChoices.length +
                  runningTopics.length +
                  queuedTopics.length +
                  snoozedTopics.length +
                  completedTopics.length +
                  settledTopics.length +
                  scheduledEntries.length >
                0 ? (
                  <span className="rounded-full bg-foreground/[0.08] px-2 py-0.5 text-xs font-semibold tabular-nums text-muted-foreground">
                    {waitingTopics.length +
                      unansweredChoices.length +
                      runningTopics.length +
                      queuedTopics.length +
                      snoozedTopics.length +
                      completedTopics.length +
                      settledTopics.length +
                      scheduledEntries.length}
                  </span>
                ) : null
              }
              onClick={() => {
                setRoomSheetOpen(false);
                setFocusSheetOpen(true);
              }}
            />
            {props.onToggleSearch ? (
              <MobileBottomSheetItem
                icon={<SearchIcon className="size-5" />}
                label={<T>Search chat history</T>}
                onClick={() => {
                  setRoomSheetOpen(false);
                  props.onToggleSearch?.();
                }}
              />
            ) : null}
            {noticeToggleHandler ? (
              <MobileBottomSheetItem
                icon={<MegaphoneIcon className="size-5" />}
                label={<T>Channel notice</T>}
                onClick={() => {
                  setRoomSheetOpen(false);
                  noticeToggleHandler();
                }}
              />
            ) : null}
            <MobileBottomSheetItem
              icon={<ImageIcon className="size-5" />}
              label={<T>Media & files</T>}
              onClick={() => {
                setRoomSheetOpen(false);
                props.onToggleMedia();
              }}
            />
            <MobileBottomSheetSeparator />
            <MobileBottomSheetItem
              icon={<SlidersHorizontalIcon className="size-5" />}
              label={room.kind === "channel" ? <T>Channel settings</T> : <T>Assistant settings</T>}
              onClick={() => {
                setRoomSheetOpen(false);
                props.onToggleSettings();
              }}
            />
          </MobileBottomSheet>

          <MobileBottomSheet
            open={focusSheetOpen}
            onOpenChange={setFocusSheetOpen}
            title={gt`Room tasks`}
          >
            <div className="mx-popover-portal -mx-1 pb-2">
              <ConversationFocusCard
                key={`mobile-focus-${room.id}`}
                space={space}
                waitingTopics={waitingTopics}
                unansweredChoices={unansweredChoices}
                runningTopics={runningTopics}
                queuedTopics={queuedTopics}
                snoozedTopics={snoozedTopics}
                completedTopics={completedTopics}
                settledTopics={settledTopics}
                scheduledEntries={scheduledEntries}
                mode="popover"
                actions={actions}
                onFocusMessage={focusMessage}
                onDismissPopover={() => setFocusSheetOpen(false)}
                onOpenScheduled={handleOpenScheduled}
                onRunScheduledNow={handleRunScheduledNow}
                onToggleScheduledEnabled={handleToggleScheduledEnabled}
                mediaOpen={props.mediaOpen}
                noticeOpen={props.noticeOpen}
                hasNotice={hasNotice}
                onToggleMedia={props.onToggleMedia}
                onToggleNotice={noticeToggleHandler}
              />
            </div>
          </MobileBottomSheet>
        </>
      ) : null}
    </div>
  );
}
