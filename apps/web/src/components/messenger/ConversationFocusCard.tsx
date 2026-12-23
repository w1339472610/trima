import type { BotRoutine, ScheduledTask } from "@t3tools/contracts";
import {
  ArchiveIcon,
  CalendarClockIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CircleXIcon,
  ClockIcon,
  FolderOpenIcon,
  MegaphoneIcon,
  PauseIcon,
  PlayIcon,
  PowerIcon,
  RotateCcwIcon,
} from "lucide-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import { ThreadHoverCardTrigger } from "../ThreadHoverCard";
import { ScrollArea } from "../ui/scroll-area";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { formatRoutineSchedule } from "./BotProactiveSubpages";
import { AssistantFace } from "./Faces";
import {
  assistantOf,
  elapsedText,
  isTaskSnoozedAt,
  listTime,
  oneLine,
  resolveInboxMatterStatus,
  resolveTopicState,
  TASK_WORDS,
  tookText,
  type MxActions,
  type MxMessage,
  type MxRoom,
  type MxSpace,
  type MxTask,
  type MxTaskStatus,
} from "./messengerModel";
import { showUndoToast } from "./messengerUiStore";

const HOVER_CARD_OPEN_DELAY_MS = 150;
const ACTIVE_INITIAL_COUNT = 5;
const COMPLETED_INITIAL_WITH_ACTIVE = 3;
const COMPLETED_INITIAL_STANDALONE = 5;
const SETTLED_INITIAL_COUNT = 5;
const EXPAND_BATCH_SIZE = 10;
const GROUP_SCROLL_THRESHOLD = 6;

type FocusCompletedItem =
  | {
      readonly kind: "waiting";
      readonly entry: FocusTopicEntry;
    }
  | {
      readonly kind: "choice";
      readonly msg: MxMessage;
    }
  | {
      readonly kind: "completed";
      readonly entry: FocusTopicEntry;
    };

type FocusActiveItem =
  | {
      readonly kind: "running";
      readonly entry: FocusTopicEntry;
    }
  | {
      readonly kind: "queued";
      readonly entry: FocusTopicEntry;
    }
  | {
      readonly kind: "snoozed";
      readonly entry: FocusTopicEntry;
    };

type FocusItemStatus = "running" | "waiting" | "queued" | "snoozed" | "done" | "failed" | "settled";

function FocusStatusIcon(props: {
  readonly status: FocusItemStatus;
  readonly progress?: number | undefined;
}) {
  const { status, progress } = props;

  if (status === "running") {
    const r = 8.5;
    const circumference = 2 * Math.PI * r;
    const arcFraction = progress !== undefined ? Math.min(1, Math.max(0.14, progress)) : 0.28;
    return (
      <span className="mx-fc-status-ico" data-status="running" data-tone="run" aria-hidden="true">
        <svg className="size-3.5" viewBox="0 0 22 22" fill="none">
          <circle cx="11" cy="11" r={r} stroke="currentColor" strokeWidth="2" opacity="0.24" />
          <circle
            cx="11"
            cy="11"
            r={r}
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray={`${(circumference * arcFraction).toFixed(1)} ${circumference.toFixed(1)}`}
            transform="rotate(-90 11 11)"
          />
        </svg>
      </span>
    );
  }

  if (status === "waiting") {
    return (
      <span className="mx-fc-status-ico" data-status="waiting" data-tone="warn" aria-hidden="true">
        <CircleDotIcon className="size-3.5" />
      </span>
    );
  }

  if (status === "queued") {
    return (
      <span className="mx-fc-status-ico" data-status="queued" aria-hidden="true">
        <CircleDashedIcon className="size-3.5" />
      </span>
    );
  }

  if (status === "snoozed") {
    return (
      <span className="mx-fc-status-ico" data-status="snoozed" aria-hidden="true">
        <ClockIcon className="size-3.5" />
      </span>
    );
  }

  if (status === "failed") {
    return (
      <span className="mx-fc-status-ico" data-status="failed" data-tone="err" aria-hidden="true">
        <CircleXIcon className="size-3.5" />
      </span>
    );
  }

  return (
    <span
      className="mx-fc-status-ico"
      data-status={status}
      data-tone={status === "settled" ? "settled" : "done"}
      aria-hidden="true"
    >
      <CheckCircle2Icon className="size-3.5" />
    </span>
  );
}

function FocusGroupPager(props: {
  readonly visibleCount: number;
  readonly totalCount: number;
  readonly initialCount: number;
  readonly onExpandMore: () => void;
  readonly onCollapseToInitial: () => void;
}) {
  const { visibleCount, totalCount, initialCount, onExpandMore, onCollapseToInitial } = props;
  const remainingCount = totalCount - visibleCount;
  const canCollapse = visibleCount > initialCount;
  if (remainingCount <= 0 && !canCollapse) return null;

  if (remainingCount <= 0) {
    return (
      <div className="mx-fc-pager">
        <button type="button" className="mx-fc-pager-btn" onClick={onCollapseToInitial}>
          <span>收起</span>
          <span className="mx-fc-pager-ratio" aria-hidden="true">
            ↑
          </span>
        </button>
      </div>
    );
  }

  return (
    <div className="mx-fc-pager">
      <button type="button" className="mx-fc-pager-btn" onClick={onExpandMore}>
        <span>展开其余 {remainingCount} 项</span>
        <span className="mx-fc-pager-ratio">
          {visibleCount}/{totalCount}
        </span>
      </button>
      {canCollapse && (
        <button type="button" className="mx-fc-pager-collapse" onClick={onCollapseToInitial}>
          收起
        </button>
      )}
    </div>
  );
}

export interface FocusTaskEntry {
  readonly task: MxTask;
  readonly recordSeq: number;
}

export interface FocusTopicEntry {
  readonly key: string;
  readonly roomId: string;
  readonly recordSeq: number;
  readonly title: string;
  readonly status: MxTaskStatus;
  readonly archived: boolean;
  readonly tasks: ReadonlyArray<MxTask>;
  readonly primaryTask: MxTask;
  readonly startedAt: number;
  readonly latestAt: number;
  readonly endedAt?: number | undefined;
}

export interface FocusTopicBuckets {
  readonly waitingTopics: ReadonlyArray<FocusTopicEntry>;
  readonly runningTopics: ReadonlyArray<FocusTopicEntry>;
  readonly queuedTopics: ReadonlyArray<FocusTopicEntry>;
  readonly snoozedTopics: ReadonlyArray<FocusTopicEntry>;
  readonly completedTopics: ReadonlyArray<FocusTopicEntry>;
  readonly settledTopics: ReadonlyArray<FocusTopicEntry>;
}

/**
 * Groups task entries by topic (`roomId:recordSeq`) so a multi-assistant topic appears as one
 * matter row rather than one row per assistant subtask.
 */
export function groupFocusTopics(
  space: MxSpace,
  entries: ReadonlyArray<FocusTaskEntry>,
  options?: {
    readonly now?: number | undefined;
    readonly localSnoozedTasks?: Readonly<Record<string, { readonly until: number }>> | undefined;
  },
): FocusTopicBuckets {
  const byTopic = new Map<
    string,
    { roomId: string; recordSeq: number; tasks: Map<string, MxTask> }
  >();

  for (const { task, recordSeq } of entries) {
    const key = `${task.roomId}:${recordSeq}`;
    let group = byTopic.get(key);
    if (group === undefined) {
      group = { roomId: task.roomId, recordSeq, tasks: new Map() };
      byTopic.set(key, group);
    }
    group.tasks.set(task.id, task);
  }

  const topics: FocusTopicEntry[] = [];
  for (const [key, group] of byTopic) {
    const tasks = [...group.tasks.values()].toSorted(
      (left, right) => left.startedAt - right.startedAt,
    );
    if (tasks.length === 0) continue;

    const rootMsg = space.messages.find(
      (message) => message.roomId === group.roomId && message.seq === group.recordSeq,
    );
    const topicState = resolveTopicState(space, group.roomId, group.recordSeq, {
      root: rootMsg,
      tasks,
    });
    const archived = topicState.archived;
    const status = topicState.status ?? "done";
    const primaryTask = topicState.primaryTask ?? tasks.at(-1)!;
    const rootTask = tasks.find((task) => task.parentTaskId === undefined) ?? tasks[0]!;
    const title =
      rootMsg?.task?.title.trim() ||
      rootTask.title.trim() ||
      oneLine(rootMsg?.text ?? "") ||
      `话题 #${group.recordSeq}`;

    let startedAt = tasks[0]!.startedAt;
    let latestAt = Math.max(tasks[0]!.startedAt, tasks[0]!.endedAt ?? 0);
    let allEnded =
      topicState.workingReply === undefined &&
      topicState.queuedReply === undefined &&
      status !== "running" &&
      status !== "queued" &&
      status !== "waiting_dependency";
    let maxEndedAt = 0;
    for (const task of tasks) {
      if (task.startedAt < startedAt) startedAt = task.startedAt;
      const taskLatest = Math.max(task.startedAt, task.endedAt ?? 0);
      if (taskLatest > latestAt) latestAt = taskLatest;
      if (task.endedAt === undefined) {
        allEnded = false;
      } else if (task.endedAt > maxEndedAt) {
        maxEndedAt = task.endedAt;
      }
    }
    for (const reply of topicState.replies) {
      if (reply.at > latestAt) latestAt = reply.at;
    }

    topics.push({
      key,
      roomId: group.roomId,
      recordSeq: group.recordSeq,
      title,
      status,
      archived,
      tasks,
      primaryTask,
      startedAt,
      latestAt,
      ...(allEnded && maxEndedAt > 0 ? { endedAt: maxEndedAt } : {}),
    });
  }

  topics.sort((left, right) => right.latestAt - left.latestAt || right.recordSeq - left.recordSeq);

  const nowMs = options?.now ?? space.now;
  const waitingTopics: FocusTopicEntry[] = [];
  const runningTopics: FocusTopicEntry[] = [];
  const queuedTopics: FocusTopicEntry[] = [];
  const snoozedTopics: FocusTopicEntry[] = [];
  const completedTopics: FocusTopicEntry[] = [];
  const settledTopics: FocusTopicEntry[] = [];

  for (const topic of topics) {
    const matterStatus = resolveInboxMatterStatus({
      status: topic.status,
      archived: topic.archived,
      tasks: topic.tasks,
    });
    if (matterStatus === "settled") {
      settledTopics.push(topic);
    } else if (isTaskSnoozedAt(topic.primaryTask, nowMs, options?.localSnoozedTasks)) {
      snoozedTopics.push(topic);
    } else if (matterStatus === "needs_you") {
      waitingTopics.push(topic);
    } else if (topic.status === "running") {
      runningTopics.push(topic);
    } else if (topic.status === "queued" || topic.status === "waiting_dependency") {
      queuedTopics.push(topic);
    } else {
      completedTopics.push(topic);
    }
  }

  return {
    waitingTopics,
    runningTopics,
    queuedTopics,
    snoozedTopics,
    completedTopics,
    settledTopics,
  };
}

export interface FocusScheduledEntry {
  readonly key: string;
  readonly kind: "routine" | "scheduled_task";
  readonly id: string;
  readonly title: string;
  readonly scheduleLabel: string;
  readonly compactScheduleLabel: string;
  readonly enabled: boolean;
  readonly running: boolean;
  readonly failed: boolean;
  readonly assistantId?: string | undefined;
  readonly targetLabel?: string | undefined;
  readonly tags?: ReadonlyArray<string> | undefined;
  readonly summary?: string | undefined;
  readonly prompt: string;
  readonly canRunNow: boolean;
  readonly routine?: BotRoutine | undefined;
  readonly scheduledTask?: ScheduledTask | undefined;
}

export function collectRoomScheduledEntries(input: {
  readonly space: MxSpace;
  readonly room: MxRoom;
  readonly routines: ReadonlyArray<BotRoutine>;
  readonly scheduledTasks: ReadonlyArray<ScheduledTask>;
  readonly formatScheduledTask: (task: ScheduledTask) => string;
}): ReadonlyArray<FocusScheduledEntry> {
  const { space, room, routines, scheduledTasks, formatScheduledTask } = input;
  const primaryAssistantId = space.assistants[0]?.id;
  const roomTitleById = (channelId: string) =>
    space.rooms.find((candidate) => candidate.id === channelId)?.title ?? channelId;

  const entries: FocusScheduledEntry[] = [];

  for (const routine of routines) {
    const matches =
      room.kind === "channel"
        ? routine.delivery === "channel" && routine.deliveryChannelId === room.id
        : room.assistantId !== undefined && routine.assistantId === room.assistantId;
    if (!matches) continue;

    const fullSchedule = formatRoutineSchedule(routine);
    const compactSchedule =
      routine.scheduleKind === "once"
        ? routine.runAt !== undefined
          ? routine.runAt.slice(5, 16).replace("T", " ")
          : "一次性"
        : fullSchedule;
    const targetLabel =
      routine.delivery === "channel" && routine.deliveryChannelId
        ? `#${roomTitleById(routine.deliveryChannelId)}`
        : "私信";
    const running = routine.lastStatus === "running";
    const failed = routine.lastStatus === "failed";

    entries.push({
      key: `routine:${routine.id}`,
      kind: "routine",
      id: routine.id,
      title: routine.name,
      scheduleLabel: fullSchedule,
      compactScheduleLabel: compactSchedule,
      enabled: routine.enabled,
      running,
      failed,
      assistantId: routine.assistantId,
      targetLabel,
      tags: [routine.quiet ? "无事不发" : "必发汇报", ...(routine.syncFeishu ? ["飞书"] : [])],
      ...(routine.lastSummary !== undefined ? { summary: routine.lastSummary } : {}),
      prompt: routine.prompt,
      canRunNow: !running,
      routine,
    });
  }

  for (const task of scheduledTasks) {
    const delivery = task.delivery;
    if (delivery === undefined || delivery === null) continue;
    const matches =
      room.kind === "channel"
        ? delivery.mode === "channel" && delivery.channelId === room.id
        : room.assistantId !== undefined &&
          ((delivery.mode === "assistant" &&
            (delivery.assistantId ?? primaryAssistantId) === room.assistantId) ||
            (delivery.mode === "channel" && delivery.assistantId === room.assistantId));
    if (!matches) continue;

    const fullSchedule = formatScheduledTask(task);
    const assistantId =
      delivery.assistantId ?? (delivery.mode === "assistant" ? primaryAssistantId : undefined);
    const targetLabel =
      delivery.mode === "channel" && delivery.channelId
        ? `#${roomTitleById(delivery.channelId)}`
        : delivery.mode === "assistant"
          ? "私信"
          : undefined;
    const running = task.lastRunStatus === "running";
    const failed = task.lastRunStatus === "failed";
    const summary = task.lastRunError ?? task.blockedByPolicy ?? undefined;
    const tags = [
      ...(delivery.syncFeishu ? ["飞书"] : []),
      ...(task.blockedByPolicy !== undefined ? [task.blockedByPolicy] : []),
    ];

    entries.push({
      key: `scheduled:${task.id}`,
      kind: "scheduled_task",
      id: task.id,
      title: task.title,
      scheduleLabel: fullSchedule,
      compactScheduleLabel: fullSchedule,
      enabled: task.enabled,
      running,
      failed,
      ...(assistantId !== undefined ? { assistantId } : {}),
      ...(targetLabel !== undefined ? { targetLabel } : {}),
      ...(tags.length > 0 ? { tags } : {}),
      ...(summary !== undefined ? { summary } : {}),
      prompt: task.prompt,
      canRunNow: task.schedule.type !== "webhook" && !running,
      scheduledTask: task,
    });
  }

  entries.sort((left, right) => {
    if (left.running !== right.running) return left.running ? -1 : 1;
    if (left.enabled !== right.enabled) return left.enabled ? -1 : 1;
    return left.title.localeCompare(right.title, "zh-Hans");
  });

  return entries;
}

export interface ConversationFocusCardProps {
  readonly space: MxSpace;
  readonly waitingTopics: ReadonlyArray<FocusTopicEntry>;
  readonly unansweredChoices: ReadonlyArray<MxMessage>;
  readonly runningTopics: ReadonlyArray<FocusTopicEntry>;
  readonly queuedTopics: ReadonlyArray<FocusTopicEntry>;
  readonly snoozedTopics?: ReadonlyArray<FocusTopicEntry> | undefined;
  readonly completedTopics: ReadonlyArray<FocusTopicEntry>;
  readonly settledTopics: ReadonlyArray<FocusTopicEntry>;
  readonly scheduledEntries?: ReadonlyArray<FocusScheduledEntry> | undefined;
  readonly mode: "inline" | "popover";
  readonly actions: MxActions;
  readonly onFocusMessage?: ((seq: number) => void) | undefined;
  readonly onDismissPopover?: (() => void) | undefined;
  readonly onOpenScheduled?: ((entry: FocusScheduledEntry) => void) | undefined;
  readonly onRunScheduledNow?: ((entry: FocusScheduledEntry) => void) | undefined;
  readonly onToggleScheduledEnabled?:
    | ((entry: FocusScheduledEntry, enabled: boolean) => void)
    | undefined;
  readonly mediaOpen?: boolean | undefined;
  readonly noticeOpen?: boolean | undefined;
  readonly hasNotice?: boolean | undefined;
  readonly onToggleMedia?: (() => void) | undefined;
  readonly onToggleNotice?: (() => void) | undefined;
}

function statusToneClass(status: MxTaskStatus, archived: boolean): string {
  if (archived) {
    return status === "failed" ? "text-destructive" : "text-muted-foreground";
  }
  switch (status) {
    case "waiting":
      return "text-warning";
    case "running":
      return "text-info-foreground";
    case "done":
      return "text-success";
    case "failed":
      return "text-destructive";
    case "queued":
    case "waiting_dependency":
      return "text-muted-foreground";
  }
}

function statusLabel(status: MxTaskStatus, archived: boolean): string {
  if (archived) {
    return status === "failed" ? "已收尾 · 没做完" : "已收尾";
  }
  return TASK_WORDS[status];
}

function FocusTopicHoverCard({ space, topic }: { space: MxSpace; topic: FocusTopicEntry }) {
  const isMultiTask = topic.tasks.length > 1;
  const task = topic.primaryTask;
  const doer = assistantOf(space, task.doerId);
  const requester = assistantOf(space, task.requesterId);
  const brief = task.brief.trim();
  const result = task.result?.trim() ?? "";
  const blockedReason =
    topic.tasks.find((item) => item.blockedReason?.trim())?.blockedReason?.trim() ?? "";
  const durationLabel =
    topic.endedAt !== undefined && topic.endedAt >= topic.startedAt
      ? `耗时 ${tookText(topic.endedAt - topic.startedAt)}`
      : topic.status === "running" && space.now > topic.startedAt
        ? `已运行 ${elapsedText(space.now - topic.startedAt)}`
        : null;
  const startedLabel = topic.startedAt > 0 ? listTime(topic.startedAt, space.now) : null;

  return (
    <div className="flex min-w-56 max-w-80 flex-col gap-2 px-1 py-1.5 text-left">
      <div className="text-xs leading-snug font-medium break-words text-foreground">
        {topic.title}
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-muted-foreground">
        {!isMultiTask && (
          <>
            <span className="inline-flex items-center gap-1 text-foreground/85">
              <AssistantFace assistant={doer} size={13} />
              <span>{doer?.name ?? task.doerId}</span>
            </span>
            <span aria-hidden>·</span>
          </>
        )}
        <span className={cn("font-medium", statusToneClass(topic.status, topic.archived))}>
          {statusLabel(topic.status, topic.archived)}
        </span>
        {startedLabel !== null && (
          <>
            <span aria-hidden>·</span>
            <span className="tabular-nums">{startedLabel}</span>
          </>
        )}
        {durationLabel !== null && (
          <>
            <span aria-hidden>·</span>
            <span className="tabular-nums">{durationLabel}</span>
          </>
        )}
      </div>

      {isMultiTask ? (
        <div className="flex flex-col gap-1">
          {topic.tasks.map((item) => {
            const itemDoer = assistantOf(space, item.doerId);
            return (
              <div key={item.id} className="flex items-center gap-1.5 text-xs leading-snug">
                <span className="inline-flex shrink-0 items-center">
                  <AssistantFace assistant={itemDoer} size={13} />
                </span>
                <span className="min-w-0 flex-1 truncate text-foreground/85">{item.title}</span>
                <span
                  className={cn(
                    "shrink-0 text-2xs font-medium",
                    statusToneClass(item.status, item.archived === true),
                  )}
                >
                  {statusLabel(item.status, item.archived === true)}
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <>
          {task.step !== undefined && (task.status === "running" || task.status === "waiting") && (
            <div className="text-xs leading-snug text-foreground/85">
              <span className="tabular-nums text-muted-foreground">
                第 {task.step.index}/{task.step.total} 步 ·{" "}
              </span>
              <span>{task.step.label}</span>
            </div>
          )}

          {brief !== "" && (
            <div className="flex flex-col gap-0.5">
              <span className="text-2xs font-medium text-muted-foreground/80">任务说明</span>
              <p className="line-clamp-3 text-xs leading-snug whitespace-pre-wrap break-words text-muted-foreground">
                {brief}
              </p>
            </div>
          )}
        </>
      )}

      {blockedReason !== "" && (
        <div className="line-clamp-3 text-xs leading-snug break-words text-warning">
          {blockedReason}
        </div>
      )}

      {result !== "" && (
        <div className="flex flex-col gap-0.5">
          <span className="text-2xs font-medium text-muted-foreground/80">
            {task.status === "failed" ? "失败说明" : "处理结果"}
          </span>
          <p className="line-clamp-3 text-xs leading-snug whitespace-pre-wrap break-words text-foreground/85">
            {result}
          </p>
        </div>
      )}

      {!isMultiTask && requester !== undefined && requester.id !== task.doerId && (
        <div className="text-2xs text-muted-foreground/80">由 {requester.name} 交办</div>
      )}
    </div>
  );
}

function FocusChoiceHoverCard({ space, msg }: { space: MxSpace; msg: MxMessage }) {
  const author = assistantOf(space, msg.by);
  const title = msg.choice?.title || "等待你选择";
  const body = oneLine(msg.text);
  const options = msg.choice?.options ?? [];
  const visibleOptions = options.slice(0, 4);
  const extraOptionCount = options.length - visibleOptions.length;

  return (
    <div className="flex min-w-56 max-w-80 flex-col gap-2 px-1 py-1.5 text-left">
      <div className="text-xs leading-snug font-medium break-words text-foreground">{title}</div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-muted-foreground">
        <span className="inline-flex items-center gap-1 text-foreground/85">
          <AssistantFace assistant={author} size={13} />
          <span>{author?.name ?? msg.by}</span>
        </span>
        <span aria-hidden>·</span>
        <span className="font-medium text-warning">等你选择</span>
        {msg.at > 0 && (
          <>
            <span aria-hidden>·</span>
            <span className="tabular-nums">{listTime(msg.at, space.now)}</span>
          </>
        )}
      </div>
      {body !== "" && body !== title && (
        <p className="line-clamp-2 text-xs leading-snug break-words text-muted-foreground">
          {body}
        </p>
      )}
      {visibleOptions.length > 0 && (
        <div className="flex flex-col gap-1">
          {visibleOptions.map((option) => (
            <div key={option.label} className="truncate text-xs text-foreground/85">
              · {option.label}
            </div>
          ))}
          {extraOptionCount > 0 && (
            <div className="text-2xs text-muted-foreground">还有 {extraOptionCount} 个选项</div>
          )}
        </div>
      )}
    </div>
  );
}

function FocusScheduledHoverCard({ space, entry }: { space: MxSpace; entry: FocusScheduledEntry }) {
  const assistant = assistantOf(space, entry.assistantId);
  const statusText = entry.running
    ? "进行中"
    : !entry.enabled
      ? "已暂停"
      : entry.failed
        ? "上次失败"
        : "已启用";
  const statusTone = entry.running
    ? "text-info-foreground"
    : !entry.enabled
      ? "text-muted-foreground"
      : entry.failed
        ? "text-destructive"
        : "text-success";
  const prompt = entry.prompt.trim();
  const summary = entry.summary?.trim() ?? "";

  return (
    <div className="flex min-w-56 max-w-80 flex-col gap-2 px-1 py-1.5 text-left">
      <div className="text-xs leading-snug font-medium break-words text-foreground">
        {entry.title}
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-muted-foreground">
        {assistant !== undefined && (
          <>
            <span className="inline-flex items-center gap-1 text-foreground/85">
              <AssistantFace assistant={assistant} size={13} />
              <span>{assistant.name}</span>
            </span>
            <span aria-hidden>·</span>
          </>
        )}
        <span className={cn("font-medium", statusTone)}>{statusText}</span>
        <span aria-hidden>·</span>
        <span>{entry.scheduleLabel}</span>
      </div>

      {(entry.targetLabel !== undefined || (entry.tags !== undefined && entry.tags.length > 0)) && (
        <div className="flex flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
          {entry.targetLabel !== undefined && <span>→ {entry.targetLabel}</span>}
          {entry.tags?.map((tag) => (
            <span key={tag}>· {tag}</span>
          ))}
        </div>
      )}

      {prompt !== "" && (
        <p className="line-clamp-3 text-xs leading-snug break-words text-muted-foreground">
          {prompt}
        </p>
      )}

      {summary !== "" && (
        <p
          className={cn(
            "line-clamp-2 text-2xs leading-snug break-words",
            entry.failed ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {summary}
        </p>
      )}
    </div>
  );
}

export function ConversationFocusCard(props: ConversationFocusCardProps) {
  const {
    space,
    waitingTopics,
    unansweredChoices,
    runningTopics,
    queuedTopics,
    snoozedTopics = [],
    completedTopics,
    settledTopics,
    scheduledEntries = [],
    mode,
    actions,
    onFocusMessage,
    onDismissPopover,
    onOpenScheduled,
    onRunScheduledNow,
    onToggleScheduledEnabled,
    mediaOpen = false,
    noticeOpen = false,
    hasNotice = false,
    onToggleMedia,
    onToggleNotice,
  } = props;

  const activeItems: FocusActiveItem[] = [
    ...runningTopics.map((entry) => ({ kind: "running" as const, entry })),
    ...queuedTopics.map((entry) => ({ kind: "queued" as const, entry })),
    ...snoozedTopics.map((entry) => ({ kind: "snoozed" as const, entry })),
  ];
  const waitingCount = waitingTopics.length + unansweredChoices.length;
  const completedItems: FocusCompletedItem[] = [
    ...waitingTopics.map((entry) => ({ kind: "waiting" as const, entry })),
    ...unansweredChoices.map((msg) => ({ kind: "choice" as const, msg })),
    ...completedTopics.map((entry) => ({ kind: "completed" as const, entry })),
  ];
  const hasWaiting = waitingCount > 0;
  const hasActive = activeItems.length > 0;
  const hasCompleted = completedItems.length > 0;
  const hasSettled = settledTopics.length > 0;
  const completedInitialCount = Math.max(
    waitingCount,
    hasActive ? COMPLETED_INITIAL_WITH_ACTIVE : COMPLETED_INITIAL_STANDALONE,
  );

  const [activeExpanded, setActiveExpanded] = useState(true);
  const [completedExpanded, setCompletedExpanded] = useState(true);
  const [settledExpanded, setSettledExpanded] = useState(false);
  const [scheduledExpanded, setScheduledExpanded] = useState(false);
  const [activeExtraCount, setActiveExtraCount] = useState(0);
  const [completedExtraCount, setCompletedExtraCount] = useState(0);
  const [settledExtraCount, setSettledExtraCount] = useState(0);

  const activeLimit = ACTIVE_INITIAL_COUNT + activeExtraCount;
  const completedLimit = completedInitialCount + completedExtraCount;
  const settledLimit = SETTLED_INITIAL_COUNT + settledExtraCount;

  const visibleActiveItems = activeItems.slice(0, activeLimit);
  const visibleCompletedItems = completedItems.slice(0, completedLimit);
  const visibleSettledTopics = settledTopics.slice(0, settledLimit);

  const hasScheduled = scheduledEntries.length > 0;
  const hasDrawerActions = onToggleMedia !== undefined;
  const hasTools = hasScheduled || hasDrawerActions || onToggleNotice !== undefined;

  const openTopic = (entry: FocusTopicEntry) => {
    if (mode === "popover") onDismissPopover?.();
    actions.openThread(entry.roomId, entry.recordSeq);
  };

  const openScheduled = (entry: FocusScheduledEntry) => {
    if (mode === "popover") onDismissPopover?.();
    onOpenScheduled?.(entry);
  };

  const jumpToMessage = (seq: number) => {
    if (mode === "popover") onDismissPopover?.();
    onFocusMessage?.(seq);
  };

  const triggerDrawer = (toggle: () => void) => {
    if (mode === "popover") onDismissPopover?.();
    toggle();
  };

  const archiveTopic = (entry: FocusTopicEntry, archived: boolean) => {
    const targets = entry.tasks.filter((task) =>
      archived ? task.archived !== true : task.archived === true,
    );
    const taskIds = (targets.length > 0 ? targets : entry.tasks).map((task) => task.id);
    for (const taskId of taskIds) {
      actions.archiveTask(taskId, archived);
    }
    if (!archived) {
      showUndoToast("已恢复", () => {
        for (const taskId of taskIds) {
          actions.archiveTask(taskId, true);
        }
      });
    }
  };

  return (
    <aside
      className={cn(
        "mx-focus-card dropdown-glass isolate contain-paint grid max-h-full grid-rows-[minmax(0,1fr)] overflow-hidden rounded-2xl",
        mode === "popover" &&
          "max-h-[min(calc(100dvh-6.5rem),calc(var(--available-height,100dvh)-1rem))]",
      )}
      data-mode={mode}
      aria-label="对话事项"
    >
      <ScrollArea scrollFade className="min-h-0">
        <div>
          <div className="mx-fc-sec mx-fc-topics">
            {!hasActive && !hasCompleted && (
              <div className="mx-fc-empty">{hasSettled ? "当前无待办" : "暂无事项话题"}</div>
            )}

            {hasActive && (
              <div className="mx-fc-group" data-focus-group="active">
                <button
                  type="button"
                  className="mx-fc-group-head"
                  aria-expanded={activeExpanded}
                  onClick={() => setActiveExpanded((expanded) => !expanded)}
                >
                  <span className="mx-fc-group-title">进行中</span>
                  <span className="mx-fc-meta">
                    <span>{activeItems.length}</span>
                    <ChevronRightIcon
                      className="size-3.5 mx-fc-chevron"
                      data-open={activeExpanded || undefined}
                    />
                  </span>
                </button>

                {activeExpanded && (
                  <>
                    <div
                      className="mx-fc-sub-list"
                      data-scrollable={
                        visibleActiveItems.length > GROUP_SCROLL_THRESHOLD || undefined
                      }
                    >
                      {visibleActiveItems.map((item) => {
                        if (item.kind === "running") {
                          const { entry } = item;
                          const step = entry.primaryTask.step;
                          const progress =
                            step !== undefined && step.total > 0
                              ? step.index / step.total
                              : undefined;
                          return (
                            <ThreadHoverCardTrigger
                              key={entry.key}
                              side="left"
                              align="start"
                              sideOffset={8}
                              delay={HOVER_CARD_OPEN_DELAY_MS}
                              card={<FocusTopicHoverCard space={space} topic={entry} />}
                              render={
                                <button
                                  type="button"
                                  className="mx-fc-row mx-fc-sub-row"
                                  onClick={() => openTopic(entry)}
                                />
                              }
                            >
                              <FocusStatusIcon status="running" progress={progress} />
                              <span className="mx-fc-label" data-strong="">
                                {entry.title}
                              </span>
                              {step !== undefined && (
                                <span className="mx-fc-meta" data-tone="run">
                                  {step.index}/{step.total}
                                </span>
                              )}
                            </ThreadHoverCardTrigger>
                          );
                        }

                        if (item.kind === "queued") {
                          const { entry } = item;
                          return (
                            <ThreadHoverCardTrigger
                              key={entry.key}
                              side="left"
                              align="start"
                              sideOffset={8}
                              delay={HOVER_CARD_OPEN_DELAY_MS}
                              card={<FocusTopicHoverCard space={space} topic={entry} />}
                              render={
                                <button
                                  type="button"
                                  className="mx-fc-row mx-fc-sub-row"
                                  onClick={() => openTopic(entry)}
                                />
                              }
                            >
                              <FocusStatusIcon status="queued" />
                              <span className="mx-fc-label" data-muted="">
                                {entry.title}
                              </span>
                              <span className="mx-fc-meta">
                                {entry.status === "waiting_dependency" ? "等待前置" : "排队中"}
                              </span>
                            </ThreadHoverCardTrigger>
                          );
                        }

                        const { entry } = item;
                        return (
                          <ThreadHoverCardTrigger
                            key={entry.key}
                            side="left"
                            align="start"
                            sideOffset={8}
                            delay={HOVER_CARD_OPEN_DELAY_MS}
                            card={<FocusTopicHoverCard space={space} topic={entry} />}
                            render={
                              <button
                                type="button"
                                className="mx-fc-row mx-fc-sub-row"
                                onClick={() => openTopic(entry)}
                              />
                            }
                          >
                            <FocusStatusIcon status="snoozed" />
                            <span className="mx-fc-label" data-muted="">
                              {entry.title}
                            </span>
                            <span className="mx-fc-meta">已延后</span>
                          </ThreadHoverCardTrigger>
                        );
                      })}
                    </div>
                    <FocusGroupPager
                      visibleCount={visibleActiveItems.length}
                      totalCount={activeItems.length}
                      initialCount={ACTIVE_INITIAL_COUNT}
                      onExpandMore={() => setActiveExtraCount((n) => n + EXPAND_BATCH_SIZE)}
                      onCollapseToInitial={() => setActiveExtraCount(0)}
                    />
                  </>
                )}
              </div>
            )}

            {hasCompleted && (
              <div className="mx-fc-group" data-focus-group="completed">
                <button
                  type="button"
                  className="mx-fc-group-head"
                  aria-expanded={completedExpanded}
                  onClick={() => setCompletedExpanded((expanded) => !expanded)}
                >
                  <span className="mx-fc-group-title" data-muted={!hasWaiting || undefined}>
                    已完成
                  </span>
                  <span className="mx-fc-meta">
                    {!completedExpanded && hasWaiting && (
                      <span className="mx-fc-warn-dot" aria-hidden="true" />
                    )}
                    <span>{completedItems.length}</span>
                    <ChevronRightIcon
                      className="size-3.5 mx-fc-chevron"
                      data-open={completedExpanded || undefined}
                    />
                  </span>
                </button>

                {completedExpanded && (
                  <>
                    <div
                      className="mx-fc-sub-list"
                      data-scrollable={
                        visibleCompletedItems.length > GROUP_SCROLL_THRESHOLD || undefined
                      }
                    >
                      {visibleCompletedItems.map((item) => {
                        if (item.kind === "waiting") {
                          const { entry } = item;
                          return (
                            <ThreadHoverCardTrigger
                              key={entry.key}
                              side="left"
                              align="start"
                              sideOffset={8}
                              delay={HOVER_CARD_OPEN_DELAY_MS}
                              card={<FocusTopicHoverCard space={space} topic={entry} />}
                              render={<div className="mx-fc-row-wrap mx-fc-sub-row-wrap" />}
                            >
                              <button
                                type="button"
                                className="mx-fc-row-main mx-fc-sub-row"
                                onClick={() => openTopic(entry)}
                              >
                                <FocusStatusIcon status="waiting" />
                                <span className="mx-fc-label" data-strong="">
                                  {entry.title}
                                </span>
                              </button>
                              <span className="mx-fc-hover-acts">
                                <SharedTooltipTrigger
                                  side="top"
                                  label="收尾"
                                  render={
                                    <button
                                      type="button"
                                      className="mx-fc-hover-btn mx-fc-hover-btn-icon"
                                      aria-label="收尾"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        archiveTopic(entry, true);
                                      }}
                                    >
                                      <ArchiveIcon className="size-3" aria-hidden="true" />
                                    </button>
                                  }
                                />
                              </span>
                              <button
                                type="button"
                                className="mx-fc-action"
                                data-tone="warn"
                                onClick={() => openTopic(entry)}
                              >
                                去处理
                              </button>
                            </ThreadHoverCardTrigger>
                          );
                        }

                        if (item.kind === "choice") {
                          const { msg } = item;
                          const title = msg.choice?.title || "等待你选择";
                          return (
                            <ThreadHoverCardTrigger
                              key={`choice-${msg.seq}`}
                              side="left"
                              align="start"
                              sideOffset={8}
                              delay={HOVER_CARD_OPEN_DELAY_MS}
                              card={<FocusChoiceHoverCard space={space} msg={msg} />}
                              render={<div className="mx-fc-row-wrap mx-fc-sub-row-wrap" />}
                            >
                              <button
                                type="button"
                                className="mx-fc-row-main mx-fc-sub-row"
                                onClick={() => jumpToMessage(msg.seq)}
                              >
                                <FocusStatusIcon status="waiting" />
                                <span className="mx-fc-label" data-strong="">
                                  {title}
                                </span>
                              </button>
                              <button
                                type="button"
                                className="mx-fc-action"
                                data-tone="warn"
                                onClick={() => jumpToMessage(msg.seq)}
                              >
                                去选择
                              </button>
                            </ThreadHoverCardTrigger>
                          );
                        }

                        const { entry } = item;
                        const isFailed = entry.status === "failed";
                        return (
                          <ThreadHoverCardTrigger
                            key={entry.key}
                            side="left"
                            align="start"
                            sideOffset={8}
                            delay={HOVER_CARD_OPEN_DELAY_MS}
                            card={<FocusTopicHoverCard space={space} topic={entry} />}
                            render={<div className="mx-fc-row-wrap mx-fc-sub-row-wrap" />}
                          >
                            <button
                              type="button"
                              className="mx-fc-row-main mx-fc-sub-row"
                              onClick={() => openTopic(entry)}
                            >
                              <FocusStatusIcon status={isFailed ? "failed" : "done"} />
                              <span className="mx-fc-label" data-muted="">
                                {entry.title}
                              </span>
                            </button>
                            <span className="mx-fc-status-slot">
                              <span
                                className="mx-fc-status"
                                data-tone={isFailed ? "err" : undefined}
                              >
                                {isFailed ? "没做完" : ""}
                              </span>
                              <span className="mx-fc-hover-acts">
                                <SharedTooltipTrigger
                                  side="top"
                                  label="收尾"
                                  render={
                                    <button
                                      type="button"
                                      className="mx-fc-hover-btn"
                                      aria-label="收尾"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        archiveTopic(entry, true);
                                      }}
                                    >
                                      <ArchiveIcon className="size-3" aria-hidden="true" />
                                      <span>收尾</span>
                                    </button>
                                  }
                                />
                              </span>
                            </span>
                          </ThreadHoverCardTrigger>
                        );
                      })}
                    </div>
                    <FocusGroupPager
                      visibleCount={visibleCompletedItems.length}
                      totalCount={completedItems.length}
                      initialCount={completedInitialCount}
                      onExpandMore={() => setCompletedExtraCount((n) => n + EXPAND_BATCH_SIZE)}
                      onCollapseToInitial={() => setCompletedExtraCount(0)}
                    />
                  </>
                )}
              </div>
            )}

            {hasSettled && (
              <div className="mx-fc-group" data-focus-group="settled">
                <button
                  type="button"
                  className="mx-fc-group-head"
                  aria-expanded={settledExpanded}
                  onClick={() => setSettledExpanded((expanded) => !expanded)}
                >
                  <span className="mx-fc-group-title" data-muted="">
                    已收尾
                  </span>
                  <span className="mx-fc-meta">
                    <span>{settledTopics.length}</span>
                    <ChevronRightIcon
                      className="size-3.5 mx-fc-chevron"
                      data-open={settledExpanded || undefined}
                    />
                  </span>
                </button>

                {settledExpanded && (
                  <>
                    <div
                      className="mx-fc-sub-list"
                      data-scrollable={
                        visibleSettledTopics.length > GROUP_SCROLL_THRESHOLD || undefined
                      }
                    >
                      {visibleSettledTopics.map((entry) => {
                        return (
                          <ThreadHoverCardTrigger
                            key={entry.key}
                            side="left"
                            align="start"
                            sideOffset={8}
                            delay={HOVER_CARD_OPEN_DELAY_MS}
                            card={<FocusTopicHoverCard space={space} topic={entry} />}
                            render={<div className="mx-fc-row-wrap mx-fc-sub-row-wrap" />}
                          >
                            <button
                              type="button"
                              className="mx-fc-row-main mx-fc-sub-row"
                              onClick={() => openTopic(entry)}
                            >
                              <FocusStatusIcon status="settled" />
                              <span className="mx-fc-label" data-muted="">
                                {entry.title}
                              </span>
                            </button>
                            <span className="mx-fc-status-slot">
                              <span className="mx-fc-status">
                                {entry.status === "failed" ? "没做完" : ""}
                              </span>
                              <span className="mx-fc-hover-acts">
                                <SharedTooltipTrigger
                                  side="top"
                                  label="恢复"
                                  render={
                                    <button
                                      type="button"
                                      className="mx-fc-hover-btn mx-fc-hover-btn-icon"
                                      aria-label="恢复"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        archiveTopic(entry, false);
                                      }}
                                    >
                                      <RotateCcwIcon className="size-3" aria-hidden="true" />
                                    </button>
                                  }
                                />
                              </span>
                            </span>
                          </ThreadHoverCardTrigger>
                        );
                      })}
                    </div>
                    <FocusGroupPager
                      visibleCount={visibleSettledTopics.length}
                      totalCount={settledTopics.length}
                      initialCount={SETTLED_INITIAL_COUNT}
                      onExpandMore={() => setSettledExtraCount((n) => n + EXPAND_BATCH_SIZE)}
                      onCollapseToInitial={() => setSettledExtraCount(0)}
                    />
                  </>
                )}
              </div>
            )}
          </div>

          {hasTools && (
            <div className="mx-fc-sec mx-fc-tools">
              {hasScheduled && (
                <div className="mx-fc-tool-group" data-focus-tool="scheduled">
                  <button
                    type="button"
                    className="mx-fc-row"
                    aria-expanded={scheduledExpanded}
                    onClick={() => setScheduledExpanded((expanded) => !expanded)}
                  >
                    <span className="mx-fc-icon">
                      <CalendarClockIcon className="size-4" />
                    </span>
                    <span className="mx-fc-label" data-muted="">
                      定时任务
                    </span>
                    <span className="mx-fc-meta">
                      <span>{scheduledEntries.length}</span>
                      <ChevronRightIcon
                        className="size-3.5 mx-fc-chevron"
                        data-open={scheduledExpanded || undefined}
                      />
                    </span>
                  </button>

                  {scheduledExpanded && (
                    <div className="mx-fc-sub-list">
                      {scheduledEntries.map((entry) => {
                        const hasHoverActions =
                          (onRunScheduledNow !== undefined && entry.canRunNow) ||
                          onToggleScheduledEnabled !== undefined;
                        const statusTone = entry.running
                          ? "run"
                          : entry.failed && entry.enabled
                            ? "err"
                            : undefined;
                        const statusText = entry.running
                          ? "进行中"
                          : !entry.enabled
                            ? "已暂停"
                            : entry.failed
                              ? "上次失败"
                              : entry.compactScheduleLabel;
                        return (
                          <ThreadHoverCardTrigger
                            key={entry.key}
                            side="left"
                            align="start"
                            sideOffset={8}
                            delay={HOVER_CARD_OPEN_DELAY_MS}
                            card={<FocusScheduledHoverCard space={space} entry={entry} />}
                            render={
                              <div
                                className="mx-fc-row-wrap mx-fc-sub-row-wrap"
                                data-no-hover-acts={!hasHoverActions || undefined}
                              />
                            }
                          >
                            <button
                              type="button"
                              className="mx-fc-row-main mx-fc-sub-row mx-fc-tool-sub-row"
                              onClick={() => openScheduled(entry)}
                            >
                              <span className="mx-fc-icon">
                                <ClockIcon className="size-3.5" aria-hidden="true" />
                                {entry.running && <span className="mx-fc-dot" data-tone="run" />}
                              </span>
                              <span
                                className="mx-fc-label"
                                data-muted={!entry.enabled || undefined}
                              >
                                {entry.title}
                              </span>
                            </button>
                            <span className="mx-fc-status-slot">
                              <span className="mx-fc-status" data-tone={statusTone}>
                                {statusText}
                              </span>
                              {hasHoverActions && (
                                <span className="mx-fc-hover-acts">
                                  {onRunScheduledNow !== undefined && entry.canRunNow && (
                                    <SharedTooltipTrigger
                                      side="top"
                                      label="立即运行"
                                      render={
                                        <button
                                          type="button"
                                          className="mx-fc-hover-btn mx-fc-hover-btn-icon"
                                          aria-label={`立即运行 ${entry.title}`}
                                          onClick={(event) => {
                                            event.stopPropagation();
                                            onRunScheduledNow(entry);
                                          }}
                                        >
                                          <PlayIcon className="size-3" aria-hidden="true" />
                                        </button>
                                      }
                                    />
                                  )}
                                  {onToggleScheduledEnabled !== undefined && (
                                    <SharedTooltipTrigger
                                      side="top"
                                      label={entry.enabled ? "暂停" : "启用"}
                                      render={
                                        <button
                                          type="button"
                                          className="mx-fc-hover-btn mx-fc-hover-btn-icon"
                                          aria-label={`${entry.enabled ? "暂停" : "启用"} ${entry.title}`}
                                          onClick={(event) => {
                                            event.stopPropagation();
                                            onToggleScheduledEnabled(entry, !entry.enabled);
                                          }}
                                        >
                                          {entry.enabled ? (
                                            <PauseIcon className="size-3" aria-hidden="true" />
                                          ) : (
                                            <PowerIcon className="size-3" aria-hidden="true" />
                                          )}
                                        </button>
                                      }
                                    />
                                  )}
                                </span>
                              )}
                            </span>
                          </ThreadHoverCardTrigger>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {onToggleMedia !== undefined && (
                <button
                  type="button"
                  className="mx-fc-row"
                  aria-pressed={mediaOpen}
                  data-active={mediaOpen || undefined}
                  data-media-drawer-toggle=""
                  onClick={() => triggerDrawer(onToggleMedia)}
                >
                  <span className="mx-fc-icon">
                    <FolderOpenIcon className="size-4" />
                  </span>
                  <span className="mx-fc-label" data-muted="">
                    图片、文件和链接
                  </span>
                  <span className="mx-fc-meta">
                    <ChevronRightIcon className="size-3.5 mx-fc-chevron" />
                  </span>
                </button>
              )}

              {onToggleNotice !== undefined && (
                <button
                  type="button"
                  className="mx-fc-row"
                  aria-pressed={noticeOpen}
                  data-active={noticeOpen || undefined}
                  data-notice-drawer-toggle=""
                  onClick={() => triggerDrawer(onToggleNotice)}
                >
                  <span className="mx-fc-icon">
                    <MegaphoneIcon className="size-4" />
                  </span>
                  <span className="mx-fc-label" data-muted={!hasNotice || undefined}>
                    群公告
                  </span>
                  <span className="mx-fc-meta">
                    <span>{hasNotice ? "已设置" : "未设置"}</span>
                    <ChevronRightIcon className="size-3.5 mx-fc-chevron" />
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      </ScrollArea>
    </aside>
  );
}
