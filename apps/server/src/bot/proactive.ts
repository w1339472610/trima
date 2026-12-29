import * as DateTime from "effect/DateTime";
import {
  DEFAULT_BRIEFING_AUTO_CLOSE_PROMPT,
  DEFAULT_NEEDS_YOU_PROMPT,
  type BotAssistant,
  type BotAssistantId,
  type BotDigestCard,
  type BotDigestItem,
  type BotDigestItemTier,
  type BotInboxItem,
  type BotMessage,
  type BotProactiveConfig,
  type BotRoutine,
  type BotRoutineDelivery,
  type BotRoutineRunStatus,
  type BotRoutineScheduleKind,
  type BotTask,
} from "@t3tools/contracts";

export const ROUTINE_NO_UPDATE_MARKER = "[[no-update]]";
const SILENT_MARKER = "[silent]";
const FILLER_ANSWERS = new Set([
  "",
  "empty",
  "no update",
  "no updates",
  "no output",
  "no reply",
  "no_reply",
  "no response",
  "no text",
  "无事",
  "无更新",
  "暂无更新",
]);

export const DEFAULT_BOT_PROACTIVE_CONFIG: BotProactiveConfig = {
  enabled: true,
  briefingEnabled: true,
  briefingTime: "09:00",
  briefingDays: "weekdays",
  briefingAutoClose: false,
  onInterrupted: "auto_resume",
  onStall: "notify",
  stallMinutes: 60,
  systemAlerts: true,
  quietEnabled: true,
  quietStart: "22:00",
  quietEnd: "09:00",
  syncFeishu: true,
  autoTidyMemory: true,
  backgroundModel: null,
  dailyRunLimit: 20,
};

export function normalizeProactiveConfig(raw: BotProactiveConfig | undefined): BotProactiveConfig {
  if (raw === undefined) return { ...DEFAULT_BOT_PROACTIVE_CONFIG };
  const trimmedAutoClosePrompt =
    typeof raw.briefingAutoClosePrompt === "string"
      ? raw.briefingAutoClosePrompt.trim().slice(0, 2000)
      : "";
  const trimmedNeedsYouPrompt =
    typeof raw.needsYouPrompt === "string" ? raw.needsYouPrompt.trim().slice(0, 2000) : "";
  const {
    briefingAutoClosePrompt: _ignoredPrompt,
    needsYouPrompt: _ignoredNeedsYouPrompt,
    ...rest
  } = raw;
  return {
    ...DEFAULT_BOT_PROACTIVE_CONFIG,
    ...rest,
    briefingAutoClose: raw.briefingAutoClose ?? false,
    ...(trimmedAutoClosePrompt !== "" ? { briefingAutoClosePrompt: trimmedAutoClosePrompt } : {}),
    ...(trimmedNeedsYouPrompt !== "" ? { needsYouPrompt: trimmedNeedsYouPrompt } : {}),
    stallMinutes: Math.max(5, Math.min(24 * 60, Math.round(raw.stallMinutes || 60))),
    dailyRunLimit: Math.max(1, Math.min(500, Math.round(raw.dailyRunLimit || 20))),
  };
}

function localParts(now: DateTime.DateTime): DateTime.DateTime.PartsWithWeekday {
  return DateTime.toParts(DateTime.setZone(now, DateTime.zoneMakeLocal()));
}

export function localDateKey(now: DateTime.DateTime): string {
  const parts = localParts(now);
  const year = parts.year;
  const month = String(parts.month).padStart(2, "0");
  const day = String(parts.day).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseHhMm(value: string | undefined, fallbackMinutes: number): number {
  if (value === undefined) return fallbackMinutes;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (match === null) return fallbackMinutes;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours > 23 || minutes > 59) {
    return fallbackMinutes;
  }
  return hours * 60 + minutes;
}

function localMinutesOfDay(now: DateTime.DateTime): number {
  const parts = localParts(now);
  return parts.hour * 60 + parts.minute;
}

export function isInQuietHours(now: DateTime.DateTime, config: BotProactiveConfig): boolean {
  if (!config.quietEnabled) return false;
  const start = parseHhMm(config.quietStart, 22 * 60);
  const end = parseHhMm(config.quietEnd, 9 * 60);
  if (start === end) return false;
  const current = localMinutesOfDay(now);
  if (start < end) {
    return current >= start && current < end;
  }
  return current >= start || current < end;
}

export function isBriefingDue(
  config: BotProactiveConfig,
  lastBriefingDate: string | null,
  now: DateTime.DateTime,
): boolean {
  if (!config.enabled || !config.briefingEnabled) return false;
  const today = localDateKey(now);
  if (lastBriefingDate === today) return false;
  const day = localParts(now).weekDay;
  if (config.briefingDays === "weekdays" && (day === 0 || day === 6)) {
    return false;
  }
  const target = parseHhMm(config.briefingTime, 9 * 60);
  return localMinutesOfDay(now) >= target;
}

export function isRoutineDue(routine: BotRoutine, now: DateTime.DateTime): boolean {
  if (!routine.enabled || routine.lastStatus === "running") return false;
  const nowMs = DateTime.toEpochMillis(now);
  const lastRunMs = routine.lastRunAt !== undefined ? Date.parse(routine.lastRunAt) : Number.NaN;

  if (routine.scheduleKind === "once") {
    if (Number.isFinite(lastRunMs)) return false;
    const runAtMs = routine.runAt !== undefined ? Date.parse(routine.runAt) : Number.NaN;
    return Number.isFinite(runAtMs) && nowMs >= runAtMs;
  }

  if (routine.scheduleKind === "interval") {
    const minutes = Math.max(15, routine.intervalMinutes ?? 60);
    if (!Number.isFinite(lastRunMs)) {
      const createdMs = Date.parse(routine.createdAt);
      return Number.isFinite(createdMs) ? nowMs - createdMs >= minutes * 60_000 : true;
    }
    return nowMs - lastRunMs >= minutes * 60_000;
  }

  const day = localParts(now).weekDay;
  if (routine.scheduleKind === "weekdays" && (day === 0 || day === 6)) {
    return false;
  }
  if (routine.scheduleKind === "weekly") {
    const targetDay = routine.weekday ?? 1;
    if (day !== targetDay) return false;
  }

  const targetMinutes = parseHhMm(routine.time, 9 * 60);
  if (localMinutesOfDay(now) < targetMinutes) return false;

  const today = localDateKey(now);
  if (Number.isFinite(lastRunMs) && localDateKey(DateTime.makeUnsafe(lastRunMs)) === today) {
    return false;
  }
  return true;
}

export function isQuietNoUpdateAnswer(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed === ROUTINE_NO_UPDATE_MARKER || trimmed.toLowerCase() === SILENT_MARKER) {
    return true;
  }
  if (trimmed.includes(ROUTINE_NO_UPDATE_MARKER)) {
    return true;
  }
  const normalized = trimmed
    .replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
  return FILLER_ANSWERS.has(normalized);
}

export function buildRoutinePrompt(routine: BotRoutine): string {
  const quietInstruction = routine.quiet
    ? `\n\nQuiet mode (report only on updates): if there are no noteworthy updates or issues after checking, reply ONLY with ${ROUTINE_NO_UPDATE_MARKER} and no filler. Only provide a concise summary when there is meaningful progress, a finding, or an issue.`
    : "\n\nProvide a concise, structured summary so the user can scan it at a glance.";
  return `[Routine Task: ${routine.name}]\n${routine.prompt.trim()}${quietInstruction}`;
}

export function isRecoverableInterruption(reason: string): boolean {
  const text = reason.toLowerCase();
  return (
    text.includes("重启") ||
    text.includes("被打断") ||
    text.includes("timeout") ||
    text.includes("timed out") ||
    text.includes("超时") ||
    text.includes("network") ||
    text.includes("网络") ||
    text.includes("econn") ||
    text.includes("fetch failed") ||
    text.includes("rate limit") ||
    text.includes("429") ||
    text.includes("quota") ||
    text.includes("额度") ||
    text.includes("502") ||
    text.includes("503") ||
    text.includes("504")
  );
}

export interface StallAlert {
  readonly key: string;
  readonly kind: "waiting" | "queued" | "running" | "unanswered";
  readonly title: string;
  readonly detail: string;
  readonly meta: string;
  readonly subtitle?: string;
  readonly assistantId?: string;
  readonly channelId?: string;
  readonly seq?: number;
  readonly taskId?: string;
  readonly inboxId?: string;
  readonly approval?: boolean;
}

export function isSnoozedAt(snoozedUntil: string | undefined, nowMs: number): boolean {
  if (snoozedUntil === undefined) return false;
  const untilMs = Date.parse(snoozedUntil);
  return Number.isFinite(untilMs) && untilMs > nowMs;
}

export function formatDurationZh(rawMinutes: number): string {
  const minutes = Math.max(1, Math.round(rawMinutes));
  if (minutes < 60) return `${minutes} 分钟`;
  const totalHours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  if (totalHours < 24) {
    return remMinutes === 0 ? `${totalHours} 小时` : `${totalHours} 小时 ${remMinutes} 分钟`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours === 0 ? `${days} 天` : `${days} 天 ${remHours} 小时`;
}

function truncateText(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/** Turns raw shell-approval titles like `/bin/zsh -lc 'df -h' cwd /path/...` into concise labels. */
export function summarizeChoiceTitle(rawTitle: string): string {
  const compact = rawTitle.replace(/\s+/g, " ").trim();
  if (compact === "") return "待确认事项";
  const withoutCwd = compact.replace(/\s+cwd\s+\S.*$/i, "").trim();
  const shellMatch = /^\/(?:usr\/)?bin\/(?:zsh|bash|sh)\s+-[a-z]*c\s+(.+)$/i.exec(withoutCwd);
  if (shellMatch !== null && shellMatch[1] !== undefined) {
    let cmd = shellMatch[1].trim();
    if ((cmd.startsWith("'") && cmd.endsWith("'")) || (cmd.startsWith('"') && cmd.endsWith('"'))) {
      cmd = cmd.slice(1, -1).trim();
    }
    return `命令确认：${truncateText(cmd, 56)}`;
  }
  return truncateText(withoutCwd, 68);
}

const TERMINAL_TASK_STATUSES = new Set<BotTask["status"]>(["done", "failed", "stopped"]);

export function detectStalledItems(input: {
  readonly tasks: ReadonlyArray<BotTask>;
  readonly inbox: ReadonlyArray<BotInboxItem>;
  readonly messages: ReadonlyArray<BotMessage>;
  readonly assistants: ReadonlyArray<BotAssistant>;
  readonly nowMs: number;
  readonly stallMinutes: number;
  /** Live turn thread ids; runtime choice cards whose thread is no longer active are skipped. */
  readonly activeRuntimeThreadIds?: ReadonlySet<string>;
}): ReadonlyArray<StallAlert> {
  const thresholdMs = Math.max(5, input.stallMinutes) * 60_000;
  const queuedThresholdMs = Math.max(15, Math.round(input.stallMinutes / 2)) * 60_000;
  const alerts: Array<StallAlert> = [];
  const assistantById = new Map(input.assistants.map((assistant) => [assistant.id, assistant]));
  const tasksByThreadKey = new Map<string, BotTask>();
  for (const task of input.tasks) {
    tasksByThreadKey.set(`${task.channelId}:${task.recordSeq}`, task);
  }

  for (const task of input.tasks) {
    if (task.archived === true) continue;
    if (isSnoozedAt(task.snoozedUntil, input.nowMs)) continue;
    const createdMs = Date.parse(task.createdAt);
    if (!Number.isFinite(createdMs)) continue;
    const ageMs = input.nowMs - createdMs;
    const doerId = assistantById.has(task.doerId) ? task.doerId : undefined;

    if (task.status === "waiting" && ageMs >= thresholdMs) {
      const waited = formatDurationZh(ageMs / 60_000);
      alerts.push({
        key: `stall:waiting:${task.id}`,
        kind: "waiting",
        title: task.title,
        meta: `已等 ${waited}`,
        subtitle: "任务等你拍板",
        detail: `任务「${task.title}」正在等你拍板，已等待 ${waited}。`,
        ...(doerId === undefined ? {} : { assistantId: doerId }),
        channelId: task.channelId,
        seq: task.recordSeq,
        taskId: task.id,
      });
    } else if (task.status === "queued" && ageMs >= queuedThresholdMs) {
      const waited = formatDurationZh(ageMs / 60_000);
      alerts.push({
        key: `stall:queued:${task.id}`,
        kind: "queued",
        title: task.title,
        meta: `排队 ${waited}`,
        subtitle: "派出去后尚未开工",
        detail: `任务「${task.title}」派出去已排队 ${waited} 还未开工。`,
        ...(doerId === undefined ? {} : { assistantId: doerId }),
        channelId: task.channelId,
        seq: task.recordSeq,
        taskId: task.id,
      });
    } else if (task.status === "running") {
      const stepMs = task.step !== undefined ? Date.parse(task.step.since) : createdMs;
      const stalledMs = input.nowMs - (Number.isFinite(stepMs) ? stepMs : createdMs);
      if (stalledMs >= thresholdMs) {
        const waited = formatDurationZh(stalledMs / 60_000);
        alerts.push({
          key: `stall:running:${task.id}`,
          kind: "running",
          title: task.title,
          meta: `运行 ${waited}`,
          subtitle: "本轮运行较久尚未收尾",
          detail: `任务「${task.title}」本轮已运行 ${waited} 尚未收尾。`,
          ...(doerId === undefined ? {} : { assistantId: doerId }),
          channelId: task.channelId,
          seq: task.recordSeq,
          taskId: task.id,
        });
      }
    }
  }

  for (const item of input.inbox) {
    if (item.state !== "pending") continue;
    if (isSnoozedAt(item.snoozedUntil, input.nowMs)) continue;
    const createdMs = Date.parse(item.createdAt);
    if (!Number.isFinite(createdMs)) continue;
    const ageMs = input.nowMs - createdMs;
    if (ageMs >= thresholdMs * 2) {
      const waited = formatDurationZh(ageMs / 60_000);
      const owningTask = input.tasks.find((candidate) => candidate.id === item.taskId);
      if (owningTask !== undefined && isSnoozedAt(owningTask.snoozedUntil, input.nowMs)) continue;
      const doerId =
        owningTask !== undefined && assistantById.has(owningTask.doerId)
          ? owningTask.doerId
          : undefined;
      alerts.push({
        key: `stall:inbox:${item.id}`,
        kind: "waiting",
        title: item.title,
        meta: `停留 ${waited}`,
        subtitle: "待拍板事项",
        detail: `待拍板事项「${item.title}」已停留 ${waited}。`,
        ...(doerId === undefined ? {} : { assistantId: doerId }),
        channelId: item.channelId,
        ...(owningTask === undefined ? {} : { seq: owningTask.recordSeq }),
        taskId: item.taskId,
        inboxId: item.id,
      });
    }
  }

  // Unanswered choice cards waiting on the user.
  for (const message of input.messages) {
    if (message.choice === undefined || message.choice.answer !== undefined) continue;
    if (
      message.choice.runtimeThreadId !== undefined &&
      input.activeRuntimeThreadIds !== undefined &&
      !input.activeRuntimeThreadIds.has(message.choice.runtimeThreadId)
    ) {
      continue;
    }
    const owningTask =
      message.thread === undefined
        ? undefined
        : tasksByThreadKey.get(`${message.channelId}:${message.thread}`);
    if (
      owningTask !== undefined &&
      (owningTask.archived === true || TERMINAL_TASK_STATUSES.has(owningTask.status))
    ) {
      continue;
    }
    const createdMs = Date.parse(message.createdAt);
    if (!Number.isFinite(createdMs)) continue;
    const ageMs = input.nowMs - createdMs;
    if (ageMs >= thresholdMs) {
      const assistant = assistantById.get(message.by);
      const cleanTitle = summarizeChoiceTitle(message.choice.title);
      const waited = formatDurationZh(ageMs / 60_000);
      const prefix = assistant !== undefined ? `${assistant.name} 发起的确认卡` : "待确认卡片";
      alerts.push({
        key: `stall:choice:${message.channelId}:${message.seq}`,
        kind: "unanswered",
        title: cleanTitle,
        meta: `已等 ${waited}`,
        subtitle: assistant !== undefined ? `${assistant.name} 等待确认` : "等待你的确认",
        detail: `${prefix}「${cleanTitle}」已等待 ${waited}。`,
        ...(assistant === undefined ? {} : { assistantId: assistant.id }),
        channelId: message.channelId,
        seq: message.thread ?? message.seq,
        ...(owningTask === undefined ? {} : { taskId: owningTask.id }),
        approval:
          message.choice.runtimeKind === "approval" ||
          message.choice.runtimeRequestId !== undefined,
      });
    }
  }

  return alerts;
}

export function buildStallDigestCard(alerts: ReadonlyArray<StallAlert>): BotDigestCard {
  const items: Array<BotDigestItem> = alerts.map((alert) => ({
    title: alert.title,
    meta: alert.meta,
    ...(alert.subtitle === undefined ? {} : { detail: alert.subtitle }),
    tone: "warn",
    ...(alert.assistantId === undefined ? {} : { assistantId: alert.assistantId }),
    ...(alert.channelId === undefined ? {} : { channelId: alert.channelId }),
    ...(alert.seq === undefined ? {} : { seq: alert.seq }),
    ...(alert.taskId === undefined ? {} : { taskId: alert.taskId }),
  }));
  return {
    kind: "stall",
    title: "停顿提醒",
    summary: alerts.length === 1 ? "有 1 项事项等待处理" : `有 ${alerts.length} 项事项等待处理`,
    items,
  };
}

export function formatStallDigestText(alerts: ReadonlyArray<StallAlert>): string {
  if (alerts.length === 0) return "";
  if (alerts.length === 1) {
    return `【停顿提醒】${alerts[0]!.detail}`;
  }
  const visible = alerts.slice(0, 8).map((alert) => `- ${alert.detail}`);
  const extra = alerts.length > 8 ? `\n- 其余 ${alerts.length - 8} 项请在客户端卡片中查看` : "";
  return `【停顿提醒】以下 ${alerts.length} 项事项需要留意：\n${visible.join("\n")}${extra}`;
}

export interface BriefingCandidate {
  readonly id: string;
  readonly source: "inbox" | "stall" | "failed" | "deferred";
  readonly title: string;
  readonly meta?: string;
  readonly detail?: string;
  readonly tone: "warn" | "error" | "info";
  readonly assistantId?: string;
  readonly channelId?: string;
  readonly seq?: number;
  readonly taskId?: string;
  readonly inboxId?: string;
  readonly defaultTier: BotDigestItemTier;
  readonly defaultApproval: boolean;
  readonly defaultReason: string;
  readonly canAutoClose: boolean;
}

export interface BriefingTriageDecision {
  readonly id: string;
  readonly tier: BotDigestItemTier;
  readonly approval?: boolean;
  readonly reason?: string;
}

export interface BriefingBuildInput {
  readonly pendingInbox: ReadonlyArray<BotInboxItem>;
  readonly stalled: ReadonlyArray<StallAlert>;
  readonly failedTasks: ReadonlyArray<BotTask>;
  readonly deferredNotes: ReadonlyArray<string>;
  readonly tasks?: ReadonlyArray<BotTask>;
  readonly nowMs?: number;
  readonly autoCloseEnabled?: boolean;
  readonly triage?: ReadonlyArray<BriefingTriageDecision>;
}

const QUESTION_CUE_RE = /[?？]|是否|要不要|确认|审批|拍板|请选择|权限|授权|批准|需要你|等你/;

function looksLikeCompletedDelivery(excerpt: string, task: BotTask | undefined): boolean {
  if (task === undefined || task.status !== "done") return false;
  const text = `${excerpt} ${task.result ?? ""}`.trim();
  if (text === "" || QUESTION_CUE_RE.test(text)) return false;
  return true;
}

/** Deduplicates raw proactive signals into candidate briefing items with heuristic defaults. */
export function collectBriefingCandidates(
  input: BriefingBuildInput,
): ReadonlyArray<BriefingCandidate> {
  const nowMs = input.nowMs;
  const autoCloseEnabled = input.autoCloseEnabled !== false;
  const taskById = new Map<string, BotTask>();
  for (const task of input.tasks ?? []) {
    taskById.set(task.id, task);
  }
  for (const task of input.failedTasks) {
    taskById.set(task.id, task);
  }

  const stallByTaskId = new Map<string, StallAlert>();
  const stallByInboxId = new Map<string, StallAlert>();
  for (const alert of input.stalled) {
    if (alert.taskId !== undefined && !stallByTaskId.has(alert.taskId)) {
      stallByTaskId.set(alert.taskId, alert);
    }
    if (alert.inboxId !== undefined && !stallByInboxId.has(alert.inboxId)) {
      stallByInboxId.set(alert.inboxId, alert);
    }
  }

  const candidates: Array<BriefingCandidate> = [];
  const seenTaskIds = new Set<string>();
  const seenInboxIds = new Set<string>();
  const seenTitles = new Set<string>();

  // 1. Unanswered approval/choice cards come first and are always needs_you + approval.
  for (const alert of input.stalled) {
    if (alert.kind !== "unanswered") continue;
    const isApproval = alert.approval === true;
    if (alert.taskId !== undefined) seenTaskIds.add(alert.taskId);
    seenTitles.add(alert.title);
    candidates.push({
      id: alert.key,
      source: "stall",
      title: alert.title,
      meta: alert.meta,
      ...(alert.subtitle === undefined ? {} : { detail: alert.subtitle }),
      tone: "warn",
      ...(alert.assistantId === undefined ? {} : { assistantId: alert.assistantId }),
      ...(alert.channelId === undefined ? {} : { channelId: alert.channelId }),
      ...(alert.seq === undefined ? {} : { seq: alert.seq }),
      ...(alert.taskId === undefined ? {} : { taskId: alert.taskId }),
      defaultTier: "needs_you",
      defaultApproval: isApproval,
      defaultReason: isApproval
        ? "等待你授权或审批，助手无法代为决定"
        : "助手提出了待确认问题，需你回复后继续",
      canAutoClose: false,
    });
  }

  // 2. Pending inbox items (merge any matching stall alert duration for the same task/inbox).
  for (const item of input.pendingInbox.slice(0, 12)) {
    if (item.state !== "pending") continue;
    if (nowMs !== undefined && isSnoozedAt(item.snoozedUntil, nowMs)) continue;
    const task = taskById.get(item.taskId);
    if (nowMs !== undefined && task !== undefined && isSnoozedAt(task.snoozedUntil, nowMs))
      continue;
    if (seenInboxIds.has(item.id) || (item.taskId !== "" && seenTaskIds.has(item.taskId))) {
      continue;
    }
    seenInboxIds.add(item.id);
    if (item.taskId !== "") seenTaskIds.add(item.taskId);
    seenTitles.add(item.title);

    const matchedStall = stallByInboxId.get(item.id) ?? stallByTaskId.get(item.taskId);
    const detail = item.excerpt.trim() !== "" ? truncateText(item.excerpt.trim(), 96) : undefined;
    const autoClosable = autoCloseEnabled && looksLikeCompletedDelivery(item.excerpt, task);
    const isRunning = task?.status === "running" || task?.status === "queued";

    candidates.push({
      id: `inbox:${item.id}`,
      source: "inbox",
      title: item.title,
      meta: matchedStall?.meta ?? (autoClosable ? "已交付" : "待拍板"),
      ...(detail === undefined ? {} : { detail }),
      tone: autoClosable ? "info" : "warn",
      ...(task?.doerId === undefined ? {} : { assistantId: task.doerId }),
      channelId: item.channelId,
      ...(task?.recordSeq === undefined ? {} : { seq: task.recordSeq }),
      ...(item.taskId === "" ? {} : { taskId: item.taskId }),
      inboxId: item.id,
      defaultTier: autoClosable ? "auto_closed" : "needs_you",
      defaultApproval: false,
      defaultReason: autoClosable
        ? "任务已完整交付且无待决问题，自动归档收尾"
        : "等待你确认或拍板后再推进",
      canAutoClose: autoCloseEnabled && !isRunning,
    });
  }

  // 3. Remaining stalled alerts not already covered by inbox or unanswered choices.
  for (const alert of input.stalled.slice(0, 10)) {
    if (alert.kind === "unanswered") continue;
    if (alert.inboxId !== undefined && seenInboxIds.has(alert.inboxId)) continue;
    if (alert.taskId !== undefined && seenTaskIds.has(alert.taskId)) continue;
    if (alert.taskId !== undefined) seenTaskIds.add(alert.taskId);
    if (alert.inboxId !== undefined) seenInboxIds.add(alert.inboxId);
    seenTitles.add(alert.title);

    const isWaitingHuman = alert.kind === "waiting";
    const task = alert.taskId !== undefined ? taskById.get(alert.taskId) : undefined;
    const isRunning = alert.kind === "running" || task?.status === "running";

    candidates.push({
      id: alert.key,
      source: "stall",
      title: alert.title,
      meta: alert.meta,
      ...(alert.subtitle === undefined ? {} : { detail: alert.subtitle }),
      tone: isWaitingHuman ? "warn" : "info",
      ...(alert.assistantId === undefined ? {} : { assistantId: alert.assistantId }),
      ...(alert.channelId === undefined ? {} : { channelId: alert.channelId }),
      ...(alert.seq === undefined ? {} : { seq: alert.seq }),
      ...(alert.taskId === undefined ? {} : { taskId: alert.taskId }),
      ...(alert.inboxId === undefined ? {} : { inboxId: alert.inboxId }),
      defaultTier: isWaitingHuman ? "needs_you" : "low",
      defaultApproval: false,
      defaultReason: isWaitingHuman
        ? "任务处于等待确认状态，需你接手拍板"
        : alert.kind === "queued"
          ? "排队等待调度中，可先观察"
          : "后台仍在执行，暂无需人工介入",
      canAutoClose: autoCloseEnabled && !isRunning && alert.kind !== "waiting",
    });
  }

  // 4. Failed tasks not already represented.
  for (const task of input.failedTasks.slice(0, 8)) {
    if (task.archived === true || (nowMs !== undefined && isSnoozedAt(task.snoozedUntil, nowMs))) {
      continue;
    }
    if (seenTaskIds.has(task.id)) continue;
    seenTaskIds.add(task.id);
    seenTitles.add(task.title);

    const reasonText = (task.result ?? "执行失败").trim();
    const recoverable = isRecoverableInterruption(reasonText);

    candidates.push({
      id: `task:${task.id}`,
      source: "failed",
      title: task.title,
      meta: recoverable ? "可重试" : "失败",
      detail: truncateText(reasonText, 96),
      tone: recoverable ? "warn" : "error",
      assistantId: task.doerId,
      channelId: task.channelId,
      seq: task.recordSeq,
      taskId: task.id,
      defaultTier: recoverable ? "low" : "needs_you",
      defaultApproval: false,
      defaultReason: recoverable
        ? "属于网络/限流等可恢复中断，已归入低优"
        : "任务执行失败且无法自动恢复，需你接手处理",
      canAutoClose: false,
    });
  }

  // 5. Quiet-hours deferred notes (skip pure echoes of titles already listed above).
  for (let i = 0; i < Math.min(input.deferredNotes.length, 8); i++) {
    const note = input.deferredNotes[i]!.trim();
    if (note === "") continue;
    const isDuplicateStallEcho =
      note.startsWith("【停顿提醒】") &&
      Array.from(seenTitles).some((title) => title !== "" && note.includes(title));
    if (isDuplicateStallEcho) continue;

    candidates.push({
      id: `note:${i}`,
      source: "deferred",
      title: truncateText(note, 72),
      meta: "免打扰",
      tone: "info",
      defaultTier: "low",
      defaultApproval: false,
      defaultReason: "免打扰期间记录的知会信息，默认折叠",
      canAutoClose: false,
    });
  }

  return candidates;
}

export interface BriefingTriagePromptOptions {
  readonly autoCloseEnabled?: boolean;
  readonly autoClosePrompt?: string;
  readonly needsYouPrompt?: string;
}

export function buildBriefingTriagePrompt(
  candidates: ReadonlyArray<BriefingCandidate>,
  options?: BriefingTriagePromptOptions,
): string {
  const autoCloseEnabled = options?.autoCloseEnabled !== false;
  const autoCloseCriteria = options?.autoClosePrompt?.trim() || DEFAULT_BRIEFING_AUTO_CLOSE_PROMPT;
  const needsYouCriteria = options?.needsYouPrompt?.trim() || DEFAULT_NEEDS_YOU_PROMPT;
  const payload = candidates.map((c) => ({
    id: c.id,
    source: c.source,
    title: c.title,
    meta: c.meta ?? "",
    detail: c.detail ?? "",
    canAutoClose: autoCloseEnabled && c.canAutoClose,
    defaultTier: c.defaultTier,
  }));
  const needsYouRule = `- "needs_you": use when matching the "Needs human action" criteria below (always include permission/command approvals, failures/errors, or irreversible decisions; set "approval": true for approvals or irreversible decisions):\n  ${needsYouCriteria}`;
  const tierRules = autoCloseEnabled
    ? [
        needsYouRule,
        `- "auto_closed": use only when canAutoClose=true and matching the auto-close criteria below so the agent archives it automatically:\n  ${autoCloseCriteria}`,
        '- "low": external waits, recoverable transient interruptions, FYI updates, or non-blocking low-priority notices (collapsed by default).',
      ]
    : [
        needsYouRule,
        '- "low": external waits, recoverable transient interruptions, FYI updates, or non-blocking low-priority notices (collapsed by default).',
        '- Agent auto-close is currently disabled: do not output "auto_closed"; classify every item as either "needs_you" or "low".',
      ];
  const outputFormat = autoCloseEnabled
    ? '[{"id":"...","tier":"needs_you|auto_closed|low","approval":false,"reason":"concise Chinese reason (<=30 chars)"}]'
    : '[{"id":"...","tier":"needs_you|low","approval":false,"reason":"concise Chinese reason (<=30 chars)"}]';
  return [
    "You are the daily briefing triage assistant. Review the pending items below, decide which truly require human attention, and output a strict JSON array with no extra explanation outside the JSON.",
    "",
    "Classification rules:",
    ...tierRules,
    "",
    "Output format per item:",
    outputFormat,
    "",
    "Pending items:",
    JSON.stringify(payload, null, 2),
  ].join("\n");
}

export function parseBriefingTriageResult(
  rawText: string,
  candidates: ReadonlyArray<BriefingCandidate>,
): ReadonlyArray<BriefingTriageDecision> {
  const trimmed = rawText.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const jsonText = (fenced?.[1] ?? trimmed).trim();
  const startIdx = jsonText.indexOf("[");
  const endIdx = jsonText.lastIndexOf("]");
  if (startIdx === -1 || endIdx <= startIdx) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText.slice(startIdx, endIdx + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const candidateById = new Map(candidates.map((c) => [c.id, c]));
  const decisions: Array<BriefingTriageDecision> = [];
  const seen = new Set<string>();

  for (const entry of parsed) {
    if (typeof entry !== "object" || entry === null) continue;
    const record = entry as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id : "";
    const candidate = candidateById.get(id);
    if (candidate === undefined || seen.has(id)) continue;

    const rawTier = record.tier;
    if (rawTier !== "needs_you" && rawTier !== "auto_closed" && rawTier !== "low") continue;
    const tier: BotDigestItemTier =
      rawTier === "auto_closed" && !candidate.canAutoClose ? candidate.defaultTier : rawTier;
    const approval =
      tier === "needs_you" ? Boolean(record.approval ?? candidate.defaultApproval) : false;
    const reason =
      typeof record.reason === "string" && record.reason.trim() !== ""
        ? truncateText(record.reason.trim(), 64)
        : undefined;

    seen.add(id);
    decisions.push({
      id,
      tier,
      ...(approval ? { approval: true } : {}),
      ...(reason === undefined ? {} : { reason }),
    });
  }

  return decisions;
}

function resolveBriefingItems(input: BriefingBuildInput): ReadonlyArray<BotDigestItem> {
  const candidates = collectBriefingCandidates(input);
  if (candidates.length === 0) return [];
  const decisionById = new Map((input.triage ?? []).map((d) => [d.id, d]));

  const resolved: Array<BotDigestItem> = candidates.map((c) => {
    const decision = decisionById.get(c.id);
    const tier: BotDigestItemTier =
      decision !== undefined
        ? decision.tier === "auto_closed" && !c.canAutoClose
          ? c.defaultTier
          : decision.tier
        : c.defaultTier;
    const approval = tier === "needs_you" && (decision?.approval ?? c.defaultApproval);
    const reason = decision?.reason ?? c.defaultReason;

    return {
      id: c.id,
      title: c.title,
      ...(c.meta === undefined ? {} : { meta: c.meta }),
      ...(c.detail === undefined ? {} : { detail: c.detail }),
      reason,
      tier,
      ...(approval ? { approval: true } : {}),
      status: tier === "auto_closed" ? "auto_closed" : "open",
      tone: tier === "auto_closed" ? "info" : c.tone,
      ...(c.assistantId === undefined ? {} : { assistantId: c.assistantId }),
      ...(c.channelId === undefined ? {} : { channelId: c.channelId }),
      ...(c.seq === undefined ? {} : { seq: c.seq }),
      ...(c.taskId === undefined ? {} : { taskId: c.taskId }),
      ...(c.inboxId === undefined ? {} : { inboxId: c.inboxId }),
    };
  });

  const tierOrder: Record<BotDigestItemTier, number> = {
    needs_you: 0,
    auto_closed: 1,
    low: 2,
  };
  resolved.sort((a, b) => {
    const ta = tierOrder[a.tier ?? "low"];
    const tb = tierOrder[b.tier ?? "low"];
    if (ta !== tb) return ta - tb;
    if (ta === 0) {
      const aa = a.approval === true ? 0 : 1;
      const ab = b.approval === true ? 0 : 1;
      if (aa !== ab) return aa - ab;
    }
    return 0;
  });

  return resolved;
}

export function buildBriefingDigestCard(input: BriefingBuildInput): BotDigestCard | null {
  const items = resolveBriefingItems(input);
  if (items.length === 0) return null;

  const needsCount = items.filter((item) => item.tier === "needs_you").length;
  const autoCount = items.filter((item) => item.tier === "auto_closed").length;
  const lowCount = items.filter((item) => item.tier === "low").length;

  const parts: Array<string> = [];
  if (needsCount > 0) parts.push(`${needsCount} 项需接手`);
  if (autoCount > 0) parts.push(`${autoCount} 项已自动收尾`);
  if (lowCount > 0) parts.push(`${lowCount} 项低优`);

  return {
    kind: "briefing",
    title: "每日简报",
    summary: parts.length > 0 ? parts.join(" · ") : `共 ${items.length} 项`,
    items: [...items],
  };
}

export function formatBriefingMessage(input: BriefingBuildInput): string | null {
  const items = resolveBriefingItems(input);
  if (items.length === 0) return null;

  const needs = items.filter((item) => item.tier === "needs_you");
  const autoClosed = items.filter((item) => item.tier === "auto_closed");
  const low = items.filter((item) => item.tier === "low");

  const sections: Array<string> = [];
  if (needs.length > 0) {
    const lines = needs.slice(0, 8).map((item) => {
      const tag = item.approval === true ? "[审批] " : "";
      const note = item.reason ?? item.detail ?? "";
      return note !== "" ? `- ${tag}**${item.title}**：${note}` : `- ${tag}**${item.title}**`;
    });
    sections.push(`**需你接手（${needs.length} 项）**\n${lines.join("\n")}`);
  }

  if (autoClosed.length > 0) {
    const lines = autoClosed
      .slice(0, 5)
      .map((item) => `- **${item.title}**：${item.reason ?? "已自动归档"}`);
    sections.push(`**Agent 已自动收尾（${autoClosed.length} 项）**\n${lines.join("\n")}`);
  }

  if (low.length > 0) {
    const lines = low.slice(0, 6).map((item) => `- ${item.title}`);
    sections.push(`**低优与知会（${low.length} 项）**\n${lines.join("\n")}`);
  }

  return `【每日简报】以下是当前整理后的事项：\n\n${sections.join("\n\n")}`;
}

const ROUTINE_WEEKDAY_LABELS = ["日", "一", "二", "三", "四", "五", "六"] as const;

export const ROUTINE_STATUS_WORD: Record<BotRoutineRunStatus, string> = {
  running: "正在运行",
  delivered: "已送达",
  silent: "无更新",
  failed: "执行失败",
};

export function formatRoutineSchedule(routine: BotRoutine): string {
  if (routine.scheduleKind === "once") {
    const when =
      routine.runAt !== undefined ? routine.runAt.slice(0, 16).replace("T", " ") : "指定时间";
    return routine.waitForTaskId !== undefined
      ? `一次性等待 ${when}（监听任务 ${routine.waitForTaskId}）`
      : `一次性 ${when}`;
  }
  if (routine.scheduleKind === "interval") {
    const minutes = Math.max(15, routine.intervalMinutes ?? 60);
    return `每 ${minutes} 分钟`;
  }
  const time = routine.time ?? "09:00";
  if (routine.scheduleKind === "daily") return `每天 ${time}`;
  if (routine.scheduleKind === "weekdays") return `工作日 ${time}`;
  const weekday = ROUTINE_WEEKDAY_LABELS[routine.weekday ?? 1] ?? "周一";
  return `每周${weekday} ${time}`;
}

export interface RoutineDraftInput {
  readonly id?: string | undefined;
  readonly name: string;
  readonly prompt: string;
  readonly scheduleKind: BotRoutineScheduleKind;
  readonly time?: string | undefined;
  readonly weekday?: number | undefined;
  readonly intervalMinutes?: number | undefined;
  readonly runAt?: string | undefined;
  readonly waitForTaskId?: string | undefined;
  readonly deleteAfterRun?: boolean | undefined;
  readonly quiet?: boolean | undefined;
  readonly delivery?: BotRoutineDelivery | undefined;
  readonly deliveryChannelId?: string | undefined;
  readonly syncFeishu?: boolean | undefined;
  readonly enabled?: boolean | undefined;
}

export function routineFromInput(
  input: RoutineDraftInput,
  options: {
    readonly assistantId: BotAssistantId;
    readonly id: string;
    readonly nowIso: string;
    readonly channelIds: ReadonlySet<string>;
    readonly existing?: BotRoutine | undefined;
  },
): { ok: true; routine: BotRoutine } | { ok: false; error: string } {
  const name = input.name.trim();
  const prompt = input.prompt.trim();
  if (name === "") return { ok: false, error: "名字是空的。" };
  if (prompt === "") return { ok: false, error: "提示词是空的。" };

  let time: string | undefined;
  let weekday: number | undefined;
  let intervalMinutes: number | undefined;
  let runAt: string | undefined;
  let waitForTaskId: string | undefined;
  let deleteAfterRun: boolean | undefined;
  if (input.scheduleKind === "once") {
    const rawRunAt = (
      input.runAt ??
      (options.existing?.scheduleKind === "once" ? options.existing.runAt : undefined)
    )?.trim();
    const parsedMs = rawRunAt !== undefined && rawRunAt !== "" ? Date.parse(rawRunAt) : Number.NaN;
    if (!Number.isFinite(parsedMs)) {
      return {
        ok: false,
        error: "一次性等待（once）需要有效的 ISO 时间 runAt，例如 2026-12-10T18:00:00+08:00。",
      };
    }
    runAt = DateTime.formatIso(DateTime.makeUnsafe(parsedMs));
    const rawWaitTask = input.waitForTaskId?.trim();
    if (rawWaitTask !== undefined && rawWaitTask !== "") {
      waitForTaskId = rawWaitTask;
    } else if (options.existing?.waitForTaskId !== undefined && input.waitForTaskId === undefined) {
      waitForTaskId = options.existing.waitForTaskId;
    }
    deleteAfterRun = input.deleteAfterRun ?? options.existing?.deleteAfterRun ?? true;
  } else if (input.scheduleKind === "interval") {
    const minutes = input.intervalMinutes;
    if (minutes === undefined || !Number.isInteger(minutes) || minutes < 15) {
      return { ok: false, error: "间隔至少 15 分钟（整数分钟）。" };
    }
    intervalMinutes = minutes;
  } else {
    const sameKind = options.existing?.scheduleKind === input.scheduleKind;
    const rawTime = (
      input.time ??
      (sameKind ? options.existing?.time : undefined) ??
      "09:00"
    ).trim();
    const parsed = /^(\d{1,2}):(\d{2})$/.exec(rawTime);
    if (parsed === null) return { ok: false, error: "时间格式是 HH:MM，例如 09:30。" };
    const hours = Number(parsed[1]);
    const minutes = Number(parsed[2]);
    if (hours > 23 || minutes > 59) return { ok: false, error: "时间格式是 HH:MM，例如 09:30。" };
    time = `${String(hours).padStart(2, "0")}:${parsed[2]}`;
    if (input.scheduleKind === "weekly") {
      const day = Math.round(input.weekday ?? (sameKind ? (options.existing?.weekday ?? 1) : 1));
      if (day < 0 || day > 6) return { ok: false, error: "weekday 是 0=周日 到 6=周六。" };
      weekday = day;
    }
  }

  const delivery = input.delivery ?? options.existing?.delivery ?? "dm";
  let deliveryChannelId: string | undefined;
  if (delivery === "channel") {
    const channelId = input.deliveryChannelId ?? options.existing?.deliveryChannelId;
    if (channelId === undefined || !options.channelIds.has(channelId)) {
      return { ok: false, error: "发到频道时需要有效的 deliveryChannelId。" };
    }
    deliveryChannelId = channelId;
  }

  const existing = options.existing;
  return {
    ok: true,
    routine: {
      id: existing?.id ?? options.id,
      assistantId: existing?.assistantId ?? options.assistantId,
      name,
      prompt,
      scheduleKind: input.scheduleKind,
      ...(time !== undefined ? { time } : {}),
      ...(weekday !== undefined ? { weekday } : {}),
      ...(intervalMinutes !== undefined ? { intervalMinutes } : {}),
      ...(runAt !== undefined ? { runAt } : {}),
      ...(waitForTaskId !== undefined ? { waitForTaskId } : {}),
      ...(deleteAfterRun !== undefined ? { deleteAfterRun } : {}),
      quiet: input.quiet ?? existing?.quiet ?? input.scheduleKind !== "once",
      delivery,
      ...(deliveryChannelId !== undefined ? { deliveryChannelId } : {}),
      syncFeishu: input.syncFeishu ?? existing?.syncFeishu ?? true,
      enabled: input.enabled ?? existing?.enabled ?? true,
      ...(existing?.lastRunAt !== undefined ? { lastRunAt: existing.lastRunAt } : {}),
      ...(existing?.lastStatus !== undefined ? { lastStatus: existing.lastStatus } : {}),
      ...(existing?.lastSummary !== undefined ? { lastSummary: existing.lastSummary } : {}),
      createdAt: existing?.createdAt ?? options.nowIso,
      updatedAt: options.nowIso,
    },
  };
}
