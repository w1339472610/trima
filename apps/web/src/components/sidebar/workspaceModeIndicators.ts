import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed, threadWokeAt } from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { BotSnapshot } from "@t3tools/contracts";

import { usePrimaryEnvironmentId } from "../../state/environments";
import { useDelegatedUnderParent, useVisibleThreadShells } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useUiStateStore } from "../../uiStateStore";
import { useMessengerUiState } from "../messenger/messengerUiStore";
import { resolveThreadLastVisitedAt, useSnoozeWakeClock } from "../Sidebar.logic";

export type BotModeIndicator = "attention" | "unread" | null;
export type SessionsModeIndicator = "attention" | "failed" | "unread" | null;

const EMPTY_VISITED: Readonly<Record<string, string>> = {};
const EMPTY_SNOOZE_ITEMS: ReadonlyArray<{ readonly snoozedUntil?: string | null | undefined }> = [];

function isTaskSnoozed(
  task: Pick<BotSnapshot["tasks"][number], "id" | "snoozedUntil">,
  localSnoozedTasks: Readonly<Record<string, { readonly until: number }>>,
  nowMs: number,
): boolean {
  if (task.snoozedUntil !== undefined) {
    const serverUntil = Date.parse(task.snoozedUntil);
    if (!Number.isNaN(serverUntil) && serverUntil > nowMs) return true;
  }
  const localUntil = localSnoozedTasks[task.id]?.until;
  return localUntil !== undefined && localUntil > nowMs;
}

/**
 * Resolves the indicator dot for the Assistant (Bot/Board) icon when viewing Sessions.
 * Priority: attention (unread @mention, unanswered choice, or active needsYou task) > unread.
 */
export function resolveBotModeIndicator(
  snapshot: BotSnapshot | null,
  options: {
    readonly mutedRoomIds: ReadonlyArray<string>;
    readonly markedUnreadRoomIds: ReadonlyArray<string>;
    readonly snoozedTasks: Readonly<Record<string, { readonly until: number }>>;
    readonly nowMs: number;
  },
): BotModeIndicator {
  if (snapshot === null) return null;

  const readSeqByChannel = new Map<string, number>();
  for (const channel of snapshot.channels) {
    readSeqByChannel.set(channel.id, channel.readSeq ?? 0);
  }
  const mutedSet = new Set(options.mutedRoomIds);

  let hasUnread = false;

  for (const message of snapshot.messages) {
    if (message.by === "user") continue;
    if (message.card?.state === "working") continue;
    const isMuted = mutedSet.has(message.channelId);

    if (!isMuted && message.choice !== undefined && message.choice.answer === undefined) {
      return "attention";
    }

    const readSeq = readSeqByChannel.get(message.channelId) ?? 0;
    if (message.seq <= readSeq) continue;

    if (message.mentions.includes("user")) {
      return "attention";
    }
    if (!isMuted) {
      hasUnread = true;
    }
  }

  for (const task of snapshot.tasks) {
    if (task.archived === true || task.needsYou !== true) continue;
    if (!isTaskSnoozed(task, options.snoozedTasks, options.nowMs)) {
      return "attention";
    }
  }

  if (!hasUnread) {
    for (const roomId of options.markedUnreadRoomIds) {
      if (readSeqByChannel.has(roomId) && !mutedSet.has(roomId)) {
        hasUnread = true;
        break;
      }
    }
  }

  return hasUnread ? "unread" : null;
}

/**
 * Resolves the indicator dot for the Sessions icon when viewing Assistants (Bot/Board).
 * Priority: attention (input/approval/request/limited) > failed (unseen) > unread (unseen completion or woke).
 */
export function resolveSessionsModeIndicator(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  options: {
    readonly delegatedUnderParent: ReadonlySet<string>;
    readonly localLastVisitedAtById: Readonly<Record<string, string>>;
    readonly nowIso: string;
  },
): SessionsModeIndicator {
  const visibleThreads = filterVisibleThreadListThreads(threads, {
    delegatedUnderParent: options.delegatedUnderParent,
  });

  let hasFailed = false;
  let hasUnread = false;

  for (const thread of visibleThreads) {
    if (effectiveSnoozed(thread, { now: options.nowIso })) continue;

    const threadKey = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    const lastVisitedAt = resolveThreadLastVisitedAt(
      thread.lastVisitedAt,
      options.localLastVisitedAtById[threadKey],
    );
    const status = resolveThreadListRowStatus({ ...thread, lastVisitedAt });

    if (
      status === "input" ||
      status === "approval" ||
      status === "request" ||
      status === "limited"
    ) {
      return "attention";
    }

    if (status === "failed") {
      hasFailed = true;
      continue;
    }

    if (status === "ready") {
      if (hasUnseenCompletion({ ...thread, lastVisitedAt })) {
        hasUnread = true;
        continue;
      }
      const wokeAt = threadWokeAt(thread, { now: options.nowIso });
      if (
        wokeAt !== null &&
        thread.settledOverride !== "settled" &&
        (lastVisitedAt == null || Date.parse(lastVisitedAt) < Date.parse(wokeAt))
      ) {
        hasUnread = true;
      }
    }
  }

  if (hasFailed) return "failed";
  if (hasUnread) return "unread";
  return null;
}

export function useBotModeIndicator(enabled: boolean): BotModeIndicator {
  const environmentId = usePrimaryEnvironmentId();
  const live = useEnvironmentQuery(
    enabled && environmentId !== null
      ? serverEnvironment.botLive({ environmentId, input: {} })
      : null,
  );
  const ui = useMessengerUiState();
  const snoozeItems =
    enabled && live.data !== null
      ? live.data.tasks.flatMap((task) => {
          const items: Array<{ readonly snoozedUntil: string }> = [];
          if (task.snoozedUntil !== undefined) {
            items.push({ snoozedUntil: task.snoozedUntil });
          }
          const localUntil = ui.snoozedTasks[task.id]?.until;
          if (localUntil !== undefined && Number.isFinite(localUntil)) {
            items.push({ snoozedUntil: new Date(localUntil).toISOString() });
          }
          return items;
        })
      : EMPTY_SNOOZE_ITEMS;
  const nowMs = useSnoozeWakeClock(snoozeItems);

  if (!enabled) return null;
  return resolveBotModeIndicator(live.data, {
    mutedRoomIds: ui.mutedRoomIds,
    markedUnreadRoomIds: ui.markedUnreadRoomIds,
    snoozedTasks: ui.snoozedTasks,
    nowMs,
  });
}

export function useSessionsModeIndicator(enabled: boolean): SessionsModeIndicator {
  const threads = useVisibleThreadShells(enabled);
  const delegatedUnderParent = useDelegatedUnderParent();
  const localLastVisitedAtById = useUiStateStore((state) =>
    enabled ? state.threadLastVisitedAtById : EMPTY_VISITED,
  );
  const nowMs = useSnoozeWakeClock(enabled ? threads : EMPTY_SNOOZE_ITEMS);

  if (!enabled) return null;
  return resolveSessionsModeIndicator(threads, {
    delegatedUnderParent,
    localLastVisitedAtById,
    nowIso: new Date(nowMs).toISOString(),
  });
}
