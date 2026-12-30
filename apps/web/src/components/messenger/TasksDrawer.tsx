import type { ServerProvider } from "@t3tools/contracts";
import {
  ArrowUpRightIcon,
  CheckCircle2Icon,
  ChevronLeftIcon,
  ClockIcon,
  InboxIcon,
  MessageSquareIcon,
  RotateCcwIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import ChatMarkdown from "../ChatMarkdown";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { AssistantFace } from "./Faces";
import { useFlash } from "./messengerContext";
import {
  ME,
  assistantOf,
  elapsedText,
  formatSnoozeUntilLabel,
  listTime,
  oneLine,
  resolveInboxMatterStatus,
  resolveTaskModelDisplay,
  resolveTaskSnoozeUntil,
  resolveTopicState,
  spaceTasks,
  type InboxMatterStatus,
  type InboxTabKey,
  type MxActions,
  type MxMessage,
  type MxSpace,
  type MxTask,
} from "./messengerModel";

const INBOX_SUMMARY_COLLAPSED_HEIGHT = 212;

function InboxDetailSummary(props: { readonly text: string }) {
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const contentRef = useRef<HTMLDivElement | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures rendered summary height to decide whether folding is needed
  useLayoutEffect(() => {
    setOverflows((contentRef.current?.scrollHeight ?? 0) > INBOX_SUMMARY_COLLAPSED_HEIGHT);
  }, []);

  return (
    <div
      className="mx-inbox-detail-summary"
      data-collapsed={!expanded && overflows ? "true" : undefined}
    >
      <div ref={contentRef} className="mx-inbox-summary-content">
        <ChatMarkdown text={props.text} cwd={undefined} />
      </div>
      {overflows && (
        <div className="mx-inbox-summary-toggle-row">
          <button
            type="button"
            className="mx-inbox-text-btn"
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? "收起详情" : "展开全部详情"}
          </button>
        </div>
      )}
    </div>
  );
}
import {
  computeSnoozePresets,
  snoozeTask as snoozeTaskLocal,
  unsnoozeTask as unsnoozeTaskLocal,
  useMessengerUiState,
} from "./messengerUiStore";

interface InboxMatter {
  readonly key: string;
  readonly roomId: string;
  readonly roomTitle: string;
  readonly recordSeq: number;
  readonly title: string;
  readonly tasks: ReadonlyArray<MxTask>;
  readonly primaryTask: MxTask;
  readonly activeActorId: string;
  readonly mode: "handoff" | "collaborate";
  readonly matterStatus: InboxMatterStatus;
  readonly snoozedUntil: number | undefined;
  readonly isSnoozed: boolean;
  readonly needsYouReason: string | undefined;
  readonly excerpt: string;
  readonly summaryText: string;
  readonly latestAt: number;
  readonly replies: ReadonlyArray<MxMessage>;
  readonly unansweredChoice: MxMessage | undefined;
}

const STATUS_LABEL: Record<InboxMatterStatus, string> = {
  needs_you: "需要你",
  in_progress: "进行中",
  done: "已完成",
  settled: "已收尾",
};

function buildInboxMatters(
  space: MxSpace,
  now: number,
  localSnoozedTasks: Readonly<Record<string, { readonly until: number }>>,
): InboxMatter[] {
  const byTopic = new Map<
    string,
    { roomId: string; recordSeq: number; tasks: Map<string, MxTask> }
  >();
  for (const { task, recordSeq } of spaceTasks(space)) {
    const key = `${task.roomId}:${recordSeq}`;
    let group = byTopic.get(key);
    if (group === undefined) {
      group = { roomId: task.roomId, recordSeq, tasks: new Map() };
      byTopic.set(key, group);
    }
    group.tasks.set(task.id, task);
  }

  const matters: InboxMatter[] = [];
  for (const [key, group] of byTopic) {
    const tasks = [...group.tasks.values()].toSorted(
      (left, right) => left.startedAt - right.startedAt,
    );
    if (tasks.length === 0) continue;

    const rootMsg = space.messages.find(
      (message) =>
        message.roomId === group.roomId &&
        message.seq === group.recordSeq &&
        message.thread === undefined,
    );
    const topicState = resolveTopicState(space, group.roomId, group.recordSeq, {
      root: rootMsg,
      tasks,
    });
    const primaryTask = topicState.primaryTask ?? tasks.at(-1)!;
    const rootTask = tasks.find((task) => task.parentTaskId === undefined) ?? tasks[0]!;
    const matterStatus = resolveInboxMatterStatus({
      status: topicState.status,
      archived: topicState.archived,
      tasks: topicState.tasks,
    });

    let snoozedUntil: number | undefined;
    if (matterStatus !== "settled") {
      for (const task of tasks) {
        const candidate = resolveTaskSnoozeUntil(task, localSnoozedTasks);
        if (candidate !== undefined && (snoozedUntil === undefined || candidate > snoozedUntil)) {
          snoozedUntil = candidate;
        }
      }
    }
    const isSnoozed =
      matterStatus !== "settled" && snoozedUntil !== undefined && snoozedUntil > now;

    const needsYouReason =
      tasks
        .toReversed()
        .find((task) => task.archived !== true && task.needsYouReason?.trim())
        ?.needsYouReason?.trim() ??
      tasks
        .toReversed()
        .find((task) => task.archived !== true && task.blockedReason?.trim())
        ?.blockedReason?.trim();

    let latestAt = Math.max(primaryTask.startedAt, primaryTask.endedAt ?? 0);
    for (const task of tasks) {
      latestAt = Math.max(latestAt, task.startedAt, task.endedAt ?? 0);
    }
    for (const reply of topicState.replies) {
      if (reply.at > latestAt) latestAt = reply.at;
    }

    const unansweredChoice = [
      ...(rootMsg !== undefined ? [rootMsg] : []),
      ...topicState.replies,
    ].find((msg) => msg.by !== ME && msg.choice !== undefined && msg.choice.answer === undefined);

    const lastTextReply = topicState.replies
      .toReversed()
      .find((reply) => oneLine(reply.text) !== "");
    const stepText =
      matterStatus === "in_progress" && primaryTask.step !== undefined
        ? `第 ${primaryTask.step.index}/${primaryTask.step.total} 步：${primaryTask.step.label}`
        : "";
    const excerpt =
      needsYouReason ||
      (unansweredChoice?.choice?.title ? `待确认：${unansweredChoice.choice.title}` : "") ||
      stepText ||
      oneLine(primaryTask.result ?? "") ||
      oneLine(lastTextReply?.text ?? "") ||
      oneLine(primaryTask.brief) ||
      (matterStatus === "settled" ? "已收尾" : "");

    const summaryText =
      primaryTask.result?.trim() || lastTextReply?.text.trim() || primaryTask.brief.trim() || "";

    const room = space.rooms.find((candidate) => candidate.id === group.roomId);
    const title =
      rootMsg?.task?.title.trim() ||
      rootTask.title.trim() ||
      oneLine(rootMsg?.text ?? "") ||
      `话题 #${group.recordSeq}`;
    const mode: "handoff" | "collaborate" =
      primaryTask.mode === "handoff" || primaryTask.wakeRequester === false
        ? "handoff"
        : "collaborate";

    matters.push({
      key,
      roomId: group.roomId,
      roomTitle: room?.title ?? group.roomId,
      recordSeq: group.recordSeq,
      title,
      tasks,
      primaryTask,
      activeActorId: topicState.activeActorId ?? primaryTask.doerId,
      mode,
      matterStatus,
      snoozedUntil,
      isSnoozed,
      needsYouReason,
      excerpt,
      summaryText,
      latestAt,
      replies: topicState.replies,
      unansweredChoice,
    });
  }

  matters.sort((left, right) => right.latestAt - left.latestAt || right.recordSeq - left.recordSeq);
  return matters;
}

/**
 * Shared right-drawer Inbox: shows matters across all conversations or scoped to the current room,
 * partitioned into 需要你 / 进行中 / 已延后 / 已完成 / 已收尾 with inline snooze and detail view.
 */
export function TasksDrawer(props: {
  readonly space: MxSpace;
  readonly now: number;
  readonly userName: string;
  readonly roomId: string | undefined;
  readonly initialScope?: "all" | "room" | undefined;
  readonly openRecord: number | undefined;
  readonly providers?: ReadonlyArray<ServerProvider> | undefined;
  readonly actions: MxActions;
}) {
  const { space, now, actions } = props;
  const flash = useFlash();
  const ui = useMessengerUiState();

  const [scope, setScope] = useState<"all" | "room">(props.initialScope ?? "all");
  const [prevInitialScope, setPrevInitialScope] = useState(props.initialScope);
  if (props.initialScope !== prevInitialScope) {
    setPrevInitialScope(props.initialScope);
    if (props.initialScope !== undefined) {
      setScope(props.initialScope);
    }
  }

  const [tab, setTab] = useState<InboxTabKey>("needs_you");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [snoozeTarget, setSnoozeTarget] = useState<InboxMatter | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focuses inline search input when toggled open
  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
    }
  }, [searchOpen]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- dismisses snooze popover on Escape or outside click
  useEffect(() => {
    if (snoozeTarget === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSnoozeTarget(null);
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest("[data-inbox-snooze-popover]")) return;
      setSnoozeTarget(null);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [snoozeTarget]);

  const allMatters = buildInboxMatters(space, now, ui.snoozedTasks);
  const scopedMatters =
    scope === "room" && props.roomId !== undefined
      ? allMatters.filter((item) => item.roomId === props.roomId)
      : allMatters;

  const needle = query.trim().toLowerCase();
  const filteredMatters =
    needle === ""
      ? scopedMatters
      : scopedMatters.filter(
          (item) =>
            item.title.toLowerCase().includes(needle) ||
            item.excerpt.toLowerCase().includes(needle) ||
            item.roomTitle.toLowerCase().includes(needle),
        );

  const counts: Record<InboxTabKey, number> = {
    needs_you: scopedMatters.filter((i) => !i.isSnoozed && i.matterStatus === "needs_you").length,
    in_progress: scopedMatters.filter((i) => !i.isSnoozed && i.matterStatus === "in_progress")
      .length,
    snoozed: scopedMatters.filter((i) => i.isSnoozed).length,
    done: scopedMatters.filter((i) => !i.isSnoozed && i.matterStatus === "done").length,
    settled: scopedMatters.filter((i) => i.matterStatus === "settled").length,
  };

  const visibleMatters = filteredMatters.filter((item) => {
    if (tab === "snoozed") return item.isSnoozed;
    if (tab === "settled") return item.matterStatus === "settled";
    return !item.isSnoozed && item.matterStatus === tab;
  });

  const doneBelow =
    tab === "needs_you"
      ? filteredMatters.filter((item) => !item.isSnoozed && item.matterStatus === "done")
      : [];

  const selectedMatter =
    selectedKey === null ? undefined : allMatters.find((item) => item.key === selectedKey);

  const applyArchive = (matter: InboxMatter, archived: boolean) => {
    for (const task of matter.tasks) {
      actions.archiveTask(task.id, archived);
      if (archived) unsnoozeTaskLocal(task.id);
    }
    flash(archived ? "已标为「已收尾」" : "已恢复为「已完成」");
  };

  const applyNeedsYou = (matter: InboxMatter, needsYou: boolean) => {
    if (actions.setTaskAttention !== undefined) {
      actions.setTaskAttention(matter.primaryTask.id, needsYou);
    } else if (needsYou && matter.matterStatus === "settled") {
      actions.archiveTask(matter.primaryTask.id, false);
    }
    flash(needsYou ? "已标为「需要你」" : "已取消「需要你」");
  };

  const applySnooze = (matter: InboxMatter, untilMs: number, label: string) => {
    const iso = new Date(untilMs).toISOString();
    for (const task of matter.tasks) {
      if (actions.snoozeTask !== undefined) {
        actions.snoozeTask(task.id, iso, label);
      } else {
        snoozeTaskLocal(task.id, { until: untilMs, label });
      }
    }
    setSnoozeTarget(null);
    flash(`已延后至 ${label}`);
  };

  const clearSnooze = (matter: InboxMatter) => {
    for (const task of matter.tasks) {
      unsnoozeTaskLocal(task.id);
      actions.snoozeTask?.(task.id, null);
    }
    flash(`已取消延后，恢复到「${STATUS_LABEL[matter.matterStatus]}」`);
  };

  const settleAllDone = () => {
    const targets = scopedMatters.filter((i) => !i.isSnoozed && i.matterStatus === "done");
    if (targets.length === 0) {
      flash("没有可收尾的事项");
      return;
    }
    for (const matter of targets) {
      for (const task of matter.tasks) {
        actions.archiveTask(task.id, true);
      }
    }
    flash(`已批量收尾 ${targets.length} 项`);
  };

  const cycleDetailStatus = (matter: InboxMatter) => {
    if (matter.matterStatus === "needs_you") {
      applyArchive(matter, true);
    } else if (matter.matterStatus === "settled") {
      applyArchive(matter, false);
    } else if (matter.matterStatus === "done") {
      applyNeedsYou(matter, true);
    }
  };

  const snoozePopover =
    snoozeTarget !== null ? (
      <div
        className="mx-inbox-snooze-popover"
        data-inbox-snooze-popover=""
        role="menu"
        aria-label="延迟处理"
      >
        <div className="mx-inbox-snooze-head">
          <span>延迟处理至…</span>
          <button
            type="button"
            className="mx-inbox-row-ic"
            aria-label="关闭延迟菜单"
            onClick={() => setSnoozeTarget(null)}
          >
            <XIcon className="size-3" />
          </button>
        </div>
        {computeSnoozePresets(now).map((preset) => (
          <button
            key={preset.id}
            type="button"
            role="menuitem"
            className="mx-inbox-snooze-opt"
            onClick={() => applySnooze(snoozeTarget, preset.until, preset.label)}
          >
            <span>{preset.label}</span>
            <span className="mx-inbox-snooze-tag">{preset.tag}</span>
          </button>
        ))}
      </div>
    ) : null;

  if (selectedMatter !== undefined) {
    const actor = assistantOf(space, selectedMatter.activeActorId);
    const taskModel =
      selectedMatter.primaryTask.modelSelection === undefined
        ? undefined
        : resolveTaskModelDisplay(selectedMatter.primaryTask.modelSelection, props.providers);
    const choiceMsg = selectedMatter.unansweredChoice;
    const recentReplies = selectedMatter.replies.slice(-5);
    const isDuplicateThreadPreview =
      recentReplies.length === 1 &&
      selectedMatter.summaryText !== "" &&
      recentReplies[0]!.text.trim() === selectedMatter.summaryText;

    return (
      <aside className="mx-drawer" data-kind="tasks" aria-label="事项详情">
        <div className="mx-drawer-head">
          <button
            type="button"
            className="mx-inbox-back-btn"
            onClick={() => {
              setSelectedKey(null);
              setSnoozeTarget(null);
            }}
          >
            <ChevronLeftIcon className="size-4" />
            <span>收件箱</span>
          </button>
          <div className="mx-inbox-head-right">
            {selectedMatter.matterStatus !== "settled" && (
              <button
                type="button"
                className="mx-icon-btn"
                aria-label="延迟处理"
                data-tip="延迟处理"
                data-tip-pos="below"
                onClick={() =>
                  setSnoozeTarget((curr) =>
                    curr?.key === selectedMatter.key ? null : selectedMatter,
                  )
                }
              >
                <ClockIcon className="size-4" />
              </button>
            )}
            <button
              type="button"
              className="mx-icon-btn"
              aria-label="关闭"
              data-tip="关闭"
              data-tip-pos="below"
              onClick={actions.closePanel}
            >
              <XIcon className="size-4" />
            </button>
          </div>
        </div>

        <div className="mx-inbox-scroll" key={selectedMatter.key}>
          <div className="mx-inbox-detail">
            <div className="mx-inbox-detail-title-row">
              <h3 className="mx-inbox-detail-title">{selectedMatter.title}</h3>
              <button
                type="button"
                className="mx-inbox-status-pill"
                data-status={selectedMatter.isSnoozed ? "snoozed" : selectedMatter.matterStatus}
                data-tip="点击切换状态"
                data-tip-pos="below"
                onClick={() => cycleDetailStatus(selectedMatter)}
              >
                <span className="mx-inbox-status-dot" />
                <span>{STATUS_LABEL[selectedMatter.matterStatus]}</span>
              </button>
            </div>
            <div className="mx-inbox-detail-meta">
              <span>{actor?.name ?? selectedMatter.activeActorId}</span>
              <span aria-hidden>·</span>
              <span>{selectedMatter.roomTitle}</span>
              <span aria-hidden>·</span>
              <span>{selectedMatter.mode === "handoff" ? "移交" : "协作"}</span>
              {taskModel !== undefined && (
                <>
                  <span aria-hidden>·</span>
                  <span>{taskModel.shortModelLabel}</span>
                </>
              )}
              <span aria-hidden>·</span>
              <span>{listTime(selectedMatter.latestAt, now)}</span>
            </div>

            {selectedMatter.isSnoozed && selectedMatter.snoozedUntil !== undefined && (
              <div className="mx-inbox-snooze-banner">
                <span>
                  已延后至 <b>{formatSnoozeUntilLabel(selectedMatter.snoozedUntil, now)}</b>
                </span>
                <button
                  type="button"
                  className="mx-inbox-text-btn"
                  onClick={() => clearSnooze(selectedMatter)}
                >
                  取消延后
                </button>
              </div>
            )}

            {selectedMatter.needsYouReason && (
              <div className="mx-inbox-reason-note">{selectedMatter.needsYouReason}</div>
            )}

            {selectedMatter.summaryText !== "" && (
              <InboxDetailSummary text={selectedMatter.summaryText} />
            )}

            {selectedMatter.matterStatus === "needs_you" && (
              <div className="mx-inbox-confirm-card">
                <div className="mx-inbox-confirm-head">
                  <div className="mx-inbox-confirm-title">
                    {choiceMsg?.choice?.title ?? "需要你确认或处理"}
                  </div>
                  <div className="mx-inbox-confirm-sub">
                    {choiceMsg?.choice !== undefined ? "待选择" : "处理后可收尾或继续在话题内回复"}
                  </div>
                </div>
                <div className="mx-inbox-confirm-actions">
                  {choiceMsg?.choice !== undefined ? (
                    choiceMsg.choice.options.map((opt, idx) => (
                      <button
                        key={opt.label}
                        type="button"
                        className="mx-inbox-choice-btn"
                        data-primary={idx === 0 || opt.recommended ? "true" : undefined}
                        onClick={() => {
                          actions.answer(choiceMsg.roomId, choiceMsg.seq, opt.label);
                          flash(`已选择「${opt.label}」`);
                        }}
                      >
                        {opt.label}
                      </button>
                    ))
                  ) : (
                    <button
                      type="button"
                      className="mx-inbox-choice-btn"
                      data-primary="true"
                      onClick={() =>
                        actions.openThread(selectedMatter.roomId, selectedMatter.recordSeq)
                      }
                    >
                      去话题处理
                    </button>
                  )}
                  <button
                    type="button"
                    className="mx-inbox-choice-btn"
                    onClick={() => setSnoozeTarget(selectedMatter)}
                  >
                    稍后处理
                  </button>
                  <button
                    type="button"
                    className="mx-inbox-choice-btn"
                    onClick={() => {
                      applyArchive(selectedMatter, true);
                      setSelectedKey(null);
                    }}
                  >
                    直接收尾
                  </button>
                </div>
              </div>
            )}

            <div className="mx-inbox-orig-head">
              <span className="inline-flex items-center gap-1.5">
                <MessageSquareIcon className="size-3.5" />
                <span>原话题对话 · {selectedMatter.replies.length} 条</span>
              </span>
            </div>

            {isDuplicateThreadPreview ? (
              <button
                type="button"
                className="mx-inbox-thread-link"
                onClick={() => actions.openThread(selectedMatter.roomId, selectedMatter.recordSeq)}
              >
                <span>原话题对话 · 1 条（与上方结果一致）</span>
                <ArrowUpRightIcon className="size-3.5" />
              </button>
            ) : recentReplies.length > 0 ? (
              <div className="mx-inbox-orig-list">
                {recentReplies.map((reply) => {
                  const who =
                    reply.by === ME
                      ? props.userName
                      : (assistantOf(space, reply.by)?.name ?? reply.by);
                  const replyAssistant = reply.by === ME ? undefined : assistantOf(space, reply.by);
                  return (
                    <div key={reply.seq} className="mx-inbox-orig-msg">
                      {replyAssistant !== undefined ? (
                        <AssistantFace assistant={replyAssistant} size={20} />
                      ) : (
                        <span className="mx-inbox-orig-me">{props.userName.slice(0, 1)}</span>
                      )}
                      <div className="mx-inbox-orig-body">
                        <div className="mx-inbox-orig-who">
                          <span>{who}</span>
                          <time>{listTime(reply.at, now)}</time>
                        </div>
                        <div className="mx-inbox-orig-text">
                          {oneLine(reply.text) || "（卡片消息）"}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="mx-inbox-empty-sub">暂无话题内回复</div>
            )}
          </div>
        </div>
        {selectedMatter.matterStatus !== "needs_you" && (
          <div className="mx-inbox-footer">
            <button
              type="button"
              className="mx-inbox-footer-btn"
              data-primary="true"
              onClick={() => actions.openThread(selectedMatter.roomId, selectedMatter.recordSeq)}
            >
              进入完整话题
            </button>
            <button
              type="button"
              className="mx-inbox-footer-btn"
              onClick={() =>
                applyArchive(selectedMatter, selectedMatter.matterStatus !== "settled")
              }
            >
              {selectedMatter.matterStatus === "settled" ? "恢复为已完成" : "标为已收尾"}
            </button>
          </div>
        )}
        {snoozePopover}
      </aside>
    );
  }

  const renderMatterRow = (matter: InboxMatter) => {
    const actor = assistantOf(space, matter.activeActorId);
    const isSettled = matter.matterStatus === "settled";
    const statusText =
      matter.isSnoozed && matter.snoozedUntil !== undefined
        ? `延后至 ${formatSnoozeUntilLabel(matter.snoozedUntil, now)}`
        : matter.matterStatus === "in_progress" && matter.primaryTask.status === "running"
          ? `进行中 · ${elapsedText(now - matter.primaryTask.startedAt)}`
          : STATUS_LABEL[matter.matterStatus];

    return (
      <div
        key={matter.key}
        className="mx-inbox-row"
        data-settled={isSettled || undefined}
        data-on={matter.recordSeq === props.openRecord || undefined}
        role="button"
        tabIndex={0}
        onClick={() => setSelectedKey(matter.key)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setSelectedKey(matter.key);
          }
        }}
      >
        <div className="mx-inbox-row-face">
          <AssistantFace
            assistant={actor}
            size={26}
            working={
              matter.matterStatus === "in_progress" && matter.primaryTask.status === "running"
            }
          />
        </div>
        <div className="mx-inbox-row-body">
          <div className="mx-inbox-row-top">
            <span className="mx-inbox-row-title">{matter.title}</span>
            <time className="mx-inbox-row-time">{listTime(matter.latestAt, now)}</time>
          </div>
          {matter.excerpt !== "" && <div className="mx-inbox-row-excerpt">{matter.excerpt}</div>}
          <div className="mx-inbox-row-foot">
            <span
              className="mx-inbox-row-status"
              data-status={matter.isSnoozed ? "snoozed" : matter.matterStatus}
            >
              <span>{statusText}</span>
              <span className="mx-inbox-row-submeta">
                · {actor?.name ?? matter.activeActorId} ·{" "}
                {matter.mode === "handoff" ? "移交" : "协作"}
              </span>
            </span>
            <span className="mx-inbox-hover-acts">
              {matter.isSnoozed ? (
                <button
                  type="button"
                  className="mx-inbox-text-btn"
                  onClick={(event) => {
                    event.stopPropagation();
                    clearSnooze(matter);
                  }}
                >
                  立即恢复
                </button>
              ) : (
                <>
                  {!isSettled && (
                    <button
                      type="button"
                      className="mx-inbox-row-ic"
                      data-tip="延迟处理"
                      data-tip-pos="above"
                      aria-label="延迟处理"
                      onClick={(event) => {
                        event.stopPropagation();
                        setSnoozeTarget((curr) => (curr?.key === matter.key ? null : matter));
                      }}
                    >
                      <ClockIcon className="size-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="mx-inbox-row-ic"
                    data-tip={isSettled ? "恢复为已完成" : "标为已收尾"}
                    data-tip-pos="above"
                    aria-label={isSettled ? "恢复为已完成" : "标为已收尾"}
                    onClick={(event) => {
                      event.stopPropagation();
                      applyArchive(matter, !isSettled);
                    }}
                  >
                    {isSettled ? (
                      <RotateCcwIcon className="size-3.5" />
                    ) : (
                      <CheckCircle2Icon className="size-3.5" />
                    )}
                  </button>
                </>
              )}
            </span>
          </div>
        </div>
      </div>
    );
  };

  const tabs: ReadonlyArray<{
    readonly key: InboxTabKey;
    readonly label: string;
    readonly warn?: boolean;
  }> = [
    { key: "needs_you", label: "需要你", warn: true },
    { key: "in_progress", label: "进行中" },
    { key: "snoozed", label: "已延后" },
    { key: "done", label: "已完成" },
    { key: "settled", label: "已收尾" },
  ];

  return (
    <aside className="mx-drawer" data-kind="tasks" aria-label="收件箱">
      <div className="mx-drawer-head">
        <button
          type="button"
          className="mx-icon-btn mx-mobile-only-btn mx-mobile-back-btn"
          aria-label="返回"
          onClick={actions.closePanel}
        >
          <ChevronLeftIcon className="size-4" />
        </button>
        <div className="mx-inbox-head-left">
          <span className="mx-inbox-head-title">
            <InboxIcon className="size-4" />
            <span>收件箱</span>
          </span>
          <div className="mx-inbox-seg" role="group" aria-label="收件箱范围">
            <button
              type="button"
              className="mx-inbox-seg-btn"
              data-on={scope === "all" || undefined}
              onClick={() => setScope("all")}
            >
              <span>全部</span>
              {allMatters.length > 0 && (
                <span className="mx-inbox-seg-count">{allMatters.length}</span>
              )}
            </button>
            <button
              type="button"
              className="mx-inbox-seg-btn"
              data-on={scope === "room" || undefined}
              disabled={props.roomId === undefined}
              onClick={() => setScope("room")}
            >
              当前
            </button>
          </div>
        </div>

        <div className="mx-inbox-head-right">
          <button
            type="button"
            className="mx-icon-btn"
            aria-label="搜索事项"
            data-tip="搜索事项"
            data-tip-pos="below"
            data-on={searchOpen || undefined}
            onClick={() => {
              setSearchOpen((open) => {
                if (open) setQuery("");
                return !open;
              });
            }}
          >
            <SearchIcon className="size-4" />
          </button>
          <button
            type="button"
            className="mx-icon-btn"
            aria-label="关闭"
            data-tip="关闭"
            data-tip-pos="below"
            onClick={actions.closePanel}
          >
            <XIcon className="size-4" />
          </button>
        </div>
      </div>

      {searchOpen && (
        <div className="mx-inbox-search-bar">
          <SearchIcon className="size-3.5 text-muted-foreground shrink-0" />
          <input
            ref={searchInputRef}
            value={query}
            placeholder="搜索收件箱事项…"
            aria-label="搜索收件箱事项"
            onChange={(event) => setQuery(event.target.value)}
          />
          {query !== "" && (
            <button
              type="button"
              className="mx-inbox-row-ic"
              aria-label="清空搜索"
              onClick={() => setQuery("")}
            >
              <XIcon className="size-3" />
            </button>
          )}
        </div>
      )}

      <div className="mx-inbox-tabs-bar" role="tablist" aria-label="事项状态">
        {tabs.map((item) => {
          const count = counts[item.key];
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              className="mx-inbox-tab"
              data-on={tab === item.key || undefined}
              onClick={() => {
                setTab(item.key);
                setSnoozeTarget(null);
              }}
            >
              <span>{item.label}</span>
              {item.key !== "settled" && count > 0 && (
                <span className="mx-inbox-tab-num" data-warn={item.warn || undefined}>
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mx-inbox-scroll">
        {tab === "done" && visibleMatters.length > 0 && (
          <div className="mx-inbox-divider-head">
            <span>已完成 {visibleMatters.length}</span>
            <button type="button" className="mx-inbox-bulk-btn" onClick={settleAllDone}>
              批量收尾
            </button>
          </div>
        )}

        {visibleMatters.length === 0 ? (
          <div className="mx-inbox-empty">
            {needle !== "" ? "没有匹配的事项" : "当前分组暂无事项"}
          </div>
        ) : (
          visibleMatters.map(renderMatterRow)
        )}

        {doneBelow.length > 0 && (
          <>
            <div className="mx-inbox-divider-head">
              <span>已完成 {doneBelow.length}</span>
              <button type="button" className="mx-inbox-bulk-btn" onClick={settleAllDone}>
                批量收尾
              </button>
            </div>
            {doneBelow.map(renderMatterRow)}
          </>
        )}
      </div>

      {snoozePopover}
    </aside>
  );
}
