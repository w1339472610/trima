import {
  DEFAULT_AGENT_DOCK_PINNED_ENTRIES,
  DEFAULT_AGENT_DOCK_SCALE,
  DEFAULT_AGENT_DOCK_QUICK_CHAT_SCALE,
  DEFAULT_AGENT_DOCK_VERTICAL_RATIO,
  MAX_AGENT_DOCK_SCALE,
  MAX_AGENT_DOCK_QUICK_CHAT_SCALE,
  MAX_AGENT_DOCK_VERTICAL_RATIO,
  MIN_AGENT_DOCK_SCALE,
  MIN_AGENT_DOCK_QUICK_CHAT_SCALE,
  MIN_AGENT_DOCK_VERTICAL_RATIO,
  type AgentDockCompletedNotice,
  type AgentDockConfig,
  type AgentDockItem,
  type AgentDockItemKind,
  type AgentDockOverlayExtent,
  type AgentDockProjection,
  type AgentDockQuickMessage,
  type BotChannel,
  type BotMessage,
  type BotSnapshot,
  type ClientSettings,
} from "@t3tools/contracts";

export const AGENT_DOCK_EXTENT_SLACK_PX = 4;
const MAX_QUICK_MESSAGES = 14;
const CHANNEL_PIN_PREFIX = "channel:";

export type AgentDockExtentChange = "keep" | "grow" | "shrink";

export function classifyOverlayExtentChange(
  current: AgentDockOverlayExtent | null | undefined,
  next: AgentDockOverlayExtent | null,
  slackPx = AGENT_DOCK_EXTENT_SLACK_PX,
): AgentDockExtentChange {
  if (current === undefined) return "grow";
  if (current === null) return next === null ? "keep" : "shrink";
  if (next === null) return "grow";
  if (next.width > current.width || next.height > current.height) return "grow";
  return current.width - next.width <= slackPx && current.height - next.height <= slackPx
    ? "keep"
    : "shrink";
}

export function mergeGrownOverlayExtent(
  current: AgentDockOverlayExtent | null | undefined,
  next: AgentDockOverlayExtent | null,
): AgentDockOverlayExtent | null {
  if (!current || !next) return next;
  return {
    width: Math.max(current.width, next.width),
    height: Math.max(current.height, next.height),
  };
}

// BotAssistantId restricts assistant ids to [a-zA-Z0-9_-], so a "channel:" prefix never collides.
export function encodeAgentDockPinKey(kind: AgentDockItemKind, id: string): string {
  return kind === "channel" ? `${CHANNEL_PIN_PREFIX}${id}` : id;
}

export function decodeAgentDockPinKey(entry: string): {
  readonly kind: AgentDockItemKind;
  readonly id: string;
} {
  if (entry.startsWith(CHANNEL_PIN_PREFIX)) {
    return { kind: "channel", id: entry.slice(CHANNEL_PIN_PREFIX.length) };
  }
  return { kind: "assistant", id: entry };
}

export function agentDockItemKey(item: Pick<AgentDockItem, "kind" | "id">): string {
  return encodeAgentDockPinKey(item.kind, item.id);
}

function isGroupBotChannel(channel: BotChannel): boolean {
  return (channel.kind ?? "channel") === "channel";
}

export function clampAgentDockScale(scale: number): number {
  if (!Number.isFinite(scale)) return DEFAULT_AGENT_DOCK_SCALE;
  return Math.min(
    MAX_AGENT_DOCK_SCALE,
    Math.max(MIN_AGENT_DOCK_SCALE, Math.round(scale * 100) / 100),
  );
}

export function clampAgentDockQuickChatScale(scale: number): number {
  if (!Number.isFinite(scale)) return DEFAULT_AGENT_DOCK_QUICK_CHAT_SCALE;
  return Math.min(
    MAX_AGENT_DOCK_QUICK_CHAT_SCALE,
    Math.max(MIN_AGENT_DOCK_QUICK_CHAT_SCALE, Math.round(scale * 100) / 100),
  );
}

export function clampAgentDockVerticalRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_AGENT_DOCK_VERTICAL_RATIO;
  return Math.min(
    MAX_AGENT_DOCK_VERTICAL_RATIO,
    Math.max(MIN_AGENT_DOCK_VERTICAL_RATIO, Math.round(ratio * 1000) / 1000),
  );
}

function agentDockConfigFromClientSettings(settings: ClientSettings): AgentDockConfig {
  return {
    enabled: settings.agentDockEnabled,
    placement: settings.agentDockPlacement,
    displayId: settings.agentDockDisplayId,
    edge: settings.agentDockEdge,
    scale: clampAgentDockScale(settings.agentDockScale),
    quickChatScale: clampAgentDockQuickChatScale(settings.agentDockQuickChatScale),
    verticalRatio: clampAgentDockVerticalRatio(settings.agentDockVerticalRatio),
    autoHide: settings.agentDockAutoHide,
    showEdgeStrip: settings.agentDockShowEdgeStrip,
    showCompletedWork: settings.agentDockShowCompletedWork,
    showAgentsWithNewMessages: settings.agentDockShowAgentsWithNewMessages,
  };
}

export function pinnedAssistantsForEnvironment(
  settings: Pick<ClientSettings, "agentDockPinnedAssistantsByEnvironment">,
  environmentId: string | null,
): readonly string[] {
  if (!environmentId) return [];
  const configured = settings.agentDockPinnedAssistantsByEnvironment[environmentId];
  return configured !== undefined ? configured : DEFAULT_AGENT_DOCK_PINNED_ENTRIES;
}

function findDmChannel(
  channels: readonly BotChannel[],
  assistantId: string,
): BotChannel | undefined {
  return channels.find((channel) => channel.kind === "dm" && channel.assistantId === assistantId);
}

function isMessageWaiting(message: BotMessage): boolean {
  if (message.card?.waiting === true) return true;
  if (message.choice !== undefined && message.choice.answer === undefined) return true;
  return false;
}

function isMessageWorking(message: BotMessage): boolean {
  return message.card?.state === "working";
}

function toQuickMessage(message: BotMessage): AgentDockQuickMessage {
  return {
    seq: message.seq,
    by: message.by,
    text: message.text || message.card?.title || message.choice?.title || "",
    createdAt: message.createdAt,
    ...(isMessageWorking(message) ? { working: true } : {}),
    ...(isMessageWaiting(message) ? { waiting: true } : {}),
  };
}

export function buildAgentDockProjection(input: {
  readonly environmentId: string | null;
  readonly settings: ClientSettings;
  readonly snapshot: BotSnapshot | null;
  readonly completedNotices: readonly AgentDockCompletedNotice[];
  readonly theme: "light" | "dark";
}): AgentDockProjection {
  const config = agentDockConfigFromClientSettings(input.settings);
  const snapshot = input.snapshot;
  if (!snapshot) {
    return {
      environmentId: input.environmentId,
      settings: config,
      items: [],
      allAssistants: [],
      allChannels: [],
      hasWaiting: false,
      completedNotices: config.showCompletedWork ? input.completedNotices : [],
      snapshot: null,
      theme: input.theme,
    };
  }

  const pinnedEntries = pinnedAssistantsForEnvironment(input.settings, input.environmentId);

  const assistantById = new Map(snapshot.assistants.map((assistant) => [assistant.id, assistant]));
  const allAssistants = snapshot.assistants.map((assistant) => ({
    id: assistant.id,
    name: assistant.name,
    tagline: assistant.tagline,
  }));

  const groupChannels = snapshot.channels.filter(isGroupBotChannel);
  const channelById = new Map(groupChannels.map((channel) => [channel.id, channel]));
  const allChannels = groupChannels.map((channel) => ({
    id: channel.id,
    name: channel.name,
    memberCount:
      channel.memberIds !== undefined
        ? channel.memberIds.filter((id) => assistantById.has(id)).length
        : snapshot.assistants.length,
  }));

  const messagesByChannel = new Map<string, BotMessage[]>();
  for (const message of snapshot.messages) {
    if (message.thread !== undefined) continue;
    let bucket = messagesByChannel.get(message.channelId);
    if (!bucket) {
      bucket = [];
      messagesByChannel.set(message.channelId, bucket);
    }
    bucket.push(message);
  }

  const workingAssistantIds = new Set<string>();
  const waitingAssistantIds = new Set<string>();
  const workingChannelIds = new Set<string>();
  const waitingChannelIds = new Set<string>();
  for (const task of snapshot.tasks) {
    if (task.status === "running") {
      workingAssistantIds.add(task.doerId);
      workingChannelIds.add(task.channelId);
    }
    if (task.status === "waiting") {
      waitingAssistantIds.add(task.doerId);
      waitingChannelIds.add(task.channelId);
    }
  }
  for (const message of snapshot.messages) {
    if (isMessageWorking(message)) {
      workingAssistantIds.add(message.by);
      workingChannelIds.add(message.channelId);
    }
    if (isMessageWaiting(message)) {
      waitingAssistantIds.add(message.by);
      waitingChannelIds.add(message.channelId);
    }
  }

  const buildAssistantItem = (assistantId: string, pinned: boolean): AgentDockItem | null => {
    const assistant = assistantById.get(assistantId);
    if (!assistant) return null;
    const dm = findDmChannel(snapshot.channels, assistant.id);
    const channelMessages = dm ? (messagesByChannel.get(dm.id) ?? []) : [];
    const readSeq = dm?.readSeq ?? 0;
    const unreadCount = dm
      ? channelMessages.filter((message) => message.by !== "user" && message.seq > readSeq).length
      : 0;
    const recentMessages = channelMessages.slice(-MAX_QUICK_MESSAGES).map(toQuickMessage);

    return {
      kind: "assistant",
      id: assistant.id,
      name: assistant.name,
      tagline: assistant.tagline,
      pinned,
      working: workingAssistantIds.has(assistant.id),
      waiting: waitingAssistantIds.has(assistant.id),
      unreadCount,
      channelId: dm?.id ?? null,
      recentMessages,
    };
  };

  const buildChannelItem = (channelId: string, pinned: boolean): AgentDockItem | null => {
    const channel = channelById.get(channelId);
    if (!channel) return null;
    const channelMessages = messagesByChannel.get(channel.id) ?? [];
    const readSeq = channel.readSeq ?? 0;
    const unreadCount = channelMessages.filter(
      (message) => message.by !== "user" && message.seq > readSeq,
    ).length;
    const recentMessages = channelMessages.slice(-MAX_QUICK_MESSAGES).map(toQuickMessage);

    return {
      kind: "channel",
      id: channel.id,
      name: channel.name,
      tagline: "",
      pinned,
      working: workingChannelIds.has(channel.id),
      waiting: waitingChannelIds.has(channel.id),
      unreadCount,
      channelId: channel.id,
      recentMessages,
    };
  };

  const items: AgentDockItem[] = [];
  const includedKeys = new Set<string>();

  for (const rawPin of pinnedEntries) {
    const { kind, id } = decodeAgentDockPinKey(rawPin);
    const key = encodeAgentDockPinKey(kind, id);
    if (includedKeys.has(key)) continue;
    const item = kind === "channel" ? buildChannelItem(id, true) : buildAssistantItem(id, true);
    if (item) {
      items.push(item);
      includedKeys.add(key);
    }
  }

  if (config.showAgentsWithNewMessages) {
    for (const assistant of snapshot.assistants) {
      const key = encodeAgentDockPinKey("assistant", assistant.id);
      if (includedKeys.has(key)) continue;
      const item = buildAssistantItem(assistant.id, false);
      if (item && (item.unreadCount > 0 || item.waiting)) {
        items.push(item);
        includedKeys.add(key);
      }
    }
    for (const channel of groupChannels) {
      const key = encodeAgentDockPinKey("channel", channel.id);
      if (includedKeys.has(key)) continue;
      const item = buildChannelItem(channel.id, false);
      if (item && (item.unreadCount > 0 || item.waiting)) {
        items.push(item);
        includedKeys.add(key);
      }
    }
  }

  const hasWaiting =
    waitingAssistantIds.size > 0 ||
    waitingChannelIds.size > 0 ||
    items.some((item) => item.waiting);

  return {
    environmentId: input.environmentId,
    settings: config,
    items,
    allAssistants,
    allChannels,
    hasWaiting,
    completedNotices: config.showCompletedWork ? input.completedNotices : [],
    snapshot,
    theme: input.theme,
  };
}

export function detectNewCompletedNotices(input: {
  readonly previous: BotSnapshot | null;
  readonly current: BotSnapshot;
}): readonly AgentDockCompletedNotice[] {
  if (!input.previous) return [];

  const assistantNames = new Map(
    input.current.assistants.map((assistant) => [assistant.id, assistant.name]),
  );
  const previousTaskStatus = new Map(input.previous.tasks.map((task) => [task.id, task.status]));
  const previousInboxIds = new Set(input.previous.inbox.map((item) => item.id));

  const notices: AgentDockCompletedNotice[] = [];
  const coveredTaskIds = new Set<string>();

  for (const item of input.current.inbox) {
    if (previousInboxIds.has(item.id) || item.state !== "pending") continue;
    const task = input.current.tasks.find((candidate) => candidate.id === item.taskId);
    const assistantId = task?.doerId ?? "lead";
    notices.push({
      id: `inbox:${item.id}`,
      assistantId,
      assistantName: assistantNames.get(assistantId) ?? assistantId,
      title: item.title,
      excerpt: item.excerpt,
      channelId: item.channelId,
      taskId: item.taskId,
      completedAt: item.createdAt,
    });
    coveredTaskIds.add(item.taskId);
  }

  for (const task of input.current.tasks) {
    if (coveredTaskIds.has(task.id)) continue;
    const prev = previousTaskStatus.get(task.id);
    if (prev !== undefined && prev !== "done" && task.status === "done") {
      notices.push({
        id: `task:${task.id}`,
        assistantId: task.doerId,
        assistantName: assistantNames.get(task.doerId) ?? task.doerId,
        title: task.title,
        excerpt: task.result?.trim().slice(0, 140) || "",
        channelId: task.channelId,
        taskId: task.id,
        completedAt: task.endedAt ?? new Date().toISOString(),
      });
    }
  }

  return notices;
}
