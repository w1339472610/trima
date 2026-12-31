import {
  isRemoteAssistantId,
  type BotAssistantProposal,
  type BotAvatarEyes,
  BotAvatarShape,
  BotChannel,
  BotChannelAvatar,
  BotChannelDoc,
  BotChoiceCard,
  BotDigestCard,
  BotFileRef,
  BotForwardedBundle,
  BotMessage,
  BotProcessItem,
  BotRemotePeerState,
  BotSnapshot,
  BotTask,
  BotWorkStep,
  ChatAttachment,
  EnvironmentId,
} from "@t3tools/contracts";
import { BOT_REF_KEYWORDS, botRefKey, botRefTitle } from "@t3tools/shared/botMentions";

import { defaultChannelInk } from "./botLook";

export type SpaceRoomStatus = "working" | "waiting" | "idle";

/** What a room shows as its avatar, resolved the same way as the desktop room face. */
export type SpaceRoomAvatar =
  | { readonly kind: "face"; readonly face: SpaceGroupFace }
  | { readonly kind: "cluster"; readonly faces: readonly SpaceGroupFace[] }
  | { readonly kind: "image"; readonly image: string }
  | { readonly kind: "emoji"; readonly emoji: string; readonly ink: string }
  | {
      readonly kind: "glyph";
      readonly label: string;
      readonly ink: string | null;
      readonly toneKey: string;
    }
  | { readonly kind: "hash" };

export interface SpaceGroupFace {
  readonly id: string;
  readonly avatarShape?: BotAvatarShape | null;
  readonly avatarInk?: string | null;
  readonly avatarEyes?: BotAvatarEyes | null;
  readonly avatarEmoji?: string | null;
  readonly avatarImage?: string | null;
}

export interface SpaceResolvedAssistant {
  readonly id: string;
  readonly name: string;
  readonly tagline: string;
  readonly avatarShape: BotAvatarShape | null;
  readonly avatarInk: string | null;
  readonly avatarEyes: BotAvatarEyes | null;
  readonly avatarEmoji: string | null;
  readonly avatarImage: string | null;
  readonly isRemote: boolean;
  readonly environmentId: EnvironmentId | null;
  readonly environmentLabel: string | null;
  readonly peerStatus: BotRemotePeerState | null;
  readonly canDispatch: boolean;
  readonly departed: boolean;
}

export interface SpaceRoomItem {
  readonly id: string;
  readonly kind: "dm" | "channel";
  readonly title: string;
  readonly assistantId: string | null;
  readonly avatar: SpaceRoomAvatar;
  readonly status: SpaceRoomStatus;
  readonly preview: string;
  readonly lastAtMs: number;
  readonly unread: number;
  readonly unreadMentions: number;
  readonly activeTaskCount: number;
  readonly needsYouCount: number;
  readonly memberCount: number;
  readonly hasDocs: boolean;
  readonly docCount: number;
  readonly temporary: boolean;
  readonly pinned: boolean;
  readonly pinnedAtMs: number;
  readonly muted: boolean;
  readonly flagged: boolean;
  readonly notice: string | null;
  readonly remotePeerId: string | null;
  readonly remotePeerLabel: string | null;
  readonly assistantDeparted: boolean;
}

export interface SpaceRoomShelves {
  readonly active: readonly SpaceRoomItem[];
  readonly all: readonly SpaceRoomItem[];
}

export type SpaceTopicStatus = "working" | "waiting" | "queued" | "done" | "failed" | "idle";

export interface SpaceTopicSummary {
  readonly key: string;
  readonly channelId: string;
  readonly channelTitle: string;
  readonly channelKind: "dm" | "channel";
  readonly rootSeq: number;
  readonly title: string;
  readonly taskId: string | null;
  readonly threadId: string | null;
  readonly threadEnvironmentId: string | null;
  readonly replyCount: number;
  readonly participants: readonly SpaceGroupFace[];
  readonly starterFace: SpaceGroupFace;
  readonly starterName: string;
  readonly latestPreview: string;
  readonly latestAtMs: number;
  readonly unreadCount: number;
  readonly mentionsUser: boolean;
  readonly status: SpaceTopicStatus;
  readonly needsYou: boolean;
  readonly needsYouReason: string | null;
  readonly subscribed: boolean;
  readonly archived: boolean;
  readonly forked: boolean;
}

export interface SpaceReplyPreview {
  readonly seq: number;
  readonly senderName: string;
  readonly excerpt: string;
}

export interface SpaceMessageItem {
  readonly seq: number;
  readonly channelId: string;
  readonly isUser: boolean;
  readonly senderId: string;
  readonly senderName: string;
  readonly senderShape: BotAvatarShape | null;
  readonly senderColor: string | null;
  readonly senderEyes: BotAvatarEyes | null;
  readonly senderImage?: string | null;
  readonly senderEmoji?: string | null;
  readonly senderIsRemote: boolean;
  readonly senderPeerLabel: string | null;
  readonly senderDeparted: boolean;
  readonly text: string;
  readonly mentionsUser: boolean;
  readonly createdAtMs: number;
  readonly working: boolean;
  readonly waiting: boolean;
  readonly queued: boolean;
  readonly failed: boolean;
  readonly statusText: string | null;
  readonly tookMs: number | null;
  readonly process: readonly BotProcessItem[];
  readonly replyTo: SpaceReplyPreview | null;
  readonly forwardedBundle: BotForwardedBundle | null;
  readonly digest: BotDigestCard | null;
  readonly attachments: readonly ChatAttachment[];
  readonly files: readonly BotFileRef[];
  readonly fromSession: string | null;
  readonly task: {
    readonly id: string;
    readonly title: string;
    readonly routeLabel: string;
    readonly status: BotTask["status"];
    readonly archived: boolean;
    readonly stepIndex: number | null;
    readonly stepTotal: number | null;
    readonly stepLabel: string | null;
    readonly threadId: string | null;
    readonly lastTrailText: string | null;
  } | null;
  readonly topic: SpaceTopicSummary | null;
  readonly choice: BotChoiceCard | null;
  readonly assistantProposal: BotAssistantProposal | null;
  readonly reactions: NonNullable<BotMessage["reacts"]>;
  readonly topicRefs: ReadonlyArray<{
    readonly channelId: string;
    readonly recordSeq: number;
    readonly title: string;
    readonly threadId: string | null;
  }>;
}

export interface SpaceFocusEntry {
  readonly id: string;
  readonly kind: "topic" | "choice" | "proposal";
  readonly title: string;
  readonly subtitle: string;
  readonly status: "waiting" | "running" | "queued" | "done" | "failed";
  readonly rootSeq: number;
  readonly taskId: string | null;
  readonly threadId: string | null;
  readonly face: SpaceGroupFace;
  readonly progressRatio: number | null;
  readonly updatedAtMs: number;
}

export interface SpaceRoomFocus {
  readonly needsYou: readonly SpaceFocusEntry[];
  readonly active: readonly SpaceFocusEntry[];
  readonly completed: readonly SpaceFocusEntry[];
  readonly settledCount: number;
  readonly notice: string | null;
  readonly docs: readonly BotChannelDoc[];
}

function parseTimeMs(iso: string | undefined): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatSpaceWorkStep(step: BotWorkStep): string {
  if (step.k === "subagent") {
    const label = step.target ? `子代理 ${step.target}` : "子代理";
    return step.driver ? `${label} (${step.driver})` : label;
  }
  return step.target ? `${step.k} ${step.target}` : step.k;
}

function summarizeText(raw: string, maxLen = 110): string {
  const collapsed = raw
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}\s+|[-*+]\s+|>\s+)/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  return collapsed.length > maxLen ? `${collapsed.slice(0, maxLen - 1)}…` : collapsed;
}

export function resolveChannelKind(channel: BotChannel): "dm" | "channel" {
  return channel.kind === "dm" || channel.assistantId !== undefined ? "dm" : "channel";
}

export function buildSpaceAssistantLookup(
  snapshot: BotSnapshot,
): Map<string, SpaceResolvedAssistant> {
  const map = new Map<string, SpaceResolvedAssistant>();
  for (const assistant of snapshot.assistants) {
    map.set(assistant.id, {
      id: assistant.id,
      name: assistant.name,
      tagline: assistant.tagline,
      avatarShape: assistant.avatarShape ?? null,
      avatarInk: assistant.avatarInk ?? null,
      avatarEyes: assistant.avatarEyes ?? null,
      avatarEmoji: assistant.avatarEmoji ?? null,
      avatarImage: assistant.avatarImage ?? null,
      isRemote: false,
      environmentId: null,
      environmentLabel: null,
      peerStatus: null,
      canDispatch: assistant.canDispatch,
      departed: false,
    });
  }
  for (const remote of snapshot.remoteAssistants ?? []) {
    map.set(remote.id, {
      id: remote.id,
      name: remote.name,
      tagline: remote.tagline,
      avatarShape: remote.avatarShape ?? null,
      avatarInk: remote.avatarInk ?? null,
      avatarEyes: remote.avatarEyes ?? null,
      avatarEmoji: remote.avatarEmoji ?? null,
      avatarImage: remote.avatarImage ?? null,
      isRemote: true,
      environmentId: remote.environmentId,
      environmentLabel: remote.environmentLabel,
      peerStatus: remote.status,
      canDispatch: remote.canDispatch,
      departed: false,
    });
  }
  for (const former of snapshot.formerAssistants ?? []) {
    if (map.has(former.id)) continue;
    map.set(former.id, {
      id: former.id,
      name: former.name,
      tagline: former.tagline ?? "",
      avatarShape: former.avatarShape ?? null,
      avatarInk: former.avatarInk ?? null,
      avatarEyes: former.avatarEyes ?? null,
      avatarEmoji: former.avatarEmoji ?? null,
      avatarImage: former.avatarImage ?? null,
      isRemote: false,
      environmentId: null,
      environmentLabel: null,
      peerStatus: null,
      canDispatch: false,
      departed: true,
    });
  }
  return map;
}

function spaceGroupFace(assistant: {
  readonly id: string;
  readonly avatarShape?: BotAvatarShape | null;
  readonly avatarInk?: string | null;
  readonly avatarEyes?: BotAvatarEyes | null;
  readonly avatarEmoji?: string | null;
  readonly avatarImage?: string | null;
}): SpaceGroupFace {
  return {
    id: assistant.id,
    avatarShape: assistant.avatarShape ?? null,
    avatarInk: assistant.avatarInk ?? null,
    avatarEyes: assistant.avatarEyes ?? null,
    avatarEmoji: assistant.avatarEmoji ?? null,
    avatarImage: assistant.avatarImage ?? null,
  };
}

export function isLobbySpaceChannel(channel: BotChannel): boolean {
  return channel.id === "general" || channel.id === "ch-hall" || channel.name.trim() === "大厅";
}

export function resolveSpaceRoomAvatar(
  channel: BotChannel,
  assistantById: ReadonlyMap<
    string,
    {
      readonly id: string;
      readonly avatarShape?: BotAvatarShape | null;
      readonly avatarInk?: string | null;
      readonly avatarEyes?: BotAvatarEyes | null;
      readonly avatarEmoji?: string | null;
      readonly avatarImage?: string | null;
    }
  >,
): SpaceRoomAvatar {
  const assistant = channel.assistantId ? assistantById.get(channel.assistantId) : undefined;
  if (resolveChannelKind(channel) === "dm") {
    return {
      kind: "face",
      face: assistant ? spaceGroupFace(assistant) : { id: channel.assistantId ?? channel.id },
    };
  }
  const avatar: BotChannelAvatar | undefined = channel.avatar;
  if (avatar?.kind === "image" && avatar.image.trim() !== "") {
    return { kind: "image", image: avatar.image };
  }
  const toneKey = channel.id || channel.name;
  if (avatar?.kind === "emoji" && avatar.emoji.trim() !== "") {
    return {
      kind: "emoji",
      emoji: avatar.emoji,
      ink: avatar.ink?.trim() || defaultChannelInk(toneKey),
    };
  }
  const members = (channel.memberIds ?? [])
    .filter((id) => id !== "me")
    .map((id) => assistantById.get(id))
    .filter((entry): entry is NonNullable<typeof entry> => entry !== undefined);
  const cluster = (members.length > 0 ? members : [...assistantById.values()])
    .slice(0, 4)
    .map(spaceGroupFace);
  if ((avatar?.kind === "cluster" || isLobbySpaceChannel(channel)) && cluster.length > 0) {
    return cluster.length === 1
      ? { kind: "face", face: cluster[0]! }
      : { kind: "cluster", faces: cluster };
  }
  const firstChar = [...channel.name.trim()][0]?.toUpperCase() ?? "#";
  if (avatar?.kind === "text") {
    const text = avatar.text?.trim() ?? "";
    return {
      kind: "glyph",
      label: text === "" ? firstChar : [...text].slice(0, 2).join(""),
      ink: avatar.ink ?? null,
      toneKey,
    };
  }
  if (channel.name.trim() !== "") {
    return { kind: "glyph", label: firstChar, ink: null, toneKey };
  }
  return { kind: "hash" };
}

export function mergeEarlierMessages(
  snapshot: BotSnapshot,
  earlierByKey: Readonly<
    Record<
      string,
      {
        readonly channelId?: string;
        readonly isTopic?: boolean;
        readonly messages: readonly BotMessage[];
        readonly remaining: number;
      }
    >
  >,
): BotSnapshot {
  const entries = Object.entries(earlierByKey);
  if (entries.length === 0) return snapshot;

  const activeChannels = new Set<string>();
  for (const channel of snapshot.channels) {
    activeChannels.add(channel.id);
  }
  for (const message of snapshot.messages) {
    activeChannels.add(message.channelId);
  }
  if (snapshot.olderMessageCounts !== undefined) {
    for (const [channelId, count] of Object.entries(snapshot.olderMessageCounts)) {
      if (count > 0) activeChannels.add(channelId);
    }
  }
  const activeEntries = entries.filter(([key, entry]) =>
    activeChannels.has(entry.channelId ?? key),
  );
  if (activeEntries.length === 0) return snapshot;

  const seen = new Set<string>();
  const merged: BotMessage[] = [];
  for (const [, entry] of activeEntries) {
    for (const message of entry.messages) {
      const msgKey = `${message.channelId}:${message.seq}`;
      if (seen.has(msgKey)) continue;
      seen.add(msgKey);
      merged.push(message);
    }
  }
  for (const message of snapshot.messages) {
    const msgKey = `${message.channelId}:${message.seq}`;
    if (seen.has(msgKey)) continue;
    seen.add(msgKey);
    merged.push(message);
  }
  merged.sort((left, right) => left.seq - right.seq);

  const nextCounts: Record<string, number> = { ...snapshot.olderMessageCounts };
  for (const [key, entry] of activeEntries) {
    if (entry.isTopic === true) continue;
    const channelId = entry.channelId ?? key;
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

function summarizeBotMessage(
  message: BotMessage,
  assistantById: ReadonlyMap<string, SpaceResolvedAssistant>,
): string {
  if (message.text.trim().length > 0) return summarizeText(message.text);
  if (message.forwardedBundle) return `[聊天记录] ${message.forwardedBundle.title}`;
  if (message.digest) return message.digest.title;
  if (message.choice) return message.choice.title;
  if (message.assistantProposal) {
    return message.assistantProposal.assistants.map((item) => item.name).join("、");
  }
  if (message.card?.title) return message.card.title;
  if (message.card?.statusText) return message.card.statusText;
  if (message.attachments && message.attachments.length > 0) {
    return `[${message.attachments.length} 个附件]`;
  }
  const sender = assistantById.get(message.by);
  return sender?.name ?? "";
}

export function deriveSpaceRooms(snapshot: BotSnapshot, query = ""): SpaceRoomShelves {
  const assistantById = buildSpaceAssistantLookup(snapshot);

  const mainMessagesByChannel = new Map<string, BotMessage[]>();
  const allMessagesByChannel = new Map<string, BotMessage[]>();
  for (const message of snapshot.messages) {
    const allList = allMessagesByChannel.get(message.channelId);
    if (allList) allList.push(message);
    else allMessagesByChannel.set(message.channelId, [message]);

    if (message.thread !== undefined) continue;
    const list = mainMessagesByChannel.get(message.channelId);
    if (list) list.push(message);
    else mainMessagesByChannel.set(message.channelId, [message]);
  }

  const tasksByChannel = new Map<string, BotTask[]>();
  for (const task of snapshot.tasks) {
    if (task.archived) continue;
    const list = tasksByChannel.get(task.channelId);
    if (list) list.push(task);
    else tasksByChannel.set(task.channelId, [task]);
  }

  const docCountByChannel = new Map<string, number>();
  for (const doc of snapshot.docs ?? []) {
    docCountByChannel.set(doc.channelId, (docCountByChannel.get(doc.channelId) ?? 0) + 1);
  }

  const normalizedQuery = query.trim().toLowerCase();
  const items: SpaceRoomItem[] = [];

  for (const channel of snapshot.channels) {
    const kind = resolveChannelKind(channel);
    const assistant =
      kind === "dm" && channel.assistantId ? assistantById.get(channel.assistantId) : undefined;
    const title = assistant?.name ?? channel.name;
    const channelMessages = mainMessagesByChannel.get(channel.id) ?? [];
    const allChannelMessages = allMessagesByChannel.get(channel.id) ?? [];
    const channelTasks = tasksByChannel.get(channel.id) ?? [];

    const runningTasks = channelTasks.filter((task) => task.status === "running");
    const waitingTasks = channelTasks.filter(
      (task) => task.status === "waiting" || task.needsYou === true,
    );
    const workingMessage = allChannelMessages.findLast(
      (message) => message.card?.state === "working",
    );
    const waitingMessage = allChannelMessages.findLast(
      (message) =>
        message.card?.waiting === true ||
        (message.choice !== undefined && message.choice.answer === undefined) ||
        message.assistantProposal?.state === "pending",
    );

    const status: SpaceRoomStatus =
      waitingMessage || waitingTasks.length > 0
        ? "waiting"
        : workingMessage || runningTasks.length > 0
          ? "working"
          : "idle";

    const latestMessage = channelMessages[channelMessages.length - 1];
    const readSeq = channel.readSeq ?? 0;
    const unreadMessages = allChannelMessages.filter(
      (message) => message.seq > readSeq && message.by !== "user" && message.by !== "host",
    );
    const unread = unreadMessages.length;
    const unreadMentions = unreadMessages.filter((message) =>
      message.mentions.includes("user"),
    ).length;

    const unansweredChoices = allChannelMessages.filter(
      (message) =>
        (message.choice !== undefined && message.choice.answer === undefined) ||
        message.assistantProposal?.state === "pending",
    ).length;
    const needsYouCount = waitingTasks.length + unansweredChoices;

    let preview = "";
    const activeTask = waitingTasks[0] ?? runningTasks[0];
    if (activeTask) {
      const doerName = assistantById.get(activeTask.doerId)?.name ?? activeTask.doerId;
      if (activeTask.step) {
        preview = `${doerName} · ${activeTask.step.index}/${activeTask.step.total} · ${activeTask.step.label}`;
      } else {
        preview = `${doerName} · ${activeTask.title}`;
      }
    } else if (workingMessage?.card?.statusText) {
      const senderName = assistantById.get(workingMessage.by)?.name ?? workingMessage.by;
      preview = `${senderName} · ${workingMessage.card.statusText}`;
    } else if (latestMessage) {
      const baseText = summarizeBotMessage(latestMessage, assistantById);
      if (kind === "channel" && latestMessage.by !== "user" && latestMessage.by !== "host") {
        const senderName = assistantById.get(latestMessage.by)?.name ?? latestMessage.by;
        preview = baseText ? `${senderName}: ${baseText}` : senderName;
      } else {
        preview = baseText;
      }
    } else if (assistant?.tagline) {
      preview = assistant.tagline;
    }

    const latestAnyMessage = allChannelMessages[allChannelMessages.length - 1];
    const lastAtMs = Math.max(
      parseTimeMs(channel.createdAt),
      latestAnyMessage ? parseTimeMs(latestAnyMessage.createdAt) : 0,
      ...channelTasks.map((task) => parseTimeMs(task.endedAt ?? task.createdAt)),
    );

    const docCount = docCountByChannel.get(channel.id) ?? 0;

    let remotePeerId: string | null = null;
    let remotePeerLabel: string | null = null;
    if (assistant?.isRemote) {
      remotePeerId = assistant.environmentId ? String(assistant.environmentId) : null;
      remotePeerLabel = assistant.environmentLabel;
    } else if (kind === "channel" && channel.memberIds) {
      for (const memberId of channel.memberIds) {
        const member = assistantById.get(memberId);
        if (member?.isRemote) {
          remotePeerId = member.environmentId ? String(member.environmentId) : null;
          remotePeerLabel = member.environmentLabel;
          break;
        }
      }
    }

    const assistantDeparted =
      kind === "dm" &&
      channel.assistantId !== undefined &&
      (assistant?.departed === true ||
        (assistant === undefined && !isRemoteAssistantId(channel.assistantId)));

    const item: SpaceRoomItem = {
      id: channel.id,
      kind,
      title,
      assistantId: assistant?.id ?? channel.assistantId ?? null,
      avatar: resolveSpaceRoomAvatar(channel, assistantById),
      status,
      preview,
      lastAtMs,
      unread,
      unreadMentions,
      activeTaskCount: runningTasks.length + waitingTasks.length,
      needsYouCount,
      memberCount: kind === "dm" ? 1 : (channel.memberIds?.length ?? snapshot.assistants.length),
      hasDocs: docCount > 0,
      docCount,
      temporary: channel.temporary === true,
      pinned: channel.pinned === true,
      pinnedAtMs: channel.pinnedAt ? Date.parse(channel.pinnedAt) || 0 : 0,
      muted: channel.muted === true,
      flagged: channel.flagged === true,
      notice: channel.notice?.trim() || null,
      remotePeerId,
      remotePeerLabel,
      assistantDeparted,
    };

    if (normalizedQuery) {
      const haystack =
        `${item.title} ${item.preview} ${assistant?.tagline ?? ""} ${remotePeerLabel ?? ""}`.toLowerCase();
      if (!haystack.includes(normalizedQuery)) continue;
    }

    items.push(item);
  }

  items.sort((left, right) => right.lastAtMs - left.lastAtMs);

  const active = items.filter((item) => item.status !== "idle");
  const all = items.filter((item) => item.status === "idle");

  return { active, all };
}

function buildChannelTopicsMap(
  snapshot: BotSnapshot,
  channel: BotChannel,
  assistantById: ReadonlyMap<string, SpaceResolvedAssistant>,
): Map<number, SpaceTopicSummary> {
  const channelId = channel.id;
  const channelKind = resolveChannelKind(channel);
  const dmAssistant =
    channelKind === "dm" && channel.assistantId
      ? assistantById.get(channel.assistantId)
      : undefined;
  const channelTitle = dmAssistant?.name ?? channel.name;
  const readSeq = channel.readSeq ?? 0;

  const messageBySeq = new Map<number, BotMessage>();
  const repliesByRoot = new Map<number, BotMessage[]>();
  for (const message of snapshot.messages) {
    if (message.channelId !== channelId) continue;
    messageBySeq.set(message.seq, message);
    if (message.thread !== undefined) {
      const list = repliesByRoot.get(message.thread);
      if (list) list.push(message);
      else repliesByRoot.set(message.thread, [message]);
    }
  }

  const tasksByRoot = new Map<number, BotTask[]>();
  for (const task of snapshot.tasks) {
    if (task.channelId !== channelId) continue;
    const list = tasksByRoot.get(task.recordSeq);
    if (list) list.push(task);
    else tasksByRoot.set(task.recordSeq, [task]);
  }

  const bindingByRoot = new Map<number, { threadId: string; environmentId: string | null }>();
  for (const binding of snapshot.bindings) {
    if (binding.channelId === channelId && binding.thread !== undefined) {
      bindingByRoot.set(binding.thread, {
        threadId: binding.threadId,
        environmentId: binding.environmentId ? String(binding.environmentId) : null,
      });
    }
  }

  const rootSeqs = new Set<number>([
    ...repliesByRoot.keys(),
    ...tasksByRoot.keys(),
    ...bindingByRoot.keys(),
  ]);

  const result = new Map<number, SpaceTopicSummary>();

  for (const rootSeq of rootSeqs) {
    const rootMessage = messageBySeq.get(rootSeq);
    const replies = (repliesByRoot.get(rootSeq) ?? []).sort((a, b) => a.seq - b.seq);
    const tasks = tasksByRoot.get(rootSeq) ?? [];
    const primaryTask = tasks[tasks.length - 1] ?? null;
    if (!rootMessage && replies.length === 0 && !primaryTask) continue;

    const topicKey = `${channelId}:${rootSeq}`;
    const binding = bindingByRoot.get(rootSeq);
    const threadId = primaryTask?.threadId ?? binding?.threadId ?? null;
    const threadEnvironmentId = primaryTask?.environmentId ?? binding?.environmentId ?? null;

    const title =
      primaryTask?.title ||
      rootMessage?.forwardedBundle?.title ||
      rootMessage?.card?.title ||
      (rootMessage ? summarizeBotMessage(rootMessage, assistantById) : "") ||
      `#${rootSeq}`;

    const participantIds: string[] = [];
    const addParticipant = (by: string) => {
      if (!by || by === "host") return;
      if (!participantIds.includes(by)) participantIds.push(by);
    };
    if (primaryTask) {
      addParticipant(primaryTask.doerId);
      addParticipant(primaryTask.requesterId);
    }
    if (rootMessage) addParticipant(rootMessage.by);
    for (const reply of replies) addParticipant(reply.by);

    const faceOf = (id: string): SpaceGroupFace => {
      if (id === "user") {
        return { id: "user", avatarShape: "orb", avatarInk: "#6366f1", avatarEyes: "happy" };
      }
      const assistant = assistantById.get(id);
      return assistant ? spaceGroupFace(assistant) : { id };
    };

    const participants = participantIds.slice(0, 4).map(faceOf);
    const starterId = primaryTask?.doerId ?? rootMessage?.by ?? participantIds[0] ?? "trima";
    const starterFace = faceOf(starterId);
    const starterName =
      starterId === "user" ? "You" : (assistantById.get(starterId)?.name ?? starterId);

    const liveWaiting = replies.some(
      (reply) =>
        reply.card?.waiting === true ||
        (reply.choice !== undefined && reply.choice.answer === undefined),
    );
    const liveWorking = replies.some(
      (reply) => reply.card?.state === "working" && reply.card.queued !== true,
    );
    const liveQueued = replies.some(
      (reply) => reply.card?.state === "working" && reply.card.queued === true,
    );

    let status: SpaceTopicStatus = "idle";
    if (liveWaiting || primaryTask?.status === "waiting") {
      status = "waiting";
    } else if (liveWorking || primaryTask?.status === "running") {
      status = "working";
    } else if (
      liveQueued ||
      primaryTask?.status === "queued" ||
      primaryTask?.status === "waiting_dependency"
    ) {
      status = "queued";
    } else if (primaryTask?.status === "failed") {
      status = "failed";
    } else if (primaryTask?.status === "done") {
      status = "done";
    }

    const explicitArchived = snapshot.archivedTopics?.[topicKey];
    const archived =
      explicitArchived === true ||
      (explicitArchived !== false &&
        primaryTask?.archived === true &&
        status !== "working" &&
        status !== "waiting" &&
        status !== "queued");

    const needsYou =
      !archived &&
      (status === "waiting" ||
        status === "failed" ||
        primaryTask?.needsYou === true ||
        (rootMessage?.choice !== undefined && rootMessage.choice.answer === undefined));

    const explicitSub = snapshot.topicSubscriptions?.[topicKey];
    const userParticipated =
      rootMessage?.by === "user" || replies.some((reply) => reply.by === "user");
    const subscribed =
      explicitSub !== undefined ? explicitSub : userParticipated || primaryTask !== null;

    const latestReply = replies[replies.length - 1];
    let latestPreview = "";
    if (primaryTask?.step && status === "working") {
      latestPreview = `${primaryTask.step.index}/${primaryTask.step.total} · ${primaryTask.step.label}`;
    } else if (latestReply) {
      const speaker =
        latestReply.by === "user"
          ? "You"
          : (assistantById.get(latestReply.by)?.name ?? latestReply.by);
      const body = summarizeBotMessage(latestReply, assistantById);
      latestPreview = body ? `${speaker}: ${body}` : speaker;
    } else if (primaryTask?.result) {
      latestPreview = summarizeText(primaryTask.result);
    } else if (primaryTask?.brief) {
      latestPreview = summarizeText(primaryTask.brief);
    } else if (rootMessage) {
      latestPreview = summarizeBotMessage(rootMessage, assistantById);
    }

    const latestAtMs = Math.max(
      rootMessage ? parseTimeMs(rootMessage.createdAt) : 0,
      latestReply ? parseTimeMs(latestReply.createdAt) : 0,
      primaryTask ? parseTimeMs(primaryTask.endedAt ?? primaryTask.createdAt) : 0,
    );

    const unreadReplies = replies.filter(
      (reply) => reply.seq > readSeq && reply.by !== "user" && reply.by !== "host",
    );
    const mentionsUser = unreadReplies.some((reply) => reply.mentions.includes("user"));

    result.set(rootSeq, {
      key: topicKey,
      channelId,
      channelTitle,
      channelKind,
      rootSeq,
      title,
      taskId: primaryTask?.id ?? null,
      threadId,
      threadEnvironmentId,
      replyCount: replies.length,
      participants,
      starterFace,
      starterName,
      latestPreview,
      latestAtMs,
      unreadCount: unreadReplies.length,
      mentionsUser,
      status,
      needsYou,
      needsYouReason: primaryTask?.needsYouReason ?? null,
      subscribed,
      archived,
      forked: rootMessage?.forwardedBundle?.forked === true,
    });
  }

  return result;
}

export function deriveSpaceChannelTopics(
  snapshot: BotSnapshot,
  channelId: string,
): readonly SpaceTopicSummary[] {
  const channel = snapshot.channels.find((item) => item.id === channelId);
  if (!channel) return [];
  const assistantById = buildSpaceAssistantLookup(snapshot);
  return [...buildChannelTopicsMap(snapshot, channel, assistantById).values()].sort(
    (left, right) => right.latestAtMs - left.latestAtMs || right.rootSeq - left.rootSeq,
  );
}

export function deriveSpaceAllTopics(
  snapshot: BotSnapshot,
  query = "",
): readonly SpaceTopicSummary[] {
  const assistantById = buildSpaceAssistantLookup(snapshot);
  const normalizedQuery = query.trim().toLowerCase();
  const topics: SpaceTopicSummary[] = [];

  for (const channel of snapshot.channels) {
    for (const topic of buildChannelTopicsMap(snapshot, channel, assistantById).values()) {
      if (normalizedQuery) {
        const haystack =
          `${topic.title} ${topic.latestPreview} ${topic.channelTitle} ${topic.starterName}`.toLowerCase();
        if (!haystack.includes(normalizedQuery)) continue;
      }
      topics.push(topic);
    }
  }

  return topics.sort(
    (left, right) => right.latestAtMs - left.latestAtMs || right.rootSeq - left.rootSeq,
  );
}

export function deriveSpaceRoomFocus(snapshot: BotSnapshot, channelId: string): SpaceRoomFocus {
  const channel = snapshot.channels.find((item) => item.id === channelId);
  if (!channel) {
    return { needsYou: [], active: [], completed: [], settledCount: 0, notice: null, docs: [] };
  }
  const assistantById = buildSpaceAssistantLookup(snapshot);
  const topics = [...buildChannelTopicsMap(snapshot, channel, assistantById).values()];
  const taskById = new Map(snapshot.tasks.map((task) => [task.id, task]));

  const needsYou: SpaceFocusEntry[] = [];
  const active: SpaceFocusEntry[] = [];
  const completed: SpaceFocusEntry[] = [];
  let settledCount = 0;

  for (const topic of topics) {
    if (topic.archived) {
      settledCount += 1;
      continue;
    }
    const task = topic.taskId ? taskById.get(topic.taskId) : undefined;
    const progressRatio =
      task?.step && task.step.total > 0
        ? Math.max(0.08, Math.min(1, task.step.index / task.step.total))
        : null;

    if (topic.needsYou) {
      needsYou.push({
        id: `topic:${topic.key}`,
        kind: "topic",
        title: topic.title,
        subtitle: topic.needsYouReason || topic.latestPreview,
        status: topic.status === "failed" ? "failed" : "waiting",
        rootSeq: topic.rootSeq,
        taskId: topic.taskId,
        threadId: topic.threadId,
        face: topic.starterFace,
        progressRatio,
        updatedAtMs: topic.latestAtMs,
      });
    } else if (topic.status === "working" || topic.status === "queued") {
      active.push({
        id: `topic:${topic.key}`,
        kind: "topic",
        title: topic.title,
        subtitle: topic.latestPreview,
        status: topic.status === "working" ? "running" : "queued",
        rootSeq: topic.rootSeq,
        taskId: topic.taskId,
        threadId: topic.threadId,
        face: topic.starterFace,
        progressRatio,
        updatedAtMs: topic.latestAtMs,
      });
    } else if (topic.status === "done") {
      completed.push({
        id: `topic:${topic.key}`,
        kind: "topic",
        title: topic.title,
        subtitle: topic.latestPreview,
        status: "done",
        rootSeq: topic.rootSeq,
        taskId: topic.taskId,
        threadId: topic.threadId,
        face: topic.starterFace,
        progressRatio: 1,
        updatedAtMs: topic.latestAtMs,
      });
    }
  }

  for (const message of snapshot.messages) {
    if (message.channelId !== channelId) continue;
    const sender = assistantById.get(message.by);
    const face: SpaceGroupFace = sender ? spaceGroupFace(sender) : { id: message.by };
    if (message.choice && message.choice.answer === undefined) {
      const rootSeq = message.thread ?? message.seq;
      if (!needsYou.some((entry) => entry.rootSeq === rootSeq && entry.kind === "topic")) {
        needsYou.push({
          id: `choice:${channelId}:${message.seq}`,
          kind: "choice",
          title: message.choice.title,
          subtitle: summarizeText(message.text) || (sender?.name ?? message.by),
          status: "waiting",
          rootSeq,
          taskId: null,
          threadId: null,
          face,
          progressRatio: null,
          updatedAtMs: parseTimeMs(message.createdAt),
        });
      }
    } else if (message.assistantProposal?.state === "pending") {
      needsYou.push({
        id: `proposal:${channelId}:${message.seq}`,
        kind: "proposal",
        title: message.assistantProposal.assistants.map((item) => item.name).join("、"),
        subtitle: summarizeText(message.text),
        status: "waiting",
        rootSeq: message.thread ?? message.seq,
        taskId: null,
        threadId: null,
        face,
        progressRatio: null,
        updatedAtMs: parseTimeMs(message.createdAt),
      });
    }
  }

  const byNewest = (left: SpaceFocusEntry, right: SpaceFocusEntry) =>
    right.updatedAtMs - left.updatedAtMs;
  needsYou.sort(byNewest);
  active.sort(byNewest);
  completed.sort(byNewest);

  const docs = (snapshot.docs ?? []).filter((doc) => doc.channelId === channelId);

  return {
    needsYou,
    active,
    completed,
    settledCount,
    notice: channel.notice?.trim() || null,
    docs,
  };
}

export function deriveSpaceMessages(
  snapshot: BotSnapshot,
  channelId: string,
  threadRootSeq?: number,
): readonly SpaceMessageItem[] {
  const assistantById = buildSpaceAssistantLookup(snapshot);
  const taskById = new Map<string, BotTask>(snapshot.tasks.map((task) => [task.id, task]));
  const channelById = new Map<string, BotChannel>(
    snapshot.channels.map((channel) => [channel.id, channel]),
  );
  const channel = channelById.get(channelId);
  const topicsByRoot =
    threadRootSeq === undefined && channel
      ? buildChannelTopicsMap(snapshot, channel, assistantById)
      : null;

  const messageBySeq = new Map<number, BotMessage>();
  for (const message of snapshot.messages) {
    if (message.channelId === channelId) {
      messageBySeq.set(message.seq, message);
    }
  }

  return snapshot.messages
    .filter((message) => {
      if (message.channelId !== channelId) return false;
      if (threadRootSeq !== undefined) {
        return message.seq === threadRootSeq || message.thread === threadRootSeq;
      }
      return message.thread === undefined;
    })
    .sort((left, right) => left.seq - right.seq)
    .map((message) => {
      const isUser = message.by === "user" || message.by === "host";
      const sender = isUser ? undefined : assistantById.get(message.by);
      const linkedTask =
        (message.card?.taskId ? taskById.get(message.card.taskId) : undefined) ??
        (threadRootSeq === undefined
          ? snapshot.tasks.find(
              (candidate) =>
                candidate.channelId === channelId && candidate.recordSeq === message.seq,
            )
          : undefined);
      const trail = message.card?.trail ?? [];
      const lastTrail = trail.length > 0 ? trail[trail.length - 1] : undefined;

      const process: readonly BotProcessItem[] =
        message.card?.process && message.card.process.length > 0
          ? message.card.process
          : trail.map((step, index) => ({
              kind: "step" as const,
              step,
              active: message.card?.state === "working" && index === trail.length - 1,
            }));

      const task = linkedTask
        ? {
            id: linkedTask.id,
            title: linkedTask.title,
            routeLabel: `${assistantById.get(linkedTask.requesterId)?.name ?? linkedTask.requesterId} → ${assistantById.get(linkedTask.doerId)?.name ?? linkedTask.doerId}`,
            status: linkedTask.status,
            archived: linkedTask.archived === true,
            stepIndex: linkedTask.step?.index ?? null,
            stepTotal: linkedTask.step?.total ?? null,
            stepLabel: linkedTask.step?.label ?? null,
            threadId: linkedTask.threadId,
            lastTrailText: lastTrail ? formatSpaceWorkStep(lastTrail) : null,
          }
        : null;

      let replyTo: SpaceReplyPreview | null = null;
      if (message.replyTo !== undefined) {
        const target = messageBySeq.get(message.replyTo);
        if (target) {
          const targetIsUser = target.by === "user" || target.by === "host";
          const targetName = targetIsUser
            ? "You"
            : (assistantById.get(target.by)?.name ?? target.by);
          replyTo = {
            seq: target.seq,
            senderName: targetName,
            excerpt: summarizeBotMessage(target, assistantById) || `#${target.seq}`,
          };
        }
      }

      const topicRefs: Array<{
        readonly channelId: string;
        readonly recordSeq: number;
        readonly title: string;
        readonly threadId: string | null;
      }> = [];
      const seenTopics = new Set<string>();
      for (const ref of message.topicRefs ?? []) {
        if (ref.channelId === message.channelId && ref.recordSeq === message.seq) continue;
        const key = `${ref.channelId}:${ref.recordSeq}`;
        if (seenTopics.has(key)) continue;
        seenTopics.add(key);
        const refTask =
          (ref.taskId !== undefined ? taskById.get(ref.taskId) : undefined) ??
          snapshot.tasks.find(
            (candidate) =>
              candidate.channelId === ref.channelId && candidate.recordSeq === ref.recordSeq,
          );
        const baseTitle = refTask?.title ?? ref.title;
        const targetChannel =
          ref.channelId !== message.channelId ? channelById.get(ref.channelId) : undefined;
        const title =
          targetChannel !== undefined
            ? `${resolveChannelKind(targetChannel) === "channel" ? `#${targetChannel.name}` : targetChannel.name} · ${baseTitle}`
            : baseTitle;
        topicRefs.push({
          channelId: ref.channelId,
          recordSeq: ref.recordSeq,
          title,
          threadId: refTask?.threadId ?? null,
        });
      }

      return {
        seq: message.seq,
        channelId: message.channelId,
        isUser,
        senderId: message.by,
        senderName: isUser ? "You" : (sender?.name ?? message.by),
        senderShape: sender?.avatarShape ?? null,
        senderEyes: sender?.avatarEyes ?? null,
        senderImage: sender?.avatarImage ?? null,
        senderEmoji: sender?.avatarEmoji ?? null,
        senderColor: sender?.avatarInk ?? null,
        senderIsRemote: sender?.isRemote === true,
        senderPeerLabel: sender?.environmentLabel ?? null,
        senderDeparted:
          !isUser &&
          (sender?.departed === true || (sender === undefined && !isRemoteAssistantId(message.by))),
        reactions: message.reacts ?? [],
        text: message.text,
        mentionsUser: !isUser && message.mentions.includes("user"),
        createdAtMs: parseTimeMs(message.createdAt),
        working: message.card?.state === "working",
        waiting: message.card?.waiting === true,
        queued: message.card?.queued === true,
        failed: message.card?.state === "failed",
        statusText: message.card?.statusText ?? null,
        tookMs: message.card?.tookMs ?? null,
        process,
        replyTo,
        forwardedBundle: message.forwardedBundle ?? null,
        digest: message.digest ?? null,
        attachments: message.attachments ?? [],
        files: message.files ?? [],
        fromSession: message.fromSession ?? null,
        task,
        topic: topicsByRoot?.get(message.seq) ?? null,
        choice: message.choice ?? null,
        assistantProposal: message.assistantProposal ?? null,
        topicRefs,
      };
    });
}

export interface SpaceMentionTopic {
  readonly id: string;
  readonly recordSeq: number;
  readonly title: string;
  readonly note: string;
  readonly insert: string;
}

const MOBILE_TASK_STATUS_LABEL: Record<BotTask["status"], string> = {
  queued: "Queued",
  waiting_dependency: "Waiting",
  running: "Running",
  waiting: "Waiting",
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
};

/**
 * Recent task topics in the given channel, newest first, deduplicated by title (preferring the
 * newest open task to match server-side `taskOfReference`).
 */
export function deriveSpaceMentionTopics(
  snapshot: BotSnapshot,
  channelId: string,
): ReadonlyArray<SpaceMentionTopic> {
  const sorted = snapshot.tasks
    .filter((task) => task.channelId === channelId && botRefTitle(task.title) !== "")
    .sort((left, right) => {
      const rightAt = parseTimeMs(right.endedAt ?? right.createdAt);
      const leftAt = parseTimeMs(left.endedAt ?? left.createdAt);
      if (rightAt !== leftAt) return rightAt - leftAt;
      return right.recordSeq - left.recordSeq;
    });

  const pickedByKey = new Map<string, BotTask>();
  for (const task of sorted) {
    const key = botRefKey(task.title);
    const existing = pickedByKey.get(key);
    if (existing === undefined || (existing.archived === true && task.archived !== true)) {
      pickedByKey.set(key, task);
    }
  }

  return [...pickedByKey.values()]
    .sort((left, right) => {
      const rightAt = parseTimeMs(right.endedAt ?? right.createdAt);
      const leftAt = parseTimeMs(left.endedAt ?? left.createdAt);
      if (rightAt !== leftAt) return rightAt - leftAt;
      return right.recordSeq - left.recordSeq;
    })
    .map((task) => {
      const title = botRefTitle(task.title);
      const state = task.archived === true ? "Archived" : MOBILE_TASK_STATUS_LABEL[task.status];
      return {
        id: task.id,
        recordSeq: task.recordSeq,
        title,
        note: `#${task.recordSeq} · ${state}`,
        insert: `@${BOT_REF_KEYWORDS.topic}[${title}]`,
      };
    });
}

/** Trailing `@query` at the end of a mobile composer draft, if any. */
export function spaceMentionQueryAtEnd(
  text: string,
): { readonly from: number; readonly query: string } | null {
  const match = /(^|[^\w@＠])[@＠]([^\s@＠[\]]*)$/.exec(text);
  if (match === null) return null;
  const query = match[2] ?? "";
  return { from: text.length - query.length - 1, query };
}

export function latestChannelSeq(snapshot: BotSnapshot, channelId: string): number {
  let latest = 0;
  for (const message of snapshot.messages) {
    if (message.channelId === channelId && message.seq > latest) {
      latest = message.seq;
    }
  }
  return latest;
}

export function formatSpaceRelativeTime(timestampMs: number, nowMs = Date.now()): string {
  if (timestampMs <= 0) return "";
  const deltaSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (deltaSec < 60) return "now";
  const deltaMin = Math.floor(deltaSec / 60);
  if (deltaMin < 60) return `${deltaMin}m`;
  const deltaHr = Math.floor(deltaMin / 60);
  if (deltaHr < 24) return `${deltaHr}h`;
  const deltaDays = Math.floor(deltaHr / 24);
  if (deltaDays < 30) return `${deltaDays}d`;
  return new Date(timestampMs).toLocaleDateString();
}
