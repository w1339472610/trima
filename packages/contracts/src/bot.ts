import * as Schema from "effect/Schema";

import { EnvironmentId, IsoDateTime, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ChatAttachment } from "./chatAttachment.ts";
import { ProviderOptionSelections } from "./model.ts";
import { RuntimeMode } from "./providerPolicy.ts";

/**
 * The bot layer: a space of channels where assistants answer the person and hand work to each
 * other. Each assistant talks through one durable T3 thread per channel, and each task it is
 * handed runs in a thread of its own. The layer keeps only the channel log, tasks and inbox.
 */
export const BotAssistantId = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_-]{1,64}$/));
export type BotAssistantId = typeof BotAssistantId.Type;

const BOT_REMOTE_ASSISTANT_PREFIX = "remote:";

export const BotRemoteAssistantId = Schema.String.check(
  Schema.isPattern(/^remote:[a-zA-Z0-9._-]+:[a-zA-Z0-9_-]{1,64}$/),
);
export type BotRemoteAssistantId = typeof BotRemoteAssistantId.Type;

/** Either a local assistant id or a qualified remote assistant id (`remote:<envId>:<assistantId>`). */
export const BotParticipantId = Schema.Union([BotAssistantId, BotRemoteAssistantId]);
export type BotParticipantId = typeof BotParticipantId.Type;

export function makeRemoteAssistantId(
  environmentId: string,
  remoteAssistantId: string,
): BotRemoteAssistantId {
  return `${BOT_REMOTE_ASSISTANT_PREFIX}${environmentId}:${remoteAssistantId}` as BotRemoteAssistantId;
}

function parseRemoteAssistantId(
  id: string,
): { readonly environmentId: EnvironmentId; readonly remoteAssistantId: BotAssistantId } | null {
  if (!id.startsWith(BOT_REMOTE_ASSISTANT_PREFIX)) return null;
  const rest = id.slice(BOT_REMOTE_ASSISTANT_PREFIX.length);
  const sep = rest.indexOf(":");
  if (sep <= 0 || sep === rest.length - 1) return null;
  const envPart = rest.slice(0, sep);
  const assistantPart = rest.slice(sep + 1);
  if (!/^[a-zA-Z0-9._-]+$/.test(envPart) || !/^[a-zA-Z0-9_-]{1,64}$/.test(assistantPart)) {
    return null;
  }
  return {
    environmentId: EnvironmentId.make(envPart),
    remoteAssistantId: assistantPart as BotAssistantId,
  };
}

export function isRemoteAssistantId(id: string): boolean {
  return parseRemoteAssistantId(id) !== null;
}

export const BotModelSelection = Schema.Struct({
  instanceId: TrimmedNonEmptyString,
  model: TrimmedNonEmptyString,
  options: Schema.optionalKey(ProviderOptionSelections),
});
export type BotModelSelection = typeof BotModelSelection.Type;

export const BotAvatarShape = Schema.Literals([
  // Classic Bloub silhouettes (plus Trima logo)
  "trima",
  "blob",
  "squircle",
  "capsule",
  "orb",
  "pillow",
  "cat",
  "bear",
  "ghost",
  "bot",
  "star",
  "clover",
  // Tilted Pop-Blocks (方案 F 歪头软积木)
  "pop-sq",
  "pop-tri",
  "pop-hex",
  "pop-pill",
  "pop-drop",
  "pop-circ",
  // Squishy Keycap / Silicone (硅胶软积木)
  "keycap-dome",
  "keycap-pebble",
  "keycap-bun",
  "keycap-pill",
  "keycap-arch",
  "keycap-cloud",
  // Kawaii Bento Snacks (萌系小食便当)
  "snack-onigiri",
  "snack-pudding",
  "snack-boba",
  "snack-toast",
  "snack-peach",
  "snack-donut",
  // Comic Die-Cut Stickers (涂鸦贴纸风)
  "sticker-cat",
  "sticker-toast",
  "sticker-mochi",
  "sticker-star",
  "sticker-bear",
  "sticker-ghost",
  // Pocket Pixel Pets (像素电子宠)
  "pixel-cat",
  "pixel-bot",
  "pixel-frog",
  "pixel-chick",
  "pixel-bunny",
  "pixel-octo",
  // Peek (探头)
  "peek-01",
  "peek-02",
  "peek-03",
  "peek-04",
  "peek-05",
  // Loop (绕绕)
  "loop-01",
  "loop-02",
  "loop-03",
  "loop-04",
  "loop-05",
  // Bite (缺一口)
  "bite-01",
  "bite-02",
  "bite-03",
  "bite-04",
  "bite-05",
]);
export type BotAvatarShape = typeof BotAvatarShape.Type;

export const BotAvatarEyes = Schema.Literals([
  "trima",
  "dots",
  "glossy",
  "happy",
  "wink",
  "calm",
  "side",
  "googly",
  "bigsmall",
  "starry",
  "cool",
  "sleepy",
]);
export type BotAvatarEyes = typeof BotAvatarEyes.Type;

export const BotMemoryTidySchedule = Schema.Literals(["threshold", "daily", "weekly", "off"]);
export type BotMemoryTidySchedule = typeof BotMemoryTidySchedule.Type;

export const BotMemoryTidyOutcome = Schema.Literals(["updated", "noop", "rejected", "failed"]);
export type BotMemoryTidyOutcome = typeof BotMemoryTidyOutcome.Type;

export const BotMemoryTidyStatus = Schema.Struct({
  lastTidiedAt: Schema.optionalKey(Schema.Number),
  runCount: Schema.Number,
  lastOutcome: Schema.optionalKey(BotMemoryTidyOutcome),
  lastArchivedCount: Schema.optionalKey(Schema.Number),
  lastTrigger: Schema.optionalKey(Schema.Literals(["schedule", "manual"])),
  lastModel: Schema.optionalKey(Schema.String),
  lastMessage: Schema.optionalKey(Schema.String),
  lastErrorAt: Schema.optionalKey(Schema.Number),
});
export type BotMemoryTidyStatus = typeof BotMemoryTidyStatus.Type;

export const BotAssistant = Schema.Struct({
  id: BotAssistantId,
  name: TrimmedNonEmptyString,
  tagline: Schema.String,
  /** Optional custom avatar colour (hex), silhouette, eyes, emoji, or resized data URL image. */
  avatarInk: Schema.optionalKey(Schema.String),
  avatarShape: Schema.optionalKey(BotAvatarShape),
  avatarEyes: Schema.optionalKey(BotAvatarEyes),
  avatarEmoji: Schema.optionalKey(Schema.String),
  avatarImage: Schema.optionalKey(Schema.String),
  /** Who it is and how it works: given to it on every turn. */
  job: Schema.String,
  /** Default ways of working (做法); this turn's ask wins over them. */
  ways: Schema.optionalKey(Schema.Array(Schema.String)),
  /** Standing rules the person asked it to keep (规矩). */
  rules: Schema.optionalKey(Schema.Array(Schema.String)),
  /** What it may need to know before starting (开工前会问). */
  needs: Schema.optionalKey(Schema.String),
  /** MCP server names explicitly hidden from this assistant's threads. */
  disabledMcpServers: Schema.optionalKey(Schema.Array(TrimmedNonEmptyString)),
  /** Optional max concurrent running tasks before queuing new ones. Omitted or 0 means unlimited parallel. */
  maxConcurrency: Schema.optionalKey(Schema.Number),
  /** Whether Trima cross-session assistant memory (`notes_*`) is enabled. Omitted means true. */
  memoryEnabled: Schema.optionalKey(Schema.Boolean),
  /** Optional model override for this assistant's cross-session memory tidy task; null/omitted follows the background model. */
  memoryTidyModel: Schema.optionalKey(Schema.NullOr(BotModelSelection)),
  /** Optional schedule mode for automatic memory tidy (`threshold` by default). */
  memoryTidySchedule: Schema.optionalKey(BotMemoryTidySchedule),
  /** Optional fact-count threshold for automatic memory tidy (default 60, clamped 5..200). */
  memoryTidyThreshold: Schema.optionalKey(Schema.Number),
  canDispatch: Schema.Boolean,
  /** Empty means a folder of its own under the T3 home. */
  workspaceRoot: Schema.String,
  modelSelection: Schema.NullOr(BotModelSelection),
  runtimeMode: RuntimeMode,
  builtin: Schema.optional(Schema.Boolean),
});
export type BotAssistant = typeof BotAssistant.Type;

/** Preserved identity of an offboarded assistant so historical messages keep its name and avatar. */
export const BotFormerAssistant = Schema.Struct({
  id: BotAssistantId,
  name: TrimmedNonEmptyString,
  tagline: Schema.optionalKey(Schema.String),
  avatarInk: Schema.optionalKey(Schema.String),
  avatarShape: Schema.optionalKey(BotAvatarShape),
  avatarEyes: Schema.optionalKey(BotAvatarEyes),
  avatarEmoji: Schema.optionalKey(Schema.String),
  avatarImage: Schema.optionalKey(Schema.String),
  departedAt: IsoDateTime,
});
export type BotFormerAssistant = typeof BotFormerAssistant.Type;

export const BotRemotePeerState = Schema.Literals([
  "reachable",
  "unreachable",
  "expired",
  "incompatible",
]);
export type BotRemotePeerState = typeof BotRemotePeerState.Type;

/** Lightweight read-only mirror of an assistant discovered on a linked peer environment. */
export const BotRemoteAssistant = Schema.Struct({
  id: BotRemoteAssistantId,
  remoteAssistantId: BotAssistantId,
  environmentId: EnvironmentId,
  environmentLabel: Schema.String,
  status: BotRemotePeerState,
  name: TrimmedNonEmptyString,
  tagline: Schema.String,
  avatarInk: Schema.optionalKey(Schema.String),
  avatarShape: Schema.optionalKey(BotAvatarShape),
  avatarEyes: Schema.optionalKey(BotAvatarEyes),
  avatarEmoji: Schema.optionalKey(Schema.String),
  avatarImage: Schema.optionalKey(Schema.String),
  canDispatch: Schema.Boolean,
  workspaceRoot: Schema.String,
  runtimeMode: RuntimeMode,
});
export type BotRemoteAssistant = typeof BotRemoteAssistant.Type;

/** Health summary of a linked peer environment as last probed for its bot roster. */
export const BotRemotePeer = Schema.Struct({
  environmentId: EnvironmentId,
  label: Schema.String,
  status: BotRemotePeerState,
  assistantCount: Schema.Number,
  error: Schema.optionalKey(Schema.String),
});
export type BotRemotePeer = typeof BotRemotePeer.Type;

export const BotChannelKind = Schema.Literals(["dm", "channel"]);
export type BotChannelKind = typeof BotChannelKind.Type;

export const BotChannelAvatar = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("cluster"),
  }),
  Schema.Struct({
    kind: Schema.Literal("text"),
    text: Schema.optionalKey(Schema.String),
    ink: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal("emoji"),
    emoji: Schema.String,
    ink: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    kind: Schema.Literal("image"),
    image: Schema.String,
  }),
]);
export type BotChannelAvatar = typeof BotChannelAvatar.Type;

export const BotChannel = Schema.Struct({
  id: Schema.String,
  name: TrimmedNonEmptyString,
  kind: Schema.optionalKey(BotChannelKind),
  /** The assistant this private chat is with, when `kind === "dm"`. */
  assistantId: Schema.optionalKey(BotParticipantId),
  /** Assistants in this channel, when `kind === "channel"`. Omitted means all local assistants. */
  memberIds: Schema.optionalKey(Schema.Array(BotParticipantId)),
  /** Optional assistant that replies automatically to unmentioned messages in this channel (off when omitted). */
  autoReplyAssistantId: Schema.optionalKey(BotAssistantId),
  /** Custom channel avatar; omitted uses the default (cluster for lobby, first-char tile otherwise). */
  avatar: Schema.optionalKey(BotChannelAvatar),
  /** Highest message `seq` the person has read in this channel. */
  readSeq: Schema.optionalKey(Schema.Number),
  /** Highest message `seq` active when the user stopped work in this channel; late callbacks before it stay quiet. */
  stoppedThroughSeq: Schema.optionalKey(Schema.Number),
  /** Optional shared channel notice / guidelines (Markdown) injected into channel assistants (not task threads). */
  notice: Schema.optionalKey(Schema.String),
  /** ISO timestamp when the channel notice was last updated. */
  noticeUpdatedAt: Schema.optionalKey(IsoDateTime),
  /** Who last updated the channel notice (`"user"` or an assistant id). */
  noticeUpdatedBy: Schema.optionalKey(Schema.String),
  /** Optional flag for temporary channels created via merge-forward. */
  temporary: Schema.optionalKey(Schema.Boolean),
  /** Whether this channel or DM is pinned across devices. */
  pinned: Schema.optionalKey(Schema.Boolean),
  /** ISO timestamp when this channel or DM was pinned (for cross-device ordering). */
  pinnedAt: Schema.optionalKey(IsoDateTime),
  /** Whether this channel or DM is muted (do-not-disturb) across devices. */
  muted: Schema.optionalKey(Schema.Boolean),
  /** Whether this channel or DM is flagged/starred across devices. */
  flagged: Schema.optionalKey(Schema.Boolean),
  createdAt: IsoDateTime,
});
export type BotChannel = typeof BotChannel.Type;

export const BotWorkStepKind = Schema.Literals([
  "think",
  "read",
  "find",
  "edit",
  "test",
  "check",
  "shell",
  "web",
  "commit",
  "git",
  "write",
  "subagent",
  "tool",
]);
export type BotWorkStepKind = typeof BotWorkStepKind.Type;

/** One step of a turn, as the channel shows it: what kind of thing was done, and to what. */
export const BotWorkStep = Schema.Struct({
  k: BotWorkStepKind,
  target: Schema.optionalKey(Schema.String),
  failed: Schema.optionalKey(Schema.Boolean),
  driver: Schema.optionalKey(Schema.String),
  providerInstanceId: Schema.optionalKey(Schema.String),
  at: Schema.optionalKey(Schema.Number),
  detail: Schema.optionalKey(Schema.String),
});
export type BotWorkStep = typeof BotWorkStep.Type;

/** Chronological process item synced from the underlying session turn (tool step, reasoning, or intermediate non-conclusion text). */
export const BotProcessItem = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("step"),
    step: BotWorkStep,
    active: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({
    kind: Schema.Literal("thought"),
    text: Schema.String,
    active: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({
    kind: Schema.Literal("message"),
    text: Schema.String,
    streaming: Schema.optionalKey(Schema.Boolean),
  }),
]);
export type BotProcessItem = typeof BotProcessItem.Type;

/** Current plan step of a running task: 「第 N/M 步：…」。 */
export const BotTaskStep = Schema.Struct({
  index: Schema.Number,
  total: Schema.Number,
  label: Schema.String,
  since: IsoDateTime,
});
export type BotTaskStep = typeof BotTaskStep.Type;

/** `answer`: a reply of an assistant. `task`: work handed out. `task-mirror`: linked task entry in the doer's DM. `task-result`: full delivery inside the task topic. `task-report`: full delivery echoed to the main flow. `task-note`: additions. */
export const BotMessageCard = Schema.Struct({
  kind: Schema.Literals([
    "answer",
    "task",
    "task-mirror",
    "task-result",
    "task-report",
    "task-note",
  ]),
  state: Schema.Literals(["working", "done", "failed"]),
  queued: Schema.optionalKey(Schema.Boolean),
  startedAt: Schema.optionalKey(IsoDateTime),
  /** Progress notes the assistant sent while working. */
  notes: Schema.Array(Schema.String),
  /** Steps taken during the turn; live while working, persisted on finish. */
  trail: Schema.optionalKey(Schema.Array(BotWorkStep)),
  /** Chronological session process (tool steps, reasoning, intermediate non-conclusion text); live while working, persisted on finish without the final conclusion. */
  process: Schema.optionalKey(Schema.Array(BotProcessItem)),
  /** Live status line while working (in-memory only, not persisted). */
  statusText: Schema.optionalKey(Schema.String),
  /** Stopped on an approval or question and waiting for the person (in-memory only). */
  waiting: Schema.optionalKey(Schema.Boolean),
  /** Elapsed time in ms, persisted when the turn ends. */
  tookMs: Schema.optionalKey(Schema.Number),
  /** Previous main-flow `task-report` seq replaced by this newer report. */
  supersedes: Schema.optionalKey(Schema.Number),
  taskId: Schema.optionalKey(Schema.String),
  title: Schema.optionalKey(Schema.String),
  reason: Schema.optionalKey(Schema.String),
});
export type BotMessageCard = typeof BotMessageCard.Type;

export const BotReaction = Schema.Struct({
  word: Schema.String,
  who: Schema.Array(Schema.String),
});
export type BotReaction = typeof BotReaction.Type;

export const BotChoiceOption = Schema.Struct({
  label: Schema.String,
  desc: Schema.optionalKey(Schema.String),
  recommended: Schema.optionalKey(Schema.Boolean),
  value: Schema.optionalKey(Schema.String),
});
export type BotChoiceOption = typeof BotChoiceOption.Type;

export const BotChoiceCard = Schema.Struct({
  title: Schema.String,
  options: Schema.Array(BotChoiceOption),
  answer: Schema.optionalKey(Schema.String),
  /** Set when this card bridges a T3 RuntimeRequest (approval or user input). */
  runtimeRequestId: Schema.optionalKey(Schema.String),
  runtimeThreadId: Schema.optionalKey(Schema.String),
  runtimeKind: Schema.optionalKey(Schema.Literals(["approval", "user_input"])),
  runtimeQuestionId: Schema.optionalKey(Schema.String),
});
export type BotChoiceCard = typeof BotChoiceCard.Type;

export const BotAssistantProposalState = Schema.Literals(["pending", "confirmed", "cancelled"]);
export type BotAssistantProposalState = typeof BotAssistantProposalState.Type;

export const BotAssistantProposal = Schema.Struct({
  state: BotAssistantProposalState,
  /** Proposed assistants (while pending/cancelled) or the created assistants (once confirmed). */
  assistants: Schema.Array(BotAssistant),
});
export type BotAssistantProposal = typeof BotAssistantProposal.Type;

export const BotAssistantProposalOverride = Schema.Struct({
  id: BotAssistantId,
  name: TrimmedNonEmptyString,
  tagline: Schema.optionalKey(Schema.String),
  job: Schema.optionalKey(Schema.String),
  avatarInk: Schema.optionalKey(Schema.String),
  avatarShape: Schema.optionalKey(BotAvatarShape),
  avatarEyes: Schema.optionalKey(BotAvatarEyes),
});
export type BotAssistantProposalOverride = typeof BotAssistantProposalOverride.Type;

export const BotDigestItemTone = Schema.Literals(["warn", "error", "info"]);
export type BotDigestItemTone = typeof BotDigestItemTone.Type;

export const BotDigestItemTier = Schema.Literals(["needs_you", "auto_closed", "low"]);
export type BotDigestItemTier = typeof BotDigestItemTier.Type;

export const BotDigestItemStatus = Schema.Literals(["open", "done", "snoozed", "auto_closed"]);
export type BotDigestItemStatus = typeof BotDigestItemStatus.Type;

export const BotDigestItemAction = Schema.Literals(["done", "snooze", "restore", "reopen_auto"]);
export type BotDigestItemAction = typeof BotDigestItemAction.Type;

export const BotDigestItem = Schema.Struct({
  /** Stable identifier for item-level actions (收尾 / 稍后 / 撤回收尾). */
  id: Schema.optionalKey(Schema.String),
  title: Schema.String,
  /** Short right-aligned meta badge, e.g. 「等待 9 小时」 or 「待拍板」. */
  meta: Schema.optionalKey(Schema.String),
  /** Optional secondary line explaining the item. */
  detail: Schema.optionalKey(Schema.String),
  /** Short Agent triage or auto-close reason shown when expanded. */
  reason: Schema.optionalKey(Schema.String),
  tier: Schema.optionalKey(BotDigestItemTier),
  /** Pinned to the top of `needs_you` and never folded. */
  approval: Schema.optionalKey(Schema.Boolean),
  status: Schema.optionalKey(BotDigestItemStatus),
  snoozedUntil: Schema.optionalKey(IsoDateTime),
  tone: Schema.optionalKey(BotDigestItemTone),
  assistantId: Schema.optionalKey(Schema.String),
  channelId: Schema.optionalKey(Schema.String),
  seq: Schema.optionalKey(Schema.Number),
  taskId: Schema.optionalKey(Schema.String),
  inboxId: Schema.optionalKey(Schema.String),
});
export type BotDigestItem = typeof BotDigestItem.Type;

export const BotDigestCard = Schema.Struct({
  kind: Schema.Literals(["stall", "briefing"]),
  title: Schema.String,
  summary: Schema.optionalKey(Schema.String),
  items: Schema.Array(BotDigestItem),
});
export type BotDigestCard = typeof BotDigestCard.Type;

export const BotFileRef = Schema.Struct({
  path: TrimmedNonEmptyString,
  workspace: Schema.optionalKey(Schema.String),
  name: Schema.optionalKey(TrimmedNonEmptyString),
});
export type BotFileRef = typeof BotFileRef.Type;

export const BotHtmlRenderRef = Schema.Struct({
  attachmentId: TrimmedNonEmptyString,
  title: Schema.String,
  height: Schema.Number,
  heights: Schema.optionalKey(Schema.Array(Schema.Tuple([Schema.Number, Schema.Number]))),
});
export type BotHtmlRenderRef = typeof BotHtmlRenderRef.Type;

export const BotTopicRef = Schema.Struct({
  channelId: Schema.String,
  recordSeq: Schema.Number,
  title: TrimmedNonEmptyString,
  taskId: Schema.optionalKey(Schema.String),
});
export type BotTopicRef = typeof BotTopicRef.Type;

export const BotForwardedBundleItem = Schema.Struct({
  seq: Schema.Number,
  by: Schema.String,
  via: Schema.optionalKey(Schema.String),
  text: Schema.String,
  createdAt: IsoDateTime,
});
export type BotForwardedBundleItem = typeof BotForwardedBundleItem.Type;

export const BotForkSource = Schema.Struct({
  /** Source T3 thread id for this assistant's native session fork. */
  threadId: Schema.String,
  /** Source T3 run id at this assistant's last reply within the forked prefix. */
  runId: Schema.String,
  /** Channel seq of that assistant's last reply; messages after this up to cutoffSeq are sent as delta. */
  seenUpToSeq: Schema.Number,
  /** Marked true once this assistant's session in the forked topic has forked from `threadId`. */
  forked: Schema.optionalKey(Schema.Boolean),
});
export type BotForkSource = typeof BotForkSource.Type;

export const BotForwardedBundle = Schema.Struct({
  title: TrimmedNonEmptyString,
  sourceChannelId: Schema.String,
  sourceThread: Schema.optionalKey(Schema.Number),
  /** Distinguishes a topic fork ("fork") from a merge-forward ("forward"). */
  kind: Schema.optionalKey(Schema.Literals(["forward", "fork"])),
  /** Cutoff message seq in the source topic/room when `kind === "fork"`. */
  cutoffSeq: Schema.optionalKey(Schema.Number),
  items: Schema.Array(BotForwardedBundleItem),
  /** True when the bundled items form a contiguous prefix of the source topic/room. */
  contiguousPrefix: Schema.optionalKey(Schema.Boolean),
  /** Per-assistant fork anchors collected across the contiguous prefix, keyed by assistant id. */
  forkSources: Schema.optionalKey(Schema.Record(Schema.String, BotForkSource)),
  /** Assistant id eligible for silent native session fork when mentioned in the new topic. */
  sourceAssistantId: Schema.optionalKey(BotParticipantId),
  /** Source T3 thread id for silent native session fork. */
  sourceThreadId: Schema.optionalKey(Schema.String),
  /** Source T3 run id at the cutoff message for silent native session fork. */
  sourceRunId: Schema.optionalKey(Schema.String),
  /** Marked true once the new topic's session silently forked from `sourceThreadId`. */
  forked: Schema.optionalKey(Schema.Boolean),
});
export type BotForwardedBundle = typeof BotForwardedBundle.Type;

export const BotSessionMessageRef = Schema.Struct({
  threadId: Schema.String,
  messageId: Schema.String,
  runId: Schema.optionalKey(Schema.String),
});
export type BotSessionMessageRef = typeof BotSessionMessageRef.Type;

export const BotMessage = Schema.Struct({
  seq: Schema.Number,
  channelId: Schema.String,
  /** `user`, `host`, or an assistant id. */
  by: Schema.String,
  /** Relayed on behalf of `by` by another assistant (e.g. a task brief handed over in its topic). */
  via: Schema.optionalKey(Schema.String),
  text: Schema.String,
  /** Pictures and files sent with it. An upload's id is replaced by the copy the assistant's thread keeps. */
  attachments: Schema.optionalKey(Schema.Array(ChatAttachment)),
  /** Workspace/local files created or edited during this turn, for the channel's files drawer. */
  files: Schema.optionalKey(Schema.Array(BotFileRef)),
  /** Interactive HTML artifacts published by `html_render` during this turn. */
  htmlRenders: Schema.optionalKey(Schema.Array(BotHtmlRenderRef)),
  /** Previous or reused topics referenced by this reply, for quick topic-jump links below the bubble. */
  topicRefs: Schema.optionalKey(Schema.Array(BotTopicRef)),
  /** Bundled chat history card created via multi-select "开新话题" or "合并转发". */
  forwardedBundle: Schema.optionalKey(BotForwardedBundle),
  /** Underlying T3 run id that produced this assistant message, enabling silent native session fork. */
  sourceRunId: Schema.optionalKey(Schema.String),
  /** Underlying thread message(s) this channel message was dispatched into, for retraction sync. */
  sessionRefs: Schema.optionalKey(Schema.Array(BotSessionMessageRef)),
  /** The message this one answers. */
  replyTo: Schema.optionalKey(Schema.Number),
  /** All request seqs answered together when multiple consecutive messages were batched in one turn. */
  replyToSeqs: Schema.optionalKey(Schema.Array(Schema.Number)),
  /** Thread root seq (one level deep), when posted inside a topic. */
  thread: Schema.optionalKey(Schema.Number),
  mentions: Schema.Array(Schema.String),
  card: Schema.optionalKey(BotMessageCard),
  choice: Schema.optionalKey(BotChoiceCard),
  assistantProposal: Schema.optionalKey(BotAssistantProposal),
  digest: Schema.optionalKey(BotDigestCard),
  reacts: Schema.optionalKey(Schema.Array(BotReaction)),
  /** Several messages reached the assistant in one turn; the answer is on the first. */
  joinedInto: Schema.optionalKey(Schema.Number),
  /** Set when this message was mirrored back from a native assistant session (`threadId`). */
  fromSession: Schema.optionalKey(Schema.String),
  clientRef: Schema.optionalKey(Schema.String),
  /** Optional flag for temporary channels created via merge-forward. */
  temporary: Schema.optionalKey(Schema.Boolean),
  /** Whether this channel or DM is pinned across devices. */
  pinned: Schema.optionalKey(Schema.Boolean),
  /** ISO timestamp when this channel or DM was pinned (for cross-device ordering). */
  pinnedAt: Schema.optionalKey(IsoDateTime),
  /** Whether this channel or DM is muted (do-not-disturb) across devices. */
  muted: Schema.optionalKey(Schema.Boolean),
  /** Whether this channel or DM is flagged/starred across devices. */
  flagged: Schema.optionalKey(Schema.Boolean),
  createdAt: IsoDateTime,
});
export type BotMessage = typeof BotMessage.Type;

export const BotTaskMode = Schema.Literals(["collaborate", "handoff"]);
export type BotTaskMode = typeof BotTaskMode.Type;

export const BotTaskStatus = Schema.Literals([
  "queued",
  "waiting_dependency",
  "running",
  "waiting",
  "done",
  "failed",
  "stopped",
]);
export type BotTaskStatus = typeof BotTaskStatus.Type;

export const BotTask = Schema.Struct({
  id: Schema.String,
  title: TrimmedNonEmptyString,
  brief: Schema.String,
  requesterId: BotAssistantId,
  doerId: BotParticipantId,
  channelId: Schema.String,
  /** Origin channel when dispatched from a different channel or DM than `channelId`. */
  originChannelId: Schema.optionalKey(Schema.String),
  /** Dispatch mode: `collaborate` retains ownership and wakes requester; `handoff` transfers ownership. */
  mode: Schema.optionalKey(BotTaskMode),
  /** Upstream task ids that must complete (`done`) before this task starts. */
  dependsOn: Schema.optionalKey(Schema.Array(Schema.String)),
  /** Parent task id when dispatched from inside another task session (nested collaboration). */
  parentTaskId: Schema.optionalKey(Schema.String),
  /** Why this task was blocked or cancelled due to upstream failure/stop. */
  blockedReason: Schema.optionalKey(Schema.String),
  /** Optional target environment id for future multi-machine execution (omitted = local). */
  environmentId: Schema.optionalKey(Schema.String),
  /** Optional idempotency key to prevent duplicate dispatches across retries or peer relays. */
  idempotencyKey: Schema.optionalKey(Schema.String),
  /** The person's message the requester was answering when it handed this out. */
  requestSeq: Schema.Number,
  /** The message the round under way answers: the request, or the last note added to the task. */
  answerSeq: Schema.optionalKey(Schema.Number),
  /** The `task` card in the channel that records it. */
  recordSeq: Schema.Number,
  /** Mirrored task card in the doer's DM, when dispatched from another channel/DM. */
  doerDm: Schema.optionalKey(
    Schema.Struct({
      channelId: Schema.String,
      seq: Schema.Number,
    }),
  ),
  threadId: Schema.NullOr(Schema.String),
  projectId: Schema.NullOr(Schema.String),
  /** Optional task-specific working directory overriding the assistant's default workspaceRoot. */
  workspaceRoot: Schema.optionalKey(Schema.String),
  /** Optional task-specific model override; when unset, uses the assistant or project default. */
  modelSelection: Schema.optionalKey(BotModelSelection),
  status: BotTaskStatus,
  /** Depth in an automated supervisor/mention follow-up chain (0 = user-initiated). */
  followUpDepth: Schema.optionalKey(Schema.Number),
  /** Whether settling this task wakes `requesterId` to continue orchestrating (defaults to true). */
  wakeRequester: Schema.optionalKey(Schema.Boolean),
  /** Live plan step while running (in-memory only, not persisted). */
  step: Schema.optionalKey(BotTaskStep),
  result: Schema.optionalKey(Schema.String),
  /** Timestamp of the latest formal progress report sent via `chat_report`. */
  lastReportAt: Schema.optionalKey(IsoDateTime),
  archived: Schema.optionalKey(Schema.Boolean),
  /** Explicitly flagged as needing the user's decision, confirmation, or intervention. */
  needsYou: Schema.optionalKey(Schema.Boolean),
  /** Short explanation shown when `needsYou` is true. */
  needsYouReason: Schema.optionalKey(Schema.String),
  snoozedUntil: Schema.optionalKey(IsoDateTime),
  createdAt: IsoDateTime,
  endedAt: Schema.optionalKey(IsoDateTime),
});
export type BotTask = typeof BotTask.Type;

/** What waits for the person: `pending` until they archive it or say it needs no look. */
export const BotInboxState = Schema.Literals(["pending", "archived", "dismissed"]);
export type BotInboxState = typeof BotInboxState.Type;

export const BotInboxItem = Schema.Struct({
  id: Schema.String,
  taskId: Schema.String,
  title: TrimmedNonEmptyString,
  excerpt: Schema.String,
  channelId: Schema.String,
  state: BotInboxState,
  snoozedUntil: Schema.optionalKey(IsoDateTime),
  createdAt: IsoDateTime,
  decidedAt: Schema.optionalKey(IsoDateTime),
});
export type BotInboxItem = typeof BotInboxItem.Type;

/** Where an assistant's durable thread for a channel (or one of its topics) is, so the client can open it. */
export const BotBinding = Schema.Struct({
  channelId: Schema.String,
  assistantId: BotParticipantId,
  /** Set when this binding belongs to a non-task topic in the channel; omitted for the main flow. */
  thread: Schema.optionalKey(Schema.Number),
  /** Set when the underlying thread lives on a linked remote environment (omitted = local). */
  environmentId: Schema.optionalKey(EnvironmentId),
  threadId: Schema.String,
  projectId: Schema.String,
  /** Highest channel message seq this session has already seen (delta cursor for room history). */
  lastSeenSeq: Schema.optionalKey(Schema.Number),
  /** Fingerprint of the static persona last injected into this session across restarts. */
  personaFingerprint: Schema.optionalKey(Schema.String),
  /** Channel notice last delivered to this session, so mid-conversation edits propagate across restarts. */
  noticeFingerprint: Schema.optionalKey(Schema.String),
});
export type BotBinding = typeof BotBinding.Type;

export const BotFeishuService = Schema.Literals(["feishu", "lark"]);
export type BotFeishuService = typeof BotFeishuService.Type;

export const BotFeishuConnectionStatus = Schema.Literals([
  "idle",
  "connecting",
  "connected",
  "reconnecting",
  "conflict",
  "error",
]);
export type BotFeishuConnectionStatus = typeof BotFeishuConnectionStatus.Type;

/** Present only while a QR registration waits for the scan, or after it failed. */
export const BotFeishuRegistrationStatus = Schema.Literals(["pending", "expired", "error"]);
export type BotFeishuRegistrationStatus = typeof BotFeishuRegistrationStatus.Type;

export const BotFeishuRegistrationState = Schema.Struct({
  status: BotFeishuRegistrationStatus,
  service: BotFeishuService,
  userCode: Schema.optionalKey(Schema.String),
  verificationUrl: Schema.optionalKey(Schema.String),
  expiresAt: Schema.optionalKey(Schema.Number),
  error: Schema.optionalKey(Schema.String),
});
export type BotFeishuRegistrationState = typeof BotFeishuRegistrationState.Type;

export const BotFeishuState = Schema.Struct({
  configured: Schema.Boolean,
  service: BotFeishuService,
  appId: Schema.NullOr(Schema.String),
  ownerOpenId: Schema.NullOr(Schema.String),
  assistantId: BotAssistantId,
  status: BotFeishuConnectionStatus,
  error: Schema.optionalKey(Schema.String),
  registration: Schema.optionalKey(BotFeishuRegistrationState),
});
export type BotFeishuState = typeof BotFeishuState.Type;

export const BotProactiveInterruptedAction = Schema.Literals(["auto_resume", "notify", "ignore"]);
export type BotProactiveInterruptedAction = typeof BotProactiveInterruptedAction.Type;

export const BotProactiveStallAction = Schema.Literals(["notify", "briefing", "ignore"]);
export type BotProactiveStallAction = typeof BotProactiveStallAction.Type;

export const BotProactiveBriefingDays = Schema.Literals(["weekdays", "daily"]);
export type BotProactiveBriefingDays = typeof BotProactiveBriefingDays.Type;

export const DEFAULT_BRIEFING_AUTO_CLOSE_PROMPT =
  "仅当条目已完整交付、无待决问题、无需人再确认或验收时，自动归档收尾。涉及审批、权限授权、失败报错或需要人拍板的事项不要自动收尾。";

export const DEFAULT_NEEDS_YOU_PROMPT =
  "需要用户拍板、审批授权、补充信息、验收确认，或任务失败且无法自动恢复时，标为「需要你」（去处理）。";

export const BotProactiveConfig = Schema.Struct({
  enabled: Schema.Boolean,
  briefingEnabled: Schema.Boolean,
  briefingTime: Schema.String,
  briefingDays: BotProactiveBriefingDays,
  briefingAutoClose: Schema.optionalKey(Schema.Boolean),
  briefingAutoClosePrompt: Schema.optionalKey(Schema.String),
  needsYouPrompt: Schema.optionalKey(Schema.String),
  onInterrupted: BotProactiveInterruptedAction,
  onStall: BotProactiveStallAction,
  stallMinutes: Schema.Number,
  systemAlerts: Schema.Boolean,
  quietEnabled: Schema.Boolean,
  quietStart: Schema.String,
  quietEnd: Schema.String,
  syncFeishu: Schema.Boolean,
  autoTidyMemory: Schema.optionalKey(Schema.Boolean),
  backgroundModel: Schema.NullOr(BotModelSelection),
  dailyRunLimit: Schema.Number,
  todayRuns: Schema.optionalKey(Schema.Number),
  todayDate: Schema.optionalKey(Schema.String),
  lastBriefingDate: Schema.optionalKey(Schema.String),
});
export type BotProactiveConfig = typeof BotProactiveConfig.Type;

export const BotRoutineScheduleKind = Schema.Literals([
  "daily",
  "weekdays",
  "weekly",
  "interval",
  "once",
]);
export type BotRoutineScheduleKind = typeof BotRoutineScheduleKind.Type;

export const BotRoutineDelivery = Schema.Literals(["dm", "channel"]);
export type BotRoutineDelivery = typeof BotRoutineDelivery.Type;

export const BotRoutineRunStatus = Schema.Literals(["running", "delivered", "silent", "failed"]);
export type BotRoutineRunStatus = typeof BotRoutineRunStatus.Type;

export const BotRoutine = Schema.Struct({
  id: Schema.String,
  assistantId: BotAssistantId,
  name: TrimmedNonEmptyString,
  prompt: TrimmedNonEmptyString,
  scheduleKind: BotRoutineScheduleKind,
  time: Schema.optionalKey(Schema.String),
  weekday: Schema.optionalKey(Schema.Number),
  intervalMinutes: Schema.optionalKey(Schema.Number),
  /** Target fire / deadline timestamp for `scheduleKind === "once"` one-shot waits. */
  runAt: Schema.optionalKey(IsoDateTime),
  /** Optional task id watched by a one-shot wait; auto-cancelled when that task completes early. */
  waitForTaskId: Schema.optionalKey(Schema.String),
  /** Whether a `once` wait is removed automatically after firing (defaults to true). */
  deleteAfterRun: Schema.optionalKey(Schema.Boolean),
  quiet: Schema.Boolean,
  delivery: BotRoutineDelivery,
  deliveryChannelId: Schema.optionalKey(Schema.String),
  syncFeishu: Schema.Boolean,
  enabled: Schema.Boolean,
  lastRunAt: Schema.optionalKey(IsoDateTime),
  lastStatus: Schema.optionalKey(BotRoutineRunStatus),
  lastSummary: Schema.optionalKey(Schema.String),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type BotRoutine = typeof BotRoutine.Type;

export const BotChannelDoc = Schema.Struct({
  channelId: Schema.String,
  name: Schema.String,
  /** Path relative to the channel's docs directory (POSIX slashes, e.g. `plan.md` or `specs/api.md`). */
  relativePath: Schema.String,
  /** Absolute path on the host so the files viewer and agents can read/edit it directly. */
  path: Schema.String,
  sizeBytes: Schema.Number,
  updatedAt: IsoDateTime,
});
export type BotChannelDoc = typeof BotChannelDoc.Type;

export const BotMemoryHistoryKind = Schema.Literals(["add", "forget", "tidy", "edit", "undo"]);
export type BotMemoryHistoryKind = typeof BotMemoryHistoryKind.Type;

export const BotMemoryHistoryEntry = Schema.Struct({
  id: Schema.String,
  assistantId: BotAssistantId,
  kind: BotMemoryHistoryKind,
  summary: Schema.String,
  at: IsoDateTime,
  previousRaw: Schema.String,
  nextRaw: Schema.String,
  undoneAt: Schema.optionalKey(IsoDateTime),
});
export type BotMemoryHistoryEntry = typeof BotMemoryHistoryEntry.Type;

export const BotSnapshot = Schema.Struct({
  seq: Schema.Number,
  assistants: Schema.Array(BotAssistant),
  /** Offboarded assistants retained so historical messages preserve their name, avatar, and departed status. */
  formerAssistants: Schema.optionalKey(Schema.Array(BotFormerAssistant)),
  channels: Schema.Array(BotChannel),
  messages: Schema.Array(BotMessage),
  /** Number of older main-flow messages omitted from this snapshot, keyed by channel id. */
  olderMessageCounts: Schema.optionalKey(Schema.Record(Schema.String, Schema.Number)),
  tasks: Schema.Array(BotTask),
  inbox: Schema.Array(BotInboxItem),
  bindings: Schema.Array(BotBinding),
  /** Raw markdown of each assistant's cross-session notes (`assistant-memory/<id>.md`). */
  notes: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  /** Recent memory change history entries per assistant for audit and one-click undo. */
  memoryHistory: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.Array(BotMemoryHistoryEntry)),
  ),
  /** Per-assistant memory tidy run status (last run time, run count, outcome, model, reason). */
  memoryTidyStatus: Schema.optionalKey(Schema.Record(Schema.String, BotMemoryTidyStatus)),
  /** Per-channel curated Markdown documents stored under `bot/docs/<channelId>/`. */
  docs: Schema.optionalKey(Schema.Array(BotChannelDoc)),
  /** Self-built Feishu / Lark bot connection state (legacy summary; see `feishuByAssistant`). */
  feishu: Schema.optionalKey(BotFeishuState),
  /** Per-assistant self-built Feishu / Lark bot connection states, keyed by assistant id. */
  feishuByAssistant: Schema.optionalKey(Schema.Record(Schema.String, BotFeishuState)),
  /** Space-level proactive watchdog & daily briefing configuration. */
  proactive: Schema.optionalKey(BotProactiveConfig),
  /** Bot-level recurring routines. */
  routines: Schema.optionalKey(Schema.Array(BotRoutine)),
  /** Explicit per-topic subscription overrides keyed by `${channelId}:${rootSeq}`. */
  topicSubscriptions: Schema.optionalKey(Schema.Record(Schema.String, Schema.Boolean)),
  /** Explicit per-topic archived flags keyed by `${channelId}:${rootSeq}`. */
  archivedTopics: Schema.optionalKey(Schema.Record(Schema.String, Schema.Boolean)),
  /** Explicit per-topic custom titles keyed by `${channelId}:${rootSeq}`. */
  topicTitles: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  /** Whether direct turns in a topic/DM assistant session mirror back into the topic or DM (defaults to true). */
  syncSessionMessages: Schema.optionalKey(Schema.Boolean),
  /** Read-only assistants discovered from linked peer environments. */
  remoteAssistants: Schema.optionalKey(Schema.Array(BotRemoteAssistant)),
  /** Linked peer environments last probed for remote bots (including unreachable ones). */
  remotePeers: Schema.optionalKey(Schema.Array(BotRemotePeer)),
});
export type BotSnapshot = typeof BotSnapshot.Type;

export const BotEarlierMessagesInput = Schema.Struct({
  channelId: Schema.String,
  beforeSeq: Schema.Number,
  thread: Schema.optionalKey(Schema.Number),
  limit: Schema.optionalKey(Schema.Number),
});
export type BotEarlierMessagesInput = typeof BotEarlierMessagesInput.Type;

export const BotEarlierMessagesResult = Schema.Struct({
  messages: Schema.Array(BotMessage),
  /** Number of even earlier messages remaining on the server before this page. */
  remaining: Schema.Number,
});
export type BotEarlierMessagesResult = typeof BotEarlierMessagesResult.Type;

export const BotSearchMessagesInput = Schema.Struct({
  query: Schema.String,
  /** When omitted, searches across all channels in the space. */
  channelId: Schema.optionalKey(Schema.String),
  /** When true, returns aggregated topics (one entry per topic) instead of flat message hits. */
  topicsOnly: Schema.optionalKey(Schema.Boolean),
  limit: Schema.optionalKey(Schema.Number),
});
export type BotSearchMessagesInput = typeof BotSearchMessagesInput.Type;

export const BotTopicSearchHit = Schema.Struct({
  channelId: Schema.String,
  rootSeq: Schema.Number,
  title: Schema.String,
  starterBy: Schema.String,
  latestBy: Schema.String,
  latestSeq: Schema.Number,
  latestAt: IsoDateTime,
  previewBy: Schema.String,
  previewText: Schema.String,
  replyCount: Schema.Number,
  matchedCount: Schema.Number,
});
export type BotTopicSearchHit = typeof BotTopicSearchHit.Type;

export const BotSearchMessagesResult = Schema.Struct({
  messages: Schema.Array(BotMessage),
  /** Aggregated topic hits when `topicsOnly` is true. */
  topics: Schema.optionalKey(Schema.Array(BotTopicSearchHit)),
  /** Total number of matching messages (or topics when `topicsOnly` is true) before applying `limit`. */
  total: Schema.Number,
});
export type BotSearchMessagesResult = typeof BotSearchMessagesResult.Type;

export const BotMessageDeliveryMode = Schema.Literals(["queue", "steer"]);
export type BotMessageDeliveryMode = typeof BotMessageDeliveryMode.Type;

export const BotCommand = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("postMessage"),
    channelId: Schema.String,
    text: Schema.String,
    /** Fresh uploads, as `attachments.createUploadUrl` returned their ids. */
    attachments: Schema.optionalKey(Schema.Array(ChatAttachment)),
    replyTo: Schema.optional(Schema.Number),
    thread: Schema.optionalKey(Schema.Number),
    /** When the target session is busy: `steer` (default) injects directly, `queue` waits for the current turn. */
    delivery: Schema.optionalKey(BotMessageDeliveryMode),
    /** Sent again after a dropped connection; a message with it is not posted twice. */
    clientRef: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({ type: Schema.Literal("saveAssistant"), assistant: BotAssistant }),
  Schema.Struct({ type: Schema.Literal("deleteAssistant"), id: BotAssistantId }),
  Schema.Struct({
    type: Schema.Literal("createChannel"),
    name: TrimmedNonEmptyString,
    memberIds: Schema.optionalKey(Schema.Array(BotParticipantId)),
  }),
  Schema.Struct({
    type: Schema.Literal("updateChannel"),
    channelId: Schema.String,
    name: Schema.optionalKey(TrimmedNonEmptyString),
    memberIds: Schema.optionalKey(Schema.Array(BotParticipantId)),
    avatar: Schema.optionalKey(Schema.NullOr(BotChannelAvatar)),
    autoReplyAssistantId: Schema.optionalKey(Schema.NullOr(BotAssistantId)),
    notice: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
  Schema.Struct({
    type: Schema.Literal("deleteChannel"),
    channelId: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("clearChannelHistory"),
    channelId: Schema.String,
  }),
  Schema.Struct({ type: Schema.Literal("openDm"), assistantId: BotParticipantId }),
  Schema.Struct({ type: Schema.Literal("refreshRemoteAssistants") }),
  Schema.Struct({
    type: Schema.Literal("markRead"),
    channelId: Schema.String,
    seq: Schema.Number,
  }),
  Schema.Struct({
    type: Schema.Literal("setChannelPrefs"),
    channelId: Schema.String,
    pinned: Schema.optionalKey(Schema.Boolean),
    muted: Schema.optionalKey(Schema.Boolean),
    flagged: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({
    type: Schema.Literal("archiveTask"),
    taskId: Schema.String,
    archived: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("setTaskAttention"),
    taskId: Schema.String,
    needsYou: Schema.Boolean,
    reason: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    type: Schema.Literal("snoozeTask"),
    taskId: Schema.String,
    snoozedUntil: Schema.NullOr(IsoDateTime),
  }),
  Schema.Struct({
    type: Schema.Literal("renameTask"),
    taskId: Schema.String,
    title: TrimmedNonEmptyString,
  }),
  Schema.Struct({
    type: Schema.Literal("renameTopic"),
    channelId: Schema.String,
    thread: Schema.Number,
    title: TrimmedNonEmptyString,
  }),
  Schema.Struct({
    type: Schema.Literal("stopTurn"),
    channelId: Schema.String,
    seq: Schema.Number,
  }),
  Schema.Struct({
    type: Schema.Literal("steerTurn"),
    channelId: Schema.String,
    seq: Schema.Number,
  }),
  Schema.Struct({
    type: Schema.Literal("retryTurn"),
    channelId: Schema.String,
    seq: Schema.Number,
  }),
  Schema.Struct({
    type: Schema.Literal("toggleReaction"),
    channelId: Schema.String,
    seq: Schema.Number,
    word: TrimmedNonEmptyString,
  }),
  Schema.Struct({
    type: Schema.Literal("recallMessage"),
    channelId: Schema.String,
    seq: Schema.Number,
  }),
  Schema.Struct({
    type: Schema.Literal("deleteMessage"),
    channelId: Schema.String,
    seq: Schema.Number,
  }),
  Schema.Struct({
    type: Schema.Literal("answerCard"),
    channelId: Schema.String,
    seq: Schema.Number,
    answer: TrimmedNonEmptyString,
    /** Marks the pick as sent from an external channel, so its reply goes back there. */
    clientRef: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    type: Schema.Literal("resolveAssistantProposal"),
    channelId: Schema.String,
    seq: Schema.Number,
    action: Schema.Literals(["confirm", "cancel", "reopen"]),
    /** Kept (and optionally edited) assistants to create when `action === "confirm"`. */
    assistants: Schema.optionalKey(Schema.Array(BotAssistantProposalOverride)),
  }),
  Schema.Struct({
    type: Schema.Literal("saveNotes"),
    assistantId: BotAssistantId,
    raw: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("tidyMemory"),
    assistantId: Schema.optionalKey(BotAssistantId),
  }),
  Schema.Struct({
    type: Schema.Literal("undoMemoryChange"),
    assistantId: BotAssistantId,
    historyId: TrimmedNonEmptyString,
  }),
  Schema.Struct({
    type: Schema.Literal("setInboxState"),
    id: Schema.String,
    state: BotInboxState,
  }),
  Schema.Struct({
    type: Schema.Literal("feishuConnect"),
    service: BotFeishuService,
    appId: TrimmedNonEmptyString,
    appSecret: TrimmedNonEmptyString,
    assistantId: Schema.optionalKey(BotAssistantId),
  }),
  Schema.Struct({
    type: Schema.Literal("feishuDisconnect"),
    assistantId: Schema.optionalKey(BotAssistantId),
  }),
  Schema.Struct({
    type: Schema.Literal("feishuReconnect"),
    assistantId: Schema.optionalKey(BotAssistantId),
  }),
  Schema.Struct({
    type: Schema.Literal("feishuSetAssistant"),
    assistantId: BotAssistantId,
    fromAssistantId: Schema.optionalKey(BotAssistantId),
  }),
  Schema.Struct({
    type: Schema.Literal("feishuRegistrationBegin"),
    service: BotFeishuService,
    assistantId: Schema.optionalKey(BotAssistantId),
  }),
  Schema.Struct({
    type: Schema.Literal("feishuRegistrationCancel"),
    assistantId: Schema.optionalKey(BotAssistantId),
  }),
  Schema.Struct({
    type: Schema.Literal("saveProactive"),
    config: BotProactiveConfig,
  }),
  Schema.Struct({
    type: Schema.Literal("saveRoutine"),
    routine: BotRoutine,
  }),
  Schema.Struct({
    type: Schema.Literal("deleteRoutine"),
    id: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("runRoutineNow"),
    id: Schema.String,
  }),
  Schema.Struct({ type: Schema.Literal("triggerBriefingNow") }),
  Schema.Struct({
    type: Schema.Literal("actDigestItem"),
    channelId: Schema.String,
    seq: Schema.Number,
    itemId: Schema.String,
    action: BotDigestItemAction,
    snoozedUntil: Schema.optionalKey(IsoDateTime),
  }),
  Schema.Struct({
    type: Schema.Literal("setTopicSubscription"),
    channelId: Schema.String,
    thread: Schema.Number,
    subscribed: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("archiveTopic"),
    channelId: Schema.String,
    thread: Schema.Number,
    archived: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("setSessionSync"),
    enabled: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("forwardMessages"),
    mode: Schema.Literals(["new_topic", "channel", "temp_channel"]),
    sourceChannelId: Schema.String,
    sourceThread: Schema.optionalKey(Schema.Number),
    messageSeqs: Schema.Array(Schema.Number),
    /** Target channel/DM id when `mode === "channel"`. */
    targetChannelId: Schema.optionalKey(Schema.String),
    /** Optional title for `mode === "new_topic"` or `mode === "temp_channel"`. */
    title: Schema.optionalKey(Schema.String),
    /** Assistant member ids when `mode === "temp_channel"`. */
    memberIds: Schema.optionalKey(Schema.Array(BotParticipantId)),
    /** Optional accompanying message posted alongside the forwarded bundle card. */
    note: Schema.optionalKey(Schema.String),
    /** Client-generated ref so the UI can jump directly into the newly created topic or channel. */
    clientRef: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    type: Schema.Literal("forkTopic"),
    channelId: Schema.String,
    /** Root seq of the source topic being forked. */
    threadSeq: Schema.Number,
    /** Inclusive cutoff message seq within the topic (defaults to the latest message in the topic). */
    cutoffSeq: Schema.optionalKey(Schema.Number),
    /** Optional custom title for the forked topic. */
    title: Schema.optionalKey(Schema.String),
    /** Optional accompanying note posted on the forked topic root. */
    note: Schema.optionalKey(Schema.String),
    /** Client-generated ref so the UI can jump directly into the newly forked topic. */
    clientRef: Schema.optionalKey(Schema.String),
  }),
]);
export type BotCommand = typeof BotCommand.Type;

export class BotError extends Schema.TaggedError<BotError>()("BotError", {
  message: Schema.String,
}) {}

export const BotLibraryDocSourceKind = Schema.Literals([
  "library",
  "channel_doc",
  "attachment",
  "workspace_file",
]);
export type BotLibraryDocSourceKind = typeof BotLibraryDocSourceKind.Type;

export const BotLibraryDoc = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  name: Schema.String,
  sourceKind: BotLibraryDocSourceKind,
  /** Absolute path on host when backed by a disk file (omitted for unpromoted chat attachments). */
  path: Schema.optionalKey(Schema.String),
  /** Relative path within `bot/docs/<channelId>/` or `bot/docs/_library/`. */
  relativePath: Schema.optionalKey(Schema.String),
  attachmentId: Schema.optionalKey(Schema.String),
  channelId: Schema.optionalKey(Schema.String),
  channelName: Schema.optionalKey(Schema.String),
  seq: Schema.optionalKey(Schema.Number),
  thread: Schema.optionalKey(Schema.Number),
  /** `"user"` or assistant id. */
  authorId: Schema.optionalKey(Schema.String),
  authorName: Schema.optionalKey(Schema.String),
  excerpt: Schema.optionalKey(Schema.String),
  sizeBytes: Schema.Number,
  updatedAt: IsoDateTime,
  lastOpenedAt: Schema.optionalKey(IsoDateTime),
  starred: Schema.Boolean,
  pinned: Schema.optionalKey(Schema.Boolean),
  folder: Schema.optionalKey(Schema.String),
  deletedAt: Schema.optionalKey(IsoDateTime),
  editable: Schema.Boolean,
});
export type BotLibraryDoc = typeof BotLibraryDoc.Type;

export const BotLibraryListInput = Schema.Struct({
  query: Schema.optionalKey(Schema.String),
  includeTrashed: Schema.optionalKey(Schema.Boolean),
});
export type BotLibraryListInput = typeof BotLibraryListInput.Type;

export const BotLibraryListResult = Schema.Struct({
  docs: Schema.Array(BotLibraryDoc),
  folders: Schema.Array(Schema.String),
});
export type BotLibraryListResult = typeof BotLibraryListResult.Type;

export const BotLibraryReadInput = Schema.Struct({
  docId: TrimmedNonEmptyString,
});
export type BotLibraryReadInput = typeof BotLibraryReadInput.Type;

export const BotLibraryReadResult = Schema.Struct({
  doc: BotLibraryDoc,
  content: Schema.String,
});
export type BotLibraryReadResult = typeof BotLibraryReadResult.Type;

export const BotLibraryCreateInput = Schema.Struct({
  title: TrimmedNonEmptyString,
  content: Schema.optionalKey(Schema.String),
  channelId: Schema.optionalKey(Schema.String),
  folder: Schema.optionalKey(Schema.String),
});
export type BotLibraryCreateInput = typeof BotLibraryCreateInput.Type;

export const BotLibrarySaveInput = Schema.Struct({
  docId: TrimmedNonEmptyString,
  content: Schema.String,
  title: Schema.optionalKey(TrimmedNonEmptyString),
});
export type BotLibrarySaveInput = typeof BotLibrarySaveInput.Type;

export const BotLibraryUpdateMetaAction = Schema.Literals([
  "trash",
  "restore",
  "delete_permanently",
]);
export type BotLibraryUpdateMetaAction = typeof BotLibraryUpdateMetaAction.Type;

export const BotLibraryUpdateMetaInput = Schema.Struct({
  docId: TrimmedNonEmptyString,
  starred: Schema.optionalKey(Schema.Boolean),
  pinned: Schema.optionalKey(Schema.Boolean),
  folder: Schema.optionalKey(Schema.NullOr(Schema.String)),
  action: Schema.optionalKey(BotLibraryUpdateMetaAction),
});
export type BotLibraryUpdateMetaInput = typeof BotLibraryUpdateMetaInput.Type;

export const BotLibraryUpdateMetaResult = Schema.Struct({
  ok: Schema.Boolean,
  doc: Schema.optionalKey(BotLibraryDoc),
});
export type BotLibraryUpdateMetaResult = typeof BotLibraryUpdateMetaResult.Type;

export const BotLibraryCommentReply = Schema.Struct({
  id: Schema.String,
  authorId: Schema.String,
  authorName: Schema.String,
  authorIsBot: Schema.Boolean,
  text: Schema.String,
  createdAt: IsoDateTime,
});
export type BotLibraryCommentReply = typeof BotLibraryCommentReply.Type;

export const BotLibraryComment = Schema.Struct({
  id: Schema.String,
  docId: Schema.String,
  /** Optional quoted text snippet from the document that this comment anchors to. */
  quote: Schema.optionalKey(Schema.String),
  authorId: Schema.String,
  authorName: Schema.String,
  authorIsBot: Schema.Boolean,
  text: Schema.String,
  createdAt: IsoDateTime,
  resolvedAt: Schema.optionalKey(IsoDateTime),
  resolvedBy: Schema.optionalKey(Schema.String),
  replies: Schema.Array(BotLibraryCommentReply),
});
export type BotLibraryComment = typeof BotLibraryComment.Type;

export const BotLibraryCommentsInput = Schema.Struct({
  docId: TrimmedNonEmptyString,
});
export type BotLibraryCommentsInput = typeof BotLibraryCommentsInput.Type;

export const BotLibraryCommentsResult = Schema.Struct({
  comments: Schema.Array(BotLibraryComment),
});
export type BotLibraryCommentsResult = typeof BotLibraryCommentsResult.Type;

export const BotLibraryCommentActionKind = Schema.Literals([
  "add",
  "reply",
  "resolve",
  "reopen",
  "delete",
]);
export type BotLibraryCommentActionKind = typeof BotLibraryCommentActionKind.Type;

export const BotLibraryCommentActionInput = Schema.Struct({
  docId: TrimmedNonEmptyString,
  action: BotLibraryCommentActionKind,
  commentId: Schema.optionalKey(Schema.String),
  quote: Schema.optionalKey(Schema.String),
  text: Schema.optionalKey(Schema.String),
});
export type BotLibraryCommentActionInput = typeof BotLibraryCommentActionInput.Type;
