import { ChevronsDownIcon, ChevronsUpIcon, MessageSquareTextIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { observeResize } from "~/lib/observeResize";

import { ME, type MxAssistant, type MxMessage } from "./messengerModel";

export type JumpAlign = "top" | "center";
type RowSide = "up" | "down" | "on";

interface ChangeEntry {
  readonly kind: "task-done" | "task-failed";
  readonly label: string;
}

interface AskTarget {
  readonly seq: number;
  readonly label: string;
}

export interface ChatJumpPillsState {
  readonly aboveMentionSeq: number | null;
  readonly aboveUnreadCount: number;
  readonly aboveUnreadFirstSeq: number | null;
  readonly aboveChangeCount: number;
  readonly aboveChangeLabel: string | null;
  readonly aboveChangeFirstSeq: number | null;
  readonly aboveThreadReplyCount: number;
  readonly aboveThreadFirstSeq: number | null;
  readonly belowMentionSeq: number | null;
  readonly belowNewCount: number;
  readonly belowNewFirstSeq: number | null;
  readonly farFromBottom: boolean;
  readonly ask: {
    readonly seq: number;
    readonly label: string;
    readonly side: "up" | "down";
  } | null;
}

const EMPTY_STATE: ChatJumpPillsState = {
  aboveMentionSeq: null,
  aboveUnreadCount: 0,
  aboveUnreadFirstSeq: null,
  aboveChangeCount: 0,
  aboveChangeLabel: null,
  aboveChangeFirstSeq: null,
  aboveThreadReplyCount: 0,
  aboveThreadFirstSeq: null,
  belowMentionSeq: null,
  belowNewCount: 0,
  belowNewFirstSeq: null,
  farFromBottom: false,
  ask: null,
};

function statesEqual(a: ChatJumpPillsState, b: ChatJumpPillsState): boolean {
  return (
    a.aboveMentionSeq === b.aboveMentionSeq &&
    a.aboveUnreadCount === b.aboveUnreadCount &&
    a.aboveUnreadFirstSeq === b.aboveUnreadFirstSeq &&
    a.aboveChangeCount === b.aboveChangeCount &&
    a.aboveChangeLabel === b.aboveChangeLabel &&
    a.aboveChangeFirstSeq === b.aboveChangeFirstSeq &&
    a.aboveThreadReplyCount === b.aboveThreadReplyCount &&
    a.aboveThreadFirstSeq === b.aboveThreadFirstSeq &&
    a.belowMentionSeq === b.belowMentionSeq &&
    a.belowNewCount === b.belowNewCount &&
    a.belowNewFirstSeq === b.belowNewFirstSeq &&
    a.farFromBottom === b.farFromBottom &&
    a.ask?.seq === b.ask?.seq &&
    a.ask?.label === b.ask?.label &&
    a.ask?.side === b.ask?.side
  );
}

function isCountableIncoming(message: MxMessage): boolean {
  return message.by !== ME && message.superseded !== true && message.kind !== "task-mirror";
}

function isMentioningUser(message: MxMessage): boolean {
  return isCountableIncoming(message) && message.mentions?.includes("user") === true;
}

function resolveActorName(message: MxMessage, assistants: ReadonlyArray<MxAssistant>): string {
  const actorId = message.task?.doerId ?? message.by;
  const found = assistants.find((item) => item.id === actorId);
  return found?.name ?? "助手";
}

function findActiveAskTarget(
  messages: ReadonlyArray<MxMessage>,
  assistants: ReadonlyArray<MxAssistant>,
  foldedChoiceSeqs?: ReadonlySet<number>,
): AskTarget | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message === undefined || !isCountableIncoming(message)) continue;
    const hasUnansweredChoice =
      message.choice !== undefined &&
      message.choice.answer === undefined &&
      foldedChoiceSeqs?.has(message.seq) !== true;
    if (hasUnansweredChoice) {
      return {
        seq: message.seq,
        label: `${resolveActorName(message, assistants)} 等你确认`,
      };
    }
    const isTaskWaiting = message.task?.status === "waiting" && message.task.needsYou !== false;
    if (message.waiting === true || isTaskWaiting) {
      return {
        seq: message.seq,
        label: `${resolveActorName(message, assistants)} 等你处理`,
      };
    }
  }
  return null;
}

function measureRowSide(
  scroller: HTMLDivElement,
  seq: number,
  viewRect: DOMRect,
  topInset: number,
  bottomInset: number,
  firstVisibleSeq: number | undefined,
  lastVisibleSeq: number | undefined,
): RowSide | null {
  const row = scroller.querySelector<HTMLElement>(`[data-chat-msg="${seq}"]`);
  if (row !== null) {
    const rect = row.getBoundingClientRect();
    if (rect.height === 0 && rect.width === 0) return null;
    if (rect.bottom < viewRect.top + topInset) return "up";
    if (rect.top > viewRect.bottom - bottomInset) return "down";
    return "on";
  }
  if (firstVisibleSeq !== undefined && seq < firstVisibleSeq) return "up";
  if (lastVisibleSeq !== undefined && seq > lastVisibleSeq) return "down";
  return null;
}

function measureAskSide(
  scroller: HTMLDivElement,
  seq: number,
  viewRect: DOMRect,
  topInset: number,
  bottomInset: number,
  firstVisibleSeq: number | undefined,
  lastVisibleSeq: number | undefined,
): "up" | "down" | null {
  const row = scroller.querySelector<HTMLElement>(`[data-chat-msg="${seq}"]`);
  if (row !== null) {
    const rect = row.getBoundingClientRect();
    if (rect.height === 0 && rect.width === 0) return null;
    const visTop = viewRect.top + topInset;
    const visBottom = viewRect.bottom - bottomInset;
    const overlap = Math.min(rect.bottom, visBottom) - Math.max(rect.top, visTop);
    const threshold = Math.min(rect.height, Math.max(1, visBottom - visTop)) * 0.45;
    if (overlap >= threshold) return null;
    return rect.top < visTop ? "up" : "down";
  }
  if (firstVisibleSeq !== undefined && seq < firstVisibleSeq) return "up";
  if (lastVisibleSeq !== undefined && seq > lastVisibleSeq) return "down";
  return null;
}

interface PrevMessageMeta {
  readonly state: MxMessage["state"];
  readonly taskStatus: string | undefined;
}

export interface UseChatJumpPillsOptions {
  readonly scopeKey: string;
  readonly scrollElement: HTMLDivElement | null;
  readonly isAway: boolean;
  readonly messages: ReadonlyArray<MxMessage>;
  readonly visibleMessages: ReadonlyArray<MxMessage>;
  readonly allRoomMessages?: ReadonlyArray<MxMessage> | undefined;
  readonly activeThreadSeq?: number | undefined;
  readonly initialReadSeq?: number | undefined;
  readonly initialUnreadCount?: number | undefined;
  readonly assistants: ReadonlyArray<MxAssistant>;
  readonly foldedChoiceSeqs?: ReadonlySet<number> | undefined;
  /** Top viewport clearance obscured by floating header (px). */
  readonly topInset?: number | undefined;
  /** Bottom viewport clearance obscured by floating composer (px). */
  readonly bottomInset?: number | undefined;
  /** Dwell duration (ms) in viewport before auto-clearing seen items. */
  readonly seenDelayMs?: number | undefined;
  readonly onJumpToSeq: (seq: number, align: JumpAlign) => void;
  readonly onScrollToBottom: () => void;
}

export interface UseChatJumpPillsResult {
  readonly state: ChatJumpPillsState;
  readonly onClickAboveMention: () => void;
  readonly onClickAboveUnread: () => void;
  readonly onClickAboveChange: () => void;
  readonly onClickAboveThreadNews: () => void;
  readonly onClickBelowMention: () => void;
  readonly onClickBelowNew: () => void;
  readonly onClickIdleLatest: () => void;
  readonly onClickAsk: () => void;
}

export function useChatJumpPills(options: UseChatJumpPillsOptions): UseChatJumpPillsResult {
  const {
    scopeKey,
    scrollElement,
    isAway,
    messages,
    visibleMessages,
    allRoomMessages,
    activeThreadSeq,
    initialReadSeq,
    initialUnreadCount,
    assistants,
    foldedChoiceSeqs,
    topInset = 56,
    bottomInset = 76,
    seenDelayMs = 450,
    onJumpToSeq,
    onScrollToBottom,
  } = options;

  const [state, setState] = useState<ChatJumpPillsState>(EMPTY_STATE);

  const scopeRef = useRef<string | null>(null);
  const initializedRef = useRef<boolean>(false);
  const unreadSeqsRef = useRef<Set<number>>(new Set());
  const mentionSeqsRef = useRef<Set<number>>(new Set());
  const changeEventsRef = useRef<Map<number, ChangeEntry>>(new Map());
  const threadNewCountsRef = useRef<Map<number, number>>(new Map());
  const prevMetaRef = useRef<Map<number, PrevMessageMeta>>(new Map());
  const prevReplyCountsRef = useRef<Map<number, number>>(new Map());
  const maxKnownSeqRef = useRef<number>(0);
  const visitedMentionsRef = useRef<Set<number>>(new Set());

  const latestRef = useRef({
    scrollElement,
    isAway,
    messages,
    visibleMessages,
    assistants,
    foldedChoiceSeqs,
    topInset,
    bottomInset,
    seenDelayMs,
    onJumpToSeq,
    onScrollToBottom,
  });

  const recomputeRef = useRef<() => void>(() => {});

  // Keep imperative snapshot and recompute closure fresh before paint for DOM observers & scroll handlers.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- updates ref snapshots read by DOM scroll/resize/intersection observers
  useLayoutEffect(() => {
    latestRef.current = {
      scrollElement,
      isAway,
      messages,
      visibleMessages,
      assistants,
      foldedChoiceSeqs,
      topInset,
      bottomInset,
      seenDelayMs,
      onJumpToSeq,
      onScrollToBottom,
    };

    recomputeRef.current = () => {
      const cur = latestRef.current;
      const scroller = cur.scrollElement;
      if (scroller === null) {
        setState((prev) => (statesEqual(prev, EMPTY_STATE) ? prev : EMPTY_STATE));
        return;
      }

      const viewRect = scroller.getBoundingClientRect();
      if (viewRect.height <= 0) return;

      const firstVisibleSeq = cur.visibleMessages[0]?.seq;
      const lastVisibleSeq = cur.visibleMessages.at(-1)?.seq;

      const askTarget = findActiveAskTarget(cur.messages, cur.assistants, cur.foldedChoiceSeqs);
      if (askTarget !== null) {
        changeEventsRef.current.delete(askTarget.seq);
      }

      const mentionUp: number[] = [];
      const mentionDown: number[] = [];
      const unreadUp: number[] = [];
      const unreadDown: number[] = [];
      const changesUp: Array<{ readonly seq: number; readonly entry: ChangeEntry }> = [];
      const threadNewsUp: Array<{ readonly seq: number; readonly count: number }> = [];

      for (const message of cur.messages) {
        const seq = message.seq;
        const hasMention = mentionSeqsRef.current.has(seq);
        const hasUnread = unreadSeqsRef.current.has(seq);
        const changeEntry = changeEventsRef.current.get(seq);
        const threadCount = threadNewCountsRef.current.get(seq) ?? 0;

        if (!hasMention && !hasUnread && changeEntry === undefined && threadCount === 0) {
          continue;
        }

        const side = measureRowSide(
          scroller,
          seq,
          viewRect,
          cur.topInset,
          cur.bottomInset,
          firstVisibleSeq,
          lastVisibleSeq,
        );

        if (hasMention) {
          if (side === "up") mentionUp.push(seq);
          else if (side === "down") mentionDown.push(seq);
        }
        if (hasUnread) {
          if (side === "up") unreadUp.push(seq);
          else if (side === "down") unreadDown.push(seq);
        }
        if (changeEntry !== undefined && side === "up") {
          changesUp.push({ seq, entry: changeEntry });
        }
        if (threadCount > 0 && side === "up") {
          threadNewsUp.push({ seq, count: threadCount });
        }
      }

      let ask: ChatJumpPillsState["ask"] = null;
      if (askTarget !== null) {
        const askSide = measureAskSide(
          scroller,
          askTarget.seq,
          viewRect,
          cur.topInset,
          cur.bottomInset,
          firstVisibleSeq,
          lastVisibleSeq,
        );
        if (askSide !== null) {
          ask = { seq: askTarget.seq, label: askTarget.label, side: askSide };
        }
      }

      const pickMention = (pool: ReadonlyArray<number>): number | null => {
        if (pool.length === 0) return null;
        const unvisited = pool.find((seq) => !visitedMentionsRef.current.has(seq));
        return unvisited ?? pool[0] ?? null;
      };

      const aboveThreadReplyCount = threadNewsUp.reduce((sum, item) => sum + item.count, 0);
      const aboveChangeCount = changesUp.length;
      const aboveChangeLabel =
        aboveChangeCount === 0
          ? null
          : aboveChangeCount === 1
            ? (changesUp[0]?.entry.label ?? "1 处新变化")
            : `${aboveChangeCount} 处新变化`;

      const distFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      const farFromBottom = distFromBottom >= 120;
      const canShowBelow = distFromBottom >= 48 && (cur.isAway || distFromBottom >= 100);
      const belowMentionSeq = canShowBelow ? pickMention(mentionDown) : null;
      const belowNewCount = canShowBelow ? unreadDown.length : 0;

      const next: ChatJumpPillsState = {
        aboveMentionSeq: pickMention(mentionUp),
        aboveUnreadCount: unreadUp.length,
        aboveUnreadFirstSeq: unreadUp[0] ?? null,
        aboveChangeCount,
        aboveChangeLabel,
        aboveChangeFirstSeq: changesUp[0]?.seq ?? null,
        aboveThreadReplyCount,
        aboveThreadFirstSeq: threadNewsUp[0]?.seq ?? null,
        belowMentionSeq,
        belowNewCount,
        belowNewFirstSeq: canShowBelow ? (unreadDown[0] ?? null) : null,
        farFromBottom,
        ask,
      };

      setState((prev) => (statesEqual(prev, next) ? prev : next));
    };
  });

  // Sync tracking maps when scope changes, messages arrive, or existing messages reach terminal changes.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks incoming arrivals and off-screen terminal transitions for jump pills
  useEffect(() => {
    const isNewScope = scopeRef.current !== scopeKey;
    if (isNewScope) {
      scopeRef.current = scopeKey;
      initializedRef.current = false;
      unreadSeqsRef.current = new Set();
      mentionSeqsRef.current = new Set();
      changeEventsRef.current = new Map();
      threadNewCountsRef.current = new Map();
      prevMetaRef.current = new Map();
      prevReplyCountsRef.current = new Map();
      visitedMentionsRef.current = new Set();
      maxKnownSeqRef.current = 0;
    }

    if (!initializedRef.current) {
      if (messages.length === 0) {
        const raf = window.requestAnimationFrame(() => recomputeRef.current());
        return () => window.cancelAnimationFrame(raf);
      }
      initializedRef.current = true;

      let maxSeq = 0;
      const seedThreshold =
        initialReadSeq !== undefined && initialReadSeq > 0 && (initialUnreadCount ?? 0) > 0
          ? initialReadSeq
          : null;

      for (const message of messages) {
        if (message.seq > maxSeq) maxSeq = message.seq;
        prevMetaRef.current.set(message.seq, {
          state: message.state,
          taskStatus: message.task?.status,
        });
        if (seedThreshold !== null && isCountableIncoming(message) && message.seq > seedThreshold) {
          unreadSeqsRef.current.add(message.seq);
          if (isMentioningUser(message)) {
            mentionSeqsRef.current.add(message.seq);
          }
        }
      }
      maxKnownSeqRef.current = maxSeq;

      if (allRoomMessages !== undefined) {
        for (const msg of allRoomMessages) {
          if (msg.thread === undefined || !isCountableIncoming(msg)) continue;
          prevReplyCountsRef.current.set(
            msg.thread,
            (prevReplyCountsRef.current.get(msg.thread) ?? 0) + 1,
          );
        }
      }

      const raf = window.requestAnimationFrame(() => recomputeRef.current());
      return () => window.cancelAnimationFrame(raf);
    }

    const scroller = scrollElement;
    const viewRect = scroller?.getBoundingClientRect() ?? null;
    const firstVisibleSeq = visibleMessages[0]?.seq;
    const lastVisibleSeq = visibleMessages.at(-1)?.seq;

    let nextMaxSeq = maxKnownSeqRef.current;
    const liveSeqs = new Set<number>();

    for (const message of messages) {
      liveSeqs.add(message.seq);
      const prev = prevMetaRef.current.get(message.seq);
      const nextTaskStatus = message.task?.status;

      if (prev === undefined) {
        if (message.seq > maxKnownSeqRef.current && isCountableIncoming(message)) {
          unreadSeqsRef.current.add(message.seq);
          if (isMentioningUser(message)) {
            mentionSeqsRef.current.add(message.seq);
          }
        }
      } else if (isCountableIncoming(message)) {
        const taskBecameDone = prev.taskStatus !== nextTaskStatus && nextTaskStatus === "done";
        const taskBecameFailed = prev.taskStatus !== nextTaskStatus && nextTaskStatus === "failed";
        const replyBecameDone = prev.state === "working" && message.state === "done";
        const replyBecameFailed = prev.state === "working" && message.state === "failed";

        if (taskBecameDone || taskBecameFailed || replyBecameDone || replyBecameFailed) {
          const side =
            scroller !== null && viewRect !== null
              ? measureRowSide(
                  scroller,
                  message.seq,
                  viewRect,
                  topInset,
                  bottomInset,
                  firstVisibleSeq,
                  lastVisibleSeq,
                )
              : null;
          if (side === "up") {
            if (taskBecameDone) {
              changeEventsRef.current.set(message.seq, {
                kind: "task-done",
                label: "1 条任务已完成",
              });
            } else if (taskBecameFailed) {
              changeEventsRef.current.set(message.seq, {
                kind: "task-failed",
                label: "1 条任务未完成",
              });
            } else if (replyBecameDone) {
              changeEventsRef.current.set(message.seq, {
                kind: "task-done",
                label: "1 条回复已完成",
              });
            } else {
              changeEventsRef.current.set(message.seq, {
                kind: "task-failed",
                label: "1 条执行未完成",
              });
            }
          }
        }
      }

      prevMetaRef.current.set(message.seq, {
        state: message.state,
        taskStatus: nextTaskStatus,
      });
      if (message.seq > nextMaxSeq) nextMaxSeq = message.seq;
    }
    maxKnownSeqRef.current = nextMaxSeq;

    for (const seq of unreadSeqsRef.current) {
      if (!liveSeqs.has(seq)) unreadSeqsRef.current.delete(seq);
    }
    for (const seq of mentionSeqsRef.current) {
      if (!liveSeqs.has(seq)) mentionSeqsRef.current.delete(seq);
    }
    for (const seq of changeEventsRef.current.keys()) {
      if (!liveSeqs.has(seq)) changeEventsRef.current.delete(seq);
    }

    if (allRoomMessages !== undefined) {
      const nextReplyCounts = new Map<number, number>();
      for (const msg of allRoomMessages) {
        if (msg.thread === undefined || !isCountableIncoming(msg)) continue;
        nextReplyCounts.set(msg.thread, (nextReplyCounts.get(msg.thread) ?? 0) + 1);
      }
      for (const [rootSeq, count] of nextReplyCounts) {
        const prevCount = prevReplyCountsRef.current.get(rootSeq) ?? 0;
        const delta = count - prevCount;
        if (delta > 0 && liveSeqs.has(rootSeq) && activeThreadSeq !== rootSeq) {
          const side =
            scroller !== null && viewRect !== null
              ? measureRowSide(
                  scroller,
                  rootSeq,
                  viewRect,
                  topInset,
                  bottomInset,
                  firstVisibleSeq,
                  lastVisibleSeq,
                )
              : null;
          if (side === "up") {
            threadNewCountsRef.current.set(
              rootSeq,
              (threadNewCountsRef.current.get(rootSeq) ?? 0) + delta,
            );
          }
        }
      }
      prevReplyCountsRef.current = nextReplyCounts;
    }

    if (activeThreadSeq !== undefined) {
      threadNewCountsRef.current.delete(activeThreadSeq);
    }

    const raf = window.requestAnimationFrame(() => recomputeRef.current());
    return () => window.cancelAnimationFrame(raf);
  }, [
    scopeKey,
    scrollElement,
    messages,
    visibleMessages,
    allRoomMessages,
    activeThreadSeq,
    initialReadSeq,
    initialUnreadCount,
    topInset,
    bottomInset,
  ]);

  // Recompute on scroll / resize and observe message rows to auto-clear once viewed.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- wires scroll, resize, and IntersectionObserver listeners on the scroll container
  useEffect(() => {
    if (scrollElement === null) return;

    const onScroll = () => {
      recomputeRef.current();
    };
    scrollElement.addEventListener("scroll", onScroll, { passive: true });

    const unobserveScroll = observeResize(scrollElement, () => {
      recomputeRef.current();
    });
    const inner = scrollElement.firstElementChild;
    const unobserveInner =
      inner === null
        ? () => {}
        : observeResize(inner, () => {
            recomputeRef.current();
          });

    const timers = new Map<number, number>();
    const clearSeqTimer = (seq: number) => {
      const id = timers.get(seq);
      if (id !== undefined) {
        window.clearTimeout(id);
        timers.delete(seq);
      }
    };

    const intersectionObserver =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            (entries) => {
              const dwell = latestRef.current.seenDelayMs;
              for (const entry of entries) {
                const rawSeq = (entry.target as HTMLElement).dataset.chatMsg;
                const seq = rawSeq === undefined ? Number.NaN : Number(rawSeq);
                if (!Number.isFinite(seq)) continue;

                const rootHeight = entry.rootBounds?.height ?? scrollElement.clientHeight;
                const visibleEnough =
                  entry.isIntersecting &&
                  (entry.intersectionRatio >= 0.5 ||
                    (rootHeight > 0 && entry.intersectionRect.height >= rootHeight * 0.45));

                if (!visibleEnough) {
                  clearSeqTimer(seq);
                  continue;
                }

                const needsClear =
                  unreadSeqsRef.current.has(seq) ||
                  mentionSeqsRef.current.has(seq) ||
                  changeEventsRef.current.has(seq) ||
                  threadNewCountsRef.current.has(seq);

                if (!needsClear || timers.has(seq)) continue;

                const markSeen = () => {
                  timers.delete(seq);
                  let changed = false;
                  if (unreadSeqsRef.current.delete(seq)) changed = true;
                  if (mentionSeqsRef.current.delete(seq)) changed = true;
                  if (changeEventsRef.current.delete(seq)) changed = true;
                  if (threadNewCountsRef.current.delete(seq)) changed = true;
                  if (changed) recomputeRef.current();
                };

                if (dwell <= 0) {
                  markSeen();
                } else {
                  timers.set(seq, window.setTimeout(markSeen, dwell));
                }
              }
            },
            { root: scrollElement, threshold: [0, 0.25, 0.5, 0.75, 1] },
          );

    const observeAllRows = () => {
      if (intersectionObserver === null) return;
      intersectionObserver.disconnect();
      scrollElement.querySelectorAll<HTMLElement>("[data-chat-msg]").forEach((node) => {
        intersectionObserver.observe(node);
      });
    };

    observeAllRows();

    const mutationObserver =
      typeof MutationObserver === "undefined"
        ? null
        : new MutationObserver(() => {
            observeAllRows();
            recomputeRef.current();
          });
    mutationObserver?.observe(scrollElement, { childList: true, subtree: true });

    const raf = window.requestAnimationFrame(() => recomputeRef.current());

    return () => {
      window.cancelAnimationFrame(raf);
      scrollElement.removeEventListener("scroll", onScroll);
      unobserveScroll();
      unobserveInner();
      intersectionObserver?.disconnect();
      mutationObserver?.disconnect();
      for (const timerId of timers.values()) {
        window.clearTimeout(timerId);
      }
      timers.clear();
    };
  }, [scrollElement]);

  const onClickAboveMention = () => {
    const seq = state.aboveMentionSeq;
    if (seq === null) return;
    visitedMentionsRef.current.add(seq);
    latestRef.current.onJumpToSeq(seq, "center");
  };

  const onClickAboveUnread = () => {
    const seq = state.aboveUnreadFirstSeq;
    if (seq === null) return;
    latestRef.current.onJumpToSeq(seq, "top");
  };

  const onClickAboveChange = () => {
    const seq = state.aboveChangeFirstSeq;
    if (seq === null) return;
    changeEventsRef.current.delete(seq);
    latestRef.current.onJumpToSeq(seq, "center");
    recomputeRef.current();
  };

  const onClickAboveThreadNews = () => {
    const seq = state.aboveThreadFirstSeq;
    if (seq === null) return;
    threadNewCountsRef.current.delete(seq);
    latestRef.current.onJumpToSeq(seq, "center");
    recomputeRef.current();
  };

  const onClickBelowMention = () => {
    const seq = state.belowMentionSeq;
    if (seq === null) return;
    visitedMentionsRef.current.add(seq);
    latestRef.current.onJumpToSeq(seq, "center");
  };

  const onClickBelowNew = () => {
    const seq = state.belowNewFirstSeq;
    if (seq === null) {
      latestRef.current.onScrollToBottom();
      return;
    }
    latestRef.current.onJumpToSeq(seq, "top");
  };

  const onClickIdleLatest = () => {
    latestRef.current.onScrollToBottom();
  };

  const onClickAsk = () => {
    if (state.ask === null) return;
    latestRef.current.onJumpToSeq(state.ask.seq, "center");
  };

  return {
    state: {
      ...state,
      farFromBottom: state.farFromBottom || isAway,
    },
    onClickAboveMention,
    onClickAboveUnread,
    onClickAboveChange,
    onClickAboveThreadNews,
    onClickBelowMention,
    onClickBelowNew,
    onClickIdleLatest,
    onClickAsk,
  };
}

export function ChatJumpPills(props: { readonly controller: UseChatJumpPillsResult }) {
  const {
    state,
    onClickAboveMention,
    onClickAboveUnread,
    onClickAboveChange,
    onClickAboveThreadNews,
    onClickBelowMention,
    onClickBelowNew,
    onClickIdleLatest,
    onClickAsk,
  } = props.controller;

  const showAboveMention = state.aboveMentionSeq !== null;
  const showAboveUnread = !showAboveMention && state.aboveUnreadCount > 0;
  const showAboveChange = !showAboveMention && !showAboveUnread && state.aboveChangeCount > 0;
  const showAboveThread =
    !showAboveMention && !showAboveUnread && !showAboveChange && state.aboveThreadReplyCount > 0;
  const hasAbove = showAboveMention || showAboveUnread || showAboveChange || showAboveThread;

  const showAsk = state.ask !== null;
  const showBelowMention = state.belowMentionSeq !== null;
  const showBelowNew = !showBelowMention && state.belowNewCount > 0;
  const showIdleLatest = !showBelowMention && !showBelowNew && state.farFromBottom;
  const hasBelow = showAsk || showBelowMention || showBelowNew || showIdleLatest;

  return (
    <>
      {hasAbove && (
        <div className="mx-jump-track" data-edge="top" data-chat-pills="above">
          <div className="mx-jump-track-inner">
            {showAboveMention ? (
              <button
                type="button"
                className="mx-jump-pill"
                data-edge="top"
                data-tone="accent"
                data-chat-jump="mention-above"
                onClick={onClickAboveMention}
              >
                <ChevronsUpIcon className="size-3.5" aria-hidden="true" />
                <span>@ 你</span>
              </button>
            ) : showAboveUnread ? (
              <button
                type="button"
                className="mx-jump-pill"
                data-edge="top"
                data-tone="neutral"
                data-chat-jump="unread-above"
                onClick={onClickAboveUnread}
              >
                <ChevronsUpIcon className="size-3.5" aria-hidden="true" />
                <span>{state.aboveUnreadCount} 条未读</span>
              </button>
            ) : showAboveChange ? (
              <button
                type="button"
                className="mx-jump-pill"
                data-edge="top"
                data-tone="change"
                data-chat-jump="change-above"
                onClick={onClickAboveChange}
              >
                <span className="mx-jump-pill-dot" aria-hidden="true" />
                <ChevronsUpIcon className="size-3.5" aria-hidden="true" />
                <span>{state.aboveChangeLabel ?? `${state.aboveChangeCount} 处新变化`}</span>
              </button>
            ) : showAboveThread ? (
              <button
                type="button"
                className="mx-jump-pill"
                data-edge="top"
                data-tone="neutral"
                data-chat-jump="thread-news-above"
                onClick={onClickAboveThreadNews}
              >
                <MessageSquareTextIcon className="size-3.5" aria-hidden="true" />
                <span>话题有 {state.aboveThreadReplyCount} 条新回复</span>
              </button>
            ) : null}
          </div>
        </div>
      )}

      {hasBelow && (
        <div className="mx-jump-track" data-edge="bottom" data-chat-pills="below">
          <div className="mx-jump-track-inner">
            {showAsk && state.ask !== null && (
              <button
                type="button"
                className="mx-jump-pill"
                data-edge="bottom"
                data-tone="waiting"
                data-chat-jump="ask"
                data-ask-side={state.ask.side}
                onClick={onClickAsk}
              >
                <span className="mx-jump-pill-breath" aria-hidden="true" />
                <span className="mx-jump-pill-truncate">{state.ask.label}</span>
                {state.ask.side === "up" ? (
                  <ChevronsUpIcon className="size-3.5" aria-hidden="true" />
                ) : (
                  <ChevronsDownIcon className="size-3.5" aria-hidden="true" />
                )}
              </button>
            )}
            {showBelowMention ? (
              <button
                type="button"
                className="mx-jump-pill"
                data-edge="bottom"
                data-tone="accent"
                data-chat-jump="mention-below"
                onClick={onClickBelowMention}
              >
                <ChevronsDownIcon className="size-3.5" aria-hidden="true" />
                <span>@ 你</span>
              </button>
            ) : showBelowNew ? (
              <button
                type="button"
                className="mx-jump-pill"
                data-edge="bottom"
                data-tone="neutral"
                data-chat-jump="new-below"
                onClick={onClickBelowNew}
              >
                <ChevronsDownIcon className="size-3.5" aria-hidden="true" />
                <span>{state.belowNewCount} 条新消息</span>
              </button>
            ) : showIdleLatest ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      className="mx-jump-pill"
                      data-edge="bottom"
                      data-tone="neutral"
                      data-icon-only="true"
                      data-chat-jump="latest"
                      onClick={onClickIdleLatest}
                      aria-label="回到最新消息"
                    >
                      <ChevronsDownIcon className="size-4" aria-hidden="true" />
                    </button>
                  }
                />
                <TooltipPopup side="top">回到最新</TooltipPopup>
              </Tooltip>
            ) : null}
          </div>
        </div>
      )}
    </>
  );
}
