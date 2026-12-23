import type {
  BotAssistant,
  BotAssistantProposal,
  BotAvatarEyes,
  BotAvatarShape,
  BotChannel,
  BotChannelAvatar,
  BotChoiceCard,
  BotMessage,
  BotSnapshot,
  BotTask,
  BotWorkStep,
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
  readonly memberCount: number;
}

export interface SpaceRoomShelves {
  readonly active: readonly SpaceRoomItem[];
  readonly all: readonly SpaceRoomItem[];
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
  readonly text: string;
  readonly mentionsUser: boolean;
  readonly createdAtMs: number;
  readonly working: boolean;
  readonly waiting: boolean;
  readonly failed: boolean;
  readonly statusText: string | null;
  readonly task: {
    readonly id: string;
    readonly title: string;
    readonly routeLabel: string;
    readonly status: BotTask["status"];
    readonly stepIndex: number | null;
    readonly stepTotal: number | null;
    readonly stepLabel: string | null;
    readonly threadId: string | null;
    readonly lastTrailText: string | null;
  } | null;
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

export interface SpaceTaskItem {
  readonly id: string;
  readonly kind: "task" | "choice";
  readonly taskId: string | null;
  readonly channelId: string;
  readonly roomTitle: string;
  readonly seq: number | null;
  readonly title: string;
  readonly detail: string;
  readonly routeLabel: string;
  readonly doerId: string;
  readonly doerName: string;
  readonly doerShape: BotAvatarShape | null;
  readonly doerColor: string | null;
  readonly doerEyes: BotAvatarEyes | null;
  readonly status: BotTask["status"] | "choice";
  readonly archived: boolean;
  readonly stepIndex: number | null;
  readonly stepTotal: number | null;
  readonly stepLabel: string | null;
  readonly threadId: string | null;
  readonly updatedAtMs: number;
  readonly choice: BotChoiceCard | null;
}

export interface SpaceTaskGroups {
  readonly needsYou: readonly SpaceTaskItem[];
  readonly inProgress: readonly SpaceTaskItem[];
  readonly settled: readonly SpaceTaskItem[];
}

function parseTimeMs(iso: string | undefined): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatWorkStep(step: BotWorkStep): string {
  if (step.k === "subagent") {
    return step.target ? `子代理 ${step.target}` : "子代理";
  }
  return step.target ? `${step.k} ${step.target}` : step.k;
}

function summarizeText(raw: string): string {
  const collapsed = raw.replace(/\s+/g, " ").trim();
  return collapsed.length > 110 ? `${collapsed.slice(0, 109)}…` : collapsed;
}

export function resolveChannelKind(channel: BotChannel): "dm" | "channel" {
  return channel.kind === "dm" || channel.assistantId !== undefined ? "dm" : "channel";
}

function spaceGroupFace(assistant: BotAssistant): SpaceGroupFace {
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
  assistantById: ReadonlyMap<string, BotAssistant>,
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
    .filter((entry): entry is BotAssistant => entry !== undefined);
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
  earlierByChannel: Readonly<
    Record<string, { readonly messages: readonly BotMessage[]; readonly remaining: number }>
  >,
): BotSnapshot {
  const entries = Object.entries(earlierByChannel);
  if (entries.length === 0) return snapshot;

  const activeChannels = new Set<string>();
  for (const message of snapshot.messages) {
    activeChannels.add(message.channelId);
  }
  if (snapshot.olderMessageCounts !== undefined) {
    for (const [channelId, count] of Object.entries(snapshot.olderMessageCounts)) {
      if (count > 0) activeChannels.add(channelId);
    }
  }
  const activeEntries = entries.filter(([channelId]) => activeChannels.has(channelId));
  if (activeEntries.length === 0) return snapshot;

  const seen = new Set<string>();
  const merged: BotMessage[] = [];
  for (const [, entry] of activeEntries) {
    for (const message of entry.messages) {
      const key = `${message.channelId}:${message.seq}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(message);
    }
  }
  for (const message of snapshot.messages) {
    const key = `${message.channelId}:${message.seq}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(message);
  }
  merged.sort((left, right) => left.seq - right.seq);

  const nextCounts: Record<string, number> = { ...snapshot.olderMessageCounts };
  for (const [channelId, entry] of activeEntries) {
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

export function deriveSpaceRooms(snapshot: BotSnapshot, query = ""): SpaceRoomShelves {
  const assistantById = new Map<string, BotAssistant>(
    snapshot.assistants.map((assistant) => [assistant.id, assistant]),
  );

  const messagesByChannel = new Map<string, BotMessage[]>();
  for (const message of snapshot.messages) {
    if (message.thread !== undefined) continue;
    const list = messagesByChannel.get(message.channelId);
    if (list) list.push(message);
    else messagesByChannel.set(message.channelId, [message]);
  }

  const tasksByChannel = new Map<string, BotTask[]>();
  for (const task of snapshot.tasks) {
    if (task.archived) continue;
    const list = tasksByChannel.get(task.channelId);
    if (list) list.push(task);
    else tasksByChannel.set(task.channelId, [task]);
  }

  const normalizedQuery = query.trim().toLowerCase();
  const items: SpaceRoomItem[] = [];

  for (const channel of snapshot.channels) {
    const kind = resolveChannelKind(channel);
    const assistant =
      kind === "dm" && channel.assistantId ? assistantById.get(channel.assistantId) : undefined;
    const title = assistant?.name ?? channel.name;
    const channelMessages = messagesByChannel.get(channel.id) ?? [];
    const channelTasks = tasksByChannel.get(channel.id) ?? [];

    const runningTasks = channelTasks.filter((task) => task.status === "running");
    const waitingTasks = channelTasks.filter((task) => task.status === "waiting");
    const workingMessage = channelMessages.findLast((message) => message.card?.state === "working");
    const waitingMessage = channelMessages.findLast(
      (message) =>
        message.card?.waiting === true ||
        (message.choice !== undefined && message.choice.answer === undefined),
    );

    const status: SpaceRoomStatus =
      waitingMessage || waitingTasks.length > 0
        ? "waiting"
        : workingMessage || runningTasks.length > 0
          ? "working"
          : "idle";

    const latestMessage = channelMessages[channelMessages.length - 1];
    const readSeq = channel.readSeq ?? 0;
    const unreadMessages = channelMessages.filter(
      (message) => message.seq > readSeq && message.by !== "user" && message.by !== "host",
    );
    const unread = unreadMessages.length;
    const unreadMentions = unreadMessages.filter((message) =>
      message.mentions.includes("user"),
    ).length;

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
      const baseText =
        latestMessage.text.trim() ||
        latestMessage.choice?.title ||
        (latestMessage.assistantProposal
          ? latestMessage.assistantProposal.assistants.map((item) => item.name).join("、")
          : "") ||
        latestMessage.card?.title ||
        latestMessage.digest?.title ||
        "";
      if (kind === "channel" && latestMessage.by !== "user" && latestMessage.by !== "host") {
        const senderName = assistantById.get(latestMessage.by)?.name ?? latestMessage.by;
        preview = baseText ? `${senderName}: ${summarizeText(baseText)}` : senderName;
      } else {
        preview = summarizeText(baseText);
      }
    } else if (assistant?.tagline) {
      preview = assistant.tagline;
    }

    const lastAtMs = Math.max(
      parseTimeMs(channel.createdAt),
      latestMessage ? parseTimeMs(latestMessage.createdAt) : 0,
      ...channelTasks.map((task) => parseTimeMs(task.endedAt ?? task.createdAt)),
    );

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
      memberCount: kind === "dm" ? 1 : (channel.memberIds?.length ?? snapshot.assistants.length),
    };

    if (normalizedQuery) {
      const haystack = `${item.title} ${item.preview} ${assistant?.tagline ?? ""}`.toLowerCase();
      if (!haystack.includes(normalizedQuery)) continue;
    }

    items.push(item);
  }

  items.sort((left, right) => right.lastAtMs - left.lastAtMs);

  const active = items.filter((item) => item.status !== "idle");
  const all = items.filter((item) => item.status === "idle");

  return { active, all };
}

export function deriveSpaceTasks(snapshot: BotSnapshot, query = ""): SpaceTaskGroups {
  const assistantById = new Map<string, BotAssistant>(
    snapshot.assistants.map((assistant) => [assistant.id, assistant]),
  );
  const channelById = new Map<string, BotChannel>(
    snapshot.channels.map((channel) => [channel.id, channel]),
  );
  const roomTitleOf = (channelId: string) => {
    const channel = channelById.get(channelId);
    if (!channel) return channelId;
    if (resolveChannelKind(channel) === "dm" && channel.assistantId) {
      return assistantById.get(channel.assistantId)?.name ?? channel.name;
    }
    return channel.name;
  };

  const normalizedQuery = query.trim().toLowerCase();
  const matchesQuery = (haystack: string) =>
    normalizedQuery.length === 0 || haystack.toLowerCase().includes(normalizedQuery);

  const needsYou: SpaceTaskItem[] = [];
  const inProgress: SpaceTaskItem[] = [];
  const settled: SpaceTaskItem[] = [];

  const topicLiveByKey = new Map<string, "waiting" | "running" | "queued">();
  for (const message of snapshot.messages) {
    if (message.thread === undefined) continue;
    const key = `${message.channelId}:${message.thread}`;
    const prev = topicLiveByKey.get(key);
    if (
      message.card?.waiting === true ||
      (message.choice !== undefined && message.choice.answer === undefined)
    ) {
      topicLiveByKey.set(key, "waiting");
    } else if (message.card?.state === "working" && message.card.queued !== true) {
      if (prev !== "waiting") topicLiveByKey.set(key, "running");
    } else if (message.card?.state === "working" && message.card.queued === true) {
      if (prev === undefined) topicLiveByKey.set(key, "queued");
    }
  }

  for (const task of snapshot.tasks) {
    const doer = assistantById.get(task.doerId);
    const requester = assistantById.get(task.requesterId);
    const doerName = doer?.name ?? task.doerId;
    const requesterName = requester?.name ?? task.requesterId;
    const routeLabel = requesterName === doerName ? doerName : `${requesterName} → ${doerName}`;
    const roomTitle = roomTitleOf(task.channelId);
    const detail = task.step?.label ?? task.brief ?? "";
    const topicLive =
      task.recordSeq !== undefined
        ? topicLiveByKey.get(`${task.channelId}:${task.recordSeq}`)
        : undefined;
    const archived = task.archived === true && topicLive === undefined;
    const effectiveStatus: BotTask["status"] =
      topicLive === "waiting" || task.status === "waiting"
        ? "waiting"
        : topicLive === "running" || task.status === "running"
          ? "running"
          : topicLive === "queued" || task.status === "queued"
            ? "queued"
            : task.status;
    const item: SpaceTaskItem = {
      id: `task:${task.id}`,
      kind: "task",
      taskId: task.id,
      channelId: task.channelId,
      roomTitle,
      seq: task.recordSeq ?? null,
      title: task.title,
      detail,
      routeLabel,
      doerId: task.doerId,
      doerName,
      doerShape: doer?.avatarShape ?? null,
      doerColor: doer?.avatarInk ?? null,
      doerEyes: doer?.avatarEyes ?? null,
      status: effectiveStatus,
      archived,
      stepIndex: task.step?.index ?? null,
      stepTotal: task.step?.total ?? null,
      stepLabel: task.step?.label ?? null,
      threadId: task.threadId ?? null,
      updatedAtMs: parseTimeMs(task.endedAt ?? task.createdAt),
      choice: null,
    };
    if (!matchesQuery(`${item.title} ${item.detail} ${item.routeLabel} ${item.roomTitle}`)) {
      continue;
    }
    if (item.archived) {
      settled.push(item);
    } else if (
      item.status === "running" ||
      item.status === "queued" ||
      item.status === "waiting_dependency"
    ) {
      inProgress.push(item);
    } else {
      needsYou.push(item);
    }
  }

  for (const message of snapshot.messages) {
    if (!message.choice || message.choice.answer !== undefined) continue;
    const sender = assistantById.get(message.by);
    const doerName = sender?.name ?? message.by;
    const roomTitle = roomTitleOf(message.channelId);
    const item: SpaceTaskItem = {
      id: `choice:${message.channelId}:${message.seq}`,
      kind: "choice",
      taskId: null,
      channelId: message.channelId,
      roomTitle,
      seq: message.seq,
      title: message.choice.title,
      detail: summarizeText(message.text),
      routeLabel: doerName,
      doerId: message.by,
      doerName,
      doerShape: sender?.avatarShape ?? null,
      doerColor: sender?.avatarInk ?? null,
      doerEyes: sender?.avatarEyes ?? null,
      status: "choice",
      archived: false,
      stepIndex: null,
      stepTotal: null,
      stepLabel: null,
      threadId: null,
      updatedAtMs: parseTimeMs(message.createdAt),
      choice: message.choice,
    };
    if (!matchesQuery(`${item.title} ${item.detail} ${item.routeLabel} ${item.roomTitle}`)) {
      continue;
    }
    needsYou.push(item);
  }

  const byNewest = (left: SpaceTaskItem, right: SpaceTaskItem) =>
    right.updatedAtMs - left.updatedAtMs;
  needsYou.sort(byNewest);
  inProgress.sort(byNewest);
  settled.sort(byNewest);

  return { needsYou, inProgress, settled };
}

export function deriveSpaceMessages(
  snapshot: BotSnapshot,
  channelId: string,
): readonly SpaceMessageItem[] {
  const assistantById = new Map<string, BotAssistant>(
    snapshot.assistants.map((assistant) => [assistant.id, assistant]),
  );
  const taskById = new Map<string, BotTask>(snapshot.tasks.map((task) => [task.id, task]));
  const channelById = new Map<string, BotChannel>(
    snapshot.channels.map((channel) => [channel.id, channel]),
  );

  return snapshot.messages
    .filter((message) => message.channelId === channelId && message.thread === undefined)
    .sort((left, right) => left.seq - right.seq)
    .map((message) => {
      const isUser = message.by === "user" || message.by === "host";
      const sender = isUser ? undefined : assistantById.get(message.by);
      const linkedTask = message.card?.taskId ? taskById.get(message.card.taskId) : undefined;
      const trail = message.card?.trail;
      const lastTrail = trail && trail.length > 0 ? trail[trail.length - 1] : undefined;

      const task = linkedTask
        ? {
            id: linkedTask.id,
            title: linkedTask.title,
            routeLabel: `${assistantById.get(linkedTask.requesterId)?.name ?? linkedTask.requesterId} → ${assistantById.get(linkedTask.doerId)?.name ?? linkedTask.doerId}`,
            status: linkedTask.status,
            stepIndex: linkedTask.step?.index ?? null,
            stepTotal: linkedTask.step?.total ?? null,
            stepLabel: linkedTask.step?.label ?? null,
            threadId: linkedTask.threadId,
            lastTrailText: lastTrail ? formatWorkStep(lastTrail) : null,
          }
        : null;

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
        senderColor: sender?.avatarInk ?? null,
        reactions: message.reacts ?? [],
        text: message.text,
        mentionsUser: !isUser && message.mentions.includes("user"),
        createdAtMs: parseTimeMs(message.createdAt),
        working: message.card?.state === "working",
        waiting: message.card?.waiting === true,
        failed: message.card?.state === "failed",
        statusText: message.card?.statusText ?? null,
        task,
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
