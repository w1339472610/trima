import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type {
  BotCommand,
  BotEarlierMessagesInput,
  BotEarlierMessagesResult,
  BotMessage,
  BotSearchMessagesInput,
  BotSearchMessagesResult,
  BotSnapshot,
  EnvironmentId,
} from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { useState } from "react";

import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

const multiBotLiveAtom = environmentAtomList("messenger-multi-bot-live", (environmentId) =>
  serverEnvironment.botLive({ environmentId, input: {} }),
);

/** Subscribes to live bot snapshots for all provided connected environment IDs. */
export function useMultiBotSnapshots(
  environmentIds: ReadonlyArray<EnvironmentId>,
  enabled: boolean,
): ReadonlyMap<EnvironmentId, BotSnapshot> {
  const key = enabled ? environmentIdsKey(environmentIds) : "";
  const results = useAtomValue(multiBotLiveAtom(key));
  const map = new Map<EnvironmentId, BotSnapshot>();
  if (!enabled) return map;
  for (let i = 0; i < environmentIds.length; i += 1) {
    const envId = environmentIds[i];
    const result = results[i];
    if (envId !== undefined && result !== undefined && AsyncResult.isSuccess(result)) {
      map.set(envId, result.value);
    }
  }
  return map;
}

interface CachedEarlierMessages {
  readonly messages: ReadonlyArray<BotMessage>;
  readonly remaining: number;
}

export interface BotSpaceConnection {
  /** The space as the server has it now; null before the first snapshot arrives. */
  readonly snapshot: BotSnapshot | null;
  /** Why nothing arrived, when the server reported an error. */
  readonly error: string | null;
  /** Sends a change to the server; resolves to an error message or null. */
  readonly command: (input: BotCommand) => Promise<string | null>;
  /** Sends a change to the server and also returns the updated snapshot on success. */
  readonly commandWithSnapshot?: (input: BotCommand) => Promise<{
    readonly snapshot: BotSnapshot | null;
    readonly error: string | null;
  }>;
  /** Loads an older page of messages for a channel from the server beyond the live snapshot cap. */
  readonly loadEarlierMessages?: (
    input: BotEarlierMessagesInput,
  ) => Promise<BotEarlierMessagesResult | null>;
  /** Searches chat history across all stored messages on the server (including beyond the snapshot cap). */
  readonly searchMessages?: (
    input: BotSearchMessagesInput,
  ) => Promise<BotSearchMessagesResult | null>;
  /** Channel id currently fetching an older page from the server, if any. */
  readonly loadingEarlierChannelId?: string | null;
}

function mergeSnapshotWithEarlier(
  snapshot: BotSnapshot,
  environmentId: string | null,
  earlierByKey: Readonly<Record<string, CachedEarlierMessages>>,
): BotSnapshot {
  if (environmentId === null) return snapshot;
  const prefix = `${environmentId}:`;
  const entries = Object.entries(earlierByKey).filter(([key]) => key.startsWith(prefix));
  if (entries.length === 0) return snapshot;

  const activeChannels = new Set<string>();
  for (const msg of snapshot.messages) {
    activeChannels.add(msg.channelId);
  }
  if (snapshot.olderMessageCounts !== undefined) {
    for (const [channelId, count] of Object.entries(snapshot.olderMessageCounts)) {
      if (count > 0) activeChannels.add(channelId);
    }
  }
  const activeEntries = entries.filter(([key]) => activeChannels.has(key.slice(prefix.length)));
  if (activeEntries.length === 0) return snapshot;

  const seen = new Set<string>();
  const merged: BotMessage[] = [];
  for (const [, entry] of activeEntries) {
    for (const msg of entry.messages) {
      const id = `${msg.channelId}:${msg.seq}`;
      if (seen.has(id)) continue;
      seen.add(id);
      merged.push(msg);
    }
  }
  for (const msg of snapshot.messages) {
    const id = `${msg.channelId}:${msg.seq}`;
    if (seen.has(id)) continue;
    seen.add(id);
    merged.push(msg);
  }
  merged.sort((a, b) => a.seq - b.seq);

  const nextCounts: Record<string, number> = { ...snapshot.olderMessageCounts };
  for (const [key, entry] of activeEntries) {
    const channelId = key.slice(prefix.length);
    if (entry.remaining > 0) {
      nextCounts[channelId] = entry.remaining;
    } else {
      delete nextCounts[channelId];
    }
  }

  return {
    ...snapshot,
    messages: merged,
    ...(Object.keys(nextCounts).length > 0 ? { olderMessageCounts: nextCounts } : {}),
  };
}

/** Subscribes to the live bot snapshot and dispatches bot commands on the active (or primary) environment. */
export function useBotSpace(
  enabled: boolean,
  overrideEnvironmentId?: EnvironmentId | null,
): BotSpaceConnection {
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const environmentId =
    overrideEnvironmentId !== undefined ? overrideEnvironmentId : primaryEnvironmentId;
  const [earlierByKey, setEarlierByKey] = useState<Record<string, CachedEarlierMessages>>({});
  const [loadingEarlierChannelId, setLoadingEarlierChannelId] = useState<string | null>(null);
  const live = useEnvironmentQuery(
    environmentId === null || !enabled
      ? null
      : serverEnvironment.botLive({ environmentId, input: {} }),
  );
  const run = useAtomCommand(serverEnvironment.botCommand, {
    label: "bot space change",
    reportFailure: false,
  });
  const runEarlier = useAtomCommand(serverEnvironment.botEarlierMessages, {
    label: "load earlier bot messages",
    reportFailure: false,
  });
  const runSearch = useAtomCommand(serverEnvironment.botSearchMessages, {
    label: "search bot messages",
    reportFailure: false,
  });

  const commandWithSnapshot = async (
    input: BotCommand,
  ): Promise<{ readonly snapshot: BotSnapshot | null; readonly error: string | null }> => {
    if (environmentId === null) {
      return { snapshot: null, error: "还没连上服务，稍等一下再试。" };
    }
    const result = await run({ environmentId, input });
    if (result._tag === "Success") {
      if (input.type === "clearChannelHistory" || input.type === "deleteChannel") {
        const cacheKey = `${environmentId}:${input.channelId}`;
        setEarlierByKey((prev) => {
          if (!(cacheKey in prev)) return prev;
          const next = { ...prev };
          delete next[cacheKey];
          return next;
        });
      }
      return { snapshot: result.value, error: null };
    }
    if (isAtomCommandInterrupted(result)) {
      return { snapshot: null, error: null };
    }
    const failure = squashAtomCommandFailure(result);
    return {
      snapshot: null,
      error: failure instanceof Error ? failure.message : "没有改成，再试一次。",
    };
  };

  const command = async (input: BotCommand): Promise<string | null> => {
    const { error } = await commandWithSnapshot(input);
    return error;
  };

  const loadEarlierMessages = async (
    input: BotEarlierMessagesInput,
  ): Promise<BotEarlierMessagesResult | null> => {
    if (environmentId === null) return null;
    setLoadingEarlierChannelId(input.channelId);
    const result = await runEarlier({ environmentId, input });
    setLoadingEarlierChannelId((current) => (current === input.channelId ? null : current));
    if (result._tag !== "Success") return null;
    const fetched = result.value;
    const cacheKey = `${environmentId}:${input.channelId}`;
    setEarlierByKey((prev) => {
      const existing = prev[cacheKey]?.messages ?? [];
      const seen = new Set<number>();
      const merged: BotMessage[] = [];
      for (const msg of [...fetched.messages, ...existing]) {
        if (seen.has(msg.seq)) continue;
        seen.add(msg.seq);
        merged.push(msg);
      }
      merged.sort((a, b) => a.seq - b.seq);
      return {
        ...prev,
        [cacheKey]: {
          messages: merged,
          remaining: fetched.remaining,
        },
      };
    });
    return fetched;
  };

  const searchMessages = async (
    input: BotSearchMessagesInput,
  ): Promise<BotSearchMessagesResult | null> => {
    if (environmentId === null) return null;
    const result = await runSearch({ environmentId, input });
    if (result._tag !== "Success") return null;
    return result.value;
  };

  const snapshot =
    live.data === null ? null : mergeSnapshotWithEarlier(live.data, environmentId, earlierByKey);

  return {
    snapshot,
    error: live.error,
    command,
    commandWithSnapshot,
    loadEarlierMessages,
    searchMessages,
    loadingEarlierChannelId,
  };
}
