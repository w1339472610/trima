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
  const lines = [
    "Upstream dependency tasks are complete. Here are their deliverables for you to continue:",
  ];
  for (const { task, doerName } of upstreams) {
    const summary = (task.result ?? "").trim() || "(no text result)";
    const clipped = summary.length > 1500 ? `${summary.slice(0, 1500)}…` : summary;
    lines.push(`- "${task.title}" (id ${task.id}, assignee: ${doerName}):\n${clipped}`);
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
      ? "A task you dispatched has just settled:"
      : `${input.settled.length} tasks you dispatched have just settled:`,
  ];
  for (const item of input.settled) {
    const statusLabel =
      item.outcome === "done" ? "done" : item.outcome === "stopped" ? "stopped" : "failed";
    const modeLabel = resolveEffectiveTaskMode(item.task) === "handoff" ? "handoff" : "collaborate";
    const summary = item.excerpt.trim() || "(no text result)";
    lines.push(
      `- [${modeLabel} · ${statusLabel}] "${item.task.title}" (id ${item.task.id}, assignee: ${item.doerName}, topic #${item.task.recordSeq}): ${summary}`,
    );
  }
  if (input.blockedDownstream !== undefined && input.blockedDownstream.length > 0) {
    lines.push(
      "",
      "Because an upstream task did not complete, the following dependent downstream tasks were automatically aborted (so they will not wait indefinitely):",
    );
    for (const item of input.blockedDownstream) {
      lines.push(
        `- [aborted] "${item.task.title}" (id ${item.task.id}, assignee: ${item.doerName}): ${item.reason}`,
      );
    }
  }
  if (input.activeSiblings.length > 0) {
    lines.push("", "Related tasks still active in the same channel:");
    for (const sibling of input.activeSiblings) {
      const stateLabel =
        sibling.task.status === "waiting_dependency"
          ? "waiting on dependency"
          : sibling.task.status === "queued"
            ? "queued"
            : sibling.task.status === "waiting"
              ? "waiting on user"
              : "in progress";
      lines.push(
        `- [${stateLabel}] "${sibling.task.title}" (id ${sibling.task.id}, assignee: ${sibling.doerName})`,
      );
    }
  }
  lines.push("");
  if (input.nextDepth >= MAX_FOLLOW_UP_DEPTH) {
    lines.push(
      `Note: automatic handoff has reached the maximum depth (${MAX_FOLLOW_UP_DEPTH} rounds). Do not automatically dispatch new tasks; summarize current progress and next steps directly for the user.`,
    );
  } else {
    const autoCloseEnabled = input.autoCloseEnabled === true;
    const needsYouCriteria = input.needsYouPrompt?.trim() || DEFAULT_NEEDS_YOU_PROMPT;
    const autoCloseCriteria = input.autoClosePrompt?.trim() || DEFAULT_BRIEFING_AUTO_CLOSE_PROMPT;
    const settleGuidance = autoCloseEnabled
      ? `- If all collaboration steps are finished, triage according to the space rules below, then send 1 concise summary to the user:\n  · "Needs you" criteria (when matched, call \`chat_archive_task(tasks: [...], needsYou: true, reason: "short reason")\`; approvals, authorization, and failures always match): ${needsYouCriteria}\n  · Auto-close criteria (only when no human intervention is needed and matched below, call \`chat_archive_task(tasks: [...], archived: true)\`; otherwise leave in the Completed list for user confirmation): ${autoCloseCriteria}`
      : `- If all collaboration steps are finished, decide whether to alert the user per the "Needs you" criteria below (agent auto-close is currently disabled; do not call \`chat_archive_task(archived: true)\`; leave non-"Needs you" matters in the Completed list for the user to archive manually), then send 1 concise summary to the user:\n  · "Needs you" criteria (when matched, call \`chat_archive_task(tasks: [...], needsYou: true, reason: "short reason")\`; approvals, authorization, and failures always match): ${needsYouCriteria}`;
    lines.push(
      "Decide the next step based on the results above (each step's progress is already updated in place in the main timeline card; no need to mechanically repeat raw step output):",
      "- If the workflow has another stage: to have the same assistant continue in the current topic (including retrying with adjusted instructions after failure), you must call `chat_tell_task` to reuse its session; only call `chat_start_task` when handing off to a new assistant not yet in this topic, without filler preamble;",
      "- If related tasks in the same channel are still running or waiting on dependencies and it is not yet time to wrap up, reply only `[silent]`;",
      settleGuidance,
    );
  }
  return lines.join("\n");
}
