import {
  DEFAULT_BRIEFING_AUTO_CLOSE_PROMPT,
  DEFAULT_NEEDS_YOU_PROMPT,
  type BotAssistant,
  type BotTask,
  type BotTaskMode,
} from "@t3tools/contracts";

export const MAX_FOLLOW_UP_DEPTH = 6;
export const MAX_TOPIC_HANDOFFS = 3;
export const REQUESTER_WAKE_COALESCE_MS = 250;

export function resolveEffectiveTaskMode(
  task: Pick<BotTask, "mode" | "wakeRequester">,
): BotTaskMode {
  if (task.mode !== undefined) return task.mode;
  return task.wakeRequester === false ? "handoff" : "collaborate";
}

export function detectDependencyCycle(
  tasks: ReadonlyArray<Pick<BotTask, "id" | "dependsOn">>,
  startId: string,
  directDeps: ReadonlyArray<string>,
): boolean {
  const depsById = new Map<string, ReadonlyArray<string>>();
  for (const task of tasks) {
    if (task.dependsOn !== undefined && task.dependsOn.length > 0) {
      depsById.set(task.id, task.dependsOn);
    }
  }
  const visited = new Set<string>();
  const stack = [...directDeps];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === startId) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    const next = depsById.get(current);
    if (next !== undefined) {
      for (const dep of next) stack.push(dep);
    }
  }
  return false;
}

export function formatUpstreamResultsBlock(
  upstreams: ReadonlyArray<{
    readonly task: BotTask;
    readonly doerName: string;
  }>,
): string {
  if (upstreams.length === 0) return "";
  const lines = ["前置依赖任务已完成，以下是上游交付结果供你继续推进："];
  for (const { task, doerName } of upstreams) {
    const summary = (task.result ?? "").trim() || "（无文字结果）";
    const clipped = summary.length > 1500 ? `${summary.slice(0, 1500)}…` : summary;
    lines.push(`- 「${task.title}」（id ${task.id}，执行者：${doerName}）：\n${clipped}`);
  }
  return lines.join("\n");
}

export function isSilentWakeReply(text: string): boolean {
  return text.trim().toLowerCase() === "[silent]";
}

const USER_MENTION_RE = /(?<![A-Za-z0-9_])@我(?![A-Za-z0-9_们])/;

/** Returns true when `text` explicitly mentions `@我` outside fenced/inline code and blockquotes. */
export function mentionsUserInText(text: string): boolean {
  if (!text.includes("@我")) return false;
  return USER_MENTION_RE.test(blankMarkdownCodeAndQuotes(text));
}

export function mergeUserMention(mentions: ReadonlyArray<string>, text: string): string[] {
  if (!mentionsUserInText(text) || mentions.includes("user")) return [...mentions];
  return [...mentions, "user"];
}

/** Blanks fenced/inline code and blockquote lines so `@Name` inside examples or quotes never wakes anyone. */
export function blankMarkdownCodeAndQuotes(text: string): string {
  if (!text.includes("@")) return text;
  const lines = text.split("\n");
  let fence: { char: "`" | "~"; len: number } | null = null;
  const maskedLines = lines.map((line) => {
    const trimmed = line.trimStart();
    const fenceMatch = /^(`{3,}|~{3,})(.*)$/.exec(trimmed);
    if (fence === null) {
      if (fenceMatch !== null) {
        const marker = fenceMatch[1]!;
        fence = { char: marker[0] as "`" | "~", len: marker.length };
        return " ".repeat(line.length);
      }
    } else {
      const closeRe = new RegExp(`^${fence.char}{${fence.len},}\\s*$`);
      if (closeRe.test(trimmed)) {
        fence = null;
      }
      return " ".repeat(line.length);
    }
    if (/^\s*>/.test(line)) {
      return " ".repeat(line.length);
    }
    // Blank inline code spans (`...`).
    return line.replace(/`+[^`\n]*`+/g, (match) => " ".repeat(match.length));
  });
  return maskedLines.join("\n");
}

/** Finds channel members explicitly `@`ed in a reply, ordered by first mention and excluding speaker/dispatched. */
export function findReplyMentionTargets(
  text: string,
  members: ReadonlyArray<BotAssistant>,
  speakerId: string,
  excludeIds: ReadonlySet<string>,
): ReadonlyArray<BotAssistant> {
  if (!text.includes("@")) return [];
  const masked = blankMarkdownCodeAndQuotes(text);
  const hits: Array<{ readonly assistant: BotAssistant; readonly index: number }> = [];
  for (const member of members) {
    if (member.id === speakerId || excludeIds.has(member.id)) continue;
    const tokens = [member.name.trim(), member.id.trim()].filter((token) => token !== "");
    let earliest = Infinity;
    for (const token of tokens) {
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(
        `(?:^|[\\s(（【\\["'“‘，。、：；！？])${`@${escaped}`}(?=$|[\\s)）】\\]"'”’.,，。、：；！？])`,
        "u",
      );
      const match = re.exec(masked);
      if (match !== null) {
        const atIndex = match.index + match[0].indexOf("@");
        if (atIndex < earliest) earliest = atIndex;
      }
    }
    if (earliest !== Infinity) {
      hits.push({ assistant: member, index: earliest });
    }
  }
  hits.sort((a, b) => a.index - b.index);
  return hits.map((item) => item.assistant);
}

export interface SettledTaskSummary {
  readonly task: BotTask;
  readonly doerName: string;
  readonly outcome: "done" | "failed" | "stopped";
  readonly excerpt: string;
}

export interface BlockedDownstreamSummary {
  readonly task: BotTask;
  readonly doerName: string;
  readonly reason: string;
}

export function formatRequesterWakeText(input: {
  readonly settled: ReadonlyArray<SettledTaskSummary>;
  readonly activeSiblings: ReadonlyArray<{
    readonly task: BotTask;
    readonly doerName: string;
  }>;
  readonly blockedDownstream?: ReadonlyArray<BlockedDownstreamSummary>;
  readonly nextDepth: number;
  readonly autoCloseEnabled?: boolean;
  readonly autoClosePrompt?: string;
  readonly needsYouPrompt?: string;
}): string {
  const lines: string[] = [
    input.settled.length === 1
      ? "你派出的任务刚刚结束了："
      : `你派出的 ${input.settled.length} 个任务刚刚结束了：`,
  ];
  for (const item of input.settled) {
    const statusLabel =
      item.outcome === "done" ? "已完成" : item.outcome === "stopped" ? "已停止" : "未完成";
    const modeLabel = resolveEffectiveTaskMode(item.task) === "handoff" ? "移交" : "协作";
    const summary = item.excerpt.trim() || "（没有留下文字结果）";
    lines.push(
      `- [${modeLabel}·${statusLabel}]「${item.task.title}」（id ${item.task.id}，执行者：${item.doerName}，话题 #${item.task.recordSeq}）：${summary}`,
    );
  }
  if (input.blockedDownstream !== undefined && input.blockedDownstream.length > 0) {
    lines.push("", "因上游未完成，以下等待前置的下游任务已自动中止（不会死等）：");
    for (const item of input.blockedDownstream) {
      lines.push(
        `- [已中止]「${item.task.title}」（id ${item.task.id}，执行者：${item.doerName}）：${item.reason}`,
      );
    }
  }
  if (input.activeSiblings.length > 0) {
    lines.push("", "同频道当前仍在进行的关联任务：");
    for (const sibling of input.activeSiblings) {
      const stateLabel =
        sibling.task.status === "waiting_dependency"
          ? "等待前置任务"
          : sibling.task.status === "queued"
            ? "排队中"
            : sibling.task.status === "waiting"
              ? "在等用户回答"
              : "进行中";
      lines.push(
        `- [${stateLabel}]「${sibling.task.title}」（id ${sibling.task.id}，执行者：${sibling.doerName}）`,
      );
    }
  }
  lines.push("");
  if (input.nextDepth >= MAX_FOLLOW_UP_DEPTH) {
    lines.push(
      `注意：本次自动接力已达到最大深度上限（${MAX_FOLLOW_UP_DEPTH} 轮），请不要继续自动派发新任务，直接向用户汇总当前进度与下一步建议。`,
    );
  } else {
    const autoCloseEnabled = input.autoCloseEnabled === true;
    const needsYouCriteria = input.needsYouPrompt?.trim() || DEFAULT_NEEDS_YOU_PROMPT;
    const autoCloseCriteria = input.autoClosePrompt?.trim() || DEFAULT_BRIEFING_AUTO_CLOSE_PROMPT;
    const settleGuidance = autoCloseEnabled
      ? `- 如果所有协作步骤均已结束，请按以下空间规则分流，再向用户汇总 1 条简明结论：\n  · 「需要你」判定标准（符合时调用 \`chat_archive_task(tasks: [...], needsYou: true, reason: "简短原因")\`；审批、授权与失败报错始终属于此类）：${needsYouCriteria}\n  · 自动收尾标准（仅当不需要人工介入且符合以下标准时，调用 \`chat_archive_task(tasks: [...], archived: true)\` 收尾；否则保留在「已完成」列表待用户确认）：${autoCloseCriteria}`
      : `- 如果所有协作步骤均已结束，请按以下「需要你」判定标准决定是否提醒用户处理（当前已关闭 Agent 自动收尾，不要调用 \`chat_archive_task(archived: true)\`，未标「需要你」的事项保留在「已完成」列表待用户手动收尾），再向用户汇总 1 条简明结论：\n  · 「需要你」判定标准（符合时调用 \`chat_archive_task(tasks: [...], needsYou: true, reason: "简短原因")\`；审批、授权与失败报错始终属于此类）：${needsYouCriteria}`;
    lines.push(
      "请根据以上结果决定下一步（各协作步骤进度已在主线流程卡内原地更新，无需机械复述单步原文）：",
      "- 如果工作流还有下一阶段：若继续由同一助手在当前话题推进（含失败后调整要求继续），必须调用 `chat_tell_task` 复用原任务会话；仅当需要换其他未在该话题建过会话的助手接力时，才调用 `chat_start_task` 继续推进，无需先发过渡寒暄；",
      "- 如果同频道还有其他关联任务在跑或等待前置、暂未到最终收口时机，请仅回复 `[silent]`；",
      settleGuidance,
    );
  }
  return lines.join("\n");
}
