import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import {
  effectiveSnoozed,
  hasUnseenRunFailure,
  isThreadWokeUnseen,
  threadWokeAt,
} from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { BotSnapshot } from "@t3tools/contracts";

import { useClientSettings } from "../../hooks/useSettings";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useDelegatedUnderParent, useVisibleThreadShells } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useUiStateStore } from "../../uiStateStore";
import { useMessengerUiState } from "../messenger/messengerUiStore";
import { resolveThreadLastVisitedAt, useSnoozeWakeClock } from "../Sidebar.logic";
import { filterSidebarBotThreads } from "./sidebarViewOptions";

export type BotModeIndicator = "attention" | "unread" | null;
export type SessionsModeIndicator = "attention" | "failed" | "unread" | null;

const EMPTY_VISITED: Readonly<Record<string, string>> = {};
const EMPTY_SNOOZE_ITEMS: ReadonlyArray<{ readonly snoozedUntil?: string | null | undefined }> = [];

/**
 * Resolves the indicator dot for the Assistant (Bot/Board) icon when viewing Sessions.
 * Only unread messages (or manually marked-unread rooms) trigger the dot, so it clears
 * completely when there are no unread messages.
 * Priority: attention (unread @mention or unread unanswered choice) > unread.
 */
export function resolveBotModeIndicator(
  snapshot: BotSnapshot | null,
  options: {
    readonly mutedRoomIds: ReadonlyArray<string>;
    readonly markedUnreadRoomIds: ReadonlyArray<string>;
    readonly solvedRoomIds?: ReadonlyArray<string>;
  },
): BotModeIndicator {
  if (snapshot === null) return null;

  const readSeqByChannel = new Map<string, number>();
  for (const channel of snapshot.channels) {
    readSeqByChannel.set(channel.id, channel.readSeq ?? 0);
  }
  const mutedSet = new Set(options.mutedRoomIds);
  const solvedSet = new Set(options.solvedRoomIds ?? []);

  let hasUnread = false;

  for (const message of snapshot.messages) {
    if (message.by === "user") continue;
    if (message.card?.state === "working") continue;
    const readSeq = readSeqByChannel.get(message.channelId);
    if (readSeq === undefined) continue;
    if (message.seq <= readSeq) continue;

    const isMuted = mutedSet.has(message.channelId);
    if (message.mentions.includes("user")) {
      return "attention";
    }
    if (!isMuted && message.choice !== undefined && message.choice.answer === undefined) {
      return "attention";
    }
    if (!isMuted) {
      hasUnread = true;
    }
  }

  if (!hasUnread) {
    for (const roomId of options.markedUnreadRoomIds) {
      if (readSeqByChannel.has(roomId) && !mutedSet.has(roomId) && !solvedSet.has(roomId)) {
        hasUnread = true;
        break;
      }
    }
  }

  return hasUnread ? "unread" : null;
}

/**
 * Resolves the indicator dot for the Sessions icon when viewing Assistants (Bot/Board).
 * Priority: attention (live input/approval/request, or unseen usage limit) > failed (unseen) > unread (unseen completion or woke).
 */
export function resolveSessionsModeIndicator(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  options: {
    readonly delegatedUnderParent: ReadonlySet<string>;
    readonly localLastVisitedAtById: Readonly<Record<string, string>>;
    readonly nowIso: string;
    readonly hideAssistantThreads?: boolean;
  },
): SessionsModeIndicator {
  const visibleThreads = filterSidebarBotThreads(
    filterVisibleThreadListThreads(threads, {
      delegatedUnderParent: options.delegatedUnderParent,
    }),
    options.hideAssistantThreads ?? false,
  );

  let hasFailed = false;
  let hasUnread = false;

  for (const thread of visibleThreads) {
    if (effectiveSnoozed(thread, { now: options.nowIso })) continue;
    if (thread.settledOverride === "settled") continue;

    const threadKey = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    const lastVisitedAt = resolveThreadLastVisitedAt(
      thread.lastVisitedAt,
      options.localLastVisitedAtById[threadKey],
    );
    const withVisit = { ...thread, lastVisitedAt };
    const status = resolveThreadListRowStatus(withVisit);

    if (status === "input" || status === "approval" || status === "request") {
      return "attention";
    }

    if (status === "limited") {
      if (hasUnseenRunFailure(withVisit)) {
        return "attention";
      }
      continue;
    }

    if (status === "failed") {
      if (hasUnseenRunFailure(withVisit)) {
        hasFailed = true;
      }
      continue;
    }

    if (status === "ready") {
      if (hasUnseenCompletion(withVisit)) {
        hasUnread = true;
        continue;
      }
      const wokeAt = threadWokeAt(thread, { now: options.nowIso });
      if (
        isThreadWokeUnseen({
          wokeAt,
          settled: false,
          lastVisitedAt,
          latestRunCompletedAt: thread.latestRun?.completedAt ?? null,
        })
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

  if (!enabled) return null;
  return resolveBotModeIndicator(live.data, {
    mutedRoomIds: ui.mutedRoomIds,
    markedUnreadRoomIds: ui.markedUnreadRoomIds,
    solvedRoomIds: ui.solvedRoomIds,
  });
}

export function useSessionsModeIndicator(enabled: boolean): SessionsModeIndicator {
  const threads = useVisibleThreadShells(enabled);
  const delegatedUnderParent = useDelegatedUnderParent();
  const hideAssistantThreads = useClientSettings((s) => s.hideAssistantThreads);
  const localLastVisitedAtById = useUiStateStore((state) =>
    enabled ? state.threadLastVisitedAtById : EMPTY_VISITED,
  );
  const nowMs = useSnoozeWakeClock(enabled ? threads : EMPTY_SNOOZE_ITEMS);

  if (!enabled) return null;
  return resolveSessionsModeIndicator(threads, {
    delegatedUnderParent,
    localLastVisitedAtById,
    nowIso: new Date(nowMs).toISOString(),
    hideAssistantThreads,
  });
}
