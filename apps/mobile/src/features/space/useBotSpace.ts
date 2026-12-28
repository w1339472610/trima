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
import { useGT } from "gt-react-native";
import { useState } from "react";

import { useEnvironments } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { mergeEarlierMessages } from "./spaceModel";

interface CachedEarlierMessages {
  readonly channelId: string;
  readonly isTopic: boolean;
  readonly messages: ReadonlyArray<BotMessage>;
  readonly remaining: number;
}

export interface MobileBotSpace {
  readonly environmentId: EnvironmentId | null;
  readonly environmentLabel: string | null;
  readonly snapshot: BotSnapshot | null;
  readonly error: string | null;
  readonly isPending: boolean;
  readonly loadingEarlierChannelId: string | null;
  readonly refresh: () => void;
  readonly command: (input: BotCommand) => Promise<string | null>;
  readonly loadEarlierMessages: (
    input: BotEarlierMessagesInput,
  ) => Promise<BotEarlierMessagesResult | null>;
  readonly searchMessages: (
    input: BotSearchMessagesInput,
  ) => Promise<BotSearchMessagesResult | null>;
}

/** Resolves the environment backing the mobile Space view, preferring a connected environment. */
export function useSpaceEnvironmentId(requestedEnvironmentId?: EnvironmentId | null): {
  readonly environmentId: EnvironmentId | null;
  readonly environmentLabel: string | null;
} {
  const { environments } = useEnvironments();
  if (requestedEnvironmentId) {
    const requested = environments.find((env) => env.environmentId === requestedEnvironmentId);
    return {
      environmentId: requestedEnvironmentId,
      environmentLabel: requested?.label ?? null,
    };
  }
  const connected = environments.find((env) => env.connection.phase === "connected");
  const fallback = connected ?? environments[0] ?? null;
  return {
    environmentId: fallback?.environmentId ?? null,
    environmentLabel: fallback?.label ?? null,
  };
}

export function useBotSpace(requestedEnvironmentId?: EnvironmentId | null): MobileBotSpace {
  const gt = useGT();
  const { environmentId, environmentLabel } = useSpaceEnvironmentId(requestedEnvironmentId);
  const [earlierByKey, setEarlierByKey] = useState<Record<string, CachedEarlierMessages>>({});
  const [loadingEarlierChannelId, setLoadingEarlierChannelId] = useState<string | null>(null);

  const live = useEnvironmentQuery(
    environmentId === null ? null : serverEnvironment.botLive({ environmentId, input: {} }),
  );
  const runCommand = useAtomCommand(serverEnvironment.botCommand, {
    label: "bot space command",
    reportFailure: false,
  });
  const runEarlier = useAtomCommand(serverEnvironment.botEarlierMessages, {
    label: "load earlier space messages",
    reportFailure: false,
  });
  const runSearch = useAtomCommand(serverEnvironment.botSearchMessages, {
    label: "search space messages",
    reportFailure: false,
  });

  const command = async (input: BotCommand): Promise<string | null> => {
    if (environmentId === null) return gt`Not connected to an Trima server.`;
    const result = await runCommand({ environmentId, input });
    if (result._tag === "Success" || isAtomCommandInterrupted(result)) {
      if (input.type === "clearChannelHistory" || input.type === "deleteChannel") {
        setEarlierByKey((previous) => {
          const nextEntries = Object.entries(previous).filter(
            ([, entry]) => entry.channelId !== input.channelId,
          );
          if (nextEntries.length === Object.keys(previous).length) return previous;
          return Object.fromEntries(nextEntries);
        });
      }
      return null;
    }
    const failure = squashAtomCommandFailure(result);
    return failure instanceof Error ? failure.message : gt`Action failed. Try again.`;
  };

  const loadEarlierMessages = async (
    input: BotEarlierMessagesInput,
  ): Promise<BotEarlierMessagesResult | null> => {
    if (environmentId === null) return null;
    const cacheKey =
      input.thread !== undefined ? `${input.channelId}:topic:${input.thread}` : input.channelId;
    setLoadingEarlierChannelId(cacheKey);
    const result = await runEarlier({ environmentId, input }).finally(() => {
      setLoadingEarlierChannelId((current) => (current === cacheKey ? null : current));
    });
    if (result._tag !== "Success") return null;
    const fetched = result.value;
    setEarlierByKey((previous) => {
      const existing = previous[cacheKey]?.messages ?? [];
      const seen = new Set<number>();
      const merged: BotMessage[] = [];
      for (const message of [...fetched.messages, ...existing]) {
        if (seen.has(message.seq)) continue;
        seen.add(message.seq);
        merged.push(message);
      }
      merged.sort((left, right) => left.seq - right.seq);
      return {
        ...previous,
        [cacheKey]: {
          channelId: input.channelId,
          isTopic: input.thread !== undefined,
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
    return result._tag === "Success" ? result.value : null;
  };

  const snapshot = live.data === null ? null : mergeEarlierMessages(live.data, earlierByKey);

  return {
    environmentId,
    environmentLabel,
    snapshot,
    error: live.error,
    isPending: live.isPending,
    loadingEarlierChannelId,
    refresh: live.refresh,
    command,
    loadEarlierMessages,
    searchMessages,
  };
}
