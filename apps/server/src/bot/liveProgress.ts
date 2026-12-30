import {
  type BotChoiceCard,
  type BotProcessItem,
  type BotTaskStep,
  type BotWorkStep,
  isOrchestrationV2WorkActive,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2PlanStep,
  type OrchestrationV2Run,
  type OrchestrationV2Subagent,
  type OrchestrationV2TurnItem,
  type RunId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

import { isActiveRun } from "../orchestration-v2/ThreadManagementService.ts";
import { brief } from "./prompt.ts";

const MAX_TRAIL_STEPS = 30;
const MAX_PROCESS_ITEMS = 40;
const MAX_THOUGHT_CHARS = 300;
const MAX_STEP_DETAIL_CHARS = 1200;
const MAX_PROCESS_MESSAGE_CHARS = 1600;
const INTERNAL_CHAT_TOOLS = new Set(["chat_reply", "chat_tasks", "chat_history", "chat_channels"]);
const PROCESS_TOOL_TYPES = new Set<OrchestrationV2TurnItem["type"]>([
  "command_execution",
  "file_change",
  "file_search",
  "web_search",
  "dynamic_tool",
  "subagent",
]);
const WAITING_ITEM_TYPES = new Set<OrchestrationV2TurnItem["type"]>([
  "approval_request",
  "user_input_request",
  "secret_request",
  "link_request",
]);

export interface ActiveSubagentProgress {
  readonly title: string | undefined;
  readonly progress: string | undefined;
}

export interface LiveTurnProgress {
  readonly runId: RunId;
  activeRunId: RunId;
  readonly trackedRunIds: Set<RunId>;
  readonly trailByItemId: Map<string, BotWorkStep>;
  readonly trailOrder: Array<string>;
  readonly processByItemId: Map<string, BotProcessItem>;
  readonly processOrder: Array<string>;
  readonly waitingItemIds: Set<string>;
  readonly bridgedRequestIds: Set<string>;
  readonly activeSubagents: Map<string, ActiveSubagentProgress>;
  awaitingSubagentWake: boolean;
  lastCompletedRun: OrchestrationV2Run | undefined;
  step: BotTaskStep | undefined;
  runWaiting: boolean;
  writing: boolean;
}

export interface ApplyDomainEventOptions {
  /** Hold completion when the root run finishes while background subagents are still active. */
  readonly holdForActiveSubagents?: boolean;
}

export interface LiveEventResult {
  readonly changed: boolean;
  readonly urgent: boolean;
  readonly terminalRun: OrchestrationV2Run | undefined;
  readonly runtimeCard?: BotChoiceCard | undefined;
}

export function createLiveProgress(runId: RunId): LiveTurnProgress {
  return {
    runId,
    activeRunId: runId,
    trackedRunIds: new Set([runId]),
    trailByItemId: new Map(),
    trailOrder: [],
    processByItemId: new Map(),
    processOrder: [],
    waitingItemIds: new Set(),
    bridgedRequestIds: new Set(),
    activeSubagents: new Map(),
    awaitingSubagentWake: false,
    lastCompletedRun: undefined,
    step: undefined,
    runWaiting: false,
    writing: false,
  };
}

/** Clears per-segment trail/process when a steered turn starts a new live reply card. */
export function resetProgressForSegment(progress: LiveTurnProgress): void {
  progress.trailByItemId.clear();
  progress.trailOrder.length = 0;
  progress.processByItemId.clear();
  progress.processOrder.length = 0;
  progress.writing = false;
}

function shortPath(raw: string): string {
  const cleaned = raw.trim().replace(/\/+$/, "");
  if (cleaned === "") return "";
  const parts = cleaned.split("/");
  return parts.length <= 2 ? cleaned : parts.slice(-2).join("/");
}

function firstLineSummary(raw: string, maxChars: number): string {
  const first =
    raw
      .split(/\r?\n/)
      .find((line) => line.trim() !== "")
      ?.trim() ?? "";
  return brief(first, maxChars);
}

function boundStepDetail(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;
  return trimmed.length > MAX_STEP_DETAIL_CHARS
    ? `${trimmed.slice(0, MAX_STEP_DETAIL_CHARS)}…`
    : trimmed;
}

function stripLeadingReadVerb(raw: string): string {
  return raw.replace(/^read\s+/i, "").trim();
}

function parseTimestampMs(raw: unknown): number | undefined {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string") {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function itemTimestampMs(item: OrchestrationV2TurnItem): number | undefined {
  const record = item as Record<string, unknown>;
  return (
    parseTimestampMs(record.completedAt) ??
    parseTimestampMs(record.updatedAt) ??
    parseTimestampMs(record.startedAt) ??
    parseTimestampMs(record.createdAt)
  );
}

function classifyCommand(input: string): BotWorkStep {
  const line = input.trim().replace(/\s+/g, " ");
  const detail = boundStepDetail(input);
  if (
    /\b(vitest|jest|pytest|cargo\s+test|go\s+test|vp\s+test|(?:npm|pnpm|yarn|bun)\s+test)\b/i.test(
      line,
    )
  ) {
    return { k: "test", ...(detail === undefined ? {} : { detail }) };
  }
  if (/\bgit\s+commit\b/i.test(line)) {
    return { k: "commit", ...(detail === undefined ? {} : { detail }) };
  }
  if (/\bgit\s+/i.test(line)) {
    return { k: "git", ...(detail === undefined ? {} : { detail }) };
  }
  if (/\b(typecheck|lint|check:changed|oxlint|tsc|eslint)\b/i.test(line)) {
    return { k: "check", ...(detail === undefined ? {} : { detail }) };
  }
  return {
    k: "shell",
    ...(line === "" ? {} : { target: brief(line, 160) }),
    ...(detail === undefined ? {} : { detail }),
  };
}

function classifyDynamicTool(
  toolName: string | null,
  title: string | null,
): BotWorkStep | undefined {
  const raw = (toolName ?? title ?? "").trim();
  if (raw === "") return { k: "tool" };
  const short = raw.replace(/^mcp__[^_]+__/, "").replace(/^[^./]+\./, "");
  if (INTERNAL_CHAT_TOOLS.has(short) || INTERNAL_CHAT_TOOLS.has(raw)) return undefined;
  const lower = short.toLowerCase();
  const fullTitle = title?.trim() || short;
  const detail = boundStepDetail(fullTitle);
  if (/(read|view|cat|open_file|get_file)/.test(lower)) {
    const cleaned = stripLeadingReadVerb(fullTitle);
    const target = brief(cleaned === "" ? fullTitle : cleaned, 140);
    return { k: "read", target, ...(detail === undefined ? {} : { detail }) };
  }
  const target = brief(fullTitle, 80);
  if (/(edit|write|patch|replace|create_file|apply_diff)/.test(lower)) {
    return { k: "edit", target, ...(detail === undefined ? {} : { detail }) };
  }
  if (/(search|grep|glob|find|list_dir)/.test(lower)) {
    return { k: "find", target, ...(detail === undefined ? {} : { detail }) };
  }
  if (/(web|fetch|http|browser|curl)/.test(lower)) {
    return { k: "web", target, ...(detail === undefined ? {} : { detail }) };
  }
  return { k: "tool", target, ...(detail === undefined ? {} : { detail }) };
}

function turnItemToWorkStep(item: OrchestrationV2TurnItem): BotWorkStep | undefined {
  const failed = item.status === "failed";
  const at = itemTimestampMs(item);
  const withAt = (step: BotWorkStep): BotWorkStep => (at === undefined ? step : { ...step, at });
  switch (item.type) {
    case "command_execution": {
      const step = classifyCommand(item.input);
      const commandFailed =
        failed ||
        item.outputIndicatesFailure === true ||
        (item.exitCode !== undefined && item.exitCode !== 0);
      return withAt(commandFailed ? { ...step, failed: true } : step);
    }
    case "file_change": {
      const target = shortPath(item.fileName);
      const detail = boundStepDetail(item.fileName);
      return withAt({
        k: "edit",
        ...(target === "" ? {} : { target: brief(target, 40) }),
        ...(detail === undefined ? {} : { detail }),
        ...(failed ? { failed: true } : {}),
      });
    }
    case "file_search": {
      const target = item.pattern?.trim();
      return withAt({
        k: "find",
        ...(target ? { target: brief(target, 36) } : {}),
        ...(failed ? { failed: true } : {}),
      });
    }
    case "web_search": {
      const target = item.patterns?.[0]?.trim();
      return withAt({
        k: "web",
        ...(target ? { target: brief(target, 36) } : {}),
        ...(failed ? { failed: true } : {}),
      });
    }
    case "dynamic_tool": {
      const step = classifyDynamicTool(item.toolName, item.title);
      if (step === undefined) return undefined;
      return withAt(failed ? { ...step, failed: true } : step);
    }
    case "subagent": {
      const target = item.title?.trim() || brief(item.prompt, 32) || undefined;
      return withAt({
        k: "subagent",
        ...(target === undefined ? {} : { target }),
        ...(failed ? { failed: true } : {}),
        driver: String(item.driver),
        providerInstanceId: String(item.providerInstanceId),
      });
    }
    case "reasoning": {
      const summary = firstLineSummary(item.text, 160);
      const detail = boundStepDetail(item.text);
      return withAt({
        k: "think",
        ...(summary === "" ? {} : { target: summary }),
        ...(detail === undefined ? {} : { detail }),
      });
    }
    default:
      return undefined;
  }
}

function planStepsToTaskStep(
  steps: ReadonlyArray<OrchestrationV2PlanStep>,
  previous: BotTaskStep | undefined,
  fallbackAtIso: string,
): BotTaskStep | undefined {
  const total = steps.length;
  if (total === 0) return undefined;
  let activeIndex = steps.findIndex((step) => step.status === "running");
  if (activeIndex < 0) activeIndex = steps.findIndex((step) => step.status === "pending");
  if (activeIndex < 0) activeIndex = total - 1;
  const active = steps[activeIndex];
  if (active === undefined) return undefined;
  const index = activeIndex + 1;
  const label = brief(active.text, 48);
  const sameStep = previous !== undefined && previous.index === index && previous.label === label;
  const since = active.durationAnchorAt ?? (sameStep ? previous.since : fallbackAtIso);
  return { index, total, label, since };
}

function sameStep(left: BotWorkStep | undefined, right: BotWorkStep): boolean {
  return (
    left !== undefined &&
    left.k === right.k &&
    left.target === right.target &&
    left.failed === right.failed &&
    left.driver === right.driver &&
    left.providerInstanceId === right.providerInstanceId &&
    left.at === right.at &&
    left.detail === right.detail
  );
}

function sameProcessItem(left: BotProcessItem | undefined, right: BotProcessItem): boolean {
  if (left === undefined || left.kind !== right.kind) return false;
  if (left.kind === "step" && right.kind === "step") {
    return sameStep(left.step, right.step) && left.active === right.active;
  }
  if (left.kind === "thought" && right.kind === "thought") {
    return left.text === right.text && left.active === right.active;
  }
  if (left.kind === "message" && right.kind === "message") {
    return left.text === right.text && left.streaming === right.streaming;
  }
  return false;
}

function boundThoughtText(raw: string): string {
  const cleaned = raw.trim();
  if (cleaned === "") return "";
  const lines = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const tail = lines.at(-1) ?? cleaned;
  return tail.length <= MAX_THOUGHT_CHARS ? tail : `${tail.slice(0, MAX_THOUGHT_CHARS - 1)}…`;
}

function boundProcessMessage(raw: string): string {
  const cleaned = raw.trim();
  if (cleaned.length <= MAX_PROCESS_MESSAGE_CHARS) return cleaned;
  return `${cleaned.slice(0, MAX_PROCESS_MESSAGE_CHARS - 1)}…`;
}

function upsertProcessItem(
  progress: LiveTurnProgress,
  itemId: string,
  next: BotProcessItem,
): boolean {
  const previous = progress.processByItemId.get(itemId);
  if (sameProcessItem(previous, next)) return false;
  if (previous === undefined) {
    progress.processOrder.push(itemId);
    while (progress.processOrder.length > MAX_PROCESS_ITEMS) {
      const dropped = progress.processOrder.shift();
      if (dropped !== undefined) progress.processByItemId.delete(dropped);
    }
  }
  progress.processByItemId.set(itemId, next);
  return true;
}

function sameTaskStep(left: BotTaskStep | undefined, right: BotTaskStep | undefined): boolean {
  if (left === undefined && right === undefined) return true;
  if (left === undefined || right === undefined) return false;
  return (
    left.index === right.index &&
    left.total === right.total &&
    left.label === right.label &&
    left.since === right.since
  );
}

function sameSubagentProgress(
  left: ActiveSubagentProgress | undefined,
  right: ActiveSubagentProgress,
): boolean {
  return left !== undefined && left.title === right.title && left.progress === right.progress;
}

function subagentStepFromRecord(subagent: OrchestrationV2Subagent): BotWorkStep {
  const target = subagent.title?.trim() || brief(subagent.prompt, 32) || undefined;
  const failed =
    subagent.status === "failed" ||
    subagent.status === "cancelled" ||
    subagent.status === "interrupted";
  return {
    k: "subagent",
    ...(target === undefined ? {} : { target }),
    ...(failed ? { failed: true } : {}),
    driver: String(subagent.driver),
    providerInstanceId: String(subagent.providerInstanceId),
  };
}

function upsertTrailStep(progress: LiveTurnProgress, key: string, step: BotWorkStep): boolean {
  const previous = progress.trailByItemId.get(key);
  if (sameStep(previous, step)) return false;
  if (previous === undefined) {
    progress.trailOrder.push(key);
    while (progress.trailOrder.length > MAX_TRAIL_STEPS) {
      const dropped = progress.trailOrder.shift();
      if (dropped !== undefined) progress.trailByItemId.delete(dropped);
    }
  }
  progress.trailByItemId.set(key, step);
  return true;
}

function updateActiveSubagent(
  progress: LiveTurnProgress,
  key: string,
  active: boolean,
  title: string | undefined,
  rawProgress: string | undefined,
): boolean {
  if (!active) {
    return progress.activeSubagents.delete(key);
  }
  const cleanedProgress = rawProgress?.replace(/\s+/gu, " ").trim() || undefined;
  const next: ActiveSubagentProgress = {
    title,
    progress: cleanedProgress,
  };
  if (sameSubagentProgress(progress.activeSubagents.get(key), next)) {
    return false;
  }
  progress.activeSubagents.set(key, next);
  return true;
}

export function applyDomainEvent(
  progress: LiveTurnProgress,
  event: OrchestrationV2DomainEvent,
  options?: ApplyDomainEventOptions,
): LiveEventResult {
  const occurredAtIso = DateTime.formatIso(event.occurredAt);
  switch (event.type) {
    case "run.created":
    case "run.updated": {
      const run = event.payload;
      if (!progress.trackedRunIds.has(run.id)) {
        // Adopt a continuation wake run spawned after background subagents finish.
        if (progress.awaitingSubagentWake && isActiveRun(run)) {
          progress.trackedRunIds.add(run.id);
          progress.activeRunId = run.id;
          progress.awaitingSubagentWake = false;
          progress.lastCompletedRun = undefined;
          progress.runWaiting = run.status === "waiting";
          return { changed: true, urgent: true, terminalRun: undefined };
        }
        return { changed: false, urgent: false, terminalRun: undefined };
      }
      if (run.id !== progress.activeRunId) {
        return { changed: false, urgent: false, terminalRun: undefined };
      }
      const nextWaiting = run.status === "waiting";
      const waitingChanged = progress.runWaiting !== nextWaiting;
      progress.runWaiting = nextWaiting;
      if (!isActiveRun(run)) {
        if (
          options?.holdForActiveSubagents === true &&
          run.status === "completed" &&
          progress.activeSubagents.size > 0
        ) {
          progress.awaitingSubagentWake = true;
          progress.lastCompletedRun = run;
          progress.writing = false;
          return { changed: true, urgent: true, terminalRun: undefined };
        }
        return { changed: true, urgent: true, terminalRun: run };
      }
      return { changed: waitingChanged, urgent: waitingChanged, terminalRun: undefined };
    }
    case "subagent.updated": {
      const subagent = event.payload;
      const subagentKey = String(subagent.id);
      if (
        subagent.runId !== null &&
        !progress.trackedRunIds.has(subagent.runId) &&
        !progress.activeSubagents.has(subagentKey)
      ) {
        return { changed: false, urgent: false, terminalRun: undefined };
      }
      const active = isOrchestrationV2WorkActive(subagent.status);
      const step = subagentStepFromRecord(subagent);
      const itemKey = `subagent:${subagentKey}`;
      const activeChanged = updateActiveSubagent(
        progress,
        subagentKey,
        active,
        step.target,
        subagent.progress,
      );
      const processChanged = upsertProcessItem(progress, itemKey, {
        kind: "step",
        step,
        ...(active ? { active: true } : {}),
      });
      const trailChanged = upsertTrailStep(progress, itemKey, step);
      if (active) progress.writing = false;
      return {
        changed: activeChanged || processChanged || trailChanged,
        urgent: activeChanged,
        terminalRun: undefined,
      };
    }
    case "plan.updated": {
      if (event.payload.runId !== null && !progress.trackedRunIds.has(event.payload.runId)) {
        return { changed: false, urgent: false, terminalRun: undefined };
      }
      if (event.payload.kind !== "todo_list") {
        return { changed: false, urgent: false, terminalRun: undefined };
      }
      const nextStep = planStepsToTaskStep(event.payload.steps, progress.step, occurredAtIso);
      const changed = !sameTaskStep(progress.step, nextStep);
      progress.step = nextStep;
      return { changed, urgent: false, terminalRun: undefined };
    }
    case "turn-item.updated": {
      const item = event.payload;
      const subagentKey = item.type === "subagent" ? String(item.subagentId ?? item.id) : undefined;
      if (
        item.runId !== null &&
        !progress.trackedRunIds.has(item.runId) &&
        (subagentKey === undefined || !progress.activeSubagents.has(subagentKey))
      ) {
        return { changed: false, urgent: false, terminalRun: undefined };
      }
      if (item.type === "todo_list") {
        const nextStep = planStepsToTaskStep(item.steps, progress.step, occurredAtIso);
        const changed = !sameTaskStep(progress.step, nextStep);
        progress.step = nextStep;
        return { changed, urgent: false, terminalRun: undefined };
      }
      if (WAITING_ITEM_TYPES.has(item.type)) {
        const isWaiting = item.status === "waiting" || item.status === "pending";
        const before = progress.waitingItemIds.size > 0;
        if (isWaiting) progress.waitingItemIds.add(item.id);
        else progress.waitingItemIds.delete(item.id);
        const after = progress.waitingItemIds.size > 0;
        let runtimeCard: BotChoiceCard | undefined;
        if (isWaiting && item.type === "approval_request") {
          const reqId = String(item.requestId);
          if (!progress.bridgedRequestIds.has(reqId)) {
            progress.bridgedRequestIds.add(reqId);
            runtimeCard = {
              title: brief(item.prompt ?? item.reason ?? item.title ?? "需要你的授权确认", 120),
              options: [
                { label: "允许本次", value: "accept", recommended: true },
                { label: "本会话全部允许", value: "acceptForSession" },
                { label: "拒绝", value: "decline" },
              ],
              runtimeRequestId: reqId,
              runtimeThreadId: String(item.threadId),
              runtimeKind: "approval",
            };
          }
        } else if (isWaiting && item.type === "user_input_request") {
          const reqId = String(item.requestId);
          const firstQ = item.questions[0];
          if (firstQ !== undefined && !progress.bridgedRequestIds.has(reqId)) {
            progress.bridgedRequestIds.add(reqId);
            runtimeCard = {
              title: brief(firstQ.question || firstQ.header, 120),
              options:
                firstQ.options.length > 0
                  ? firstQ.options.map((opt) => ({
                      label: opt.label,
                      ...(opt.description ? { desc: opt.description } : {}),
                      ...(opt.value !== undefined ? { value: opt.value } : {}),
                    }))
                  : [{ label: "继续", value: "继续" }],
              runtimeRequestId: reqId,
              runtimeThreadId: String(item.threadId),
              runtimeKind: "user_input",
              runtimeQuestionId: firstQ.id,
            };
          }
        }
        return {
          changed: before !== after,
          urgent: before !== after || runtimeCard !== undefined,
          terminalRun: undefined,
          ...(runtimeCard === undefined ? {} : { runtimeCard }),
        };
      }
      if (item.type === "assistant_message") {
        const text = boundProcessMessage(item.text);
        const nextWriting = item.streaming && text !== "";
        const writingChanged = progress.writing !== nextWriting;
        progress.writing = nextWriting;
        const processChanged =
          text !== ""
            ? upsertProcessItem(progress, item.id, {
                kind: "message",
                text,
                ...(item.streaming ? { streaming: true } : {}),
              })
            : false;
        return { changed: writingChanged || processChanged, urgent: false, terminalRun: undefined };
      }
      if (item.type === "reasoning") {
        const thought = boundThoughtText(item.text);
        const processChanged =
          thought !== ""
            ? upsertProcessItem(progress, item.id, {
                kind: "thought",
                text: thought,
                ...(item.streaming ? { active: true } : {}),
              })
            : false;
        const summary = firstLineSummary(item.text, 160);
        const detail = boundStepDetail(item.text);
        const at = itemTimestampMs(item);
        const step: BotWorkStep = {
          k: "think",
          ...(summary === "" ? {} : { target: summary }),
          ...(detail === undefined ? {} : { detail }),
          ...(at === undefined ? {} : { at }),
        };
        const previous = progress.trailByItemId.get(item.id);
        let trailChanged = false;
        if (!sameStep(previous, step)) {
          if (previous === undefined) {
            progress.trailOrder.push(item.id);
            while (progress.trailOrder.length > MAX_TRAIL_STEPS) {
              const dropped = progress.trailOrder.shift();
              if (dropped !== undefined) progress.trailByItemId.delete(dropped);
            }
          }
          progress.trailByItemId.set(item.id, step);
          trailChanged = true;
        }
        progress.writing = false;
        return { changed: processChanged || trailChanged, urgent: false, terminalRun: undefined };
      }
      const step = turnItemToWorkStep(item);
      if (step === undefined) {
        return { changed: false, urgent: false, terminalRun: undefined };
      }
      const active =
        item.type === "subagent"
          ? isOrchestrationV2WorkActive(item.status)
          : item.status === "running" || item.status === "pending";
      const itemKey = subagentKey !== undefined ? `subagent:${subagentKey}` : item.id;
      const subagentChanged =
        item.type === "subagent" && subagentKey !== undefined
          ? updateActiveSubagent(progress, subagentKey, active, step.target, item.progress)
          : false;
      const processChanged = upsertProcessItem(progress, itemKey, {
        kind: "step",
        step,
        ...(active ? { active: true } : {}),
      });
      const trailChanged = upsertTrailStep(progress, itemKey, step);
      progress.writing = false;
      return {
        changed: subagentChanged || processChanged || trailChanged,
        urgent: subagentChanged,
        terminalRun: undefined,
      };
    }
    default:
      return { changed: false, urgent: false, terminalRun: undefined };
  }
}

export function isWaiting(progress: LiveTurnProgress): boolean {
  return progress.runWaiting || progress.waitingItemIds.size > 0;
}

export function snapshotTrail(progress: LiveTurnProgress): ReadonlyArray<BotWorkStep> {
  const steps: Array<BotWorkStep> = [];
  for (const id of progress.trailOrder) {
    const step = progress.trailByItemId.get(id);
    if (step !== undefined) steps.push(step);
  }
  return steps;
}

export function snapshotProcess(progress: LiveTurnProgress): ReadonlyArray<BotProcessItem> {
  const items: Array<BotProcessItem> = [];
  for (const id of progress.processOrder) {
    const item = progress.processByItemId.get(id);
    if (item !== undefined) items.push(item);
  }
  return items;
}

/**
 * Extracts chronological non-conclusion process items (historical reasoning, intermediate
 * assistant messages, and tool steps) for a finished turn, excluding the final answer messages.
 */
export function extractFinalProcess(
  items: ReadonlyArray<OrchestrationV2TurnItem>,
  finalRunId?: RunId,
): ReadonlyArray<BotProcessItem> {
  const ordered = items.toSorted((left, right) => left.ordinal - right.ordinal);
  const scopeToFinalRun =
    finalRunId !== undefined &&
    ordered.some(
      (item) =>
        item.runId === finalRunId && item.type === "assistant_message" && item.text.trim() !== "",
    );
  let lastTool = -1;
  ordered.forEach((item, index) => {
    if (PROCESS_TOOL_TYPES.has(item.type)) lastTool = index;
  });

  const excludedAssistantIndexes = new Set<number>();
  let hasPostToolAssistant = false;
  for (let i = lastTool + 1; i < ordered.length; i += 1) {
    const item = ordered[i];
    if (
      item?.type === "assistant_message" &&
      item.text.trim() !== "" &&
      (!scopeToFinalRun || item.runId === finalRunId)
    ) {
      excludedAssistantIndexes.add(i);
      hasPostToolAssistant = true;
    }
  }
  if (!hasPostToolAssistant) {
    for (let i = ordered.length - 1; i >= 0; i -= 1) {
      const item = ordered[i];
      if (
        item?.type === "assistant_message" &&
        item.text.trim() !== "" &&
        (!scopeToFinalRun || item.runId === finalRunId)
      ) {
        excludedAssistantIndexes.add(i);
        break;
      }
    }
  }

  const result: Array<BotProcessItem> = [];
  for (const [index, item] of ordered.entries()) {
    if (item.type === "assistant_message") {
      if (excludedAssistantIndexes.has(index)) continue;
      const text = boundProcessMessage(item.text);
      if (text !== "") result.push({ kind: "message", text });
      continue;
    }
    if (item.type === "reasoning") {
      const text = boundThoughtText(item.text);
      if (text !== "") result.push({ kind: "thought", text });
      continue;
    }
    const step = turnItemToWorkStep(item);
    if (step !== undefined) {
      result.push({ kind: "step", step });
    }
  }
  return result.slice(-MAX_PROCESS_ITEMS);
}

export function describeLiveStatus(progress: LiveTurnProgress): string | undefined {
  if (isWaiting(progress)) return "等你回答";
  if (progress.activeSubagents.size > 0 && !progress.writing) {
    if (progress.activeSubagents.size === 1) {
      const only = progress.activeSubagents.values().next().value;
      if (only?.progress) {
        return only.title
          ? `子代理「${brief(only.title, 20)}」：${brief(only.progress, 32)}`
          : `子代理：${brief(only.progress, 40)}`;
      }
      if (only?.title) {
        return `子代理执行中：${brief(only.title, 36)}`;
      }
      return "正在运行子代理";
    }
    return `正在运行 ${progress.activeSubagents.size} 个子代理`;
  }
  if (progress.step !== undefined) {
    return `第 ${progress.step.index}/${progress.step.total} 步：${progress.step.label}`;
  }
  if (progress.writing) return "在写回答";
  return undefined;
}
