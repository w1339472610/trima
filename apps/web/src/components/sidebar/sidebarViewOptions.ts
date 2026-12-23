export interface SidebarBotThread {
  readonly id: string;
  readonly botOrigin?: { readonly assistantId: string } | null | undefined;
}

/** Threads from before `botOrigin` are known to be a bot's only by the id the bot layer gave them. */
export function resolveThreadBotAssistantId(thread: SidebarBotThread): string | null {
  if (thread.botOrigin?.assistantId) return thread.botOrigin.assistantId;
  if (thread.id.startsWith("bot:task:")) return "dev";
  if (thread.id.startsWith("bot:")) {
    return thread.id.split(":").at(-1) || null;
  }
  return null;
}

/** Keeps only threads with no assistant behind them when `hideAssistantThreads` is enabled. */
export function filterSidebarBotThreads<T extends SidebarBotThread>(
  threads: readonly T[],
  hideAssistantThreads: boolean,
): readonly T[] {
  if (!hideAssistantThreads) return threads;
  return threads.filter((thread) => resolveThreadBotAssistantId(thread) === null);
}
