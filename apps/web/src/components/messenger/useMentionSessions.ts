import {
  type EnvironmentId,
  isDelegatedAppThread,
  isListedThreadLineage,
} from "@t3tools/contracts";

import { usePrimaryEnvironmentId } from "~/state/environments";
import { useQuietThreadShells } from "~/state/entities";

import type { MxSession } from "./messengerModel";

/** Enough to find one by name without reading the whole history. */
const MOST_RECENT = 30;

/**
 * The newest T3 sessions of the active (or primary) environment that someone can `@`: the same ones the
 * server resolves a `@会话[…]` to. The bot's own `bot:` threads are left out because the space
 * shows them as channels and topics; most of them carry no `botOrigin` to tell them by.
 */
export function useMentionSessions(
  enabled: boolean,
  overrideEnvironmentId?: EnvironmentId | null,
): ReadonlyArray<MxSession> {
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const environmentId =
    overrideEnvironmentId !== undefined ? overrideEnvironmentId : primaryEnvironmentId;
  const shells = useQuietThreadShells();
  if (!enabled || environmentId === null) return [];
  return shells
    .filter(
      (shell) =>
        shell.environmentId === environmentId &&
        shell.archivedAt === null &&
        shell.deletedAt === null &&
        !shell.id.startsWith("bot:") &&
        isListedThreadLineage(shell.lineage) &&
        !isDelegatedAppThread({
          lineage: shell.lineage,
          delegatedFrom: shell.delegatedFrom ?? undefined,
        }),
    )
    .toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, MOST_RECENT)
    .map((shell) => ({ threadId: shell.id, title: shell.title }));
}
