import type { BotSnapshot, BotTask } from "@t3tools/contracts";

import { botLook } from "./Faces";
import {
  ME,
  type MxAssistant,
  type MxBinding,
  type MxDoc,
  type MxMessage,
  type MxMessageKind,
  type MxRoom,
  type MxSpace,
  type MxTask,
  splitAttachments,
} from "./messengerModel";

function parseTime(iso: string | undefined, fallback: number): number {
  if (iso === undefined) return fallback;
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function adaptTask(task: BotTask, now: number): MxTask {
  return {
    id: task.id,
    title: task.title,
    requesterId: task.requesterId,
    doerId: task.doerId,
    roomId: task.channelId,
    status: task.status === "stopped" ? "failed" : task.status,
    ...(task.mode === undefined ? {} : { mode: task.mode }),
    ...(task.dependsOn === undefined ? {} : { dependsOn: task.dependsOn }),
    ...(task.parentTaskId === undefined ? {} : { parentTaskId: task.parentTaskId }),
    ...(task.blockedReason === undefined ? {} : { blockedReason: task.blockedReason }),
    requestSeq: task.requestSeq,
    ...(task.followUpDepth === undefined ? {} : { followUpDepth: task.followUpDepth }),
    ...(task.wakeRequester === undefined ? {} : { wakeRequester: task.wakeRequester }),
    brief: task.brief,
    ...(task.step === undefined
      ? {}
      : {
          step: {
            index: task.step.index,
            total: task.step.total,
            label: task.step.label,
            since: parseTime(task.step.since, now),
          },
        }),
    ...(task.result === undefined ? {} : { result: task.result }),
    startedAt: parseTime(task.createdAt, now),
    ...(task.endedAt === undefined ? {} : { endedAt: parseTime(task.endedAt, now) }),
    ...(task.archived === undefined ? {} : { archived: task.archived }),
    ...(task.needsYou === undefined ? {} : { needsYou: task.needsYou }),
    ...(task.needsYouReason === undefined ? {} : { needsYouReason: task.needsYouReason }),
    ...(task.snoozedUntil === undefined ? {} : { snoozedUntil: parseTime(task.snoozedUntil, 0) }),
    ...(task.threadId !== null ? { sessionTitle: task.title } : {}),
    recordSeq: task.recordSeq,
    threadId: task.threadId,
    ...(task.environmentId === undefined ? {} : { environmentId: task.environmentId }),
    ...(task.workspaceRoot === undefined ? {} : { workspaceRoot: task.workspaceRoot }),
    ...(task.modelSelection === undefined ? {} : { modelSelection: task.modelSelection }),
  };
}

export function adaptBotAssistants(assistants: BotSnapshot["assistants"]): MxAssistant[] {
  return assistants.map((assistant) => {
    const look = botLook(assistant.id, assistant.avatarInk, assistant.avatarShape);
    return {
      id: assistant.id,
      name: assistant.name,
      tagline: assistant.tagline,
      canDispatch: assistant.canDispatch,
      ink: look.ink,
      shape: look.shape,
      ...(assistant.avatarShape !== undefined ? { avatarShape: assistant.avatarShape } : {}),
      ...(assistant.avatarEyes !== undefined ? { avatarEyes: assistant.avatarEyes } : {}),
      ...(assistant.avatarEmoji !== undefined ? { avatarEmoji: assistant.avatarEmoji } : {}),
      ...(assistant.avatarImage !== undefined ? { avatarImage: assistant.avatarImage } : {}),
    };
  });
}

/** Projects the server's `BotSnapshot` into the `MxSpace` shape the messenger UI renders. */
export function adaptBotSnapshot(snapshot: BotSnapshot, now: number): MxSpace {
  const localAssistants = adaptBotAssistants(snapshot.assistants);
  const remoteAssistants: MxAssistant[] = (snapshot.remoteAssistants ?? []).map((remote) => {
    const look = botLook(remote.id, remote.avatarInk, remote.avatarShape);
    return {
      id: remote.id,
      name: remote.name,
      tagline: remote.tagline,
      canDispatch: false,
      ink: look.ink,
      shape: look.shape,
      ...(remote.avatarShape !== undefined ? { avatarShape: remote.avatarShape } : {}),
      ...(remote.avatarEyes !== undefined ? { avatarEyes: remote.avatarEyes } : {}),
      ...(remote.avatarEmoji !== undefined ? { avatarEmoji: remote.avatarEmoji } : {}),
      ...(remote.avatarImage !== undefined ? { avatarImage: remote.avatarImage } : {}),
      remote: {
        environmentId: remote.environmentId,
        environmentLabel: remote.environmentLabel,
        status: remote.status,
        remoteAssistantId: remote.remoteAssistantId,
      },
    };
  });
  const assistants = [...localAssistants, ...remoteAssistants];
  const formerAssistants: MxAssistant[] = (snapshot.formerAssistants ?? []).map((former) => {
    const look = botLook(former.id, former.avatarInk, former.avatarShape);
    return {
      id: former.id,
      name: former.name,
      tagline: former.tagline ?? "",
      canDispatch: false,
      ink: look.ink,
      shape: look.shape,
      ...(former.avatarShape !== undefined ? { avatarShape: former.avatarShape } : {}),
      ...(former.avatarEyes !== undefined ? { avatarEyes: former.avatarEyes } : {}),
      ...(former.avatarEmoji !== undefined ? { avatarEmoji: former.avatarEmoji } : {}),
      ...(former.avatarImage !== undefined ? { avatarImage: former.avatarImage } : {}),
      departed: true,
    };
  });

  const tasksById = new Map<string, MxTask>();
  for (const task of snapshot.tasks) {
    tasksById.set(task.id, adaptTask(task, now));
  }

  // Mirror Mira's Z1t fold: newer main-flow task-reports supersede earlier reports for the same
  // task and mark the originating dispatch card as reported.
  const supersededReportKeys = new Set<string>();
  const latestReportSeqByTask = new Map<string, number>();
  const reportedTaskKeys = new Set<string>();
  for (const message of snapshot.messages) {
    if (message.thread !== undefined || message.card?.kind !== "task-report") continue;
    const taskId = message.card.taskId;
    if (message.card.supersedes !== undefined) {
      supersededReportKeys.add(`${message.channelId}#${message.card.supersedes}`);
    }
    if (taskId !== undefined) {
      const taskKey = `${message.channelId}#${taskId}`;
      reportedTaskKeys.add(taskKey);
      const prevLatest = latestReportSeqByTask.get(taskKey);
      if (prevLatest === undefined || message.seq > prevLatest) {
        latestReportSeqByTask.set(taskKey, message.seq);
      }
    }
  }
  for (const message of snapshot.messages) {
    if (message.thread !== undefined || message.card?.kind !== "task-report") continue;
    const taskId = message.card.taskId;
    if (taskId === undefined) continue;
    const latestSeq = latestReportSeqByTask.get(`${message.channelId}#${taskId}`);
    if (latestSeq !== undefined && message.seq < latestSeq) {
      supersededReportKeys.add(`${message.channelId}#${message.seq}`);
    }
  }

  const messages: MxMessage[] = snapshot.messages.map((message) => {
    const card = message.card;
    const task = card?.taskId === undefined ? undefined : tasksById.get(card.taskId);
    let kind: MxMessageKind = "text";
    if (card?.kind === "task") kind = "dispatch";
    else if (card?.kind === "task-mirror" && task !== undefined) kind = "task-mirror";
    else if (card?.kind === "task-report") kind = "report";
    else if (card?.kind === "answer" || card?.kind === "task-result") {
      kind = "answer";
    }

    const superseded =
      card?.kind === "task-report" &&
      message.thread === undefined &&
      supersededReportKeys.has(`${message.channelId}#${message.seq}`);
    const reported =
      card?.kind === "task" &&
      card.taskId !== undefined &&
      reportedTaskKeys.has(`${message.channelId}#${card.taskId}`);

    const text =
      message.text !== ""
        ? message.text
        : card?.kind === "task-mirror"
          ? (card.title ?? "")
          : card?.state === "failed" && card.reason !== undefined
            ? `（这一轮没完成：${card.reason}）`
            : "";

    const { pictures, files } = splitAttachments(
      (message.attachments ?? []).map((attachment) => ({ attachment })),
    );

    return {
      seq: message.seq,
      roomId: message.channelId,
      by: message.by === "user" ? ME : message.by,
      ...(message.via === undefined ? {} : { via: message.via }),
      at: parseTime(message.createdAt, now),
      text,
      kind,
      ...(message.replyTo === undefined ? {} : { replyTo: message.replyTo }),
      ...(message.replyToSeqs !== undefined && message.replyToSeqs.length > 0
        ? { replyToSeqs: [...message.replyToSeqs] }
        : {}),
      ...(message.thread === undefined ? {} : { thread: message.thread }),
      ...(message.mentions.length > 0 ? { mentions: [...message.mentions] } : {}),
      ...(card === undefined || (card.kind === "task-mirror" && task === undefined)
        ? {}
        : { state: card.state }),
      ...(card?.queued === true ? { queued: true } : {}),
      ...(message.joinedInto === undefined ? {} : { joinedInto: message.joinedInto }),
      ...(message.fromSession === undefined ? {} : { fromSession: message.fromSession }),
      ...(card?.startedAt === undefined ? {} : { startedAt: parseTime(card.startedAt, now) }),
      ...(card !== undefined && card.notes.length > 0 ? { notes: [...card.notes] } : {}),
      ...(card?.trail !== undefined && card.trail.length > 0
        ? {
            trail: card.trail.map((step) => ({
              k: step.k,
              ...(step.target === undefined ? {} : { target: step.target }),
              ...(step.failed === undefined ? {} : { failed: step.failed }),
              ...(step.driver === undefined ? {} : { driver: step.driver }),
              ...(step.providerInstanceId === undefined
                ? {}
                : { providerInstanceId: step.providerInstanceId }),
              ...(step.at === undefined ? {} : { at: step.at }),
              ...(step.detail === undefined ? {} : { detail: step.detail }),
            })),
          }
        : {}),
      ...(card?.process !== undefined && card.process.length > 0
        ? { process: [...card.process] }
        : {}),
      ...(card?.statusText === undefined ? {} : { statusText: card.statusText }),
      ...(card?.waiting === undefined ? {} : { waiting: card.waiting }),
      ...(card?.tookMs === undefined ? {} : { tookMs: card.tookMs }),
      ...(message.choice === undefined
        ? {}
        : {
            choice: {
              title: message.choice.title,
              options: message.choice.options.map((opt) => ({
                label: opt.label,
                ...(opt.desc === undefined ? {} : { desc: opt.desc }),
                ...(opt.recommended === undefined ? {} : { recommended: opt.recommended }),
              })),
              ...(message.choice.answer === undefined ? {} : { answer: message.choice.answer }),
            },
          }),
      ...(message.assistantProposal === undefined
        ? {}
        : { assistantProposal: message.assistantProposal }),
      ...(message.forwardedBundle === undefined
        ? {}
        : { forwardedBundle: message.forwardedBundle }),
      ...(message.digest === undefined
        ? {}
        : {
            digest: {
              kind: message.digest.kind,
              title: message.digest.title,
              ...(message.digest.summary === undefined ? {} : { summary: message.digest.summary }),
              items: message.digest.items.map((item) => ({
                ...(item.id === undefined ? {} : { id: item.id }),
                title: item.title,
                ...(item.meta === undefined ? {} : { meta: item.meta }),
                ...(item.detail === undefined ? {} : { detail: item.detail }),
                ...(item.reason === undefined ? {} : { reason: item.reason }),
                ...(item.tier === undefined ? {} : { tier: item.tier }),
                ...(item.approval === undefined ? {} : { approval: item.approval }),
                ...(item.status === undefined ? {} : { status: item.status }),
                ...(item.snoozedUntil === undefined ? {} : { snoozedUntil: item.snoozedUntil }),
                ...(item.tone === undefined ? {} : { tone: item.tone }),
                ...(item.assistantId === undefined ? {} : { assistantId: item.assistantId }),
                ...(item.channelId === undefined ? {} : { channelId: item.channelId }),
                ...(item.seq === undefined ? {} : { seq: item.seq }),
                ...(item.taskId === undefined ? {} : { taskId: item.taskId }),
                ...(item.inboxId === undefined ? {} : { inboxId: item.inboxId }),
              })),
            },
          }),
      ...(message.reacts === undefined || message.reacts.length === 0
        ? {}
        : {
            reacts: message.reacts.map((react) => ({
              word: react.word,
              who: react.who.map((id) => (id === "user" ? ME : id)),
            })),
          }),
      ...(task === undefined ? {} : { task }),
      ...(superseded ? { superseded: true } : {}),
      ...(reported ? { reported: true } : {}),
      ...(pictures.length === 0 ? {} : { pictures }),
      ...(files.length === 0 ? {} : { files }),
      ...(message.files === undefined || message.files.length === 0
        ? {}
        : {
            fileRefs: message.files.map((file) => ({
              path: file.path,
              ...(file.workspace === undefined ? {} : { workspace: file.workspace }),
              ...(file.name === undefined ? {} : { name: file.name }),
            })),
          }),
      ...(message.htmlRenders === undefined || message.htmlRenders.length === 0
        ? {}
        : {
            htmlRenders: message.htmlRenders.map((render) => ({
              attachmentId: render.attachmentId,
              title: render.title,
              height: render.height,
              ...(render.heights === undefined ? {} : { heights: render.heights }),
            })),
          }),
      ...(message.topicRefs === undefined || message.topicRefs.length === 0
        ? {}
        : {
            topicRefs: message.topicRefs.map((ref) => ({
              channelId: ref.channelId,
              recordSeq: ref.recordSeq,
              title: ref.title,
              ...(ref.taskId === undefined ? {} : { taskId: ref.taskId }),
            })),
          }),
    };
  });

  const lastAtByRoom = new Map<string, number>();
  const unreadByRoom = new Map<string, number>();
  const unreadMentionsByRoom = new Map<string, number>();
  const readSeqByRoom = new Map<string, number>();
  for (const channel of snapshot.channels) {
    readSeqByRoom.set(channel.id, channel.readSeq ?? 0);
  }
  for (const message of messages) {
    const prev = lastAtByRoom.get(message.roomId) ?? 0;
    if (message.at > prev) lastAtByRoom.set(message.roomId, message.at);
    if (
      message.by !== ME &&
      message.superseded !== true &&
      message.seq > (readSeqByRoom.get(message.roomId) ?? 0)
    ) {
      unreadByRoom.set(message.roomId, (unreadByRoom.get(message.roomId) ?? 0) + 1);
      if (message.mentions?.includes("user") === true) {
        unreadMentionsByRoom.set(
          message.roomId,
          (unreadMentionsByRoom.get(message.roomId) ?? 0) + 1,
        );
      }
    }
  }

  const localAssistantIds = localAssistants.map((assistant) => assistant.id);
  const validAssistantIdSet = new Set(assistants.map((assistant) => assistant.id));
  const rooms: MxRoom[] = snapshot.channels.map((channel) => {
    const kind = channel.kind ?? "channel";
    const channelMemberIds =
      channel.memberIds !== undefined
        ? channel.memberIds.filter((id) => validAssistantIdSet.has(id))
        : localAssistantIds;
    const autoReplyAssistantId =
      kind === "channel" &&
      channel.autoReplyAssistantId !== undefined &&
      channelMemberIds.includes(channel.autoReplyAssistantId)
        ? channel.autoReplyAssistantId
        : undefined;
    return {
      id: channel.id,
      kind,
      title: channel.name,
      ...(channel.assistantId === undefined ? {} : { assistantId: channel.assistantId }),
      members:
        kind === "dm" && channel.assistantId !== undefined
          ? [ME, channel.assistantId]
          : [ME, ...channelMemberIds],
      ...(autoReplyAssistantId === undefined ? {} : { autoReplyAssistantId }),
      ...(channel.avatar === undefined ? {} : { avatar: channel.avatar }),
      ...(kind === "channel" && channel.notice !== undefined ? { notice: channel.notice } : {}),
      ...(kind === "channel" && channel.noticeUpdatedAt !== undefined
        ? { noticeUpdatedAt: parseTime(channel.noticeUpdatedAt, now) }
        : {}),
      ...(kind === "channel" && channel.noticeUpdatedBy !== undefined
        ? { noticeUpdatedBy: channel.noticeUpdatedBy }
        : {}),
      ...(channel.temporary === true ? { temporary: true } : {}),
      ...(channel.pinned === true ? { pinned: true } : {}),
      ...(channel.pinnedAt !== undefined ? { pinnedAt: parseTime(channel.pinnedAt, now) } : {}),
      ...(channel.muted === true ? { muted: true } : {}),
      ...(channel.flagged === true ? { flagged: true } : {}),
      lastAt: lastAtByRoom.get(channel.id) ?? parseTime(channel.createdAt, now),
      readSeq: channel.readSeq ?? 0,
      unread: unreadByRoom.get(channel.id) ?? 0,
      ...((unreadMentionsByRoom.get(channel.id) ?? 0) > 0
        ? { unreadMentions: unreadMentionsByRoom.get(channel.id)! }
        : {}),
    };
  });

  const bindings: MxBinding[] = snapshot.bindings.map((binding) => ({
    roomId: binding.channelId,
    assistantId: binding.assistantId,
    ...(binding.thread === undefined ? {} : { thread: binding.thread }),
    ...(binding.environmentId === undefined ? {} : { environmentId: binding.environmentId }),
    threadId: binding.threadId,
  }));

  const docs: ReadonlyArray<MxDoc> | undefined =
    snapshot.docs === undefined
      ? undefined
      : snapshot.docs.map((doc) => ({
          channelId: doc.channelId,
          name: doc.name,
          relativePath: doc.relativePath,
          path: doc.path,
          sizeBytes: doc.sizeBytes,
          updatedAt: parseTime(doc.updatedAt, now),
        }));

  return {
    assistants,
    ...(formerAssistants.length > 0 ? { formerAssistants } : {}),
    rooms,
    messages,
    ...(snapshot.olderMessageCounts !== undefined
      ? { olderMessageCounts: snapshot.olderMessageCounts }
      : {}),
    bindings,
    ...(docs !== undefined ? { docs } : {}),
    ...(snapshot.topicSubscriptions !== undefined
      ? { topicSubscriptions: snapshot.topicSubscriptions }
      : {}),
    ...(snapshot.archivedTopics !== undefined ? { archivedTopics: snapshot.archivedTopics } : {}),
    ...(snapshot.topicTitles !== undefined ? { topicTitles: snapshot.topicTitles } : {}),
    ...(snapshot.syncSessionMessages === false ? { syncSessionMessages: false } : {}),
    ...(snapshot.remotePeers !== undefined ? { remotePeers: snapshot.remotePeers } : {}),
    now,
  };
}
