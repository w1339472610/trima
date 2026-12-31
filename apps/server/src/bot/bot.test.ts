import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  type BotAssistant,
  type BotMessage,
  type BotTask,
  type ChatAttachment,
  EventId,
  MessageId,
  NodeId,
  type OrchestrationV2BotOrigin,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2Run,
  type OrchestrationV2ServerCommand,
  type OrchestrationV2StoredEvent,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2TurnItem,
  PlanId,
  type Project,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  RunId,
  RuntimeRequestId,
  type ModelSelection,
  type ServerProvider,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as TestClock from "effect/testing/TestClock";
import * as Stream from "effect/Stream";

import { ServerConfig } from "../config.ts";
import { OrchestratorV2, type OrchestratorV2Shape } from "../orchestration-v2/Orchestrator.ts";
import { ThreadLaunchService } from "../orchestration-v2/ThreadLaunchService.ts";
import {
  ThreadManagementService,
  type ThreadManagementServiceShape,
  type ThreadManagementSendResult,
} from "../orchestration-v2/ThreadManagementService.ts";
import { ProjectService } from "../project/ProjectService.ts";
import { DocumentText } from "../provider/DocumentText.ts";
import { ProviderRegistry } from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import {
  Bot,
  extractTextTopicRefs,
  layer as botLayer,
  partitionTurnItemsBySegments,
  plainText,
  resolveMainReportReplyTo,
  turnOutcome,
} from "./Bot.ts";
import {
  attachmentClaimMap,
  postAttachmentProblem,
  turnAttachments,
  withClaimedAttachments,
} from "./attachments.ts";
import {
  applyDomainEvent,
  createLiveProgress,
  describeLiveStatus,
  isWaiting,
  snapshotTrail,
} from "./liveProgress.ts";
import {
  evaluateMemoryTidyNeed,
  formatFactLine,
  formatMemoryForPrompt,
  memoryContentHash,
  memorySnapshotFacts,
  parseBotMemoryFacts,
  redactSecretLike,
  parseTidyOpsReply,
} from "./memory.ts";
import {
  botSystemInstructions,
  brief,
  buildAssistantIntroMessages,
  buildMemoryOpsPrompt,
  channelContext,
  firstParagraph,
  formatDispatchTargetsUpdate,
  formatMemoryDeltaUpdate,
  inferLastSeenSeq,
  messageWords,
  messageTurnPrompt,
  outerChannelContext,
  persona,
  referenceBlock,
  staticPersonaFingerprint,
  taskOfReference,
  taskTurnPrompt,
  unseenRoomMessages,
} from "./prompt.ts";
import { formatMarkdownMirrorLine, replayRoomLog } from "./store.ts";

const at = DateTime.makeUnsafe("2026-01-01T00:00:00.000Z");
const base = (ordinal: number) => ({
  id: TurnItemId.make(`turn-item:${ordinal}`),
  threadId: ThreadId.make("thread:bot-test"),
  runId: null,
  nodeId: null,
  providerThreadId: null,
  providerTurnId: null,
  nativeItemRef: null,
  parentItemId: null,
  ordinal,
  status: "completed" as const,
  title: null,
  startedAt: at,
  completedAt: at,
  updatedAt: at,
});
const said = (ordinal: number, text: string): OrchestrationV2TurnItem => ({
  ...base(ordinal),
  type: "assistant_message",
  messageId: MessageId.make(`message:${ordinal}`),
  text,
  streaming: false,
});
const ran = (ordinal: number): OrchestrationV2TurnItem => ({
  ...base(ordinal),
  type: "command_execution",
  input: "cat hello.txt",
});
const failed = (ordinal: number, message: string): OrchestrationV2TurnItem => ({
  ...base(ordinal),
  type: "error",
  failure: { class: "provider_error", message, code: null, retryable: null },
});

const lead: BotAssistant = {
  id: "lead",
  name: "主管",
  tagline: "接需求、派活",
  job: "把要动手的活派出去。",
  canDispatch: true,
  workspaceRoot: "",
  modelSelection: null,
  runtimeMode: "full-access",
};
const dev: BotAssistant = {
  ...lead,
  id: "dev",
  name: "开发助手",
  tagline: "写代码",
  job: "负责开发。",
  canDispatch: false,
};

it("static persona fingerprint changes when the template version changes", () => {
  const withVersion = (version: string) =>
    [version, ...staticPersonaFingerprint(lead, "lobby", "channel").split("\u001f").slice(1)].join(
      "\u001f",
    );
  expect(withVersion("v1")).not.toBe(withVersion("v2"));
});

it("partitions turn items by steer user_message boundaries", () => {
  const userMsg = (ordinal: number, messageId: string): OrchestrationV2TurnItem =>
    ({
      id: TurnItemId.make(`item:${ordinal}`),
      threadId: ThreadId.make("thread:1"),
      runId: RunId.make("run:1"),
      attemptId: null,
      ordinal,
      type: "user_message",
      messageId: MessageId.make(messageId),
      inputIntent: ordinal === 0 ? "turn_start" : "steer",
      text: `msg-${ordinal}`,
      textOmitted: false,
      attachments: [],
      workflowScript: null,
      freshContext: false,
      createdBy: "user",
      creationSource: "server",
      createdAt: at,
    }) as unknown as OrchestrationV2TurnItem;
  const items = [
    userMsg(0, "m1"),
    said(1, "第一段回答"),
    userMsg(2, "m2"),
    said(3, "第二段回答"),
    userMsg(4, "m3"),
    said(5, "第三段回答"),
  ];
  const buckets = partitionTurnItemsBySegments(items, [
    {},
    { boundaryMessageId: "m2" },
    { boundaryMessageId: "m3" },
  ]);
  expect(buckets.map((bucket) => turnOutcome(bucket).text)).toEqual([
    "第一段回答",
    "第二段回答",
    "第三段回答",
  ]);
  const fallback = partitionTurnItemsBySegments(items, [{}, { boundaryMessageId: "missing" }]);
  expect(turnOutcome(fallback[0]!).text).toBe("");
  expect(turnOutcome(fallback[1]!).text).toBe("第一段回答\n\n第二段回答\n\n第三段回答");
});

it("keeps what was said after the last tool call, in the order it was said", () => {
  const outcome = turnOutcome([said(2, "做完了：文件在这里。"), said(0, "我先去看一下。"), ran(1)]);
  expect(outcome).toEqual({
    text: "做完了：文件在这里。",
    error: undefined,
    files: [],
    htmlRenders: [],
    attachments: [],
  });
});

it("collects created and edited files from completed file_change items", () => {
  const edited: OrchestrationV2TurnItem = {
    ...base(0),
    type: "file_change",
    fileName: "docs/plan.md",
    changes: [
      { operation: "create", path: "/Users/wcl/work/docs/plan.md" },
      { operation: "delete", path: "/Users/wcl/work/docs/old.md" },
    ],
  };
  const outcome = turnOutcome([edited, said(1, "已整理好文档。")]);
  expect(outcome.files).toEqual([{ path: "/Users/wcl/work/docs/plan.md", name: "plan.md" }]);
});

it("collects html_render outputs and assistant_message attachments without duplicates", () => {
  const renderItem: OrchestrationV2TurnItem = {
    ...base(0),
    type: "dynamic_tool",
    toolName: "mcp__t3-code__html_render",
    input: {},
    output: { htmlRender: { attachmentId: "thread-1-render", title: "Preview", height: 320 } },
  };
  const imageAttachment: ChatAttachment = {
    type: "image",
    id: "att-img-1",
    name: "preview.png",
    mimeType: "image/png",
    sizeBytes: 1234,
  };
  const replyWithAttachment: OrchestrationV2TurnItem = {
    ...said(1, "做好了。"),
    attachments: [imageAttachment],
  } as OrchestrationV2TurnItem;
  const outcome = turnOutcome([renderItem, renderItem, replyWithAttachment]);
  expect(outcome.htmlRenders).toEqual([
    { attachmentId: "thread-1-render", title: "Preview", height: 320 },
  ]);
  expect(outcome.attachments).toEqual([imageAttachment]);
});

it("falls back to the last paragraph when a turn ended on a tool call", () => {
  expect(turnOutcome([said(0, "第一段\n\n第二段\n\n最后一段"), ran(1)]).text).toBe("最后一段");
  expect(turnOutcome([said(0, "只有一段"), ran(1)]).text).toBe("只有一段");
  expect(turnOutcome([ran(0)]).text).toBe("");
});

it("names the error a failed turn ended with", () => {
  expect(turnOutcome([ran(0), failed(1, "rate limited")])).toEqual({
    text: "",
    error: "rate limited",
    files: [],
    htmlRenders: [],
    attachments: [],
  });
});

it("strips the markdown of an excerpt to its words", () => {
  expect(plainText("[hello.txt](/tmp/hello.txt) 写好了 `hello from mira`，**没有**别的改动")).toBe(
    "hello.txt 写好了 hello from mira，没有别的改动",
  );
  expect(plainText("## 结果\n```\ncode\n```")).toBe("结果\ncode");
});

it("tells a dispatcher who it can hand work to, by name and id", () => {
  const text = persona({ assistant: lead, assistants: [lead, dev], channelName: "大厅" });
  expect(text).toContain('You are "主管"');
  expect(text).toContain('channel "大厅"');
  expect(text).toContain("把要动手的活派出去。");
  expect(text).toContain("## Dispatchable Assistants");
  expect(text).toContain("开发助手 (id: dev): 写代码");
  expect(persona({ assistant: dev, assistants: [lead, dev], channelName: "大厅" })).not.toContain(
    "## Dispatchable Assistants",
  );
  const dmPersona = persona({
    assistant: lead,
    assistants: [lead, dev],
    channelName: "主管",
    channelKind: "dm",
  });
  expect(dmPersona).toContain("chatting with the user in a DM");
  expect(dmPersona).not.toContain('channel "主管"');
  expect(dmPersona).not.toContain("## 你的话怎么到对方那里");
  expect(botSystemInstructions(false)).toContain(
    "Never bring DM contents into other channels unprompted",
  );
  expect(botSystemInstructions(false)).toContain("memory_read");
  expect(botSystemInstructions(false)).toContain("memory_forget");
  expect(botSystemInstructions(false)).not.toContain("禁止");
  expect(botSystemInstructions(false)).toContain("Default `mode` to `handoff`");
  expect(botSystemInstructions(false)).toContain("for the user to see");
  expect(botSystemInstructions(false)).not.toContain("当成协作的理由");
  expect(botSystemInstructions(false)).not.toContain("默认；协作模式下");
  expect(botSystemInstructions(false)).not.toContain("Lead with the conclusion");
  expect(botSystemInstructions(true)).toContain("Call `chat_mention`");
  expect(botSystemInstructions(true)).toContain(
    "automatically echoed in full as a new message in the main timeline",
  );
  expect(botSystemInstructions(true)).not.toContain("first paragraph");
  expect(botSystemInstructions(true)).toContain("memory_add");
  expect(Buffer.byteLength(botSystemInstructions(false), "utf8")).toBeLessThan(4_500);
  expect(Buffer.byteLength(botSystemInstructions(true), "utf8")).toBeLessThan(4_500);
  expect(persona({ assistant: dev, assistants: [lead, dev], channelName: "大厅" })).toContain(
    "Trima assistant memory: enabled (currently empty",
  );
  expect(
    persona({
      assistant: { ...dev, memoryEnabled: false },
      assistants: [lead, dev],
      channelName: "大厅",
    }),
  ).toContain("Trima assistant memory: disabled");
  const withNotes = persona({
    assistant: dev,
    assistants: [lead, dev],
    channelName: "大厅",
    notesPath: "/tmp/secret-notes-path/dev.md",
    notesBlock: "- 12-06 优先使用 pnpm",
  });
  expect(withNotes).toContain("Trima assistant memory: enabled");
  expect(withNotes).toContain("/tmp/secret-notes-path/dev.md");
  expect(withNotes).toContain("优先使用 pnpm");
});

it("places user words and task brief before the divider and omits persona on follow-up turns", () => {
  const userMessage: BotMessage = {
    seq: 5,
    channelId: "dm-lead",
    by: "user",
    text: "帮我查一下今天的天气",
    mentions: ["lead"],
    createdAt: "2026-12-05T05:30:00.000Z",
  };
  const firstTurn = messageTurnPrompt({
    assistant: lead,
    assistants: [lead, dev],
    channelName: "主管",
    channelKind: "dm",
    earlier: [],
    message: userMessage,
    quoted: undefined,
  });
  expect(firstTurn.indexOf("帮我查一下今天的天气")).toBe(0);
  expect(firstTurn).not.toContain('You are "主管"');
  expect(firstTurn).toContain('From DM "主管" · User · dm-lead#5');

  const followUp = messageTurnPrompt({
    assistant: lead,
    assistants: [lead, dev],
    channelName: "主管",
    channelKind: "dm",
    earlier: [userMessage],
    message: { ...userMessage, seq: 6, text: "顺便看下明天" },
    quoted: undefined,
  });
  expect(followUp.indexOf("顺便看下明天")).toBe(0);
  expect(followUp).toContain('From DM "主管" · User · dm-lead#6');
  expect(followUp).not.toContain('You are "主管"');

  const taskPrompt = taskTurnPrompt({
    requester: lead,
    title: "查天气",
    brief: "查询北京今天和明天的天气并汇总。",
    additions: [],
    originText: "帮我查一下今天的天气",
    channelId: "dm-lead",
    channelName: "主管",
    channelKind: "dm",
    recordSeq: 7,
    createdAt: "2026-12-05T05:31:00.000Z",
  });
  expect(taskPrompt.indexOf("帮我查一下今天的天气")).toBeLessThan(taskPrompt.indexOf("---"));
  expect(taskPrompt).not.toContain('You are "开发助手"');

  const batched = messageTurnPrompt({
    assistant: lead,
    assistants: [lead, dev],
    channelName: "主管",
    channelKind: "dm",
    earlier: [],
    message: { ...userMessage, seq: 6, text: "只要减肥相关的" },
    batch: [
      { ...userMessage, seq: 5, text: "帮我看下小红书最新文章" },
      { ...userMessage, seq: 6, text: "只要减肥相关的" },
    ],
    quoted: undefined,
  });
  expect(batched).toContain("[1] #5 (User): 帮我看下小红书最新文章");
  expect(batched).toContain("[2] #6 (User): 只要减肥相关的");
  expect(batched).toContain("2 consecutive messages");
  expect(batched).toContain("merge messages about the same topic into a single reply");

  const referenced = messageTurnPrompt({
    assistant: lead,
    assistants: [lead, dev],
    channelName: "大厅",
    earlier: [],
    message: { ...userMessage, seq: 8, text: "看看 @话题[查天气] 和 @会话[打招呼]" },
    quoted: undefined,
    references: [
      { kind: "topic", title: "查天气", task: task("t-1", "查天气"), doer: "开发助手" },
      { kind: "session", title: "打招呼", threadId: "7761f38c" },
    ],
  });
  expect(referenced.indexOf("看看 @话题[查天气] 和 @会话[打招呼]")).toBe(0);
  expect(referenced).toContain('- 话题 "查天气": task id t-1, done, assigned to 开发助手');
  expect(referenced).toContain(
    '- 会话 "打招呼": T3 session, thread id 7761f38c; read it via `t3_thread_read`.',
  );
  expect(referenced.indexOf("thread id 7761f38c")).toBeLessThan(referenced.indexOf("---"));
});

const task = (id: string, title: string, patch: Partial<BotTask> = {}): BotTask => ({
  id,
  title,
  brief: "",
  requesterId: "lead",
  doerId: "dev",
  channelId: "general",
  requestSeq: 1,
  recordSeq: 1,
  threadId: null,
  projectId: null,
  status: "done",
  createdAt: "2026-12-05T05:30:00.000Z",
  ...patch,
});

it("names the task a topic mention stands for and says when nothing does", () => {
  const tasks = [
    task("t-1", "查天气"),
    task("t-2", "查天气", { archived: true }),
    task("t-3", "查天气 北京"),
  ];
  expect(taskOfReference(tasks, "查天气")?.id).toBe("t-1");
  expect(taskOfReference(tasks, "查天气 北京")?.id).toBe("t-3");
  expect(taskOfReference([tasks[1]!], "查天气")?.id).toBe("t-2");
  expect(taskOfReference(tasks, "查湿度")).toBeUndefined();
  expect(
    referenceBlock([
      { kind: "topic", title: "查湿度", task: undefined, doer: undefined },
      { kind: "session", title: "不存在的会话", threadId: undefined },
      { kind: "file", title: "/Users/wcl/docs/fde.md", path: "/Users/wcl/docs/fde.md" },
      { kind: "file", title: "FDE一页纸.pdf", path: undefined },
      {
        kind: "doc",
        title: "架构设计",
        docId: "lib:架构设计.md",
        path: "/tmp/bot/docs/_library/架构设计.md",
      },
      { kind: "doc", title: "不存在的文档", docId: undefined, path: undefined },
    ]).split("\n"),
  ).toStrictEqual([
    "The user referenced the following items in this message:",
    '- 话题 "查湿度": no matching topic exists in this space; ask the user to clarify which one.',
    '- 会话 "不存在的会话": no matching T3 session found; ask the user to clarify which one.',
    '- 文件 "/Users/wcl/docs/fde.md": local document path `/Users/wcl/docs/fde.md`; read this file directly as reference material.',
    '- 文件 "FDE一页纸.pdf": historical document or attachment in this channel; if the local path is unclear, inspect the source message via `chat_history` or ask the user.',
    '- 文档 "架构设计": library document (docId: `lib:架构设计.md`), local path `/tmp/bot/docs/_library/架构设计.md`; read this file directly as reference material.',
    '- 文档 "不存在的文档": no matching library document found; ask the user to clarify which document.',
  ]);
  expect(referenceBlock([])).toBe("");

  const doneTask = task("t-9", "查天气", {
    channelId: "ch-2",
    recordSeq: 42,
    status: "done",
    result: "北京明天晴，22 度。",
    threadId: "bot:task:t-9",
  });
  expect(taskOfReference([tasks[0]!, doneTask], "查天气", "ch-2")?.id).toBe("t-9");
  const topicLine = referenceBlock([
    { kind: "topic", title: "查天气", task: doneTask, doer: "小助手" },
  ]);
  expect(topicLine).toContain("topic #42");
  expect(topicLine).toContain("result summary: 北京明天晴，22 度。");
  expect(topicLine).toContain('`chat_history(topic: "#42")`');
  expect(topicLine).toContain("`t3_thread_read` (thread id bot:task:t-9)");
});

it("marks the task cards and replies of the channel log it hands over", () => {
  const message = (seq: number, patch: Partial<BotMessage>): BotMessage => ({
    seq,
    channelId: "general",
    by: "user",
    text: `第 ${seq} 句`,
    mentions: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    ...patch,
  });
  const log = channelContext(
    [
      message(1, {}),
      message(2, {
        by: "lead",
        text: "",
        replyTo: 1,
        card: { kind: "task", state: "done", notes: [], taskId: "t-1", title: "建文件" },
      }),
    ],
    (id) => (id === "user" ? "用户" : "主管"),
  );
  expect(log).toBe('[用户] #1 第 1 句\n[主管] #2 (dispatched task "建文件")');
});

it("cuts a brief by characters, not by halves of one", () => {
  expect(brief("ab😀cd", 3)).toBe("ab😀…");
  expect(brief("ab😀cd", 5)).toBe("ab😀cd");
  expect(brief("  a  b  ", 10)).toBe("a  b");
});

const upload = (ordinal: number, type: "image" | "file" = "file"): ChatAttachment =>
  type === "image"
    ? {
        type,
        id: `pending-00000000-0000-4000-8000-${ordinal.toString(16).padStart(12, "0")}.png`,
        name: `截图${ordinal}.png`,
        mimeType: "image/png",
        sizeBytes: 1234,
      }
    : {
        type,
        id: `pending-00000000-0000-4000-8000-${ordinal.toString(16).padStart(12, "0")}`,
        name: `说明${ordinal}.pdf`,
        mimeType: "application/pdf",
        sizeBytes: 5678,
      };
const carrying = (
  seq: number,
  attachments: ReadonlyArray<ChatAttachment>,
  text = "",
): BotMessage => ({
  seq,
  channelId: "general",
  by: "user",
  text,
  mentions: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  attachments,
});

it("names what a message attached wherever its words are repeated to an assistant", () => {
  const shot = carrying(5, [upload(1, "image")], "这里报错了");
  const onlyShot = carrying(6, [upload(2, "image")]);
  const prompt = messageTurnPrompt({
    assistant: lead,
    assistants: [lead, dev],
    channelName: "大厅",
    earlier: [],
    message: shot,
    quoted: onlyShot,
  });
  expect(prompt).toContain("> Quoting User #6: [Attachments: 截图2.png]");
  expect(prompt).toContain("[Attachments: 截图1.png]\n这里报错了");
  const batch = messageTurnPrompt({
    assistant: lead,
    assistants: [lead, dev],
    channelName: "大厅",
    earlier: [],
    message: onlyShot,
    batch: [shot, onlyShot],
    quoted: undefined,
  });
  expect(batch).toContain("[1] #5 (User): [Attachments: 截图1.png] 这里报错了");
  expect(batch).toContain("[2] #6 (User): [Attachments: 截图2.png]");
  expect(messageWords(shot, " ")).toBe("[Attachments: 截图1.png] 这里报错了");
  expect(messageWords(carrying(7, [], "没有附件"))).toBe("没有附件");
  expect(channelContext([shot], () => "用户")).toBe(
    "[用户] #5 [Attachments: 截图1.png] 这里报错了",
  );
  expect(formatMarkdownMirrorLine(shot, "你").line).toBe(
    "- 00:00 **你** [附件:截图1.png]: 这里报错了 <!-- #5 -->",
  );
});

it("keeps multiline quoted messages inside a single blockquote line", () => {
  const multilineQuoted = carrying(
    286,
    [],
    "小游戏网页已经派给开发助手了。\n\n目前要求是：单文件 game.html。\n\n刚才我检查了一下，还没生成。",
  );
  const message = carrying(306, [], "@电脑管家 你好");
  const prompt = messageTurnPrompt({
    assistant: dev,
    assistants: [lead, dev],
    channelName: "主管",
    channelKind: "dm",
    earlier: [],
    message,
    quoted: multilineQuoted,
  });
  const [quoteLine, blankLine, bodyLine] = prompt.split("\n");
  expect(quoteLine).toBe(
    "> Quoting User #286: 小游戏网页已经派给开发助手了。 目前要求是：单文件 game.html。 刚才我检查了一下，还没生成。",
  );
  expect(blankLine).toBe("");
  expect(bodyLine).toBe("@电脑管家 你好");
});

it("carries each upload of a turn once and swaps in the thread's copies", () => {
  const shot = upload(1, "image");
  const doc = upload(2);
  const first = carrying(1, [shot]);
  const second = carrying(2, [doc, shot]);
  expect(turnAttachments([first, second], carrying(3, [doc]))).toEqual([shot, doc]);
  expect(turnAttachments([first], undefined)).toEqual([shot]);
  expect(turnAttachments([carrying(1, [])], undefined)).toEqual([]);

  const shotCopy = { ...shot, id: "bot-general-lead-00000000-0000-4000-8000-000000000001.png" };
  const docCopy = { ...doc, id: "bot-general-lead-00000000-0000-4000-8000-000000000002" };
  const claims = attachmentClaimMap([shotCopy, docCopy], [shot, doc]);
  expect(claims).toEqual(
    new Map([
      [shot.id, shotCopy],
      [doc.id, docCopy],
    ]),
  );
  // A thread that did not echo one attachment per upload leaves every id as it was.
  expect(attachmentClaimMap([shotCopy], [shot, doc])).toEqual(new Map());
  expect(attachmentClaimMap(undefined, [shot])).toEqual(new Map());
  expect(withClaimedAttachments(second, claims)).toEqual({
    ...second,
    attachments: [docCopy, shotCopy],
  });
  expect(withClaimedAttachments(first, new Map())).toBe(first);
});

it("refuses attachments that are not fresh uploads or that break the send limits", () => {
  expect(postAttachmentProblem([])).toBeNull();
  expect(postAttachmentProblem([upload(1)])).toBeNull();
  expect(
    postAttachmentProblem([
      { ...upload(1), id: "bot-general-lead-00000000-0000-4000-8000-000000000001" },
    ]),
  ).toBe("附件不是刚上传的，请移除后重新添加。");
  expect(postAttachmentProblem(Array.from({ length: 101 }, (_, index) => upload(index + 1)))).toBe(
    "附件发不了：You can attach up to 100 files per message or question response.",
  );
});

it("maps tool calls, todo plans, and waiting approvals into live turn progress", () => {
  const runId = RunId.make("run:bot-live-1");
  const threadId = ThreadId.make("thread:bot-test");
  const progress = createLiveProgress(runId);
  const eventBase = (seq: number) => ({
    id: EventId.make(`evt:${seq}`),
    threadId,
    runId,
    occurredAt: DateTime.makeUnsafe(`2026-01-01T00:00:0${seq}.000Z`),
  });

  // Command execution -> test step; internal chat_reply tool is ignored
  const testCmd: OrchestrationV2DomainEvent = {
    ...eventBase(1),
    type: "turn-item.updated",
    payload: {
      ...base(1),
      runId,
      type: "command_execution",
      input: "vp test run apps/server/src/bot/bot.test.ts",
      status: "running",
    },
  };
  expect(applyDomainEvent(progress, testCmd).changed).toBe(true);
  expect(snapshotTrail(progress)).toEqual([{ k: "test" }]);

  const internalReply: OrchestrationV2DomainEvent = {
    ...eventBase(2),
    type: "turn-item.updated",
    payload: {
      ...base(2),
      runId,
      type: "dynamic_tool",
      toolName: "chat_reply",
      input: { text: "进度" },
    },
  };
  expect(applyDomainEvent(progress, internalReply).changed).toBe(false);

  // File change -> edit step with short path
  const editEvent: OrchestrationV2DomainEvent = {
    ...eventBase(3),
    type: "turn-item.updated",
    payload: {
      ...base(3),
      runId,
      type: "file_change",
      fileName: "/repo/apps/server/src/bot/Bot.ts",
      status: "completed",
    },
  };
  expect(applyDomainEvent(progress, editEvent).changed).toBe(true);
  expect(snapshotTrail(progress)).toEqual([{ k: "test" }, { k: "edit", target: "bot/Bot.ts" }]);

  // Todo list -> 第 N/M 步
  const planEvent: OrchestrationV2DomainEvent = {
    ...eventBase(4),
    type: "plan.updated",
    payload: {
      id: PlanId.make("plan:1"),
      threadId,
      runId,
      nodeId: NodeId.make("node:1"),
      status: "active",
      kind: "todo_list",
      steps: [
        { id: "s1", text: "补合约字段", status: "completed" },
        { id: "s2", text: "接通事件流", status: "running" },
        { id: "s3", text: "跑闭环验收", status: "pending" },
      ],
    },
  };
  expect(applyDomainEvent(progress, planEvent).changed).toBe(true);
  expect(progress.step).toEqual({
    index: 2,
    total: 3,
    label: "接通事件流",
    since: "2026-01-01T00:00:04.000Z",
  });
  expect(describeLiveStatus(progress)).toBe("第 2/3 步：接通事件流");

  // Approval request -> 等你回答 (urgent)
  const approvalEvent: OrchestrationV2DomainEvent = {
    ...eventBase(5),
    type: "turn-item.updated",
    payload: {
      ...base(5),
      runId,
      type: "approval_request",
      requestId: RuntimeRequestId.make("req:1"),
      requestKind: "command",
      status: "waiting",
    },
  };
  const waitResult = applyDomainEvent(progress, approvalEvent);
  expect(waitResult.changed).toBe(true);
  expect(waitResult.urgent).toBe(true);
  expect(isWaiting(progress)).toBe(true);
  expect(describeLiveStatus(progress)).toBe("等你回答");

  // Terminal run.updated stops the stream
  const terminal: OrchestrationV2Run = {
    id: runId,
    threadId,
    ordinal: 1,
    providerInstanceId: ProviderInstanceId.make("codex"),
    modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5" },
    providerThreadId: null,
    userMessageId: MessageId.make("msg:1"),
    rootNodeId: NodeId.make("node:1"),
    activeAttemptId: null,
    status: "completed",
    requestedAt: at,
    startedAt: at,
    completedAt: at,
    checkpointId: null,
    contextHandoffId: null,
    freshContext: false,
  };
  const doneEvent: OrchestrationV2DomainEvent = {
    ...eventBase(6),
    type: "run.updated",
    payload: terminal,
  };
  const doneResult = applyDomainEvent(progress, doneEvent);
  expect(doneResult.terminalRun?.id).toBe(runId);
});

it("extracts the first paragraph for Mira-style main-flow echo", () => {
  expect(firstParagraph("已完成页面制作，产出在 index.html。\n\n详细验证：\n- 检查了语法")).toBe(
    "已完成页面制作，产出在 index.html。",
  );
  expect(firstParagraph("只有一段结论")).toBe("只有一段结论");
  expect(firstParagraph("## 结论\n\n这份点餐方案整体可行，但缺少异常处理。\n\n详细建议：")).toBe(
    "这份点餐方案整体可行，但缺少异常处理。",
  );
  expect(firstParagraph("### 结论\n这份方案可以直接落地。")).toBe("结论\n这份方案可以直接落地。");
});

it("omits superseded task-reports from channelContext", () => {
  const log = channelContext(
    [
      {
        seq: 1,
        channelId: "general",
        by: "user",
        text: "看看这个方案",
        mentions: ["lead"],
        createdAt: "2026-12-05T12:00:00.000Z",
      },
      {
        seq: 2,
        channelId: "general",
        by: "lead",
        text: "第一轮结论",
        replyTo: 1,
        mentions: [],
        card: {
          kind: "task-report",
          state: "done",
          notes: [],
          taskId: "t-1",
          title: "评审方案",
        },
        createdAt: "2026-12-05T12:01:00.000Z",
      },
      {
        seq: 3,
        channelId: "general",
        by: "lead",
        text: "第二轮更新结论",
        replyTo: 1,
        mentions: [],
        card: {
          kind: "task-report",
          state: "done",
          notes: [],
          supersedes: 2,
          taskId: "t-1",
          title: "评审方案",
        },
        createdAt: "2026-12-05T12:02:00.000Z",
      },
    ],
    (id) => (id === "user" ? "用户" : "主管"),
  );
  expect(log).not.toContain("第一轮结论");
  expect(log).toContain("第二轮更新结论");
});

it("quotes the user's main-flow follow-up rather than the internal task-note relay", () => {
  const messages: ReadonlyArray<BotMessage> = [
    {
      seq: 1,
      channelId: "dm-lead",
      by: "user",
      text: "帮我派活给助手写一个hello网页",
      mentions: ["lead"],
      createdAt: "2026-12-07T05:29:00.000Z",
    },
    {
      seq: 2,
      channelId: "dm-lead",
      by: "lead",
      text: "我已把 Hello 网页交给开发助手制作",
      replyTo: 1,
      mentions: [],
      card: { kind: "task", state: "working", notes: [], taskId: "t-1", title: "制作 Hello 网页" },
      createdAt: "2026-12-07T05:29:05.000Z",
    },
    {
      seq: 3,
      channelId: "dm-lead",
      by: "user",
      text: "hello网页中加上你好",
      mentions: ["lead"],
      createdAt: "2026-12-07T05:29:20.000Z",
    },
    {
      seq: 4,
      channelId: "dm-lead",
      by: "lead",
      text: "补充用户要求：请在 Hello 网页中加入“你好”",
      thread: 2,
      replyTo: 3,
      mentions: ["dev"],
      card: {
        kind: "task-note",
        state: "done",
        notes: [],
        taskId: "t-1",
        title: "制作 Hello 网页",
      },
      createdAt: "2026-12-07T05:29:25.000Z",
    },
    {
      seq: 5,
      channelId: "dm-lead",
      by: "user",
      text: "话题里的补充",
      thread: 2,
      replyTo: 2,
      mentions: ["dev"],
      createdAt: "2026-12-07T05:30:00.000Z",
    },
  ];

  expect(
    resolveMainReportReplyTo(messages, {
      channelId: "dm-lead",
      requestSeq: 1,
      answerSeq: 4,
    }),
  ).toBe(3);

  expect(
    resolveMainReportReplyTo(messages, {
      channelId: "dm-lead",
      requestSeq: 1,
      answerSeq: 5,
    }),
  ).toBe(1);

  expect(
    resolveMainReportReplyTo(messages, {
      channelId: "dm-lead",
      requestSeq: 1,
    }),
  ).toBe(1);
});

it("replays room JSONL logs with edits and removals and formats markdown mirror lines", () => {
  const m1: BotMessage = {
    seq: 1,
    channelId: "general",
    by: "user",
    text: "你好",
    mentions: [],
    createdAt: "2026-12-05T12:00:00.000Z",
  };
  const m2: BotMessage = {
    seq: 2,
    channelId: "general",
    by: "lead",
    text: "占位",
    replyTo: 1,
    mentions: [],
    createdAt: "2026-12-05T12:00:01.000Z",
  };
  const m3: BotMessage = {
    seq: 3,
    channelId: "general",
    by: "dev",
    text: "完整结果",
    thread: 1,
    replyTo: 1,
    mentions: [],
    createdAt: "2026-12-05T12:00:05.000Z",
  };
  const log = [
    JSON.stringify({ v: 1, kind: "message", message: m1 }),
    JSON.stringify({ v: 1, kind: "message", message: m2 }),
    JSON.stringify({ v: 1, kind: "remove", seq: 2, ts: "2026-12-05T12:00:02.000Z" }),
    JSON.stringify({ v: 1, kind: "message", message: m3 }),
    JSON.stringify({
      v: 1,
      kind: "edit",
      seq: 3,
      message: { ...m3, text: "更新后的结果" },
      ts: "2026-12-05T12:00:06.000Z",
    }),
  ].join("\n");
  const replayed = replayRoomLog(log);
  expect(replayed.map((m) => [m.seq, m.text])).toEqual([
    [1, "你好"],
    [3, "更新后的结果"],
  ]);
  expect(formatMarkdownMirrorLine(m3, "开发助手")).toEqual({
    day: "2026-12-05",
    line: "- 12:00 **开发助手** ⤷#1 ↩#1: 完整结果 <!-- #3 -->",
  });
});

it("parses and formats flat typed memory facts", () => {
  const raw = [
    "# Memory",
    "",
    "One line per fact, newest first.",
    "",
    "- 2026-12-05 Rule: 先读测试再改",
    "- 2026-12-05 Lesson: 建表完成 · from: general#10",
    "",
    "## Notes",
    "",
    "- 无日期的旧事实",
  ].join("\n");
  const facts = parseBotMemoryFacts(raw);
  expect(facts).toHaveLength(3);
  expect(facts[0]).toMatchObject({
    date: "2026-12-05",
    kind: "rule",
    text: "先读测试再改",
    source: null,
  });
  expect(facts[1]).toMatchObject({ date: "2026-12-05", kind: "lesson", source: "general#10" });
  expect(facts[2]).toMatchObject({ date: null, kind: null, text: "无日期的旧事实" });
  expect(
    formatFactLine({
      date: "2026-12-05",
      kind: "fact",
      text: "主仓库在 /repo",
      source: "general#1",
    }),
  ).toBe("- 2026-12-05 Fact: 主仓库在 /repo · from: general#1");
  expect(formatMemoryForPrompt(raw)).toContain("先读测试再改");
  expect(formatMemoryForPrompt("")).toBe("");
});

it("records DM task entries in the Markdown log", () => {
  const mirrorMessage: BotMessage = {
    seq: 4,
    channelId: "dm-dev",
    by: "dev",
    via: "lead",
    text: "",
    mentions: [],
    card: { kind: "task-mirror", state: "working", notes: [], taskId: "t-9", title: "并行任务" },
    createdAt: "2026-12-07T12:00:00.000Z",
  };
  expect(formatMarkdownMirrorLine(mirrorMessage, "开发助手").line).toContain("[任务镜像:并行任务]");
});

const modelSelection = { instanceId: ProviderInstanceId.make("replay"), model: "showcase" };

const makeBotRun = (
  threadId: ThreadId,
  userMessageId: MessageId,
  status: OrchestrationV2Run["status"],
): OrchestrationV2Run => ({
  id: RunId.make(`run:${threadId}`),
  threadId,
  ordinal: 1,
  providerInstanceId: modelSelection.instanceId,
  modelSelection,
  status,
  userMessageId,
  rootNodeId: NodeId.make("node:1"),
  providerThreadId: null,
  activeAttemptId: null,
  requestedAt: at,
  startedAt: at,
  completedAt: null,
  checkpointId: null,
  contextHandoffId: null,
  freshContext: false,
});

function makeBotTestLayer(
  events: Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>,
  overrides: {
    readonly baseDir?: string;
    readonly dispatch?: OrchestratorV2Shape["dispatch"];
    readonly getThreadRecords?: ThreadManagementServiceShape["getThreadRecords"];
    readonly sendToThread?: ThreadManagementServiceShape["sendToThread"];
    readonly domainEvents?: Queue.Queue<OrchestrationV2DomainEvent>;
    readonly initialProjects?: ReadonlyArray<Project>;
    readonly initialThreadProjectIds?: Readonly<Record<string, ProjectId>>;
    readonly onProjectCreate?: (input: {
      readonly projectId: ProjectId;
      readonly workspaceRoot: string;
      readonly title: string;
      readonly createWorkspaceRootIfMissing: boolean | undefined;
    }) => void;
    readonly providers?: ReadonlyArray<ServerProvider>;
    readonly onLaunch?: (input: {
      readonly threadId: ThreadId;
      readonly projectId: ProjectId;
      readonly modelSelection: ModelSelection | undefined;
      readonly prompt: string | undefined;
      readonly botOrigin: OrchestrationV2BotOrigin | undefined;
    }) => void;
  } = {},
) {
  const projects = new Map<string, Project>(
    (overrides.initialProjects ?? []).map((project) => [project.workspaceRoot, project]),
  );
  const launchedThreadIds = new Set<string>(Object.keys(overrides.initialThreadProjectIds ?? {}));
  const threadProjectIds = new Map<string, ProjectId>(
    Object.entries(overrides.initialThreadProjectIds ?? {}),
  );
  const rawDispatch =
    overrides.dispatch ?? (() => Effect.succeed({ sequence: 0, storedEvents: [] }));
  const dispatch: OrchestratorV2Shape["dispatch"] = (command) =>
    Effect.gen(function* () {
      const result = yield* rawDispatch(command);
      if (command.type === "thread.fork") {
        launchedThreadIds.add(String(command.targetThreadId));
        const inheritedProjectId =
          threadProjectIds.get(String(command.sourceThreadId)) ?? ProjectId.make("project:forked");
        threadProjectIds.set(String(command.targetThreadId), inheritedProjectId);
        if (!events.has(command.targetThreadId)) {
          events.set(command.targetThreadId, yield* Queue.unbounded<OrchestrationV2StoredEvent>());
        }
      }
      return result;
    });
  return botLayer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        ServerConfig.layerTest(process.cwd(), overrides.baseDir ?? { prefix: "t3-bot-dispatch-" }),
        Layer.mock(OrchestratorV2)({
          dispatch,
        }),
        Layer.mock(DocumentText)({}),
        Layer.mock(ProjectService)({
          create: ({ projectId, workspaceRoot, title, createWorkspaceRootIfMissing }) =>
            Effect.sync(() => {
              overrides.onProjectCreate?.({
                projectId,
                workspaceRoot,
                title,
                createWorkspaceRootIfMissing,
              });
              const project = {
                id: projectId,
                title,
                workspaceRoot,
                deletedAt: null,
                defaultModelSelection: modelSelection,
              } as Project;
              projects.set(workspaceRoot, project);
              return project;
            }),
          getByWorkspaceRoot: (root) => Effect.sync(() => Option.fromNullishOr(projects.get(root))),
        }),
        Layer.mock(ProviderRegistry)({
          getProviders: Effect.succeed(
            overrides.providers ?? [
              {
                instanceId: modelSelection.instanceId,
                driver: ProviderDriverKind.make("acpRegistry"),
                status: "ready",
                enabled: true,
                installed: true,
                auth: { status: "authenticated" },
                checkedAt: DateTime.formatIso(at),
                version: null,
                models: [],
                slashCommands: [],
                skills: [],
              },
            ],
          ),
        }),
        Layer.mock(ThreadLaunchService)({
          launch: ({
            threadId,
            projectId,
            modelSelection: launchModelSelection,
            initialMessage,
            botOrigin,
          }) =>
            Effect.gen(function* () {
              if (threadId === undefined) throw new Error("Bot launches must provide a thread ID");
              launchedThreadIds.add(String(threadId));
              threadProjectIds.set(String(threadId), projectId);
              overrides.onLaunch?.({
                threadId,
                projectId,
                modelSelection: launchModelSelection,
                prompt: initialMessage?.text,
                botOrigin,
              });
              events.set(threadId, yield* Queue.unbounded<OrchestrationV2StoredEvent>());
              const messageId = initialMessage?.messageId;
              const runs =
                messageId === undefined ? [] : [makeBotRun(threadId, messageId, "running")];
              return {
                threadId,
                resumed: false,
                projection: {
                  thread: { modelSelection: launchModelSelection ?? modelSelection },
                  runs,
                } as unknown as OrchestrationV2ThreadProjection,
              };
            }),
        }),
        Layer.mock(ThreadManagementService)({
          dispatch,
          getThreadEventSequence: () => Effect.succeed(0),
          getThreadShell: (threadId) =>
            launchedThreadIds.has(String(threadId))
              ? Effect.succeed({
                  projectId:
                    threadProjectIds.get(String(threadId)) ?? ProjectId.make("project:bot"),
                  modelSelection,
                  deletedAt: null,
                } as Effect.Success<ReturnType<ThreadManagementServiceShape["getThreadShell"]>>)
              : Effect.succeed(null),
          getThreadRecords:
            overrides.getThreadRecords ??
            (() => Effect.succeed({ turnItems: [] } as unknown as OrchestrationV2ThreadProjection)),
          sendToThread:
            overrides.sendToThread ??
            (({ threadId, messageId }) =>
              Effect.succeed({
                message: { attachments: [] },
                delivery: "started",
                run: makeBotRun(threadId, messageId, "running"),
              } as unknown as ThreadManagementSendResult)),
          streamStoredEventsFrom: (input) => {
            const queue = input?.threadId === undefined ? undefined : events.get(input.threadId);
            if (queue === undefined) throw new Error("Bot followers must use a launched thread");
            return Stream.fromQueue(queue);
          },
          ...(overrides.domainEvents !== undefined
            ? { streamDomainEvents: Stream.fromQueue(overrides.domainEvents) }
            : {}),
        }),
      ),
    ),
    Layer.provide([NodeServices.layer, NodeCrypto.layer]),
  );
}

it.effect.each(["ordinary", "task"] as const)(
  "acknowledges every %s topic reply and processes the queue one message at a time",
  (kind) =>
    Effect.gen(function* () {
      const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
      const sends = yield* Queue.unbounded<{
        readonly text: string;
        readonly run: OrchestrationV2Run;
      }>();
      const layer = makeBotTestLayer(events, {
        sendToThread: ({ threadId, messageId, text }) =>
          Effect.gen(function* () {
            const run = {
              ...makeBotRun(threadId, messageId, "running"),
              id: RunId.make(`run:${messageId}`),
            };
            yield* Queue.offer(sends, { text, run });
            return {
              message: { attachments: [] },
              delivery: "started",
              run,
            } as unknown as ThreadManagementSendResult;
          }),
      });
      yield* Effect.gen(function* () {
        const bot = yield* Bot;
        const waitFor = (
          predicate: (snapshot: Effect.Success<Bot["Service"]["snapshot"]>) => boolean,
        ) =>
          Effect.gen(function* () {
            const nowSnapshot = yield* bot.snapshot;
            if (predicate(nowSnapshot)) return nowSnapshot;
            return yield* Stream.runHead(bot.streamChanges.pipe(Stream.filter(predicate))).pipe(
              Effect.map(Option.getOrThrow),
            );
          });
        const complete = (run: OrchestrationV2Run) =>
          Queue.offer(events.get(run.threadId)!, {
            sequence: 1,
            commandId: null,
            event: {
              id: EventId.make(`end:${run.id}`),
              occurredAt: at,
              threadId: run.threadId,
              type: "run.updated",
              payload: { ...run, status: "completed" },
            },
          });
        const initial = yield* bot.command({
          type: "postMessage",
          channelId: "general",
          text: kind === "task" ? "@lead 派活" : "普通话题",
        });
        let thread = initial.messages[0]!.seq;
        yield* Queue.take(sends);
        if (kind === "task") {
          const leadThread = initial.bindings[0]!.threadId;
          yield* bot.startTask(leadThread, {
            title: "任务话题",
            assistant: "dev",
            brief: "处理原任务",
            say: "去处理",
          });
          const task = (yield* bot.snapshot).tasks[0]!;
          const taskThread = ThreadId.make(task.threadId!);
          yield* complete(makeBotRun(taskThread, MessageId.make("initial-task"), "running"));
          yield* waitFor((snapshot) => snapshot.tasks[0]?.status === "done");
          thread = task.recordSeq;
        }

        const send = (text: string, clientRef?: string, delivery: "queue" | "steer" = "queue") =>
          bot.command({
            type: "postMessage",
            channelId: "general",
            thread,
            text,
            ...(clientRef === undefined ? {} : { clientRef }),
            delivery,
          });
        yield* send(kind === "ordinary" ? "@dev 第一条追问" : "第一条追问");
        const first = yield* Queue.take(sends);
        const firstLive = yield* waitFor((snapshot) =>
          snapshot.messages.some(
            (message) => message.thread === thread && message.card?.startedAt !== undefined,
          ),
        );
        const firstCard = firstLive.messages.find(
          (message) => message.thread === thread && message.card?.startedAt !== undefined,
        )!;
        yield* send("第二条追问", "second", "queue");
        yield* send("第二条追问", "second", "queue");
        const pending = yield* send("第三条追问", undefined, "queue");
        const queued = pending.messages.filter(
          (message) => message.thread === thread && message.card?.queued === true,
        );
        expect(queued).toHaveLength(2);
        expect(
          queued.map(
            (card) => pending.messages.find((message) => message.seq === card.replyTo)?.text,
          ),
        ).toEqual(["第二条追问", "第三条追问"]);
        expect(queued.every((card) => card.replyTo === card.seq - 1)).toBe(true);
        expect(yield* Queue.size(sends)).toBe(0);

        yield* complete(first.run);
        const second = yield* Queue.take(sends);
        expect(second.run.threadId).toBe(first.run.threadId);
        expect(second.text).toContain("第二条追问");
        expect(second.text).not.toContain("第三条追问");
        const secondLive = yield* waitFor(
          (snapshot) =>
            snapshot.messages.find((message) => message.seq === queued[0]!.seq)?.card?.queued ===
            false,
        );
        expect(
          secondLive.messages.find((message) => message.seq === firstCard.seq)?.card?.state,
        ).toBe("done");
        expect(
          secondLive.messages.find((message) => message.seq === queued[1]!.seq)?.card?.queued,
        ).toBe(true);
        expect(yield* Queue.size(sends)).toBe(0);

        yield* complete(second.run);
        const third = yield* Queue.take(sends);
        expect(third.run.threadId).toBe(first.run.threadId);
        expect(third.text).toContain("第三条追问");
        yield* complete(third.run);
        const done = yield* waitFor(
          (snapshot) =>
            snapshot.messages.find((message) => message.seq === queued[1]!.seq)?.card?.state ===
            "done",
        );
        expect(
          queued.map((card) => done.messages.find((message) => message.seq === card.seq)?.replyTo),
        ).toEqual(queued.map((card) => card.replyTo));
      }).pipe(Effect.provide(layer));
    }),
);

it.effect(
  "steers topic follow-ups directly when delivery is steer and promotes queued replies on steerTurn",
  () =>
    Effect.gen(function* () {
      const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
      const sends = yield* Queue.unbounded<{
        readonly text: string;
        readonly mode: string;
        readonly run: OrchestrationV2Run;
      }>();
      let sendCount = 0;
      const layer = makeBotTestLayer(events, {
        sendToThread: ({ threadId, messageId, text, mode }) =>
          Effect.gen(function* () {
            sendCount += 1;
            const run = {
              ...makeBotRun(threadId, messageId, "running"),
              id: RunId.make(`run:${messageId}`),
            };
            yield* Queue.offer(sends, { text, mode, run });
            return {
              message: { attachments: [] },
              delivery: sendCount === 1 ? "started" : "steered",
              run,
            } as unknown as ThreadManagementSendResult;
          }),
      });
      yield* Effect.gen(function* () {
        const bot = yield* Bot;
        const waitFor = (
          predicate: (snapshot: Effect.Success<Bot["Service"]["snapshot"]>) => boolean,
        ) =>
          Effect.gen(function* () {
            const nowSnapshot = yield* bot.snapshot;
            if (predicate(nowSnapshot)) return nowSnapshot;
            return yield* Stream.runHead(bot.streamChanges.pipe(Stream.filter(predicate))).pipe(
              Effect.map(Option.getOrThrow),
            );
          });
        const complete = (run: OrchestrationV2Run) =>
          Queue.offer(events.get(run.threadId)!, {
            sequence: 1,
            commandId: null,
            event: {
              id: EventId.make(`end:${run.id}`),
              occurredAt: at,
              threadId: run.threadId,
              type: "run.updated",
              payload: { ...run, status: "completed" },
            },
          });

        const initial = yield* bot.command({
          type: "postMessage",
          channelId: "general",
          text: "话题根消息",
        });
        yield* Queue.take(sends);
        const thread = initial.messages[0]!.seq;
        yield* bot.command({
          type: "postMessage",
          channelId: "general",
          thread,
          text: "@dev 先做第一件事",
        });
        const first = yield* Queue.take(sends);
        const firstLive = yield* waitFor((snapshot) =>
          snapshot.messages.some(
            (message) => message.thread === thread && message.card?.startedAt !== undefined,
          ),
        );
        const firstCard = firstLive.messages.find(
          (message) => message.thread === thread && message.card?.startedAt !== undefined,
        )!;

        // 1. Direct steer while active turn is running (no prior assistant text -> replaces empty placeholder)
        const steeredSnap = yield* bot.command({
          type: "postMessage",
          channelId: "general",
          thread,
          text: "直接插进会话",
          delivery: "steer",
        });
        const steeredSend = yield* Queue.take(sends);
        expect(steeredSend.mode).toBe("auto");
        expect(steeredSend.text).toContain("直接插进会话");
        const steeredUserMsg = steeredSnap.messages.find(
          (message) => message.text === "直接插进会话",
        )!;
        const steeredCard = steeredSnap.messages.find(
          (message) =>
            message.thread === thread &&
            message.card?.kind === "answer" &&
            message.seq > steeredUserMsg.seq,
        )!;
        expect(steeredCard).toBeDefined();
        expect(steeredCard.replyTo).toBe(steeredUserMsg.seq);
        expect(steeredUserMsg.joinedInto).toBe(steeredCard.seq);
        expect(
          steeredSnap.messages.find((message) => message.seq === firstCard.seq),
        ).toBeUndefined();
        expect(
          steeredSnap.messages.filter(
            (message) => message.thread === thread && message.card?.queued === true,
          ),
        ).toHaveLength(0);

        // 2. Queued message promoted via steerTurn keeps its queued card below the message
        const queuedSnap = yield* bot.command({
          type: "postMessage",
          channelId: "general",
          thread,
          text: "先排队再插队",
          delivery: "queue",
        });
        const queuedCard = queuedSnap.messages.find(
          (message) => message.thread === thread && message.card?.queued === true,
        )!;
        expect(queuedCard).toBeDefined();
        const promotedSnap = yield* bot.command({
          type: "steerTurn",
          channelId: "general",
          seq: queuedCard.seq,
        });
        const promotedSend = yield* Queue.take(sends);
        expect(promotedSend.mode).toBe("auto");
        expect(promotedSend.text).toContain("先排队再插队");
        const promotedCard = promotedSnap.messages.find(
          (message) => message.seq === queuedCard.seq,
        )!;
        expect(promotedCard).toBeDefined();
        expect(promotedCard.card?.queued).toBe(false);
        expect(promotedCard.card?.startedAt).toBeDefined();
        expect(
          promotedSnap.messages.find((message) => message.seq === steeredCard.seq),
        ).toBeUndefined();
        const promotedUserMsg = promotedSnap.messages.find(
          (message) => message.text === "先排队再插队",
        )!;
        expect(promotedUserMsg.joinedInto).toBe(promotedCard.seq);

        yield* complete(first.run);
        yield* waitFor(
          (snapshot) =>
            snapshot.messages.find((message) => message.seq === promotedCard.seq)?.card?.state ===
            "done",
        );
      }).pipe(Effect.provide(layer));
    }),
);

it.effect(
  "splits steered assistant responses across segments when text was already produced before steer",
  () =>
    Effect.gen(function* () {
      const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
      const sends = yield* Queue.unbounded<{
        readonly messageId: MessageId;
        readonly run: OrchestrationV2Run;
      }>();
      const recordedItems: Array<OrchestrationV2TurnItem> = [];
      let sendCount = 0;
      const layer = makeBotTestLayer(events, {
        sendToThread: ({ threadId, messageId }) =>
          Effect.gen(function* () {
            sendCount += 1;
            const run = {
              ...makeBotRun(threadId, messageId, "running"),
              id: RunId.make(`run:split`),
            };
            const baseOrdinal = recordedItems.length;
            recordedItems.push(
              {
                id: TurnItemId.make(`u:${baseOrdinal}`),
                threadId,
                runId: run.id,
                attemptId: null,
                ordinal: baseOrdinal,
                type: "user_message",
                messageId,
                inputIntent: sendCount === 1 ? "turn_start" : "steer",
                text: `prompt-${sendCount}`,
                textOmitted: false,
                attachments: [],
                workflowScript: null,
                freshContext: false,
                createdBy: "user",
                creationSource: "server",
                createdAt: at,
              } as unknown as OrchestrationV2TurnItem,
              {
                ...said(baseOrdinal + 1, `第${sendCount}次回复：你好！`),
                threadId,
                runId: run.id,
              } as unknown as OrchestrationV2TurnItem,
            );
            yield* Queue.offer(sends, { messageId, run });
            return {
              message: { attachments: [] },
              delivery: sendCount === 1 ? "started" : "steered",
              run,
            } as unknown as ThreadManagementSendResult;
          }),
        getThreadRecords: () =>
          Effect.succeed({
            turnItems: [...recordedItems],
          } as unknown as OrchestrationV2ThreadProjection),
      });
      yield* Effect.gen(function* () {
        const bot = yield* Bot;
        const waitFor = (
          predicate: (snapshot: Effect.Success<Bot["Service"]["snapshot"]>) => boolean,
        ) =>
          Effect.gen(function* () {
            const nowSnapshot = yield* bot.snapshot;
            if (predicate(nowSnapshot)) return nowSnapshot;
            return yield* Stream.runHead(bot.streamChanges.pipe(Stream.filter(predicate))).pipe(
              Effect.map(Option.getOrThrow),
            );
          });
        yield* bot.command({
          type: "postMessage",
          channelId: "general",
          text: "@dev 你好",
        });
        const first = yield* Queue.take(sends);
        const firstCard = (yield* waitFor((snapshot) =>
          snapshot.messages.some((message) => message.card?.kind === "answer"),
        )).messages.find((message) => message.card?.kind === "answer")!;

        const steeredSnap = yield* bot.command({
          type: "postMessage",
          channelId: "general",
          text: "@dev 你好",
          delivery: "steer",
        });
        yield* Queue.take(sends);
        const steeredMsg = steeredSnap.messages.find(
          (message) => message.text === "@dev 你好" && message.seq > firstCard.seq,
        )!;
        const secondCard = steeredSnap.messages.find(
          (message) => message.card?.kind === "answer" && message.seq > steeredMsg.seq,
        )!;
        expect(secondCard).toBeDefined();
        expect(secondCard.replyTo).toBe(steeredMsg.seq);
        expect(steeredMsg.joinedInto).toBe(secondCard.seq);

        yield* Queue.offer(events.get(first.run.threadId)!, {
          sequence: 1,
          commandId: null,
          event: {
            id: EventId.make(`end:${first.run.id}`),
            occurredAt: at,
            threadId: first.run.threadId,
            type: "run.updated",
            payload: { ...first.run, status: "completed" },
          },
        });
        const done = yield* waitFor(
          (snapshot) =>
            snapshot.messages.find((message) => message.seq === secondCard.seq)?.card?.state ===
            "done",
        );
        const updatedFirst = done.messages.find((message) => message.seq === firstCard.seq)!;
        const updatedSecond = done.messages.find((message) => message.seq === secondCard.seq)!;
        expect(updatedFirst.text).toBe("第1次回复：你好！");
        expect(updatedFirst.card?.state).toBe("done");
        expect(updatedSecond.text).toBe("第2次回复：你好！");
        expect(updatedSecond.card?.state).toBe("done");
      }).pipe(Effect.provide(layer));
    }),
);

it.effect(
  "places tellTask working and result cards below noteSeq for both running and reopened tasks",
  () =>
    Effect.gen(function* () {
      const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
      const sends = yield* Queue.unbounded<{
        readonly threadId: ThreadId;
        readonly run: OrchestrationV2Run;
      }>();
      const runsByThread = new Map<string, number>();
      let leadThreadId: string | undefined;
      const layer = makeBotTestLayer(events, {
        sendToThread: ({ threadId, messageId }) =>
          Effect.gen(function* () {
            const nextCount = (runsByThread.get(String(threadId)) ?? 0) + 1;
            runsByThread.set(String(threadId), nextCount);
            const run = {
              ...makeBotRun(threadId, messageId, "running"),
              id: RunId.make(`run:${threadId}:${nextCount}`),
            };
            yield* Queue.offer(sends, { threadId, run });
            return {
              message: { attachments: [] },
              delivery:
                nextCount === 1 && leadThreadId !== undefined && String(threadId) !== leadThreadId
                  ? "steered"
                  : "started",
              run,
            } as unknown as ThreadManagementSendResult;
          }),
      });
      yield* Effect.gen(function* () {
        const bot = yield* Bot;
        const waitFor = (
          predicate: (snapshot: Effect.Success<Bot["Service"]["snapshot"]>) => boolean,
        ) =>
          Effect.gen(function* () {
            const nowSnapshot = yield* bot.snapshot;
            if (predicate(nowSnapshot)) return nowSnapshot;
            return yield* Stream.runHead(bot.streamChanges.pipe(Stream.filter(predicate))).pipe(
              Effect.map(Option.getOrThrow),
            );
          });
        const complete = (run: OrchestrationV2Run) =>
          Queue.offer(events.get(run.threadId)!, {
            sequence: 1,
            commandId: null,
            event: {
              id: EventId.make(`end:${run.id}`),
              occurredAt: at,
              threadId: run.threadId,
              type: "run.updated",
              payload: { ...run, status: "completed" },
            },
          });

        const leadSnap = yield* bot.command({
          type: "postMessage",
          channelId: "general",
          text: "@lead 做个网页",
        });
        yield* Queue.take(sends);
        const leadThread = leadSnap.bindings[0]!.threadId;
        leadThreadId = leadThread;
        yield* bot.startTask(leadThread, {
          title: "做网页",
          assistant: "dev",
          brief: "写一个 Hello 网页",
          say: "去写个网页",
        });
        const task = (yield* bot.snapshot).tasks[0]!;
        const taskThread = ThreadId.make(task.threadId!);
        const initialCard = (yield* bot.snapshot).messages.find(
          (message) => message.thread === task.recordSeq && message.card?.kind === "answer",
        )!;
        expect(initialCard).toBeDefined();

        // 1. Mid-turn tellTask moves the active working card below the supervisor note
        yield* bot.tellTask(leadThread, task.id, "显示 Hello, you!");
        yield* Queue.take(sends);
        const afterSteer = yield* bot.snapshot;
        const firstNote = afterSteer.messages.find(
          (message) => message.thread === task.recordSeq && message.card?.kind === "task-note",
        )!;
        const steeredCard = afterSteer.messages.find(
          (message) =>
            message.thread === task.recordSeq &&
            message.card?.kind === "answer" &&
            message.seq > firstNote.seq,
        )!;
        expect(steeredCard).toBeDefined();
        expect(
          afterSteer.messages.find((message) => message.seq === initialCard.seq),
        ).toBeUndefined();

        yield* complete(makeBotRun(taskThread, MessageId.make("unused"), "running"));
        const done1 = yield* waitFor((snapshot) => snapshot.tasks[0]?.status === "done");
        const firstResult = done1.messages.find((message) => message.seq === steeredCard.seq)!;
        expect(firstResult.card?.kind).toBe("task-result");
        expect(firstResult.seq).toBeGreaterThan(firstNote.seq);

        // 2. Post-completion tellTask opens a working card below the new note rather than overwriting old cards
        yield* bot.tellTask(leadThread, task.id, "再加个暗色背景");
        const reopenedSend = yield* Queue.take(sends);
        const afterReopen = yield* bot.snapshot;
        const secondNote = afterReopen.messages.find(
          (message) =>
            message.thread === task.recordSeq &&
            message.card?.kind === "task-note" &&
            message.seq > firstNote.seq,
        )!;
        const reopenedCard = afterReopen.messages.find(
          (message) =>
            message.thread === task.recordSeq &&
            message.card?.kind === "answer" &&
            message.seq > secondNote.seq,
        )!;
        expect(reopenedCard).toBeDefined();
        expect(reopenedCard.replyTo).toBe(secondNote.seq);

        yield* complete(reopenedSend.run);
        const done2 = yield* waitFor(
          (snapshot) =>
            snapshot.messages.find((message) => message.seq === reopenedCard.seq)?.card?.kind ===
            "task-result",
        );
        expect(
          done2.messages.find((message) => message.seq === reopenedCard.seq)?.seq,
        ).toBeGreaterThan(secondNote.seq);
      }).pipe(Effect.provide(layer));
    }),
);

it.effect(
  "launches separate tasks for one assistant and releases a capped slot on approval",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    return Effect.gen(function* () {
      const bot = yield* Bot;
      const leadSnapshot = yield* bot.command({
        type: "postMessage",
        channelId: "general",
        text: "@lead 派三件独立任务",
      });
      const leadBinding = leadSnapshot.bindings.find((binding) => binding.assistantId === "lead")!;
      const topics = yield* Effect.forEach(["话题甲", "话题乙"], (text) =>
        bot
          .command({ type: "postMessage", channelId: "general", text })
          .pipe(
            Effect.map(
              (snapshot) => snapshot.messages.find((message) => message.text === text)!.seq,
            ),
          ),
      );
      yield* Effect.forEach(
        [topics[0]!, topics[1]!, topics[0]!],
        (thread) =>
          bot.command({
            type: "postMessage",
            channelId: "general",
            thread,
            text: "@lead 继续",
          }),
        { concurrency: "unbounded" },
      );
      const topicSnapshot = yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter(
            (snapshot) =>
              snapshot.bindings.filter((binding) => binding.thread !== undefined).length === 2 &&
              snapshot.messages.filter((message) => message.card?.startedAt !== undefined)
                .length === 2,
          ),
        ),
      ).pipe(Effect.map(Option.getOrThrow));
      const topicBindings = topicSnapshot.bindings.filter(
        (binding) => binding.thread !== undefined,
      );
      expect(topicBindings.map((binding) => binding.thread).sort()).toEqual(topics);
      expect(new Set([...topicBindings, leadBinding].map((binding) => binding.threadId)).size).toBe(
        3,
      );
      expect(
        topicSnapshot.messages.filter(
          (message) =>
            message.thread !== undefined &&
            message.card?.state === "working" &&
            message.card.queued !== true,
        ),
      ).toHaveLength(2);

      const dispatch = (title: string) =>
        bot.startTask(leadBinding.threadId, { title, assistant: "dev", brief: title, say: title });
      yield* Effect.forEach(["甲", "乙", "丙"], dispatch, { concurrency: "unbounded" });
      const parallel = yield* bot.snapshot;
      expect(parallel.tasks.map((task) => task.status)).toEqual(["running", "running", "running"]);
      expect(new Set(parallel.tasks.map((task) => task.threadId)).size).toBe(3);
      expect(new Set(parallel.tasks.map((task) => task.projectId)).size).toBe(1);
      expect(parallel.messages.filter((message) => message.channelId === "dm-dev")).toHaveLength(0);

      yield* bot.command({ type: "saveAssistant", assistant: { ...dev, maxConcurrency: 4 } });
      yield* Effect.forEach(["丁", "戊"], dispatch, { concurrency: "unbounded" });
      const capped = yield* bot.snapshot;
      expect(capped.tasks.filter((task) => task.status === "running")).toHaveLength(4);
      const queued = capped.tasks.find((task) => task.status === "queued")!;
      expect(queued.threadId).toBeNull();
      const activeThreadId = ThreadId.make(parallel.tasks[0]!.threadId!);
      const waiting = makeBotRun(activeThreadId, MessageId.make("unused"), "waiting");
      yield* Queue.offer(events.get(activeThreadId)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("wait-event"),
          occurredAt: at,
          threadId: activeThreadId,
          type: "run.updated",
          payload: waiting,
        },
      });
      const resumed = yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((snapshot) =>
            snapshot.tasks.some((task) => task.id === queued.id && task.threadId !== null),
          ),
        ),
      );
      expect(
        Option.getOrThrow(resumed).tasks.find((task) => task.threadId === activeThreadId)?.status,
      ).toBe("waiting");

      yield* dispatch("取消排队");
      const beforeCancel = yield* bot.snapshot;
      const cancelled = beforeCancel.tasks.find((task) => task.title === "取消排队")!;
      expect(cancelled.status).toBe("queued");
      yield* bot.stopTask(leadBinding.threadId, cancelled.id);
      const afterCancel = yield* bot.snapshot;
      expect(afterCancel.tasks.find((task) => task.id === cancelled.id)?.status).toBe("stopped");
      expect(
        afterCancel.messages.find(
          (message) =>
            message.channelId === "general" &&
            message.card?.kind === "task" &&
            message.card.taskId === cancelled.id,
        )?.card?.state,
      ).toBe("failed");
      expect(afterCancel.messages.filter((message) => message.channelId === "dm-dev")).toHaveLength(
        0,
      );
    }).pipe(Effect.provide(makeBotTestLayer(events)));
  },
);

it.effect("opens a wrapped-up task again when the person says more in its topic", () => {
  const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  return Effect.gen(function* () {
    const bot = yield* Bot;
    const leadBinding = (yield* bot.command({
      type: "postMessage",
      channelId: "general",
      text: "@lead 派一件活",
    })).bindings.find((binding) => binding.assistantId === "lead")!;
    yield* bot.startTask(leadBinding.threadId, {
      title: "整理周报",
      assistant: "dev",
      brief: "整理本周进展",
      say: "周报交给开发助手",
    });
    const running = (yield* bot.snapshot).tasks.find((task) => task.title === "整理周报")!;
    const taskThread = ThreadId.make(running.threadId!);
    yield* Queue.offer(events.get(taskThread)!, {
      sequence: 1,
      commandId: null,
      event: {
        id: EventId.make("done-event"),
        occurredAt: at,
        threadId: taskThread,
        type: "run.updated",
        payload: makeBotRun(taskThread, MessageId.make("unused"), "completed"),
      },
    });
    const settled = Option.getOrThrow(
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((snapshot) =>
            snapshot.tasks.some((task) => task.id === running.id && task.status === "done"),
          ),
        ),
      ),
    );
    const done = settled.tasks.find((task) => task.id === running.id)!;
    expect(done.endedAt).toBeDefined();
    yield* bot.command({ type: "archiveTask", taskId: done.id, archived: true });

    yield* bot.command({
      type: "postMessage",
      channelId: "general",
      thread: done.recordSeq,
      text: "@dev 再补一段风险",
    });
    const after = Option.getOrThrow(
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((snapshot) =>
            snapshot.tasks.some((task) => task.id === done.id && task.status === "running"),
          ),
        ),
      ),
    );

    const reopened = after.tasks.find((task) => task.id === done.id)!;
    expect(reopened.archived).toBe(false);
    expect(reopened.status).toBe("running");
    expect(reopened.endedAt).toBeUndefined();
    expect(after.messages.find((message) => message.seq === done.recordSeq)?.card?.state).toBe(
      "working",
    );
    expect(
      dispatched.flatMap((command) =>
        command.type === "thread.archive" || command.type === "thread.unarchive"
          ? [`${command.type} ${command.threadId}`]
          : [],
      ),
    ).toEqual([`thread.archive ${taskThread}`, `thread.unarchive ${taskThread}`]);
  }).pipe(
    Effect.provide(
      makeBotTestLayer(events, {
        dispatch: (command) =>
          Effect.sync(() => {
            dispatched.push(command);
            return { sequence: 0, storedEvents: [] };
          }),
      }),
    ),
  );
});

it.effect(
  "keeps user follow-ups inside a handoff topic without echoing a new task-report to the main flow, while assistant tellTask still echoes",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const followUpPrompts: Array<string> = [];
    let currentTurnItems: Array<OrchestrationV2TurnItem> = [
      said(1, "初版调研结论。\n\n详细说明：\n- 核实了官网与仓库\n- 附对比表格"),
    ];
    return Effect.gen(function* () {
      const bot = yield* Bot;
      const leadBinding = (yield* bot.command({
        type: "postMessage",
        channelId: "general",
        text: "@lead 请让助手调研 Orca",
      })).bindings.find((binding) => binding.assistantId === "lead")!;

      yield* bot.startTask(leadBinding.threadId, {
        title: "调研 Orca 是什么",
        assistant: "dev",
        brief: "调研 Orca 目前是什么",
        say: "调研助手：请调研 Orca",
        mode: "handoff",
      });
      const running = (yield* bot.snapshot).tasks.find(
        (task) => task.title === "调研 Orca 是什么",
      )!;
      const taskThread = ThreadId.make(running.threadId!);

      // 1. Initial handoff completion emits one main-flow task-report.
      yield* Queue.offer(events.get(taskThread)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("handoff-initial-done"),
          occurredAt: at,
          threadId: taskThread,
          type: "run.updated",
          payload: makeBotRun(taskThread, MessageId.make("unused-1"), "completed"),
        },
      });
      const afterInitial = Option.getOrThrow(
        yield* Stream.runHead(
          bot.streamChanges.pipe(
            Stream.filter((snapshot) =>
              snapshot.tasks.some((task) => task.id === running.id && task.status === "done"),
            ),
          ),
        ),
      );
      const initialReports = afterInitial.messages.filter(
        (message) =>
          message.channelId === "general" &&
          message.thread === undefined &&
          message.card?.kind === "task-report" &&
          message.card.taskId === running.id,
      );
      expect(initialReports).toHaveLength(1);
      expect(initialReports[0]?.text).toBe(
        "初版调研结论。\n\n详细说明：\n- 核实了官网与仓库\n- 附对比表格",
      );
      const initialInboxCount = afterInitial.inbox.filter(
        (item) => item.taskId === running.id,
      ).length;
      expect(initialInboxCount).toBe(1);

      // 2. User follows up directly in the topic: reply stays in topic, no new main-flow report.
      currentTurnItems = [said(2, "话题内补充回复。")];
      yield* bot.command({
        type: "postMessage",
        channelId: "general",
        thread: running.recordSeq,
        text: "对的，我说就是 Stably 的 orca",
      });
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((snapshot) =>
            snapshot.tasks.some((task) => task.id === running.id && task.status === "running"),
          ),
        ),
      );
      const userFollowUpPrompt = followUpPrompts.at(-1) ?? "";
      expect(userFollowUpPrompt).not.toContain("回显到主线");

      yield* Queue.offer(events.get(taskThread)!, {
        sequence: 2,
        commandId: null,
        event: {
          id: EventId.make("handoff-topic-followup-done"),
          occurredAt: at,
          threadId: taskThread,
          type: "run.updated",
          payload: makeBotRun(taskThread, MessageId.make("unused-2"), "completed"),
        },
      });
      const afterTopicFollowUp = Option.getOrThrow(
        yield* Stream.runHead(
          bot.streamChanges.pipe(
            Stream.filter((snapshot) =>
              snapshot.tasks.some((task) => task.id === running.id && task.status === "done"),
            ),
          ),
        ),
      );
      const reportsAfterUserTopic = afterTopicFollowUp.messages.filter(
        (message) =>
          message.channelId === "general" &&
          message.thread === undefined &&
          message.card?.kind === "task-report" &&
          message.card.taskId === running.id,
      );
      expect(reportsAfterUserTopic).toHaveLength(1);
      expect(reportsAfterUserTopic[0]?.seq).toBe(initialReports[0]?.seq);
      expect(afterTopicFollowUp.inbox.filter((item) => item.taskId === running.id)).toHaveLength(
        initialInboxCount,
      );
      const topicResults = afterTopicFollowUp.messages.filter(
        (message) =>
          message.channelId === "general" &&
          message.thread === running.recordSeq &&
          message.card?.kind === "task-result" &&
          message.card.taskId === running.id,
      );
      expect(topicResults.at(-1)?.text).toBe("话题内补充回复。");

      // 3. Manager-relayed tellTask follow-up still echoes a superseding task-report to the main flow.
      currentTurnItems = [said(3, "主管转交后的最新结论。")];
      yield* bot.command({ type: "archiveTask", taskId: running.id, archived: false });
      yield* bot.tellTask(leadBinding.threadId, running.id, "按新口径再出一版总结");
      yield* Queue.offer(events.get(taskThread)!, {
        sequence: 3,
        commandId: null,
        event: {
          id: EventId.make("handoff-telltask-done"),
          occurredAt: at,
          threadId: taskThread,
          type: "run.updated",
          payload: makeBotRun(taskThread, MessageId.make("unused-3"), "completed"),
        },
      });
      const afterTellTask = Option.getOrThrow(
        yield* Stream.runHead(
          bot.streamChanges.pipe(
            Stream.filter((snapshot) =>
              snapshot.messages.some(
                (message) =>
                  message.channelId === "general" &&
                  message.thread === undefined &&
                  message.card?.kind === "task-report" &&
                  message.card.taskId === running.id &&
                  message.card.supersedes === initialReports[0]?.seq,
              ),
            ),
          ),
        ),
      );
      const finalReports = afterTellTask.messages.filter(
        (message) =>
          message.channelId === "general" &&
          message.thread === undefined &&
          message.card?.kind === "task-report" &&
          message.card.taskId === running.id,
      );
      expect(finalReports).toHaveLength(2);
      expect(finalReports[1]?.text).toBe("主管转交后的最新结论。");
      expect(finalReports[1]?.card?.supersedes).toBe(initialReports[0]?.seq);
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          sendToThread: ({ threadId, messageId, text }) => {
            followUpPrompts.push(text);
            return Effect.succeed({
              message: { attachments: [] },
              delivery: "started",
              run: makeBotRun(threadId, messageId, "running"),
            } as unknown as ThreadManagementSendResult);
          },
          getThreadRecords: () =>
            Effect.succeed({
              turnItems: [...currentTurnItems],
            } as unknown as OrchestrationV2ThreadProjection),
        }),
      ),
    );
  },
);

it("evaluates assistant memory tidy backlog deterministically", () => {
  const seed = "# Memory\n\nOne line per fact, newest first.\n\n";
  const smallRaw = `${seed}- 2026-12-06 Lesson: 记住 pnpm\n`;
  const smallFacts = parseBotMemoryFacts(smallRaw);
  expect(
    evaluateMemoryTidyNeed({
      memoryEnabled: false,
      raw: smallRaw,
      facts: smallFacts,
      watermark: undefined,
      nowMs: 100_000,
    }),
  ).toEqual({ shouldTidy: false, reason: "memory-disabled" });
  expect(
    evaluateMemoryTidyNeed({
      memoryEnabled: true,
      raw: smallRaw,
      facts: smallFacts,
      watermark: undefined,
      nowMs: 100_000,
    }),
  ).toEqual({ shouldTidy: false, reason: "below-threshold" });
  expect(
    evaluateMemoryTidyNeed({
      memoryEnabled: true,
      raw: smallRaw,
      facts: smallFacts,
      watermark: undefined,
      nowMs: 100_000,
      force: true,
    }),
  ).toEqual({ shouldTidy: true, reason: "manual" });

  const manyRaw = `${seed}${Array.from({ length: 61 }, (_, i) => `- 2026-12-06 Lesson: 经验 ${i}`).join("\n")}\n`;
  const bloatedFacts = parseBotMemoryFacts(manyRaw);
  expect(
    evaluateMemoryTidyNeed({
      memoryEnabled: true,
      raw: manyRaw,
      facts: bloatedFacts,
      watermark: undefined,
      nowMs: 100_000,
    }),
  ).toEqual({ shouldTidy: true, reason: "over-target" });
  expect(
    evaluateMemoryTidyNeed({
      memoryEnabled: true,
      raw: manyRaw,
      facts: bloatedFacts,
      watermark: { lastTidiedAt: 100_000, lastHash: memoryContentHash(manyRaw) },
      nowMs: 200_000,
    }),
  ).toEqual({ shouldTidy: false, reason: "unchanged" });
});

it.effect("reads, adds, forgets, and respects memoryEnabled", () => {
  const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
  return Effect.gen(function* () {
    const bot = yield* Bot;
    yield* bot.command({
      type: "postMessage",
      channelId: "general",
      text: "@lead 记住 pnpm",
    });
    const threadId = "bot:general:lead";

    const initialRead = yield* bot.readMemory(threadId);
    expect(initialRead).toContain("已开启");

    const addReply = yield* bot.addMemory(threadId, "lesson", "先读测试再改");
    expect(addReply).toContain("已记入");
    const dupReply = yield* bot.addMemory(threadId, "lesson", "先读测试再改");
    expect(dupReply).toContain("已经在记忆里");
    yield* bot.addMemory(threadId, "fact", "主仓库在 /repo");

    const fullRead = yield* bot.readMemory(threadId);
    expect(fullRead).toContain("Lesson: 先读测试再改");
    expect(fullRead).toContain("Fact: 主仓库在 /repo");

    const snapWithHistory = yield* bot.snapshot;
    const leadHistory = snapWithHistory.memoryHistory?.lead ?? [];
    expect(leadHistory.length).toBeGreaterThan(0);
    expect(leadHistory[0]?.kind).toBe("add");

    // Undo the last add and verify the previous memory is restored
    const undoneSnap = yield* bot.command({
      type: "undoMemoryChange",
      assistantId: "lead",
      historyId: leadHistory[0]!.id,
    });
    expect(undoneSnap.notes?.lead).toContain("先读测试再改");
    expect(undoneSnap.notes?.lead).not.toContain("主仓库在 /repo");
    expect(undoneSnap.memoryHistory?.lead?.[0]?.undoneAt).toBeDefined();

    const promptBlock = formatMemoryForPrompt(snapWithHistory.notes?.lead ?? "");
    expect(promptBlock).toContain("Fact: 主仓库在 /repo");
    expect(formatMemoryForPrompt("")).toBe("");

    expect(redactSecretLike("token sk-1234567890abcdef1234567890")).toBe("token [REDACTED]");
    expect(
      buildMemoryOpsPrompt({
        assistantName: "Lead",
        snapshotText: "L1#a3f9 旧经验",
      }),
    ).toContain("L1#a3f9 旧经验");
    const ops = parseTidyOpsReply(
      '```json\n[{"op":"retire","line":"L2#abcd","reason":"stale"}]\n```',
    );
    expect(ops).toEqual([{ op: "retire", line: "L2#abcd", reason: "stale" }]);
    expect(parseTidyOpsReply("不整理")).toEqual(null);
    expect(parseTidyOpsReply('[{"op":"merge","lines":["L1#a","L2#b"],"keep":"L3#c"}]')).toEqual(
      null,
    );

    const snapshot = yield* bot.snapshot;
    const leadAssistant = snapshot.assistants.find((a) => a.id === "lead")!;
    yield* bot.command({
      type: "saveAssistant",
      assistant: { ...leadAssistant, memoryEnabled: false },
    });
    expect(yield* bot.readMemory(threadId)).toContain("当前已关闭");
    expect(yield* bot.addMemory(threadId, "lesson", "不该写入")).toContain("已关闭");
    const tidyBlocked = yield* Effect.flip(
      bot.command({ type: "tidyMemory", assistantId: "lead" }),
    );
    expect(tidyBlocked.message).toContain("未开启");
  }).pipe(Effect.provide(makeBotTestLayer(events)));
});

it.effect("tidies assistant memory silently without posting a DM message", () => {
  const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
  return Effect.gen(function* () {
    const launched = yield* Queue.unbounded<ThreadId>();
    const tidyRaw =
      "# Memory\n\nOne line per fact, newest first.\n\n" +
      ["旧经验 1", "旧经验 2", "旧经验 3", "旧经验 4"]
        .map((text) => `- 2026-12-10 Lesson: ${text}`)
        .join("\n") +
      "\n";
    const retireRef = memorySnapshotFacts(parseBotMemoryFacts(tidyRaw))[3]!.ref;
    const opsReply = JSON.stringify([{ op: "retire", line: retireRef, reason: "stale" }]);
    const layer = makeBotTestLayer(events, {
      onLaunch: ({ threadId }) => {
        Queue.offerUnsafe(launched, threadId);
      },
      getThreadRecords: () =>
        Effect.succeed({
          turnItems: [said(1, opsReply)],
        } as unknown as OrchestrationV2ThreadProjection),
    });
    yield* Effect.gen(function* () {
      const bot = yield* Bot;
      yield* bot.command({
        type: "saveNotes",
        assistantId: "lead",
        raw: tidyRaw,
      });

      yield* bot.command({ type: "tidyMemory", assistantId: "lead" });
      const tidyThread = yield* Queue.take(launched);
      expect(tidyThread).toContain("bot:memory-tidy:lead:");

      const beforeComplete = yield* bot.snapshot;
      const afterTidyBroadcast = yield* Stream.runHead(
        bot.streamChanges.pipe(Stream.filter((snap) => snap.seq > beforeComplete.seq)),
      ).pipe(Effect.forkChild);
      yield* Effect.yieldNow;
      yield* Queue.offer(events.get(tidyThread)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("end:memory-tidy"),
          occurredAt: at,
          threadId: tidyThread,
          type: "run.updated",
          payload: makeBotRun(tidyThread, MessageId.make("tidy"), "completed"),
        },
      });
      yield* Fiber.join(afterTidyBroadcast);

      const snap = yield* bot.snapshot;
      expect(snap.notes?.lead).toContain("旧经验 1");
      expect(snap.notes?.lead).not.toContain("旧经验 4");
      expect(snap.memoryHistory?.lead?.[0]?.kind).toBe("tidy");
      expect(snap.messages.filter((message) => message.channelId === "dm-lead")).toEqual([]);
    }).pipe(Effect.provide(layer));
  });
});

it.effect("uses the assistant or global background model for memory tidying", () => {
  const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
  const globalBackgroundSelection = {
    instanceId: ProviderInstanceId.make("replay"),
    model: "global-background",
  };
  const tidySelection = {
    instanceId: ProviderInstanceId.make("replay"),
    model: "assistant-tidy",
  };
  const launched = new Map<ThreadId, ModelSelection | undefined>();
  const tidyLaunchHolder: { queue: Queue.Queue<ThreadId> | null } = { queue: null };
  const tidyRaw =
    "# Memory\n\nOne line per fact, newest first.\n\n" +
    ["旧经验 1", "旧经验 2", "旧经验 3", "旧经验 4"]
      .map((text) => `- 2026-12-10 Lesson: ${text}`)
      .join("\n") +
    "\n";
  const layer = makeBotTestLayer(events, {
    onLaunch: ({ modelSelection, threadId }) => {
      launched.set(threadId, modelSelection);
      if (threadId.includes("bot:memory-tidy:lead:") && tidyLaunchHolder.queue !== null) {
        Queue.offerUnsafe(tidyLaunchHolder.queue, threadId);
      }
    },
    getThreadRecords: () =>
      Effect.succeed({
        turnItems: [],
      } as unknown as OrchestrationV2ThreadProjection),
  });
  return Effect.gen(function* () {
    const tidyLaunches = yield* Queue.unbounded<ThreadId>();
    tidyLaunchHolder.queue = tidyLaunches;
    const bot = yield* Bot;
    yield* bot.command({ type: "saveNotes", assistantId: "lead", raw: tidyRaw });
    const leadAssistant = (yield* bot.snapshot).assistants.find(
      (assistant) => assistant.id === "lead",
    )!;
    yield* bot.command({
      type: "saveAssistant",
      assistant: { ...leadAssistant, memoryTidyModel: tidySelection },
    });
    yield* bot.command({ type: "tidyMemory", assistantId: "lead" });
    yield* Effect.yieldNow;
    const tidyThread = yield* Queue.take(tidyLaunches);
    expect(launched.get(tidyThread)).toEqual(tidySelection);
  }).pipe(
    Effect.provide(
      layer.pipe(
        Layer.provideMerge(
          ServerSettings.layerTest({ backgroundModelSelection: globalBackgroundSelection }),
        ),
      ),
    ),
  );
});

it.effect("uses the global background model for memory tidying by default", () => {
  const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
  const globalBackgroundSelection = {
    instanceId: ProviderInstanceId.make("replay"),
    model: "global-background",
  };
  const launched = new Map<ThreadId, ModelSelection | undefined>();
  const tidyLaunchHolder: { queue: Queue.Queue<ThreadId> | null } = { queue: null };
  const tidyRaw =
    "# Memory\n\nOne line per fact, newest first.\n\n" +
    ["旧经验 1", "旧经验 2", "旧经验 3", "旧经验 4"]
      .map((text) => `- 2026-12-10 Lesson: ${text}`)
      .join("\n") +
    "\n";
  const layer = makeBotTestLayer(events, {
    onLaunch: ({ modelSelection, threadId }) => {
      launched.set(threadId, modelSelection);
      if (threadId.includes("bot:memory-tidy:lead:") && tidyLaunchHolder.queue !== null) {
        Queue.offerUnsafe(tidyLaunchHolder.queue, threadId);
      }
    },
    getThreadRecords: () =>
      Effect.succeed({
        turnItems: [],
      } as unknown as OrchestrationV2ThreadProjection),
  });
  return Effect.gen(function* () {
    const tidyLaunches = yield* Queue.unbounded<ThreadId>();
    tidyLaunchHolder.queue = tidyLaunches;
    const bot = yield* Bot;
    yield* bot.command({ type: "saveNotes", assistantId: "lead", raw: tidyRaw });
    yield* bot.command({ type: "tidyMemory", assistantId: "lead" });
    yield* Effect.yieldNow;
    const tidyThread = yield* Queue.take(tidyLaunches);
    expect(launched.get(tidyThread)).toEqual(globalBackgroundSelection);
  }).pipe(
    Effect.provide(
      layer.pipe(
        Layer.provideMerge(
          ServerSettings.layerTest({ backgroundModelSelection: globalBackgroundSelection }),
        ),
      ),
    ),
  );
});

it("resolves cross-channel task-report replyTo to the target channel's recordSeq", () => {
  expect(
    resolveMainReportReplyTo([], {
      channelId: "c-eng",
      originChannelId: "dm-lead",
      requestSeq: 1,
      recordSeq: 12,
    }),
  ).toBe(12);
});

it("lists public channels in supervisor persona and omits DMs", () => {
  const channels = [
    {
      id: "general",
      name: "大厅",
      kind: "channel" as const,
      createdAt: "2026-12-09T00:00:00.000Z",
    },
    { id: "c-eng", name: "研发", kind: "channel" as const, createdAt: "2026-12-09T00:00:00.000Z" },
    {
      id: "dm-dev",
      name: "开发助手",
      kind: "dm" as const,
      assistantId: "dev",
      createdAt: "2026-12-09T00:00:00.000Z",
    },
  ];
  const leadPersona = persona({
    assistant: lead,
    assistants: [lead, dev],
    channels,
    channelName: "主管",
    channelKind: "dm",
  });
  expect(leadPersona).toContain("# 大厅 (id: general)");
  expect(leadPersona).toContain("# 研发 (id: c-eng)");
  expect(leadPersona).not.toContain("dm-dev");

  const devPersona = persona({
    assistant: dev,
    assistants: [lead, dev],
    channels,
    channelName: "大厅",
  });
  expect(devPersona).not.toContain("## Public Channels");
});

it.effect(
  "lets the supervisor list channels, post to any public channel, and reject posting to DMs",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const launchedThreads: Array<ThreadId> = [];
    return Effect.gen(function* () {
      const bot = yield* Bot;
      yield* bot.command({ type: "openDm", assistantId: "lead" });
      yield* bot.command({ type: "openDm", assistantId: "dev" });
      const created = yield* bot.command({
        type: "createChannel",
        name: "研发",
        memberIds: ["dev"],
      });
      const engChannel = created.channels.find((channel) => channel.name === "研发")!;

      const afterLeadMsg = yield* bot.command({
        type: "postMessage",
        channelId: "dm-lead",
        text: "帮我在研发频道发条公告",
      });
      const leadDmThread = afterLeadMsg.bindings.find(
        (binding) => binding.channelId === "dm-lead" && binding.assistantId === "lead",
      )!.threadId;

      const list = yield* bot.channelsText(leadDmThread);
      expect(list).toContain("# 大厅（id: general）");
      expect(list).toContain(`# 研发（id: ${engChannel.id}）`);
      expect(list).not.toContain("dm-lead");
      expect(list).not.toContain("dm-dev");

      const launchedBeforePost = launchedThreads.length;
      const posted = yield* bot.postToChannel(leadDmThread, {
        channel: "#研发",
        text: "@dev 明天上午十点评审发布方案",
      });
      expect(posted).toContain(`频道「研发」（id ${engChannel.id}`);

      const afterPost = yield* bot.snapshot;
      const engMessages = afterPost.messages.filter(
        (message) => message.channelId === engChannel.id,
      );
      expect(engMessages).toHaveLength(1);
      expect(engMessages[0]?.by).toBe("lead");
      expect(engMessages[0]?.text).toBe("@dev 明天上午十点评审发布方案");
      expect(engMessages[0]?.mentions).toEqual(["dev"]);
      // Posting into a channel must not trigger assistant-to-assistant reply loops.
      expect(launchedThreads).toHaveLength(launchedBeforePost);

      const dmRejected = yield* bot.postToChannel(leadDmThread, {
        channel: "dm-dev",
        text: "不该发进私信",
      });
      expect(dmRejected).toContain("只能指定公共频道");
      expect(
        (yield* bot.snapshot).messages.filter((message) => message.channelId === "dm-dev"),
      ).toHaveLength(0);

      // Non-dispatching assistants cannot call postToChannel.
      const afterDevMsg = yield* bot.command({
        type: "postMessage",
        channelId: "general",
        text: "@dev 你好",
      });
      const devThread = afterDevMsg.bindings.find(
        (binding) => binding.channelId === "general" && binding.assistantId === "dev",
      )!.threadId;
      const denied = yield* bot
        .postToChannel(devThread, {
          channel: "研发",
          text: "越权发送",
        })
        .pipe(Effect.flip);
      expect(denied.message).toContain("没有管助手的权限");
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          onLaunch: ({ threadId }) => {
            launchedThreads.push(threadId);
          },
        }),
      ),
    );
  },
);

it.effect(
  "dispatches cross-channel tasks from supervisor DM without disturbing DM on completion",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const promptsByThread = new Map<string, string>();
    return Effect.gen(function* () {
      const bot = yield* Bot;
      yield* bot.command({ type: "openDm", assistantId: "lead" });
      yield* bot.command({ type: "openDm", assistantId: "dev" });
      const withEng = yield* bot.command({
        type: "createChannel",
        name: "研发",
        memberIds: ["lead", "dev"],
      });
      const engChannel = withEng.channels.find((channel) => channel.name === "研发")!;

      // Seed an unrelated message (#1) in #研发 to prove cross-channel dispatch never mis-quotes it.
      yield* bot.command({
        type: "postMessage",
        channelId: engChannel.id,
        text: "研发频道里先前的无关闲聊",
      });

      const dmStarted = yield* bot.command({
        type: "postMessage",
        channelId: "dm-lead",
        text: "请在研发频道让开发助手修复登录回调",
      });
      const leadDmBinding = dmStarted.bindings.find(
        (binding) => binding.channelId === "dm-lead" && binding.assistantId === "lead",
      )!;
      const leadDmThread = ThreadId.make(leadDmBinding.threadId);

      // Reject targeting another assistant's DM.
      const dmBlocked = yield* bot.startTask(leadDmBinding.threadId, {
        channel: "dm-dev",
        assistant: "dev",
        title: "不该派进私信",
        brief: "测试拦截",
        say: "拦截",
      });
      expect(dmBlocked).toContain("只能指定公共频道");

      const dispatchReply = yield* bot.startTask(leadDmBinding.threadId, {
        channel: "研发",
        assistant: "dev",
        title: "修复登录回调",
        brief: "排查 OAuth 回调并补测试",
        say: "登录回调交给开发助手跟进",
      });
      expect(dispatchReply).toContain("已在频道「研发」");
      expect(dispatchReply).toContain("当前对话给用户一句简短确认");

      const afterDispatch = yield* bot.snapshot;
      const task = afterDispatch.tasks.find((candidate) => candidate.title === "修复登录回调")!;
      expect(task.channelId).toBe(engChannel.id);
      expect(task.originChannelId).toBe("dm-lead");
      expect(task.requestSeq).toBe(1);

      const recordMsg = afterDispatch.messages.find(
        (message) => message.channelId === engChannel.id && message.seq === task.recordSeq,
      )!;
      expect(recordMsg.card?.kind).toBe("task");
      // Cross-channel dispatch must NOT quote seq #1 in #研发.
      expect(recordMsg.replyTo).toBeUndefined();

      // The doer receives the user's original prompt from dm-lead, not #研发's unrelated message #1.
      const doerPrompt = promptsByThread.get(task.threadId!) ?? "";
      expect(doerPrompt).toContain("请在研发频道让开发助手修复登录回调");
      expect(doerPrompt).not.toContain("研发频道里先前的无关闲聊");

      // Completing the supervisor's DM turn keeps its confirmation card instead of swallowing it.
      yield* Queue.offer(events.get(leadDmThread)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("lead-dm-done"),
          occurredAt: at,
          threadId: leadDmThread,
          type: "run.updated",
          payload: makeBotRun(leadDmThread, MessageId.make("unused"), "completed"),
        },
      });
      const afterLeadDone = Option.getOrThrow(
        yield* Stream.runHead(
          bot.streamChanges.pipe(
            Stream.filter((snapshot) =>
              snapshot.messages.some(
                (message) =>
                  message.channelId === "dm-lead" &&
                  message.by === "lead" &&
                  message.card?.state === "done",
              ),
            ),
          ),
        ),
      );
      const dmMessagesAfterConfirm = afterLeadDone.messages.filter(
        (message) => message.channelId === "dm-lead",
      );
      const dmAnswer = dmMessagesAfterConfirm.find(
        (message) => message.by === "lead" && message.card?.state === "done",
      )!;
      expect(dmAnswer.text).toContain("#研发");
      expect(dmAnswer.text).toContain("修复登录回调");

      const tasksListing = yield* bot.tasksText(leadDmBinding.threadId);
      expect(tasksListing).toContain("#研发");

      // Complete the task: report lands in #研发 + inbox, and does NOT post into dm-lead.
      const taskThread = ThreadId.make(task.threadId!);
      yield* Queue.offer(events.get(taskThread)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("task-done"),
          occurredAt: at,
          threadId: taskThread,
          type: "run.updated",
          payload: makeBotRun(taskThread, MessageId.make("unused"), "completed"),
        },
      });
      const afterTaskDone = Option.getOrThrow(
        yield* Stream.runHead(
          bot.streamChanges.pipe(
            Stream.filter((snapshot) =>
              snapshot.tasks.some(
                (candidate) => candidate.id === task.id && candidate.status === "done",
              ),
            ),
          ),
        ),
      );
      const reportMsg = afterTaskDone.messages.find(
        (message) =>
          message.channelId === engChannel.id &&
          message.card?.kind === "task-report" &&
          message.card.taskId === task.id,
      )!;
      expect(reportMsg.replyTo).toBe(task.recordSeq);
      expect(
        afterTaskDone.inbox.some(
          (item) => item.taskId === task.id && item.channelId === engChannel.id,
        ),
      ).toBe(true);
      expect(
        afterTaskDone.messages.filter((message) => message.channelId === "dm-lead"),
      ).toHaveLength(dmMessagesAfterConfirm.length);
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          onLaunch: ({ threadId, prompt }) => {
            if (prompt !== undefined) promptsByThread.set(threadId, prompt);
          },
        }),
      ),
    );
  },
);

it.effect(
  "defaults channel auto-reply to off, routes unmentioned messages only when opted in, and clears it on disable, member removal, or deletion",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    return Effect.gen(function* () {
      const bot = yield* Bot;

      const created = yield* bot.command({
        type: "createChannel",
        name: "项目组",
        memberIds: ["lead", "dev"],
      });
      const channel = created.channels.find(
        (candidate) => candidate.kind === "channel" && candidate.name === "项目组",
      )!;
      expect(channel.autoReplyAssistantId).toBeUndefined();

      // Default channel routing goes to chief (`lead`) when unmentioned, then follows the last replying assistant.
      const initialUnmentioned = yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        text: "先随便聊一句",
      });
      expect(
        initialUnmentioned.messages.some(
          (message) => message.channelId === channel.id && message.by === "lead",
        ),
      ).toBe(true);

      // Add a custom assistant who is NOT in the channel; setting it as auto-reply must fail.
      yield* bot.command({
        type: "saveAssistant",
        assistant: {
          id: "qa",
          name: "测试助手",
          tagline: "做测试",
          job: "测试",
          canDispatch: false,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "full-access",
        },
      });
      const nonMemberError = yield* Effect.flip(
        bot.command({
          type: "updateChannel",
          channelId: channel.id,
          autoReplyAssistantId: "qa",
        }),
      );
      expect(nonMemberError.message).toContain("当前频道");

      // Opt in `dev` for auto-reply.
      const optedIn = yield* bot.command({
        type: "updateChannel",
        channelId: channel.id,
        autoReplyAssistantId: "dev",
      });
      expect(
        optedIn.channels.find((candidate) => candidate.id === channel.id)?.autoReplyAssistantId,
      ).toBe("dev");

      // Mentioning `@dev` routes to `dev`, and a subsequent unmentioned message follows `dev`.
      const mentionedDev = yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        text: "@dev 帮我看一下接口",
      });
      const devReply = mentionedDev.messages.find(
        (message) =>
          message.channelId === channel.id &&
          message.by === "dev" &&
          message.card?.kind === "answer",
      );
      expect(devReply).toBeDefined();

      const followUpDev = yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        text: "顺便看下日志",
      });
      expect(
        followUpDev.messages.filter(
          (message) =>
            message.channelId === channel.id &&
            message.by === "dev" &&
            message.card?.kind === "answer",
        ).length,
      ).toBeGreaterThanOrEqual(2);

      // Explicit `@lead` switches back to `lead`.
      const mentioned = yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        text: "@lead 总结一下进展",
      });
      const leadReply = mentioned.messages.findLast(
        (message) =>
          message.channelId === channel.id &&
          message.by === "lead" &&
          message.card?.kind === "answer",
      );
      expect(leadReply).toBeDefined();

      // Turning auto-reply off clears `autoReplyAssistantId`, while unmentioned messages keep following `lead`.
      const disabled = yield* bot.command({
        type: "updateChannel",
        channelId: channel.id,
        autoReplyAssistantId: null,
      });
      expect(
        disabled.channels.find((candidate) => candidate.id === channel.id)?.autoReplyAssistantId,
      ).toBeUndefined();
      const leadAnswersBefore = disabled.messages.filter(
        (message) =>
          message.channelId === channel.id &&
          message.by === "lead" &&
          message.card?.kind === "answer",
      ).length;
      const afterOffMsg = yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        text: "关掉后再说一句",
      });
      expect(
        afterOffMsg.messages.filter(
          (message) =>
            message.channelId === channel.id &&
            message.by === "lead" &&
            message.card?.kind === "answer",
        ).length,
      ).toBeGreaterThan(leadAnswersBefore);

      // Removing the selected auto-reply assistant from channel members clears the setting.
      yield* bot.command({
        type: "updateChannel",
        channelId: channel.id,
        autoReplyAssistantId: "dev",
      });
      const afterRemoveMember = yield* bot.command({
        type: "updateChannel",
        channelId: channel.id,
        memberIds: ["lead", "qa"],
      });
      expect(
        afterRemoveMember.channels.find((candidate) => candidate.id === channel.id)
          ?.autoReplyAssistantId,
      ).toBeUndefined();

      // Deleting the selected auto-reply assistant clears the setting on the channel.
      yield* bot.command({
        type: "updateChannel",
        channelId: channel.id,
        autoReplyAssistantId: "qa",
      });
      const afterDeleteAssistant = yield* bot.command({
        type: "deleteAssistant",
        id: "qa",
      });
      expect(
        afterDeleteAssistant.channels.find((candidate) => candidate.id === channel.id)
          ?.autoReplyAssistantId,
      ).toBeUndefined();
    }).pipe(Effect.provide(makeBotTestLayer(events)));
  },
);

it.effect(
  "deleteChannel removes a custom channel from state while preserving local markdown archives, and blocks lobby, dm, or active tasks",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    return Effect.gen(function* () {
      const bot = yield* Bot;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const config = yield* ServerConfig;

      const created = yield* bot.command({
        type: "createChannel",
        name: "临时讨论",
        memberIds: ["lead"],
      });
      const channel = created.channels.find((candidate) => candidate.name === "临时讨论")!;

      // Post a message so the markdown archive exists on disk and a turn is running.
      yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        text: "@lead 归档测试消息",
      });
      const mdDir = path.join(config.baseDir, "bot", "rooms", channel.id, "md");
      expect(yield* fs.exists(mdDir)).toBe(true);

      // Cannot delete while a turn is running in this channel.
      const exitBusy = yield* Effect.exit(
        bot.command({ type: "deleteChannel", channelId: channel.id }),
      );
      expect(exitBusy._tag).toBe("Failure");
      if (exitBusy._tag === "Failure") {
        expect(String(exitBusy.cause)).toContain("请先停止当前任务");
      }

      // Complete the running turn, wait for it to settle, then delete succeeds.
      const runningSnap = yield* bot.snapshot;
      const cardMsg = runningSnap.messages.find(
        (m) => m.channelId === channel.id && m.card !== undefined,
      )!;
      const binding = runningSnap.bindings.find(
        (b) => b.channelId === channel.id && b.assistantId === "lead",
      )!;
      const threadId = ThreadId.make(binding.threadId);
      const completedRun = makeBotRun(threadId, MessageId.make("del-run-1"), "completed");
      yield* Queue.offer(events.get(threadId)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("evt-del-1"),
          occurredAt: DateTime.makeUnsafe("2026-04-12T10:00:00.000Z"),
          threadId,
          type: "run.updated",
          payload: completedRun,
        },
      });
      yield* Stream.runHead(
        Stream.merge(Stream.fromEffect(bot.snapshot), bot.streamChanges).pipe(
          Stream.filter(
            (snap) =>
              snap.messages.find((m) => m.channelId === channel.id && m.seq === cardMsg.seq)?.card
                ?.state === "done",
          ),
        ),
      );

      // Add a routine pointing to this channel and verify it falls back to dm.
      yield* bot.command({
        type: "saveRoutine",
        routine: {
          id: "routine-daily",
          assistantId: "lead",
          name: "日报",
          prompt: "总结一下",
          scheduleKind: "daily",
          time: "09:00",
          quiet: false,
          delivery: "channel",
          deliveryChannelId: channel.id,
          syncFeishu: false,
          enabled: true,
          createdAt: DateTime.formatIso(at),
          updatedAt: DateTime.formatIso(at),
        },
      });

      const afterDelete = yield* bot.command({ type: "deleteChannel", channelId: channel.id });
      expect(afterDelete.channels.some((candidate) => candidate.id === channel.id)).toBe(false);
      expect(afterDelete.messages.some((m) => m.channelId === channel.id)).toBe(false);
      expect(afterDelete.routines?.[0]?.delivery).toBe("dm");
      expect(afterDelete.routines?.[0]?.deliveryChannelId).toBeUndefined();
      // Local markdown archive is preserved on disk.
      expect(yield* fs.exists(mdDir)).toBe(true);

      // Lobby and DM channels cannot be deleted.
      const exitLobby = yield* Effect.exit(
        bot.command({ type: "deleteChannel", channelId: "general" }),
      );
      expect(exitLobby._tag).toBe("Failure");

      const withDm = yield* bot.command({ type: "openDm", assistantId: "lead" });
      const dmChannel = withDm.channels.find((candidate) => candidate.kind === "dm")!;
      const exitDm = yield* Effect.exit(
        bot.command({ type: "deleteChannel", channelId: dmChannel.id }),
      );
      expect(exitDm._tag).toBe("Failure");
    }).pipe(Effect.provide(Layer.merge(makeBotTestLayer(events), NodeServices.layer)));
  },
);

it.effect(
  "clearChannelHistory clears messages and resets bindings while preserving the previous T3 thread and starting a fresh session on the next message",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    return Effect.gen(function* () {
      const bot = yield* Bot;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const config = yield* ServerConfig;
      const threads = yield* ThreadManagementService;

      const withDm = yield* bot.command({ type: "openDm", assistantId: "lead" });
      const dmChannel = withDm.channels.find(
        (candidate) => candidate.kind === "dm" && candidate.assistantId === "lead",
      )!;

      // Also post a message in general so we can verify other channels are untouched.
      yield* bot.command({
        type: "postMessage",
        channelId: "general",
        text: "大厅保留消息",
      });

      // Post a message in DM to create a binding and start a turn.
      yield* bot.command({
        type: "postMessage",
        channelId: dmChannel.id,
        text: "第一段对话",
      });
      const mdDir = path.join(config.baseDir, "bot", "rooms", dmChannel.id, "md");
      expect(yield* fs.exists(mdDir)).toBe(true);

      // Cannot clear while a turn is running in this channel.
      const exitBusy = yield* Effect.exit(
        bot.command({ type: "clearChannelHistory", channelId: dmChannel.id }),
      );
      expect(exitBusy._tag).toBe("Failure");
      if (exitBusy._tag === "Failure") {
        expect(String(exitBusy.cause)).toContain("请先停止当前任务");
      }

      // Complete the running turn.
      const runningSnap = yield* bot.snapshot;
      const cardMsg = runningSnap.messages.find(
        (m) => m.channelId === dmChannel.id && m.card !== undefined,
      )!;
      const oldBinding = runningSnap.bindings.find(
        (b) => b.channelId === dmChannel.id && b.assistantId === "lead",
      )!;
      const oldThreadId = ThreadId.make(oldBinding.threadId);
      const completedRun = makeBotRun(oldThreadId, MessageId.make("clear-run-1"), "completed");
      yield* Queue.offer(events.get(oldThreadId)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("evt-clear-1"),
          occurredAt: DateTime.makeUnsafe("2026-04-12T10:00:00.000Z"),
          threadId: oldThreadId,
          type: "run.updated",
          payload: completedRun,
        },
      });
      yield* Stream.runHead(
        Stream.merge(Stream.fromEffect(bot.snapshot), bot.streamChanges).pipe(
          Stream.filter(
            (snap) =>
              snap.messages.find((m) => m.channelId === dmChannel.id && m.seq === cardMsg.seq)?.card
                ?.state === "done",
          ),
        ),
      );
      yield* Effect.yieldNow;

      // Clear DM chat history.
      const afterClear = yield* bot.command({
        type: "clearChannelHistory",
        channelId: dmChannel.id,
      });
      // Channel itself remains, readSeq/stoppedThroughSeq reset, messages & bindings cleared.
      const clearedChannel = afterClear.channels.find((c) => c.id === dmChannel.id);
      expect(clearedChannel).toBeDefined();
      expect(clearedChannel?.readSeq).toBeUndefined();
      expect(clearedChannel?.stoppedThroughSeq).toBeUndefined();
      expect(afterClear.messages.some((m) => m.channelId === dmChannel.id)).toBe(false);
      expect(afterClear.bindings.some((b) => b.channelId === dmChannel.id)).toBe(false);
      // Other channels are unaffected.
      expect(
        afterClear.messages.some((m) => m.channelId === "general" && m.text === "大厅保留消息"),
      ).toBe(true);
      // Local markdown archive is preserved.
      expect(yield* fs.exists(mdDir)).toBe(true);
      // Previous T3 thread is preserved (NOT deleted).
      const oldShell = yield* threads.getThreadShell(oldThreadId);
      expect(oldShell).not.toBeNull();
      expect(oldShell?.deletedAt).toBeNull();

      // Next message starts a brand-new T3 thread and restarts seq from 1.
      const afterNewMessage = yield* bot.command({
        type: "postMessage",
        channelId: dmChannel.id,
        text: "新会话第一句",
      });
      const newBinding = afterNewMessage.bindings.find(
        (b) => b.channelId === dmChannel.id && b.assistantId === "lead",
      )!;
      expect(newBinding).toBeDefined();
      expect(newBinding.threadId).not.toBe(oldBinding.threadId);
      const firstNewMsg = afterNewMessage.messages.find(
        (m) => m.channelId === dmChannel.id && m.text === "新会话第一句",
      );
      expect(firstNewMsg?.seq).toBe(1);
    }).pipe(Effect.provide(Layer.merge(makeBotTestLayer(events), NodeServices.layer)));
  },
);

it.effect(
  "startTask launches an assistant in a task-specific existing directory, auto-registers or reuses the T3 project, expands ~, and rejects invalid paths",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const createdProjects: Array<{
      readonly projectId: ProjectId;
      readonly workspaceRoot: string;
      readonly title: string;
      readonly createWorkspaceRootIfMissing: boolean | undefined;
    }> = [];
    const launchesByThread = new Map<
      ThreadId,
      { readonly projectId: ProjectId; readonly prompt: string | undefined }
    >();
    const existingProjectId = ProjectId.make("project:existing-app");
    return Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const tempRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-bot-task-dir-" });
      const freshRepoDir = path.join(tempRoot, "fresh-repo");
      const existingRepoDir = path.join(tempRoot, "existing-app");
      const tildeRepoDir = path.join(tempRoot, "tilde-repo");
      const plainFile = path.join(tempRoot, "README.md");
      yield* fs.makeDirectory(freshRepoDir, { recursive: true });
      yield* fs.makeDirectory(existingRepoDir, { recursive: true });
      yield* fs.makeDirectory(tildeRepoDir, { recursive: true });
      yield* fs.writeFileString(plainFile, "hello");

      return yield* Effect.gen(function* () {
        const bot = yield* Bot;
        const opened = yield* bot.command({ type: "openDm", assistantId: "lead" });
        const dm = opened.channels.find((c) => c.kind === "dm" && c.assistantId === "lead")!;
        const posted = yield* bot.command({
          type: "postMessage",
          channelId: dm.id,
          text: "在指定目录里跑几个任务",
        });
        const leadThread = posted.bindings.find(
          (binding) => binding.channelId === dm.id && binding.assistantId === "lead",
        )!.threadId;

        // Invalid paths are refused before mutating tasks or posting cards.
        const relativeError = yield* bot.startTask(leadThread, {
          title: "相对路径",
          brief: "检查",
          say: "交给开发助手",
          assistant: "dev",
          workspaceRoot: "relative/dir",
        });
        expect(relativeError).toContain("绝对路径");

        const missingError = yield* bot.startTask(leadThread, {
          title: "不存在目录",
          brief: "检查",
          say: "交给开发助手",
          assistant: "dev",
          workspaceRoot: path.join(tempRoot, "does-not-exist"),
        });
        expect(missingError).toContain("不存在");

        const fileError = yield* bot.startTask(leadThread, {
          title: "传了文件",
          brief: "检查",
          say: "交给开发助手",
          assistant: "dev",
          workspaceRoot: plainFile,
        });
        expect(fileError).toContain("不是文件夹");

        expect((yield* bot.snapshot).tasks).toHaveLength(0);

        // 1) Existing unregistered directory: auto-registers T3 project using folder basename without mkdir.
        const freshReply = yield* bot.startTask(leadThread, {
          title: "排查 fresh-repo",
          brief: "检查构建脚本",
          say: "已派给开发助手检查 fresh-repo",
          assistant: "dev",
          workspaceRoot: freshRepoDir,
        });
        expect(freshReply).toContain(freshRepoDir);

        const afterFresh = yield* bot.snapshot;
        const freshTask = afterFresh.tasks.find((task) => task.title === "排查 fresh-repo")!;
        expect(freshTask.workspaceRoot).toBe(freshRepoDir);
        expect(freshTask.threadId).not.toBeNull();
        const createdFresh = createdProjects.find(
          (project) => project.workspaceRoot === freshRepoDir,
        );
        expect(createdFresh).toBeDefined();
        expect(createdFresh?.title).toBe("fresh-repo");
        expect(createdFresh?.createWorkspaceRootIfMissing).toBe(false);
        expect(freshTask.projectId).toBe(createdFresh?.projectId);
        expect(launchesByThread.get(ThreadId.make(freshTask.threadId!))?.projectId).toBe(
          createdFresh?.projectId,
        );
        expect(launchesByThread.get(ThreadId.make(freshTask.threadId!))?.prompt).toContain(
          freshRepoDir,
        );

        // 2) Already-registered project directory: reuses existing project without creating a new one.
        const countBeforeExisting = createdProjects.length;
        yield* bot.startTask(leadThread, {
          title: "改 existing-app",
          brief: "修接口",
          say: "已派给开发助手",
          assistant: "dev",
          workspaceRoot: existingRepoDir,
        });
        const afterExisting = yield* bot.snapshot;
        const existingTask = afterExisting.tasks.find((task) => task.title === "改 existing-app")!;
        expect(existingTask.projectId).toBe(existingProjectId);
        expect(existingTask.workspaceRoot).toBe(existingRepoDir);
        expect(createdProjects).toHaveLength(countBeforeExisting);

        // 3) Home-relative `~/` path expands against HostProcess.HomeDirectory.
        yield* bot.startTask(leadThread, {
          title: "查 tilde-repo",
          brief: "看日志",
          say: "已派给开发助手",
          assistant: "dev",
          workspaceRoot: "~/tilde-repo",
        });
        const afterTilde = yield* bot.snapshot;
        const tildeTask = afterTilde.tasks.find((task) => task.title === "查 tilde-repo")!;
        expect(tildeTask.workspaceRoot).toBe(tildeRepoDir);

        // `chat_tasks` lists the task's custom working directory.
        const listed = yield* bot.tasksText(leadThread);
        expect(listed).toContain(`目录 ${freshRepoDir}`);
        expect(listed).toContain(`目录 ${tildeRepoDir}`);

        // Relative files produced during the task turn are tagged with the task's workspaceRoot.
        const freshThreadId = ThreadId.make(freshTask.threadId!);
        const freshRun = makeBotRun(freshThreadId, MessageId.make("initial-fresh"), "running");
        yield* Queue.offer(events.get(freshThreadId)!, {
          sequence: 1,
          commandId: null,
          event: {
            id: EventId.make("evt-fresh-done"),
            occurredAt: at,
            threadId: freshThreadId,
            type: "run.updated",
            payload: { ...freshRun, status: "completed" },
          },
        });
        const afterDone = yield* Stream.runHead(
          bot.streamChanges.pipe(
            Stream.filter(
              (snap) =>
                snap.tasks.find((t) => t.id === freshTask.id)?.status === "done" &&
                snap.tasks.find((t) => t.id === freshTask.id)?.endedAt !== undefined,
            ),
          ),
        ).pipe(Effect.map(Option.getOrThrow));
        const resultMsg = afterDone.messages.find(
          (message) => message.card?.kind === "task-result" && message.card.taskId === freshTask.id,
        );
        expect(resultMsg?.files).toEqual([
          { path: "src/index.ts", workspace: freshRepoDir, name: "index.ts" },
        ]);
      }).pipe(
        Effect.provideService(HostProcess.HomeDirectory, tempRoot),
        Effect.provide(
          makeBotTestLayer(events, {
            initialProjects: [
              {
                id: existingProjectId,
                title: "Existing App",
                workspaceRoot: existingRepoDir,
                deletedAt: null,
                defaultModelSelection: modelSelection,
              } as Project,
            ],
            onProjectCreate: (input) => createdProjects.push(input),
            onLaunch: ({ threadId, projectId, prompt }) => {
              launchesByThread.set(threadId, { projectId, prompt });
            },
            getThreadRecords: () =>
              Effect.succeed({
                turnItems: [
                  {
                    ...base(0),
                    type: "file_change",
                    fileName: "src/index.ts",
                    changes: [{ operation: "edit", path: "src/index.ts" }],
                  },
                  said(1, "已检查完构建脚本。"),
                ] as ReadonlyArray<OrchestrationV2TurnItem>,
              } as unknown as OrchestrationV2ThreadProjection),
          }),
        ),
      );
    }).pipe(Effect.provide(NodeServices.layer));
  },
);

it.effect("queued tasks and retryTask preserve the task's custom workspaceRoot", () => {
  const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
  const launchedProjectsByThread = new Map<ThreadId, ProjectId>();
  const createdByRoot = new Map<string, ProjectId>();
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const tempRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-bot-queue-dir-" });
    const dirA = path.join(tempRoot, "repo-a");
    const dirB = path.join(tempRoot, "repo-b");
    yield* fs.makeDirectory(dirA, { recursive: true });
    yield* fs.makeDirectory(dirB, { recursive: true });

    return yield* Effect.gen(function* () {
      const bot = yield* Bot;
      const initial = yield* bot.snapshot;
      const dev = initial.assistants.find((a) => a.id === "dev")!;
      yield* bot.command({
        type: "saveAssistant",
        assistant: { ...dev, maxConcurrency: 1 },
      });

      const opened = yield* bot.command({ type: "openDm", assistantId: "lead" });
      const dm = opened.channels.find((c) => c.kind === "dm" && c.assistantId === "lead")!;
      const posted = yield* bot.command({
        type: "postMessage",
        channelId: dm.id,
        text: "先后跑两个仓库的任务",
      });
      const leadThread = posted.bindings.find(
        (binding) => binding.channelId === dm.id && binding.assistantId === "lead",
      )!.threadId;

      yield* bot.startTask(leadThread, {
        title: "任务 A",
        brief: "处理 repo-a",
        say: "派发 A",
        assistant: "dev",
        workspaceRoot: dirA,
      });
      yield* bot.startTask(leadThread, {
        title: "任务 B",
        brief: "处理 repo-b",
        say: "派发 B",
        assistant: "dev",
        workspaceRoot: dirB,
      });

      const queuedSnap = yield* bot.snapshot;
      const taskA = queuedSnap.tasks.find((t) => t.title === "任务 A")!;
      const taskB = queuedSnap.tasks.find((t) => t.title === "任务 B")!;
      expect(taskA.status).toBe("running");
      expect(taskB.status).toBe("queued");
      expect(taskB.workspaceRoot).toBe(dirB);

      // Fail task A so task B drains from the queue into dirB.
      const threadA = ThreadId.make(taskA.threadId!);
      const runA = makeBotRun(threadA, MessageId.make("initial-a"), "running");
      yield* Queue.offer(events.get(threadA)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("evt-a-fail"),
          occurredAt: at,
          threadId: threadA,
          type: "run.updated",
          payload: { ...runA, status: "failed" },
        },
      });

      const drainedSnap = yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((snap) => {
            const b = snap.tasks.find((t) => t.id === taskB.id);
            return b?.status === "running" && b.threadId !== null;
          }),
        ),
      ).pipe(Effect.map(Option.getOrThrow));
      const startedB = drainedSnap.tasks.find((t) => t.id === taskB.id)!;
      expect(startedB.projectId).toBe(createdByRoot.get(dirB));
      expect(launchedProjectsByThread.get(ThreadId.make(startedB.threadId!))).toBe(
        createdByRoot.get(dirB),
      );

      // Retrying failed task A launches a fresh thread still in dirA.
      yield* bot.retryTask(leadThread, taskA.id);
      const retriedSnap = yield* bot.snapshot;
      const retriedA = retriedSnap.tasks.find((t) => t.id === taskA.id)!;
      expect(retriedA.workspaceRoot).toBe(dirA);
      expect(retriedA.projectId).toBe(createdByRoot.get(dirA));
      expect(launchedProjectsByThread.get(ThreadId.make(retriedA.threadId!))).toBe(
        createdByRoot.get(dirA),
      );
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          onProjectCreate: ({ projectId, workspaceRoot }) => {
            createdByRoot.set(workspaceRoot, projectId);
          },
          onLaunch: ({ threadId, projectId }) => {
            launchedProjectsByThread.set(threadId, projectId);
          },
        }),
      ),
    );
  }).pipe(Effect.provide(NodeServices.layer));
});

it.effect(
  "startTask validates per-task modelSelection and preserves it across queue and retry",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const launchedModelsByThread = new Map<ThreadId, ModelSelection | undefined>();
    const providers: ReadonlyArray<ServerProvider> = [
      {
        instanceId: modelSelection.instanceId,
        driver: ProviderDriverKind.make("acpRegistry"),
        status: "ready",
        enabled: true,
        installed: true,
        auth: { status: "authenticated" },
        checkedAt: DateTime.formatIso(at),
        version: null,
        models: [
          {
            slug: "showcase",
            name: "Showcase",
            isCustom: false,
            isDefault: true,
            capabilities: null,
          },
          {
            slug: "fast-model",
            name: "Fast",
            aliases: ["fast"],
            isCustom: false,
            capabilities: null,
          },
        ],
        slashCommands: [],
        skills: [],
      },
      {
        instanceId: ProviderInstanceId.make("codex"),
        driver: ProviderDriverKind.make("codex"),
        status: "ready",
        enabled: true,
        installed: true,
        auth: { status: "authenticated" },
        checkedAt: DateTime.formatIso(at),
        version: null,
        models: [{ slug: "gpt-5", name: "GPT-5", isCustom: false, capabilities: null }],
        slashCommands: [],
        skills: [],
      },
      {
        instanceId: ProviderInstanceId.make("unauthed"),
        driver: ProviderDriverKind.make("claudeAgent"),
        status: "warning",
        enabled: true,
        installed: true,
        auth: { status: "unauthenticated" },
        checkedAt: DateTime.formatIso(at),
        version: null,
        models: [{ slug: "sonnet", name: "Sonnet", isCustom: false, capabilities: null }],
        slashCommands: [],
        skills: [],
      },
    ];
    return Effect.gen(function* () {
      const bot = yield* Bot;
      const initial = yield* bot.snapshot;
      const dev = initial.assistants.find((a) => a.id === "dev")!;
      yield* bot.command({
        type: "saveAssistant",
        assistant: { ...dev, maxConcurrency: 1 },
      });

      const opened = yield* bot.command({ type: "openDm", assistantId: "lead" });
      const dm = opened.channels.find((c) => c.kind === "dm" && c.assistantId === "lead")!;
      const posted = yield* bot.command({
        type: "postMessage",
        channelId: dm.id,
        text: "按任务指定不同模型",
      });
      const leadThread = posted.bindings.find(
        (binding) => binding.channelId === dm.id && binding.assistantId === "lead",
      )!.threadId;

      // Invalid model or unauthenticated provider is refused before creating a task.
      const badModelReply = yield* bot.startTask(leadThread, {
        title: "无效模型",
        brief: "测试不存在的模型",
        say: "派发",
        assistant: "dev",
        modelSelection: { instanceId: "codex", model: "nope" },
      });
      expect(badModelReply).toContain("没有找到模型");
      const unauthedReply = yield* bot.startTask(leadThread, {
        title: "未登录",
        brief: "测试未登录 provider",
        say: "派发",
        assistant: "dev",
        modelSelection: { instanceId: "unauthed", model: "sonnet" },
      });
      expect(unauthedReply).toContain("还没登录");
      expect((yield* bot.snapshot).tasks).toHaveLength(0);

      // Alias resolves to canonical slug; assistant's own modelSelection stays null.
      const startedReply = yield* bot.startTask(leadThread, {
        title: "任务 A",
        brief: "用 fast",
        say: "派发 A",
        assistant: "dev",
        modelSelection: {
          instanceId: "replay",
          model: "fast",
          options: [{ id: "reasoningEffort", value: "high" }],
        },
      });
      expect(startedReply).toContain("模型 replay/fast-model");

      const queuedReply = yield* bot.startTask(leadThread, {
        title: "任务 B",
        brief: "用 gpt-5",
        say: "派发 B",
        assistant: "dev",
        modelSelection: { instanceId: "codex", model: "gpt-5" },
      });
      expect(queuedReply).toContain("模型 codex/gpt-5");

      const snap = yield* bot.snapshot;
      expect(snap.assistants.find((a) => a.id === "dev")?.modelSelection).toBeNull();
      const taskA = snap.tasks.find((t) => t.title === "任务 A")!;
      const taskB = snap.tasks.find((t) => t.title === "任务 B")!;
      expect(taskA.modelSelection).toEqual({
        instanceId: "replay",
        model: "fast-model",
        options: [{ id: "reasoningEffort", value: "high" }],
      });
      expect(taskB.modelSelection).toEqual({ instanceId: "codex", model: "gpt-5" });
      expect(launchedModelsByThread.get(ThreadId.make(taskA.threadId!))).toEqual({
        instanceId: ProviderInstanceId.make("replay"),
        model: "fast-model",
        options: [{ id: "reasoningEffort", value: "high" }],
      });

      const listText = yield* bot.tasksText(taskA.threadId!);
      expect(listText).toContain("模型 replay/fast-model");
      expect(listText).toContain("模型 codex/gpt-5");

      // Fail task A so task B drains from queue with codex/gpt-5.
      const threadA = ThreadId.make(taskA.threadId!);
      const runA = makeBotRun(threadA, MessageId.make("initial-a"), "running");
      yield* Queue.offer(events.get(threadA)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("evt-model-a-fail"),
          occurredAt: at,
          threadId: threadA,
          type: "run.updated",
          payload: { ...runA, status: "failed" },
        },
      });
      const drainedSnap = yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((nextSnap) => {
            const b = nextSnap.tasks.find((t) => t.id === taskB.id);
            return b?.status === "running" && b.threadId !== null;
          }),
        ),
      ).pipe(Effect.map(Option.getOrThrow));
      const startedB = drainedSnap.tasks.find((t) => t.id === taskB.id)!;
      expect(launchedModelsByThread.get(ThreadId.make(startedB.threadId!))).toEqual({
        instanceId: ProviderInstanceId.make("codex"),
        model: "gpt-5",
      });

      // Retrying task A still uses replay/fast-model.
      yield* bot.retryTask(leadThread, taskA.id);
      const retriedA = (yield* bot.snapshot).tasks.find((t) => t.id === taskA.id)!;
      expect(launchedModelsByThread.get(ThreadId.make(retriedA.threadId!))).toEqual({
        instanceId: ProviderInstanceId.make("replay"),
        model: "fast-model",
        options: [{ id: "reasoningEffort", value: "high" }],
      });
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          providers,
          onLaunch: ({ threadId, modelSelection: launched }) => {
            launchedModelsByThread.set(threadId, launched);
          },
        }),
      ),
    );
  },
);

it.effect(
  "retryTurn updates a failed task result card in place instead of posting a new message",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    return Effect.gen(function* () {
      const bot = yield* Bot;
      const at = DateTime.makeUnsafe("2026-04-12T10:00:00.000Z");

      const opened = yield* bot.command({ type: "openDm", assistantId: "lead" });
      const leadChannel = opened.channels.find(
        (c) => c.kind === "dm" && c.assistantId === "lead",
      )!.id;
      const posted = yield* bot.command({
        type: "postMessage",
        channelId: leadChannel,
        text: "请帮我做一个任务",
      });
      const leadThread = posted.bindings.find(
        (binding) => binding.channelId === leadChannel && binding.assistantId === "lead",
      )!.threadId;

      yield* bot.startTask(leadThread, {
        title: "会失败的任务",
        brief: "先失败再重试",
        say: "派发任务",
        assistant: "dev",
      });
      const initialSnap = yield* bot.snapshot;
      const task = initialSnap.tasks.find((t) => t.title === "会失败的任务")!;
      const topicCardsBeforeFail = initialSnap.messages.filter(
        (m) =>
          m.channelId === task.channelId && m.thread === task.recordSeq && m.by === task.doerId,
      );
      expect(topicCardsBeforeFail).toHaveLength(1);
      const cardSeq = topicCardsBeforeFail[0]!.seq;

      const firstThreadId = ThreadId.make(task.threadId!);
      const firstRun = makeBotRun(firstThreadId, MessageId.make("task-run-1"), "running");
      yield* Queue.offer(events.get(firstThreadId)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("evt-task-retry-turn-fail"),
          occurredAt: at,
          threadId: firstThreadId,
          type: "run.updated",
          payload: { ...firstRun, status: "failed" },
        },
      });

      const failedSnap = yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((snap) => snap.tasks.find((t) => t.id === task.id)?.status === "failed"),
        ),
      ).pipe(Effect.map(Option.getOrThrow));
      const failedTopicCards = failedSnap.messages.filter(
        (m) =>
          m.channelId === task.channelId && m.thread === task.recordSeq && m.by === task.doerId,
      );
      expect(failedTopicCards).toHaveLength(1);
      expect(failedTopicCards[0]!.seq).toBe(cardSeq);
      expect(failedTopicCards[0]!.card?.state).toBe("failed");

      const retriedSnap = yield* bot.command({
        type: "retryTurn",
        channelId: task.channelId,
        seq: cardSeq,
      });
      const retriedTopicCards = retriedSnap.messages.filter(
        (m) =>
          m.channelId === task.channelId && m.thread === task.recordSeq && m.by === task.doerId,
      );
      expect(retriedTopicCards).toHaveLength(1);
      expect(retriedTopicCards[0]!.seq).toBe(cardSeq);
      expect(retriedTopicCards[0]!.text).toBe("");
      expect(retriedTopicCards[0]!.card).toMatchObject({
        kind: "answer",
        state: "working",
        taskId: task.id,
        notes: ["重新开始执行"],
      });
      const retriedTask = retriedSnap.tasks.find((t) => t.id === task.id)!;
      expect(retriedTask.status).toBe("running");

      const secondThreadId = ThreadId.make(retriedTask.threadId!);
      expect(secondThreadId).not.toBe(firstThreadId);
      const secondRun = makeBotRun(secondThreadId, MessageId.make("task-run-2"), "running");
      yield* Queue.offer(events.get(secondThreadId)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("evt-task-retry-turn-done"),
          occurredAt: at,
          threadId: secondThreadId,
          type: "run.updated",
          payload: { ...secondRun, status: "completed" },
        },
      });

      const doneSnap = yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter(
            (snap) =>
              snap.tasks.find((t) => t.id === task.id)?.status === "done" &&
              snap.tasks.find((t) => t.id === task.id)?.endedAt !== undefined,
          ),
        ),
      ).pipe(Effect.map(Option.getOrThrow));
      const doneTopicCards = doneSnap.messages.filter(
        (m) =>
          m.channelId === task.channelId && m.thread === task.recordSeq && m.by === task.doerId,
      );
      expect(doneTopicCards).toHaveLength(1);
      expect(doneTopicCards[0]!.seq).toBe(cardSeq);
      expect(doneTopicCards[0]!.card).toMatchObject({
        kind: "task-result",
        state: "done",
        taskId: task.id,
      });
    }).pipe(Effect.provide(makeBotTestLayer(events)));
  },
);

it.effect(
  "retryTurn updates a failed direct-message answer card in place instead of posting a new message",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    return Effect.gen(function* () {
      const bot = yield* Bot;
      const at = DateTime.makeUnsafe("2026-04-12T10:00:00.000Z");

      const opened = yield* bot.command({ type: "openDm", assistantId: "lead" });
      const leadChannel = opened.channels.find(
        (c) => c.kind === "dm" && c.assistantId === "lead",
      )!.id;
      const posted = yield* bot.command({
        type: "postMessage",
        channelId: leadChannel,
        text: "帮我看一下",
      });
      const threadId = ThreadId.make(
        posted.bindings.find(
          (binding) => binding.channelId === leadChannel && binding.assistantId === "lead",
        )!.threadId,
      );
      const answerCards = posted.messages.filter(
        (m) => m.channelId === leadChannel && m.by === "lead",
      );
      expect(answerCards).toHaveLength(1);
      const cardSeq = answerCards[0]!.seq;

      const firstRun = makeBotRun(threadId, MessageId.make("dm-run-1"), "running");
      yield* Queue.offer(events.get(threadId)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("evt-dm-retry-turn-fail"),
          occurredAt: at,
          threadId,
          type: "run.updated",
          payload: { ...firstRun, status: "failed" },
        },
      });

      const failedSnap = yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter(
            (snap) =>
              snap.messages.find((m) => m.channelId === leadChannel && m.seq === cardSeq)?.card
                ?.state === "failed",
          ),
        ),
      ).pipe(Effect.map(Option.getOrThrow));
      expect(
        failedSnap.messages.filter((m) => m.channelId === leadChannel && m.by === "lead"),
      ).toHaveLength(1);

      const retriedSnap = yield* bot.command({
        type: "retryTurn",
        channelId: leadChannel,
        seq: cardSeq,
      });
      const retriedAnswers = retriedSnap.messages.filter(
        (m) => m.channelId === leadChannel && m.by === "lead",
      );
      expect(retriedAnswers).toHaveLength(1);
      expect(retriedAnswers[0]!.seq).toBe(cardSeq);
      expect(retriedAnswers[0]!.text).toBe("");
      expect(retriedAnswers[0]!.card?.state).toBe("working");

      const secondRun = makeBotRun(threadId, MessageId.make("dm-run-2"), "running");
      yield* Queue.offer(events.get(threadId)!, {
        sequence: 2,
        commandId: null,
        event: {
          id: EventId.make("evt-dm-retry-turn-done"),
          occurredAt: at,
          threadId,
          type: "run.updated",
          payload: { ...secondRun, status: "completed" },
        },
      });

      const doneSnap = yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter(
            (snap) =>
              snap.messages.find((m) => m.channelId === leadChannel && m.seq === cardSeq)?.card
                ?.state === "done",
          ),
        ),
      ).pipe(Effect.map(Option.getOrThrow));
      const doneAnswers = doneSnap.messages.filter(
        (m) => m.channelId === leadChannel && m.by === "lead",
      );
      expect(doneAnswers).toHaveLength(1);
      expect(doneAnswers[0]!.seq).toBe(cardSeq);
      expect(doneAnswers[0]!.card?.state).toBe("done");
    }).pipe(Effect.provide(makeBotTestLayer(events)));
  },
);

it.effect(
  "recallMessage interrupts the active assistant turn triggered by the recalled message",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const dispatched: Array<OrchestrationV2ServerCommand> = [];
    return Effect.gen(function* () {
      const bot = yield* Bot;

      const opened = yield* bot.command({ type: "openDm", assistantId: "lead" });
      const leadChannel = opened.channels.find(
        (c) => c.kind === "dm" && c.assistantId === "lead",
      )!.id;
      const posted = yield* bot.command({
        type: "postMessage",
        channelId: leadChannel,
        text: "你好",
      });
      const userMsg = posted.messages.find((m) => m.channelId === leadChannel && m.by === "user")!;
      expect(userMsg.sessionRefs?.length).toBe(1);
      const workingCard = posted.messages.find(
        (m) => m.channelId === leadChannel && m.by === "lead" && m.card?.state === "working",
      )!;
      expect(workingCard.replyTo).toBe(userMsg.seq);
      const threadId = posted.bindings.find(
        (binding) => binding.channelId === leadChannel && binding.assistantId === "lead",
      )!.threadId;

      const recalled = yield* bot.command({
        type: "recallMessage",
        channelId: leadChannel,
        seq: userMsg.seq,
      });
      expect(
        recalled.messages.find((m) => m.channelId === leadChannel && m.seq === userMsg.seq),
      ).toMatchObject({
        by: "host",
        text: "你 撤回了一条消息",
      });
      expect(
        dispatched.some(
          (command) =>
            command.type === "run.interrupt" &&
            command.threadId === threadId &&
            command.reason === "对应消息已撤回",
        ),
      ).toBe(true);
      expect(
        dispatched.some(
          (command) =>
            command.type === "message.retract" &&
            command.threadId === threadId &&
            command.messageId === userMsg.sessionRefs?.[0]?.messageId,
        ),
      ).toBe(true);
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          dispatch: (command) =>
            Effect.sync(() => {
              dispatched.push(command);
              return { sequence: 0, storedEvents: [] };
            }),
        }),
      ),
    );
  },
);

it.effect(
  "reports omitted message counts beyond 300 per channel and serves earlier pages via earlierMessages",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    return Effect.gen(function* () {
      const bot = yield* Bot;
      const created = yield* bot.command({
        type: "createChannel",
        name: "history-test",
        memberIds: [],
      });
      const channelId = created.channels.find((c) => c.name === "history-test")!.id;

      for (let i = 1; i <= 320; i += 1) {
        yield* bot.command({
          type: "postMessage",
          channelId,
          text: `msg-${i}`,
        });
      }

      const snap = yield* bot.snapshot;
      const snapMessages = snap.messages.filter((m) => m.channelId === channelId);
      expect(snapMessages).toHaveLength(300);
      expect(snapMessages[0]?.text).toBe("msg-21");
      expect(snapMessages.at(-1)?.text).toBe("msg-320");
      expect(snap.olderMessageCounts?.[channelId]).toBe(20);

      const page1 = yield* bot.earlierMessages({
        channelId,
        beforeSeq: snapMessages[0]!.seq,
        limit: 15,
      });
      expect(page1.messages).toHaveLength(15);
      expect(page1.messages[0]?.text).toBe("msg-6");
      expect(page1.messages.at(-1)?.text).toBe("msg-20");
      expect(page1.remaining).toBe(5);

      const page2 = yield* bot.earlierMessages({
        channelId,
        beforeSeq: page1.messages[0]!.seq,
        limit: 200,
      });
      expect(page2.messages).toHaveLength(5);
      expect(page2.messages[0]?.text).toBe("msg-1");
      expect(page2.messages.at(-1)?.text).toBe("msg-5");
      expect(page2.remaining).toBe(0);

      const oldestHit = yield* bot.searchMessages({
        channelId,
        query: "msg-1",
        limit: 200,
      });
      expect(oldestHit.total).toBe(111);
      expect(oldestHit.messages.some((m) => m.text === "msg-1")).toBe(true);
    }).pipe(Effect.provide(makeBotTestLayer(events)));
  },
);

it.effect(
  "searches messages across a single channel or the whole space with multi-token matching",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    return Effect.gen(function* () {
      const bot = yield* Bot;
      const ch1Snap = yield* bot.command({
        type: "createChannel",
        name: "search-alpha",
        memberIds: [],
      });
      const ch1 = ch1Snap.channels.find((c) => c.name === "search-alpha")!.id;
      const ch2Snap = yield* bot.command({
        type: "createChannel",
        name: "search-beta",
        memberIds: [],
      });
      const ch2 = ch2Snap.channels.find((c) => c.name === "search-beta")!.id;

      yield* bot.command({ type: "postMessage", channelId: ch1, text: "Deploy staging succeeded" });
      yield* bot.command({ type: "postMessage", channelId: ch1, text: "Deploy production failed" });
      yield* bot.command({ type: "postMessage", channelId: ch2, text: "Deploy canary ready" });

      const roomHits = yield* bot.searchMessages({ channelId: ch1, query: "deploy" });
      expect(roomHits.total).toBe(2);
      expect(roomHits.messages.map((m) => m.text)).toEqual([
        "Deploy production failed",
        "Deploy staging succeeded",
      ]);

      const multiTokenHits = yield* bot.searchMessages({
        channelId: ch1,
        query: "deploy failed",
      });
      expect(multiTokenHits.total).toBe(1);
      expect(multiTokenHits.messages[0]?.text).toBe("Deploy production failed");

      const allHits = yield* bot.searchMessages({ query: "deploy" });
      expect(allHits.total).toBe(3);
      expect(allHits.messages[0]?.channelId).toBe(ch2);
    }).pipe(Effect.provide(makeBotTestLayer(events)));
  },
);

it.effect("aggregates topics when searching with topicsOnly both with and without a query", () => {
  const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
  return Effect.gen(function* () {
    const bot = yield* Bot;
    const ch1Snap = yield* bot.command({
      type: "createChannel",
      name: "topics-alpha",
      memberIds: [],
    });
    const ch1 = ch1Snap.channels.find((c) => c.name === "topics-alpha")!.id;
    const ch2Snap = yield* bot.command({
      type: "createChannel",
      name: "topics-beta",
      memberIds: [],
    });
    const ch2 = ch2Snap.channels.find((c) => c.name === "topics-beta")!.id;

    // Plain non-topic message in ch1 (should never appear in topicsOnly)
    yield* bot.command({ type: "postMessage", channelId: ch1, text: "普通消息 deploy" });

    // Topic 1 in ch1 with two replies containing "deploy"
    const afterRoot1 = yield* bot.command({
      type: "postMessage",
      channelId: ch1,
      text: "发布方案讨论",
    });
    const root1Seq = afterRoot1.messages.find((m) => m.text === "发布方案讨论")!.seq;
    yield* bot.command({
      type: "postMessage",
      channelId: ch1,
      thread: root1Seq,
      text: "先跑一次 staging deploy",
    });
    yield* bot.command({
      type: "postMessage",
      channelId: ch1,
      thread: root1Seq,
      text: "production deploy 检查通过",
    });

    // Topic 2 in ch2 with one reply
    const afterRoot2 = yield* bot.command({
      type: "postMessage",
      channelId: ch2,
      text: "监控告警复盘",
    });
    const root2Seq = afterRoot2.messages.find((m) => m.text === "监控告警复盘")!.seq;
    yield* bot.command({
      type: "postMessage",
      channelId: ch2,
      thread: root2Seq,
      text: "和 deploy 脚本超时有关",
    });

    // Empty query + topicsOnly lists all topics in scope
    const ch1Topics = yield* bot.searchMessages({
      channelId: ch1,
      query: "",
      topicsOnly: true,
    });
    expect(ch1Topics.total).toBe(1);
    expect(ch1Topics.messages).toHaveLength(0);
    expect(ch1Topics.topics).toHaveLength(1);
    expect(ch1Topics.topics?.[0]).toMatchObject({
      channelId: ch1,
      rootSeq: root1Seq,
      title: "发布方案讨论",
      replyCount: 2,
      matchedCount: 0,
      previewText: "production deploy 检查通过",
    });

    // Query + topicsOnly aggregates multiple matching replies into a single topic row
    const deployInCh1 = yield* bot.searchMessages({
      channelId: ch1,
      query: "deploy",
      topicsOnly: true,
    });
    expect(deployInCh1.total).toBe(1);
    expect(deployInCh1.topics?.[0]).toMatchObject({
      channelId: ch1,
      rootSeq: root1Seq,
      replyCount: 2,
      matchedCount: 2,
      previewText: "production deploy 检查通过",
    });

    // Cross-channel topic search returns both topics newest first
    const deployAll = yield* bot.searchMessages({
      query: "deploy",
      topicsOnly: true,
    });
    expect(deployAll.total).toBe(2);
    expect(deployAll.topics?.map((t) => `${t.channelId}:${t.rootSeq}`)).toEqual([
      `${ch2}:${root2Seq}`,
      `${ch1}:${root1Seq}`,
    ]);
  }).pipe(Effect.provide(makeBotTestLayer(events)));
});

it.effect(
  "wakes the supervisor in the channel when a dispatched task finishes so it can dispatch the next stage",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const promptsByThread = new Map<string, string[]>();
    return Effect.gen(function* () {
      const bot = yield* Bot;
      yield* bot.command({
        type: "saveAssistant",
        assistant: {
          id: "qa",
          name: "测试助手",
          tagline: "负责测试与回归",
          job: "负责测试验证",
          canDispatch: false,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "full-access",
        },
      });
      const created = yield* bot.command({
        type: "createChannel",
        name: "协作群",
        memberIds: ["lead", "dev", "qa"],
      });
      const channelId = created.channels.find((c) => c.name === "协作群")!.id;

      // User asks lead to orchestrate work in #协作群.
      const started = yield* bot.command({
        type: "postMessage",
        channelId,
        text: "@主管 请安排开发并测试登录功能",
      });
      const leadBinding = started.bindings.find(
        (b) => b.channelId === channelId && b.assistantId === "lead",
      )!;
      const leadThread = ThreadId.make(leadBinding.threadId);

      // Lead dispatches dev task.
      yield* bot.startTask(leadBinding.threadId, {
        assistant: "dev",
        title: "开发登录接口",
        brief: "实现 OAuth 登录",
        say: "先交给开发助手实现",
      });

      // Lead's initial turn completes.
      yield* Queue.offer(events.get(leadThread)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("lead-turn-1"),
          occurredAt: at,
          threadId: leadThread,
          type: "run.updated",
          payload: makeBotRun(leadThread, MessageId.make("unused"), "completed"),
        },
      });

      const afterDispatch = yield* bot.snapshot;
      const devTask = afterDispatch.tasks.find((t) => t.title === "开发登录接口")!;
      const devThread = ThreadId.make(devTask.threadId!);

      // Dev finishes its task.
      yield* Queue.offer(events.get(devThread)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("dev-done"),
          occurredAt: at,
          threadId: devThread,
          type: "run.updated",
          payload: makeBotRun(devThread, MessageId.make("unused"), "completed"),
        },
      });
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter(
            (s) =>
              s.tasks.some((t) => t.id === devTask.id && t.status === "done") &&
              s.tasks.some((t) => t.id === devTask.id && t.endedAt !== undefined),
          ),
        ),
      );
      yield* TestClock.adjust("300 millis");

      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter(
            (s) =>
              (promptsByThread.get(leadBinding.threadId)?.length ?? 0) >= 2 &&
              s.messages.some(
                (m) =>
                  m.channelId === channelId &&
                  m.by === "lead" &&
                  m.card?.kind === "answer" &&
                  m.card.state === "working",
              ),
          ),
        ),
      );
      yield* Effect.yieldNow;

      expect(promptsByThread.get(leadBinding.threadId)?.length ?? 0).toBe(2);

      const wakePrompt = promptsByThread.get(leadBinding.threadId)!.at(-1)!;
      expect(wakePrompt).toContain("开发登录接口");
      expect(wakePrompt).toContain("chat_start_task");
      expect(wakePrompt).toContain("System");

      // In the woken turn, lead dispatches the QA task; verify followUpDepth increments to 1.
      yield* bot.startTask(leadBinding.threadId, {
        assistant: "qa",
        title: "测试登录接口",
        brief: "验证 OAuth 登录流程",
        say: "开发完成，转测试助手回归",
      });

      const afterQaDispatch = yield* bot.snapshot;
      const qaTask = afterQaDispatch.tasks.find((t) => t.title === "测试登录接口")!;
      expect(qaTask.followUpDepth).toBe(1);
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          sendToThread: ({ threadId, messageId, text }) => {
            const list = promptsByThread.get(threadId) ?? [];
            list.push(text);
            promptsByThread.set(threadId, list);
            return Effect.succeed({
              message: { attachments: [] },
              delivery: "started",
              run: makeBotRun(threadId, messageId, "running"),
            } as unknown as ThreadManagementSendResult);
          },
        }),
      ),
    );
  },
);

it.live(
  "coalesces parallel task completions into one supervisor wake-up and drops [silent] wake cards",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const promptsByThread = new Map<string, string[]>();
    let leadThreadIdRef: string | undefined;
    return Effect.gen(function* () {
      const bot = yield* Bot;
      yield* bot.command({
        type: "saveAssistant",
        assistant: {
          id: "qa",
          name: "测试助手",
          tagline: "负责测试与回归",
          job: "负责测试验证",
          canDispatch: false,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "full-access",
        },
      });
      const created = yield* bot.command({
        type: "createChannel",
        name: "并行群",
        memberIds: ["lead", "dev", "qa"],
      });
      const channelId = created.channels.find((c) => c.name === "并行群")!.id;

      const started = yield* bot.command({
        type: "postMessage",
        channelId,
        text: "@主管 并行做两件事",
      });
      const leadBinding = started.bindings.find(
        (b) => b.channelId === channelId && b.assistantId === "lead",
      )!;
      leadThreadIdRef = leadBinding.threadId;
      const leadThread = ThreadId.make(leadBinding.threadId);

      yield* bot.startTask(leadBinding.threadId, {
        assistant: "dev",
        title: "任务A",
        brief: "做 A",
        say: "派 A",
      });
      yield* bot.startTask(leadBinding.threadId, {
        assistant: "qa",
        title: "任务B",
        brief: "做 B",
        say: "派 B",
      });
      yield* Queue.offer(events.get(leadThread)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("lead-init-done"),
          occurredAt: at,
          threadId: leadThread,
          type: "run.updated",
          payload: makeBotRun(leadThread, MessageId.make("unused"), "completed"),
        },
      });
      const snap = yield* bot.snapshot;
      const taskA = snap.tasks.find((t) => t.title === "任务A")!;
      const taskB = snap.tasks.find((t) => t.title === "任务B")!;

      // Both finish back-to-back within the coalescing window.
      yield* Queue.offer(events.get(ThreadId.make(taskA.threadId!))!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("a-done"),
          occurredAt: at,
          threadId: ThreadId.make(taskA.threadId!),
          type: "run.updated",
          payload: makeBotRun(
            ThreadId.make(taskA.threadId!),
            MessageId.make("unused"),
            "completed",
          ),
        },
      });
      yield* Queue.offer(events.get(ThreadId.make(taskB.threadId!))!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("b-done"),
          occurredAt: at,
          threadId: ThreadId.make(taskB.threadId!),
          type: "run.updated",
          payload: makeBotRun(
            ThreadId.make(taskB.threadId!),
            MessageId.make("unused"),
            "completed",
          ),
        },
      });
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter(
            (s) =>
              s.tasks.some((t) => t.id === taskA.id && t.status === "done") &&
              s.tasks.some((t) => t.id === taskB.id && t.status === "done") &&
              s.tasks.some((t) => t.id === taskA.id && t.endedAt !== undefined) &&
              s.tasks.some((t) => t.id === taskB.id && t.endedAt !== undefined),
          ),
        ),
      );
      yield* Effect.yieldNow;
      // oxlint-disable-next-line t3code/no-real-time-wait-in-tests -- the behavior under test is the 250ms wall-clock coalescing window.
      yield* Effect.sleep("300 millis");
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter(
            (s) =>
              (promptsByThread.get(leadBinding.threadId)?.length ?? 0) >= 2 &&
              s.messages.some(
                (m) =>
                  m.channelId === channelId &&
                  m.by === "lead" &&
                  m.card?.kind === "answer" &&
                  m.card.state === "working",
              ),
          ),
        ),
      );
      yield* Effect.yieldNow;

      // Coalesced into one single wake-up turn containing both tasks.
      expect(promptsByThread.get(leadBinding.threadId)).toHaveLength(2);
      const wakePrompt = promptsByThread.get(leadBinding.threadId)!.at(-1)!;
      expect(wakePrompt).toContain("任务A");
      expect(wakePrompt).toContain("任务B");

      // Lead answers [silent] -> working card is removed without leaving noise.
      yield* Queue.offer(events.get(leadThread)!, {
        sequence: 2,
        commandId: null,
        event: {
          id: EventId.make("lead-wake-silent"),
          occurredAt: at,
          threadId: leadThread,
          type: "run.updated",
          payload: makeBotRun(leadThread, MessageId.make("unused"), "completed"),
        },
      });

      const afterSilent = Option.getOrThrow(
        yield* Stream.runHead(
          bot.streamChanges.pipe(
            Stream.filter(
              (s) =>
                !s.messages.some(
                  (m) =>
                    m.channelId === channelId &&
                    m.by === "lead" &&
                    m.card?.kind === "answer" &&
                    m.card.state === "working",
                ),
            ),
          ),
        ),
      );
      expect(
        afterSilent.messages.some(
          (m) => m.channelId === channelId && m.by === "lead" && m.text.includes("[silent]"),
        ),
      ).toBe(false);
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          sendToThread: ({ threadId, messageId, text }) => {
            const list = promptsByThread.get(threadId) ?? [];
            list.push(text);
            promptsByThread.set(threadId, list);
            return Effect.succeed({
              message: { attachments: [] },
              delivery: "started",
              run: makeBotRun(threadId, messageId, "running"),
            } as unknown as ThreadManagementSendResult);
          },
          getThreadRecords: (threadId) =>
            Effect.succeed({
              turnItems:
                threadId === leadThreadIdRef && (promptsByThread.get(threadId)?.length ?? 0) >= 2
                  ? [said(1, "[silent]")]
                  : [],
            } as unknown as OrchestrationV2ThreadProjection),
        }),
      ),
    );
  },
);

it.effect("does not wake the supervisor for late task completions after stopTurn", () => {
  const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
  const promptsByThread = new Map<string, string[]>();
  return Effect.gen(function* () {
    const bot = yield* Bot;
    const created = yield* bot.command({
      type: "createChannel",
      name: "停止群",
      memberIds: ["lead", "dev"],
    });
    const channelId = created.channels.find((c) => c.name === "停止群")!.id;

    const started = yield* bot.command({
      type: "postMessage",
      channelId,
      text: "@主管 做个任务",
    });
    const leadBinding = started.bindings.find(
      (b) => b.channelId === channelId && b.assistantId === "lead",
    )!;
    const leadThread = ThreadId.make(leadBinding.threadId);

    yield* bot.startTask(leadBinding.threadId, {
      assistant: "dev",
      title: "将被停掉前的任务",
      brief: "跑起来",
      say: "交给开发",
    });
    yield* Queue.offer(events.get(leadThread)!, {
      sequence: 1,
      commandId: null,
      event: {
        id: EventId.make("lead-done-stop"),
        occurredAt: at,
        threadId: leadThread,
        type: "run.updated",
        payload: makeBotRun(leadThread, MessageId.make("unused"), "completed"),
      },
    });

    const snap = yield* bot.snapshot;
    const task = snap.tasks.find((t) => t.title === "将被停掉前的任务")!;
    const taskMsg = snap.messages.find(
      (m) => m.channelId === channelId && m.seq === task.recordSeq,
    )!;

    // User stops the channel turn/task.
    yield* bot.command({
      type: "stopTurn",
      channelId,
      seq: taskMsg.seq,
    });

    // Late completion arrives on dev thread.
    yield* Queue.offer(events.get(ThreadId.make(task.threadId!))!, {
      sequence: 1,
      commandId: null,
      event: {
        id: EventId.make("late-done"),
        occurredAt: at,
        threadId: ThreadId.make(task.threadId!),
        type: "run.updated",
        payload: makeBotRun(ThreadId.make(task.threadId!), MessageId.make("unused"), "completed"),
      },
    });
    yield* Stream.runHead(
      bot.streamChanges.pipe(
        Stream.filter(
          (s) =>
            s.tasks.some((t) => t.id === task.id && t.status === "done") &&
            s.tasks.some((t) => t.id === task.id && t.endedAt !== undefined),
        ),
      ),
    );

    yield* TestClock.adjust("400 millis");
    // Supervisor must NOT have been woken up a second time.
    expect(promptsByThread.get(leadBinding.threadId)).toHaveLength(1);
  }).pipe(
    Effect.provide(
      makeBotTestLayer(events, {
        sendToThread: ({ threadId, messageId, text }) => {
          const list = promptsByThread.get(threadId) ?? [];
          list.push(text);
          promptsByThread.set(threadId, list);
          return Effect.succeed({
            message: { attachments: [] },
            delivery: "started",
            run: makeBotRun(threadId, messageId, "running"),
          } as unknown as ThreadManagementSendResult);
        },
      }),
    ),
  );
});

it.effect(
  "wakes teammates only via chat_mention tool (not plain @text), validates targets, and works in both channel and task topic",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const promptsByThread = new Map<string, string[]>();
    let leadThreadIdRef: string | undefined;
    return Effect.gen(function* () {
      const bot = yield* Bot;
      yield* bot.command({
        type: "saveAssistant",
        assistant: {
          id: "qa",
          name: "测试助手",
          tagline: "负责测试与回归",
          job: "负责测试验证",
          canDispatch: false,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "full-access",
        },
      });
      const created = yield* bot.command({
        type: "createChannel",
        name: "接力群",
        memberIds: ["lead", "dev", "qa"],
      });
      const channelId = created.channels.find((c) => c.name === "接力群")!.id;

      const started = yield* bot.command({
        type: "postMessage",
        channelId,
        text: "@主管 看看这个方案",
      });
      const leadBinding = started.bindings.find(
        (b) => b.channelId === channelId && b.assistantId === "lead",
      )!;
      leadThreadIdRef = leadBinding.threadId;
      const leadThread = ThreadId.make(leadBinding.threadId);

      // 1. Unknown assistant returns actionable error listing channel members.
      const unknownRes = yield* bot.mentionAssistant(leadBinding.threadId, {
        assistant: "不存在的助手",
        text: "请帮忙看一下",
      });
      expect(unknownRes).toContain("找不到可通知的助手");
      expect(unknownRes).toContain("测试助手(qa)");
      expect(unknownRes).toContain("开发助手(dev)");

      // 2. Plain text @测试助手 in lead's reply must NOT trigger handoff.
      yield* Queue.offer(events.get(leadThread)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("lead-plain-at-done"),
          occurredAt: at,
          threadId: leadThread,
          type: "run.updated",
          payload: makeBotRun(leadThread, MessageId.make("unused"), "completed"),
        },
      });
      const afterPlainAt = Option.getOrThrow(
        yield* Stream.runHead(
          bot.streamChanges.pipe(
            Stream.filter((s) =>
              s.messages.some(
                (m) =>
                  m.channelId === channelId &&
                  m.by === "lead" &&
                  m.text.includes("@测试助手") &&
                  m.card?.state === "done",
              ),
            ),
          ),
        ),
      );
      expect(
        afterPlainAt.bindings.some((b) => b.channelId === channelId && b.assistantId === "qa"),
      ).toBe(false);

      // 3. Explicit chat_mention wakes qa and records mentions: ["qa"] on the posted message.
      const mentionRes = yield* bot.mentionAssistant(leadBinding.threadId, {
        assistant: "测试",
        text: "请跟进验证这个方案",
      });
      expect(mentionRes).toContain("已通知 测试助手（qa）");

      const afterHandoff = Option.getOrThrow(
        yield* Stream.runHead(
          bot.streamChanges.pipe(
            Stream.filter((s) =>
              s.bindings.some((b) => b.channelId === channelId && b.assistantId === "qa"),
            ),
          ),
        ),
      );
      expect(
        afterHandoff.bindings.some((b) => b.channelId === channelId && b.assistantId === "dev"),
      ).toBe(false);
      expect(
        afterHandoff.messages.some(
          (m) =>
            m.channelId === channelId &&
            m.by === "lead" &&
            m.mentions.includes("qa") &&
            m.text.includes("请跟进验证这个方案"),
        ),
      ).toBe(true);

      // 4. Inside a task topic, non-dispatching dev can call chat_mention to wake qa in the same topic.
      const taskDispatch = yield* bot.command({
        type: "postMessage",
        channelId,
        text: "@主管 派开发助手改一下登录校验",
      });
      const leadBinding2 = taskDispatch.bindings.find(
        (b) => b.channelId === channelId && b.assistantId === "lead",
      )!;
      yield* bot.startTask(leadBinding2.threadId, {
        assistant: "dev",
        title: "补齐身份校验",
        brief: "补齐身份校验后找测试复核",
        say: "交给开发助手补齐身份校验",
      });
      const withTask = yield* bot.snapshot;
      const devTask = withTask.tasks.find((t) => t.title === "补齐身份校验")!;
      expect(devTask.threadId).not.toBeNull();

      const topicMentionRes = yield* bot.mentionAssistant(devTask.threadId!, {
        assistant: "qa",
        text: "请只读复核本次补丁",
      });
      expect(topicMentionRes).toContain("已通知 测试助手（qa）");
      expect(topicMentionRes).toContain(`话题 #${devTask.recordSeq}`);

      // Duplicate mention of the same assistant in the same turn is deduped.
      const dupRes = yield* bot.mentionAssistant(devTask.threadId!, {
        assistant: "qa",
        text: "再提醒一次",
      });
      expect(dupRes).toContain("本轮已经通知过");

      const afterTopicMention = Option.getOrThrow(
        yield* Stream.runHead(
          bot.streamChanges.pipe(
            Stream.filter((s) =>
              s.bindings.some(
                (b) =>
                  b.channelId === channelId &&
                  b.assistantId === "qa" &&
                  b.thread === devTask.recordSeq,
              ),
            ),
          ),
        ),
      );
      expect(
        afterTopicMention.messages.some(
          (m) =>
            m.channelId === channelId &&
            m.thread === devTask.recordSeq &&
            m.by === "dev" &&
            m.mentions.includes("qa") &&
            m.text.includes("请只读复核本次补丁"),
        ),
      ).toBe(true);
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          sendToThread: ({ threadId, messageId, text }) => {
            const list = promptsByThread.get(threadId) ?? [];
            list.push(text);
            promptsByThread.set(threadId, list);
            return Effect.succeed({
              message: { attachments: [] },
              delivery: "started",
              run: makeBotRun(threadId, messageId, "running"),
            } as unknown as ThreadManagementSendResult);
          },
          getThreadRecords: (threadId) =>
            Effect.succeed({
              turnItems:
                threadId === leadThreadIdRef
                  ? [said(1, "方案确认完毕，请 @测试助手 跟进验证；不要触发 `@开发助手`。")]
                  : [],
            } as unknown as OrchestrationV2ThreadProjection),
        }),
      ),
    );
  },
);

it.effect("respects per-task followUp=false without waking the supervisor", () => {
  const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
  const promptsByThread = new Map<string, string[]>();
  return Effect.gen(function* () {
    const bot = yield* Bot;
    const created = yield* bot.command({
      type: "createChannel",
      name: "可控群",
      memberIds: ["lead", "dev"],
    });
    const channelId = created.channels.find((c) => c.name === "可控群")!.id;

    // Per-task followUp=false does not wake the supervisor on completion.
    const started = yield* bot.command({
      type: "postMessage",
      channelId,
      text: "@主管 一次性帮我改个文案，不用再走后续流程",
    });
    const leadBinding = started.bindings.find(
      (b) => b.channelId === channelId && b.assistantId === "lead",
    )!;
    const leadThread = ThreadId.make(leadBinding.threadId);

    yield* bot.startTask(leadBinding.threadId, {
      assistant: "dev",
      title: "一次性改文案",
      brief: "把标题改成新文案",
      say: "已派给开发助手",
      followUp: false,
    });
    yield* Queue.offer(events.get(leadThread)!, {
      sequence: 1,
      commandId: null,
      event: {
        id: EventId.make("lead-oneshot-done"),
        occurredAt: at,
        threadId: leadThread,
        type: "run.updated",
        payload: makeBotRun(leadThread, MessageId.make("unused"), "completed"),
      },
    });

    const snap1 = yield* bot.snapshot;
    const oneShot = snap1.tasks.find((t) => t.title === "一次性改文案")!;
    expect(oneShot.wakeRequester).toBe(false);

    yield* Queue.offer(events.get(ThreadId.make(oneShot.threadId!))!, {
      sequence: 1,
      commandId: null,
      event: {
        id: EventId.make("oneshot-dev-done"),
        occurredAt: at,
        threadId: ThreadId.make(oneShot.threadId!),
        type: "run.updated",
        payload: makeBotRun(
          ThreadId.make(oneShot.threadId!),
          MessageId.make("unused"),
          "completed",
        ),
      },
    });
    yield* Stream.runHead(
      bot.streamChanges.pipe(
        Stream.filter(
          (s) =>
            s.tasks.some((t) => t.id === oneShot.id && t.status === "done") &&
            s.tasks.some((t) => t.id === oneShot.id && t.endedAt !== undefined),
        ),
      ),
    );
    yield* Effect.yieldNow;
    yield* TestClock.adjust("400 millis");
    expect(promptsByThread.get(leadBinding.threadId)).toHaveLength(1);
  }).pipe(
    Effect.provide(
      makeBotTestLayer(events, {
        sendToThread: ({ threadId, messageId, text }) => {
          const list = promptsByThread.get(threadId) ?? [];
          list.push(text);
          promptsByThread.set(threadId, list);
          return Effect.succeed({
            message: { attachments: [] },
            delivery: "started",
            run: makeBotRun(threadId, messageId, "running"),
          } as unknown as ThreadManagementSendResult);
        },
      }),
    ),
  );
});

it.effect(
  "supports mode collaborate/handoff, dependsOn serial auto-unlock with upstream injection, reconciler cancellation on upstream failure, nested dispatch, reportTask, idempotencyKey, and wait cancellation",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const promptsByThread = new Map<string, string[]>();
    const answersByThread = new Map<string, string>();
    return Effect.gen(function* () {
      const bot = yield* Bot;
      yield* bot.command({
        type: "saveAssistant",
        assistant: {
          id: "qa",
          name: "测试",
          tagline: "回归测试",
          job: "执行回归测试",
          canDispatch: false,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "approval-required",
        },
      });
      const created = yield* bot.command({
        type: "createChannel",
        name: "对齐测试群",
        memberIds: ["lead", "dev", "qa"],
      });
      const channelId = created.channels.find((c) => c.name === "对齐测试群")!.id;

      // Trigger supervisor turn in channel.
      const afterPost = yield* bot.command({
        type: "postMessage",
        channelId,
        text: "@主管 请先让开发做登录，再让测试回归",
      });
      const leadBinding = afterPost.bindings.find(
        (b) => b.channelId === channelId && b.assistantId === "lead",
      )!;
      const leadThread = ThreadId.make(leadBinding.threadId);

      // 1. Idempotent dispatch + mode: "handoff" (does not wake requester).
      const handoffReply = yield* bot.startTask(leadBinding.threadId, {
        assistant: "dev",
        title: "移交文档整理",
        brief: "整理 API 文档",
        say: "移交给开发",
        mode: "handoff",
        idempotencyKey: "doc-1",
      });
      expect(handoffReply).toContain("移交模式");
      const dupReply = yield* bot.startTask(leadBinding.threadId, {
        assistant: "dev",
        title: "移交文档整理",
        brief: "整理 API 文档",
        say: "移交给开发",
        mode: "handoff",
        idempotencyKey: "doc-1",
      });
      expect(dupReply).toContain("未重复派发");

      // 2. Serial dependency: dev task A -> qa task B (dependsOn: [A.id]).
      yield* bot.startTask(leadBinding.threadId, {
        assistant: "dev",
        title: "开发登录接口",
        brief: "实现 OAuth 登录",
        say: "先交给开发",
        mode: "collaborate",
      });
      const snapA = yield* bot.snapshot;
      const taskA = snapA.tasks.find((t) => t.title === "开发登录接口")!;
      expect(taskA.mode).toBe("collaborate");
      expect(taskA.status).toBe("running");

      // Register a one-shot timeout wait watching taskA (should auto-cancel when taskA finishes).
      const saveWaitReply = yield* bot.saveRoutineFromThread(leadBinding.threadId, {
        name: "等开发超时",
        prompt: "检查开发是否卡住",
        scheduleKind: "once",
        runAt: "2026-12-10T18:00:00.000Z",
        waitForTaskId: taskA.id,
      });
      expect(saveWaitReply).toContain("一次性等待");

      const waitReply = yield* bot.startTask(leadBinding.threadId, {
        assistant: "qa",
        title: "回归登录测试",
        brief: "验证登录流程",
        say: "测试等待开发完成",
        dependsOn: [taskA.id],
      });
      expect(waitReply).toContain("串行等待任务");

      const snapWait = yield* bot.snapshot;
      const taskB = snapWait.tasks.find((t) => t.title === "回归登录测试")!;
      expect(taskB.status).toBe("waiting_dependency");
      expect(taskB.dependsOn).toEqual([taskA.id]);
      expect(taskB.threadId).toBeNull();

      // 3. Inside an existing matter/task topic, chat_start_task is refused in favor of chat_mention.
      const refusedInTask = yield* bot.startTask(taskA.threadId!, {
        assistant: "qa",
        title: "查测试账号",
        brief: "提供一个 OAuth 测试账号",
        say: "请测试协助提供账号",
        mode: "collaborate",
      });
      expect(refusedInTask).toContain("不要通过 chat_start_task 新建事项");
      expect(refusedInTask).toContain("chat_mention");

      // Interim report from taskA wakes requester while running.
      const reportRes = yield* bot.reportTask(taskA.threadId!, "已接单，正在实现回调校验");
      expect(reportRes).toContain("已发送阶段汇报并通知发起方");

      // Complete lead's initial dispatch turn so wakes can fire cleanly.
      yield* Queue.offer(events.get(leadThread)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("lead-init-done"),
          occurredAt: at,
          threadId: leadThread,
          type: "run.updated",
          payload: makeBotRun(leadThread, MessageId.make("unused"), "completed"),
        },
      });

      // Finish taskA -> unlocks taskB automatically with taskA's result injected, and cancels taskA's wait routine.
      answersByThread.set(taskA.threadId!, "登录接口已实现，测试地址 /auth/login");
      yield* Queue.offer(events.get(ThreadId.make(taskA.threadId!))!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("taskA-done"),
          occurredAt: at,
          threadId: ThreadId.make(taskA.threadId!),
          type: "run.updated",
          payload: makeBotRun(
            ThreadId.make(taskA.threadId!),
            MessageId.make("unused"),
            "completed",
          ),
        },
      });
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((s) => s.tasks.some((t) => t.id === taskA.id && t.status === "done")),
        ),
      );
      const unlockedSnap = yield* Stream.runHead(
        Stream.concat(Stream.fromEffect(bot.snapshot), bot.streamChanges).pipe(
          Stream.filter((s) => {
            const b = s.tasks.find((t) => t.id === taskB.id);
            return b !== undefined && b.status === "running" && b.threadId !== null;
          }),
        ),
      );
      expect(Option.isSome(unlockedSnap)).toBe(true);
      const unlockedState = Option.getOrThrow(unlockedSnap);
      const unlockedB = unlockedState.tasks.find((t) => t.id === taskB.id)!;
      expect(unlockedB.brief).toContain("Upstream dependency tasks are complete");
      expect(unlockedB.brief).toContain("登录接口已实现");
      // One-shot wait for taskA was auto-cancelled when taskA finished.
      expect((unlockedState.routines ?? []).some((r) => r.waitForTaskId === taskA.id)).toBe(false);

      // 4. Reconciler: when an upstream task is stopped, downstream waiting_dependency task is auto-stopped with blockedReason.
      const afterPost2 = yield* bot.command({
        type: "postMessage",
        channelId,
        text: "@主管 再测一次上游取消",
      });
      const leadThread2 = afterPost2.bindings.find(
        (b) => b.channelId === channelId && b.assistantId === "lead",
      )!.threadId;
      // Set maxConcurrency=1 on dev so the upstream task stays queued (unstarted) and stopTask cancels it cleanly, triggering reconciler.
      yield* bot.command({
        type: "saveAssistant",
        assistant: {
          id: "dev2",
          name: "后端",
          tagline: "后端开发",
          job: "写后端代码",
          canDispatch: false,
          maxConcurrency: 1,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "approval-required",
        },
      });
      yield* bot.command({
        type: "updateChannel",
        channelId,
        memberIds: ["lead", "dev", "qa", "dev2"],
      });
      yield* bot.startTask(leadThread2, {
        assistant: "dev2",
        title: "占位任务",
        brief: "占用名额",
        say: "占位",
      });
      yield* bot.startTask(leadThread2, {
        assistant: "dev2",
        title: "会取消的上游",
        brief: "上游工作",
        say: "派给后端",
      });
      const upTask = (yield* bot.snapshot).tasks.find((t) => t.title === "会取消的上游")!;
      expect(upTask.status).toBe("queued");
      yield* bot.startTask(leadThread2, {
        assistant: "qa",
        title: "依赖被取消的下游",
        brief: "下游验证",
        say: "等上游",
        dependsOn: [upTask.id],
      });
      const downTask = (yield* bot.snapshot).tasks.find((t) => t.title === "依赖被取消的下游")!;
      expect(downTask.status).toBe("waiting_dependency");

      // Stop upstream task -> reconciler stops downstream immediately with blockedReason.
      const stopRes = yield* bot.stopTask(leadThread2, upTask.id);
      expect(stopRes).toContain("已取消排队");
      const reconciledState = yield* bot.snapshot;
      const stoppedDown = reconciledState.tasks.find((t) => t.id === downTask.id)!;
      expect(stoppedDown.status).toBe("stopped");
      expect(stoppedDown.blockedReason).toContain("会取消的上游");
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          sendToThread: ({ threadId, messageId, text }) => {
            const list = promptsByThread.get(threadId) ?? [];
            list.push(text);
            promptsByThread.set(threadId, list);
            return Effect.succeed({
              message: { attachments: [] },
              delivery: "started",
              run: makeBotRun(threadId, messageId, "running"),
            } as unknown as ThreadManagementSendResult);
          },
          getThreadRecords: (threadId) => {
            const ans = answersByThread.get(threadId);
            return Effect.succeed({
              turnItems: ans === undefined ? [] : [said(1, ans)],
            } as unknown as OrchestrationV2ThreadProjection);
          },
        }),
      ),
    );
  },
);

it("selects only unseen delta room messages and trims channelContext under budget", () => {
  const mk = (seq: number, by: string, text: string, replyTo?: number): BotMessage => ({
    seq,
    channelId: "lobby",
    by,
    text,
    mentions: [],
    createdAt: "2026-12-10T00:00:00.000Z",
    ...(replyTo === undefined ? {} : { replyTo }),
  });

  const history: BotMessage[] = [
    mk(1, "user", "@主管 第一句"),
    mk(2, "lead", "主管第一轮回复", 1),
    mk(3, "user", "普通群聊补充"),
    mk(4, "dev", "开发助手插话"),
    mk(5, "lead", "主管自己发的卡片"),
    mk(6, "host", "系统通知"),
  ];

  // First turn sees recent history.
  expect(
    unseenRoomMessages({
      messages: history,
      assistantId: "lead",
      channelKind: "channel",
      isFirstTurn: true,
      lastSeenSeq: undefined,
    }).map((m) => m.seq),
  ).toEqual([1, 2, 3, 4, 5, 6]);

  // Follow-up in group channel with explicit cursor skips seen & own messages.
  expect(
    unseenRoomMessages({
      messages: history,
      assistantId: "lead",
      channelKind: "channel",
      isFirstTurn: false,
      lastSeenSeq: 2,
    }).map((m) => m.seq),
  ).toEqual([3, 4, 6]);

  // Without persisted cursor, infers cursor from the assistant's latest non-failed message.
  expect(inferLastSeenSeq(history, "lead")).toBe(5);
  expect(
    unseenRoomMessages({
      messages: history,
      assistantId: "lead",
      channelKind: "channel",
      isFirstTurn: false,
      lastSeenSeq: undefined,
    }).map((m) => m.seq),
  ).toEqual([6]);

  // DM follow-up skips user & self messages and only carries unseen host notices.
  expect(
    unseenRoomMessages({
      messages: history,
      assistantId: "lead",
      channelKind: "dm",
      isFirstTurn: false,
      lastSeenSeq: 2,
    }).map((m) => m.seq),
  ).toEqual([6]);

  // DM topic follow-up includes other speakers so DM owner and `@`-mentioned guests stay in sync.
  expect(
    unseenRoomMessages({
      messages: history,
      assistantId: "lead",
      channelKind: "dm",
      isTopic: true,
      isFirstTurn: false,
      lastSeenSeq: 2,
    }).map((m) => m.seq),
  ).toEqual([3, 4, 6]);

  // Budget trimming drops oldest lines first while keeping the newest line.
  const trimmed = channelContext(
    [mk(1, "user", "A".repeat(40)), mk(2, "user", "B".repeat(40)), mk(3, "user", "C".repeat(40))],
    (id) => (id === "user" ? "用户" : id),
    70,
  );
  expect(trimmed).not.toContain("AAAA");
  expect(trimmed).not.toContain("BBBB");
  expect(trimmed).toContain("CCCC");

  // Memory delta ignores unchanged facts and reports only added/removed ones.
  expect(
    formatMemoryDeltaUpdate({ facts: ["旧经验", "架构 A"] }, { facts: ["旧经验", "架构 A"] }),
  ).toBeUndefined();
  const deltaText = formatMemoryDeltaUpdate(
    { facts: ["旧经验", "架构 A"] },
    { facts: ["新经验", "架构 A", "背景 B"] },
  );
  expect(deltaText).toContain("Added:");
  expect(deltaText).toContain("- 新经验");
  expect(deltaText).toContain("Removed:");
  expect(deltaText).toContain("- 旧经验");
  expect(deltaText).toContain("- 背景 B");
  expect(deltaText).not.toContain("- 架构 A");

  // Dispatch targets update formats available doers and public channels.
  const dispatchUpdate = formatDispatchTargetsUpdate({
    assistant: lead,
    assistants: [lead, dev],
    channels: [
      { id: "lobby", name: "大厅", kind: "channel", createdAt: "2026-12-10T00:00:00.000Z" },
      {
        id: "dm-lead",
        name: "主管",
        kind: "dm",
        assistantId: "lead",
        createdAt: "2026-12-10T00:00:00.000Z",
      },
    ],
  });
  expect(dispatchUpdate).toContain("开发助手 (id: dev)");
  expect(dispatchUpdate).toContain("# 大厅 (id: lobby)");
  expect(dispatchUpdate).not.toContain("dm-lead");
});

it.effect(
  "delivers only unseen room delta and incremental memory updates to the supervisor without re-injecting full history",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const promptsByThread = new Map<string, string[]>();
    const botOriginsByThread = new Map<string, OrchestrationV2BotOrigin>();
    const personaOriginUpdates: Array<OrchestrationV2ServerCommand> = [];
    const answersByThread = new Map<string, string>();
    const seqByThread = new Map<string, number>();
    const completeTurn = (threadIdStr: string, reply: string) =>
      Effect.gen(function* () {
        answersByThread.set(threadIdStr, reply);
        const threadId = ThreadId.make(threadIdStr);
        const nextSeq = (seqByThread.get(threadIdStr) ?? 0) + 1;
        seqByThread.set(threadIdStr, nextSeq);
        yield* Queue.offer(events.get(threadId)!, {
          sequence: nextSeq,
          commandId: null,
          event: {
            id: EventId.make(`delta-done-${threadIdStr}-${nextSeq}`),
            occurredAt: at,
            threadId,
            type: "run.updated",
            payload: makeBotRun(threadId, MessageId.make("unused"), "completed"),
          },
        });
      });
    return Effect.gen(function* () {
      const bot = yield* Bot;
      const initial = yield* bot.snapshot;
      const lobby = initial.channels.find((c) => c.kind !== "dm")!;
      const supervisor = initial.assistants.find((a) => a.canDispatch)!;
      const other = initial.assistants.find((a) => !a.canDispatch)!;

      // Turn 1: first message in lobby injects full persona and persists binding cursor.
      const snapAfterPost1 = yield* bot.command({
        type: "postMessage",
        channelId: lobby.id,
        text: `@${supervisor.name} 你好`,
      });
      const msg1 = snapAfterPost1.messages.find((m) => m.text.includes("你好"))!;
      const leadBinding1 = snapAfterPost1.bindings.find(
        (b) => b.channelId === lobby.id && b.assistantId === supervisor.id,
      )!;
      const leadThread = leadBinding1.threadId;
      botOriginsByThread.delete(leadThread);
      expect(leadBinding1.lastSeenSeq).toBe(msg1.seq);
      expect(leadBinding1.personaFingerprint).toBeTruthy();

      yield* completeTurn(leadThread, "你好，有什么可以帮你的？");
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((s) =>
            s.messages.some(
              (m) => m.by === supervisor.id && m.text.includes("你好，有什么可以帮你的？"),
            ),
          ),
        ),
      );

      const firstPrompts = promptsByThread.get(leadThread) ?? [];
      expect(firstPrompts).toHaveLength(1);
      expect(firstPrompts[0]).not.toContain(`你是「${supervisor.name}」`);
      expect(firstPrompts[0]).not.toContain("<quoted_room_history>");
      expect(botOriginsByThread.get(leadThread)?.personaText).toBeUndefined();

      // Turn 2: immediate follow-up with no intervening messages injects neither persona nor room history.
      yield* bot.command({
        type: "postMessage",
        channelId: lobby.id,
        text: `@${supervisor.name} 第二句`,
      });
      yield* completeTurn(leadThread, "收到第二句");
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((s) =>
            s.messages.some((m) => m.by === supervisor.id && m.text.includes("收到第二句")),
          ),
        ),
      );

      const promptsAfter2 = promptsByThread.get(leadThread) ?? [];
      expect(promptsAfter2).toHaveLength(2);
      expect(promptsAfter2[1]).not.toContain(`你是「${supervisor.name}」`);
      expect(promptsAfter2[1]).not.toContain("<quoted_room_history>");

      // Intervening messages in the channel (not mentioning supervisor) + external memory note.
      yield* bot.command({
        type: "postMessage",
        channelId: lobby.id,
        text: "用户在群里补充了一条背景信息",
      });
      const snapAfterOther = yield* bot.command({
        type: "postMessage",
        channelId: lobby.id,
        text: `@${other.name} 先看下接口`,
      });
      const otherThread = snapAfterOther.bindings.find(
        (b) => b.channelId === lobby.id && b.assistantId === other.id,
      )!.threadId;
      yield* completeTurn(otherThread, "接口返回 500");
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((s) =>
            s.messages.some((m) => m.by === other.id && m.text.includes("接口返回 500")),
          ),
        ),
      );
      yield* bot.addMemory(leadThread, "lesson", "回答保持精炼");

      // Turn 3: mentioning supervisor delivers ONLY the unseen delta messages + lightweight memory diff,
      // never re-injecting the full persona or Turn 1/2 history.
      yield* bot.command({
        type: "postMessage",
        channelId: lobby.id,
        text: `@${supervisor.name} 结合刚才的讨论给个结论`,
      });
      yield* completeTurn(leadThread, "结论如下");
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((s) =>
            s.messages.some((m) => m.by === supervisor.id && m.text.includes("结论如下")),
          ),
        ),
      );

      const promptsAfter3 = promptsByThread.get(leadThread) ?? [];
      expect(promptsAfter3).toHaveLength(4);
      expect(promptsAfter3[2]).toContain("用户在群里补充了一条背景信息");
      const turn3Prompt = promptsAfter3[3]!;
      expect(turn3Prompt).not.toContain(`You are "${supervisor.name}"`);
      expect(turn3Prompt).toContain("<quoted_room_history>");
      expect(turn3Prompt).not.toContain("用户在群里补充了一条背景信息");
      expect(turn3Prompt).toContain("接口返回 500");
      expect(turn3Prompt).not.toContain("第二句");
      expect(turn3Prompt).not.toContain("收到第二句");
      expect(turn3Prompt).toContain("Your Trima assistant memory was updated externally");
      expect(turn3Prompt).toContain("回答保持精炼");

      // A static persona change is an Orca-style replacement update, not a new session or a silent drop.
      yield* bot.command({
        type: "saveAssistant",
        assistant: { ...supervisor, job: "负责变更后的结论审核" },
      });
      yield* bot.command({
        type: "postMessage",
        channelId: lobby.id,
        text: `@${supervisor.name} 按新人设再看一次`,
      });
      yield* completeTurn(leadThread, "已按新人设复核");
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((s) =>
            s.messages.some((m) => m.by === supervisor.id && m.text.includes("已按新人设复核")),
          ),
        ),
      );
      const personaChangePrompt = (promptsByThread.get(leadThread) ?? []).at(-1)!;
      expect(personaChangePrompt).not.toContain("你的助手人设已更新");
      expect(personaChangePrompt).not.toContain("负责变更后的结论审核");
      expect(personaChangePrompt).toContain("按新人设再看一次");
      expect(personaOriginUpdates.at(-1)).toMatchObject({
        type: "thread.bot-origin.set",
        threadId: leadThread,
        botOrigin: {
          channelId: lobby.id,
          assistantId: supervisor.id,
          kind: "channel",
        },
      });
      expect(botOriginsByThread.get(leadThread)).toMatchObject({
        channelId: lobby.id,
        assistantId: supervisor.id,
        kind: "channel",
      });
      expect(botOriginsByThread.get(leadThread)?.personaText).toContain("负责变更后的结论审核");
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          dispatch: (command) => {
            if (command.type === "thread.bot-origin.set") {
              personaOriginUpdates.push(command);
              const origin = botOriginsByThread.get(command.threadId);
              if (origin === undefined) {
                if (command.botOrigin !== undefined) {
                  botOriginsByThread.set(command.threadId, {
                    ...command.botOrigin,
                    personaText: command.personaText,
                  });
                }
              } else {
                botOriginsByThread.set(command.threadId, {
                  ...origin,
                  personaText: command.personaText,
                });
              }
            }
            return Effect.succeed({ sequence: 0, storedEvents: [] });
          },
          sendToThread: ({ threadId, messageId, text }) => {
            const list = promptsByThread.get(threadId) ?? [];
            list.push(text);
            promptsByThread.set(threadId, list);
            return Effect.succeed({
              message: { attachments: [] },
              delivery: "started",
              run: makeBotRun(threadId, messageId, "running"),
            } as unknown as ThreadManagementSendResult);
          },
          getThreadRecords: (threadId) => {
            const ans = answersByThread.get(threadId);
            return Effect.succeed({
              turnItems: ans === undefined ? [] : [said(1, ans)],
            } as unknown as OrchestrationV2ThreadProjection);
          },
          onLaunch: ({ threadId, botOrigin }) => {
            if (botOrigin !== undefined) botOriginsByThread.set(threadId, botOrigin);
          },
        }),
      ),
    );
  },
);
it.effect(
  "archiveTasksFromThread wraps up completed items, skips running ones, filters chat_tasks, and supports reopening",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const dispatched: Array<OrchestrationV2ServerCommand> = [];
    const answersByThread = new Map<string, string>();
    return Effect.gen(function* () {
      const bot = yield* Bot;
      const initial = yield* bot.snapshot;
      const lead = initial.assistants.find((a) => a.canDispatch)!;

      // Trigger lead in #general so it has a channel binding.
      const afterPost = yield* bot.command({
        type: "postMessage",
        channelId: "general",
        text: `@${lead.name} 安排三件事`,
      });
      const leadBinding = afterPost.bindings.find(
        (b) => b.channelId === "general" && b.assistantId === lead.id,
      )!;

      yield* bot.startTask(leadBinding.threadId, {
        assistant: "dev",
        title: "整理日志脚本",
        brief: "整理日志脚本",
        say: "交给开发整理日志脚本",
      });
      yield* bot.startTask(leadBinding.threadId, {
        assistant: "dev",
        title: "更新依赖清单",
        brief: "更新依赖清单",
        say: "交给开发更新依赖清单",
      });
      yield* bot.startTask(leadBinding.threadId, {
        assistant: "dev",
        title: "持续压测任务",
        brief: "持续压测任务",
        say: "交给开发持续压测任务",
      });

      const snapRunning = yield* bot.snapshot;
      const task1 = snapRunning.tasks.find((t) => t.title === "整理日志脚本")!;
      const task2 = snapRunning.tasks.find((t) => t.title === "更新依赖清单")!;
      const task3 = snapRunning.tasks.find((t) => t.title === "持续压测任务")!;
      const t1Thread = ThreadId.make(task1.threadId!);
      const t2Thread = ThreadId.make(task2.threadId!);

      answersByThread.set(task1.threadId!, "日志脚本已整理完成并验证通过。");
      answersByThread.set(task2.threadId!, "依赖清单已更新完毕。");

      // Complete task1 and task2, keep task3 running.
      yield* Queue.offer(events.get(t1Thread)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("t1-done"),
          occurredAt: at,
          threadId: t1Thread,
          type: "run.updated",
          payload: makeBotRun(t1Thread, MessageId.make("unused"), "completed"),
        },
      });
      yield* Queue.offer(events.get(t2Thread)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("t2-done"),
          occurredAt: at,
          threadId: t2Thread,
          type: "run.updated",
          payload: makeBotRun(t2Thread, MessageId.make("unused"), "completed"),
        },
      });
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter(
            (s) =>
              s.tasks.some((t) => t.id === task1.id && t.status === "done") &&
              s.tasks.some((t) => t.id === task2.id && t.status === "done"),
          ),
        ),
      );

      // `chat_tasks` with filter="open" lists all three as 未收尾, and filter="archived" is empty.
      const openListBefore = yield* bot.tasksText(leadBinding.threadId, "open");
      expect(openListBefore).toContain("整理日志脚本");
      expect(openListBefore).toContain("更新依赖清单");
      expect(openListBefore).toContain("持续压测任务");
      expect(openListBefore).toContain("未收尾");
      const archivedListBefore = yield* bot.tasksText(leadBinding.threadId, "archived");
      expect(archivedListBefore).toBe("现在没有已收尾的事项。");

      // Batch archive by id (task1), by title (task2), plus running task3 (must be skipped) and nonexistent ref.
      const archiveReply = yield* bot.archiveTasksFromThread(leadBinding.threadId, {
        tasks: [task1.id, "更新依赖清单", task3.id, "不存在的事项"],
        reason: "已完成且无需人工拍板",
      });
      expect(archiveReply).toContain("已收尾 2 项");
      expect(archiveReply).toContain("已完成且无需人工拍板");
      expect(archiveReply).toContain("整理日志脚本");
      expect(archiveReply).toContain("更新依赖清单");
      expect(archiveReply).toContain("仍在在做，不能直接收尾");
      expect(archiveReply).toContain("未找到「不存在的事项」");

      const afterArchive = yield* bot.snapshot;
      expect(afterArchive.tasks.find((t) => t.id === task1.id)?.archived).toBe(true);
      expect(afterArchive.tasks.find((t) => t.id === task2.id)?.archived).toBe(true);
      expect(afterArchive.tasks.find((t) => t.id === task3.id)?.archived).not.toBe(true);
      expect(
        afterArchive.inbox
          .filter((item) => item.taskId === task1.id || item.taskId === task2.id)
          .every((item) => item.state === "archived"),
      ).toBe(true);

      // `chat_tasks` filters reflect the new state.
      const openListAfter = yield* bot.tasksText(leadBinding.threadId, "open");
      expect(openListAfter).toContain("持续压测任务");
      expect(openListAfter).not.toContain("整理日志脚本");
      expect(openListAfter).not.toContain("更新依赖清单");
      const archivedListAfter = yield* bot.tasksText(leadBinding.threadId, "archived");
      expect(archivedListAfter).toContain("整理日志脚本");
      expect(archivedListAfter).toContain("更新依赖清单");
      expect(archivedListAfter).toContain("已收尾");

      // Reopen task1 via `archived: false`.
      const reopenReply = yield* bot.archiveTasksFromThread(leadBinding.threadId, {
        tasks: [task1.id],
        archived: false,
      });
      expect(reopenReply).toContain("已重新打开 1 项");
      const afterReopen = yield* bot.snapshot;
      expect(afterReopen.tasks.find((t) => t.id === task1.id)?.archived).toBe(false);
      expect(
        afterReopen.inbox
          .filter((item) => item.taskId === task1.id)
          .every((item) => item.state === "pending"),
      ).toBe(true);

      // Underlying T3 thread archive/unarchive commands were mirrored.
      const archiveCmds = dispatched.flatMap((cmd) =>
        cmd.type === "thread.archive" || cmd.type === "thread.unarchive"
          ? [`${cmd.type} ${cmd.threadId}`]
          : [],
      );
      expect(archiveCmds).toEqual([
        `thread.archive ${t1Thread}`,
        `thread.archive ${t2Thread}`,
        `thread.unarchive ${t1Thread}`,
      ]);
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          dispatch: (command) =>
            Effect.sync(() => {
              dispatched.push(command);
              return { sequence: 0, storedEvents: [] };
            }),
          getThreadRecords: (threadId) => {
            const ans = answersByThread.get(threadId);
            return Effect.succeed({
              turnItems: ans === undefined ? [] : [said(1, ans)],
            } as unknown as OrchestrationV2ThreadProjection);
          },
        }),
      ),
    );
  },
);

it.effect(
  "gates handoff auto-settle and wake-turn archiving on briefingAutoClose and injects custom needsYouPrompt",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const promptsByThread = new Map<string, string[]>();
    const answersByThread = new Map<string, string>();
    return Effect.gen(function* () {
      const bot = yield* Bot;
      const initial = yield* bot.snapshot;
      const lead = initial.assistants.find((a) => a.canDispatch)!;

      // Save custom needsYouPrompt while keeping briefingAutoClose disabled (default).
      yield* bot.command({
        type: "saveProactive",
        config: {
          ...initial.proactive!,
          briefingAutoClose: false,
          needsYouPrompt: "涉及字段核对或文档交付时一律标为需要你。",
        },
      });

      const afterPost = yield* bot.command({
        type: "postMessage",
        channelId: "general",
        text: `@${lead.name} 核对字段`,
      });
      const leadBinding = afterPost.bindings.find(
        (b) => b.channelId === "general" && b.assistantId === lead.id,
      )!;
      const leadThread = ThreadId.make(leadBinding.threadId);

      // 1. Handoff task completes while briefingAutoClose=false -> stays open (not auto-archived).
      yield* bot.startTask(leadBinding.threadId, {
        assistant: "dev",
        title: "核对返回字段",
        brief: "核对返回字段",
        say: "交给开发核对",
        mode: "handoff",
      });
      const afterHandoffDispatch = yield* bot.snapshot;
      const handoffTask = afterHandoffDispatch.tasks.find((t) => t.title === "核对返回字段")!;
      const handoffThread = ThreadId.make(handoffTask.threadId!);
      answersByThread.set(handoffTask.threadId!, "已核对完毕。");
      yield* Queue.offer(events.get(handoffThread)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("handoff-autoclose-off-done"),
          occurredAt: at,
          threadId: handoffThread,
          type: "run.updated",
          payload: makeBotRun(handoffThread, MessageId.make("unused"), "completed"),
        },
      });
      const afterHandoffOffDone = Option.getOrThrow(
        yield* Stream.runHead(
          bot.streamChanges.pipe(
            Stream.filter((snapshot) =>
              snapshot.tasks.some((t) => t.id === handoffTask.id && t.status === "done"),
            ),
          ),
        ),
      );
      expect(afterHandoffOffDone.tasks.find((t) => t.id === handoffTask.id)?.archived).not.toBe(
        true,
      );
      expect(afterHandoffOffDone.inbox.find((item) => item.taskId === handoffTask.id)?.state).toBe(
        "pending",
      );

      // 2. Collaborate task completes while briefingAutoClose=false -> wake turn gets custom needsYouPrompt
      //    and archiveTasksFromThread(archived: true) is rejected during wake turn, while needsYou: true works.
      yield* bot.startTask(leadBinding.threadId, {
        assistant: "dev",
        title: "梳理奖惩链路",
        brief: "梳理奖惩链路",
        say: "交给开发梳理",
        mode: "collaborate",
      });
      // Finish lead's original user turn so the upcoming wake turn starts cleanly.
      answersByThread.set(leadBinding.threadId, "已派发。");
      yield* Queue.offer(events.get(leadThread)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("lead-initial-done"),
          occurredAt: at,
          threadId: leadThread,
          type: "run.updated",
          payload: makeBotRun(leadThread, MessageId.make("unused"), "completed"),
        },
      });
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((snapshot) =>
            snapshot.messages.some(
              (m) =>
                m.channelId === "general" &&
                m.by === lead.id &&
                m.card?.kind === "answer" &&
                m.card.state === "done",
            ),
          ),
        ),
      );
      const afterCollabDispatch = yield* bot.snapshot;
      const collabTask = afterCollabDispatch.tasks.find((t) => t.title === "梳理奖惩链路")!;
      const collabThread = ThreadId.make(collabTask.threadId!);
      answersByThread.set(collabTask.threadId!, "链路已梳理完成。");
      yield* Queue.offer(events.get(collabThread)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("collab-autoclose-off-done"),
          occurredAt: at,
          threadId: collabThread,
          type: "run.updated",
          payload: makeBotRun(collabThread, MessageId.make("unused"), "completed"),
        },
      });
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((snapshot) =>
            snapshot.tasks.some((t) => t.id === collabTask.id && t.status === "done"),
          ),
        ),
      );
      yield* TestClock.adjust("300 millis");
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter(
            (snapshot) =>
              (promptsByThread.get(leadBinding.threadId)?.length ?? 0) >= 2 &&
              snapshot.messages.some(
                (m) =>
                  m.channelId === "general" &&
                  m.by === lead.id &&
                  m.card?.kind === "answer" &&
                  m.card.state === "working",
              ),
          ),
        ),
      );
      yield* Effect.yieldNow;
      const wakePrompt = promptsByThread.get(leadBinding.threadId)?.at(-1) ?? "";
      expect(wakePrompt).toContain("agent auto-close is currently disabled");
      expect(wakePrompt).toContain("涉及字段核对或文档交付时一律标为需要你。");

      const blockedArchive = yield* bot.archiveTasksFromThread(leadBinding.threadId, {
        tasks: [collabTask.id],
        archived: true,
      });
      expect(blockedArchive).toContain("当前已关闭「Agent 自动收尾」");

      const allowedNeedsYou = yield* bot.archiveTasksFromThread(leadBinding.threadId, {
        tasks: [collabTask.id],
        needsYou: true,
        reason: "需要核对文档结论",
      });
      expect(allowedNeedsYou).toContain("已标记为「需要你」 1 项");
      const afterNeedsYou = yield* bot.snapshot;
      expect(afterNeedsYou.tasks.find((t) => t.id === collabTask.id)?.needsYou).toBe(true);
      expect(afterNeedsYou.tasks.find((t) => t.id === collabTask.id)?.archived).toBe(false);

      // Finish the wake turn before dispatching a fresh handoff task.
      answersByThread.set(leadBinding.threadId, "已标为需要你。");
      yield* Queue.offer(events.get(leadThread)!, {
        sequence: 2,
        commandId: null,
        event: {
          id: EventId.make("lead-wake-done"),
          occurredAt: at,
          threadId: leadThread,
          type: "run.updated",
          payload: makeBotRun(leadThread, MessageId.make("unused"), "completed"),
        },
      });
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((snapshot) =>
            snapshot.messages.every(
              (m) =>
                m.channelId !== "general" ||
                m.by !== lead.id ||
                m.card?.kind !== "answer" ||
                m.card.state !== "working",
            ),
          ),
        ),
      );
      yield* Effect.yieldNow;

      // 3. Turn briefingAutoClose=true -> handoff task auto-archives upon completion.
      yield* bot.command({
        type: "saveProactive",
        config: {
          ...afterNeedsYou.proactive!,
          briefingAutoClose: true,
        },
      });
      yield* bot.command({
        type: "postMessage",
        channelId: "general",
        text: `@${lead.name} 格式化文档`,
      });
      yield* bot.startTask(leadBinding.threadId, {
        assistant: "dev",
        title: "快速格式化文档",
        brief: "快速格式化文档",
        say: "交给开发格式化",
        mode: "handoff",
      });
      const afterHandoffOnDispatch = yield* bot.snapshot;
      const autoTask = afterHandoffOnDispatch.tasks.find((t) => t.title === "快速格式化文档")!;
      const autoThread = ThreadId.make(autoTask.threadId!);
      answersByThread.set(autoTask.threadId!, "格式化完成。");
      yield* Queue.offer(events.get(autoThread)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("handoff-autoclose-on-done"),
          occurredAt: at,
          threadId: autoThread,
          type: "run.updated",
          payload: makeBotRun(autoThread, MessageId.make("unused"), "completed"),
        },
      });
      const afterHandoffOnDone = Option.getOrThrow(
        yield* Stream.runHead(
          bot.streamChanges.pipe(
            Stream.filter((snapshot) =>
              snapshot.tasks.some((t) => t.id === autoTask.id && t.status === "done"),
            ),
          ),
        ),
      );
      expect(afterHandoffOnDone.tasks.find((t) => t.id === autoTask.id)?.archived).toBe(true);
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          sendToThread: ({ threadId, messageId, text }) => {
            const list = promptsByThread.get(threadId) ?? [];
            list.push(text);
            promptsByThread.set(threadId, list);
            return Effect.succeed({
              message: { attachments: [] },
              delivery: "started",
              run: makeBotRun(threadId, messageId, "running"),
            } as unknown as ThreadManagementSendResult);
          },
          getThreadRecords: (threadId) => {
            const ans = answersByThread.get(threadId);
            return Effect.succeed({
              turnItems: ans === undefined ? [] : [said(1, ans)],
            } as unknown as OrchestrationV2ThreadProjection);
          },
        }),
      ),
    );
  },
);

it.effect(
  "routes @-mentioned assistants in DM topics without shifting default DM owner reply and syncs topic context",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const promptsByThread = new Map<string, string[]>();
    const runsByThread = new Map<string, OrchestrationV2Run>();
    const answersByThread = new Map<string, string>();
    let eventSeq = 0;
    const finishTurn = (threadId: string, answerText: string) =>
      Effect.gen(function* () {
        answersByThread.set(threadId, answerText);
        const tid = ThreadId.make(threadId);
        const run = runsByThread.get(threadId) ?? makeBotRun(tid, MessageId.make("m"), "running");
        const queue = events.get(tid)!;
        eventSeq += 1;
        yield* Queue.offer(queue, {
          sequence: eventSeq,
          commandId: null,
          event: {
            id: EventId.make(`done:${run.id}:${eventSeq}`),
            occurredAt: at,
            threadId: tid,
            type: "run.updated",
            payload: { ...run, status: "completed" },
          },
        });
      });

    return Effect.gen(function* () {
      const bot = yield* Bot;
      const waitFor = (
        predicate: (snapshot: Effect.Success<Bot["Service"]["snapshot"]>) => boolean,
      ) =>
        Effect.gen(function* () {
          const nowSnapshot = yield* bot.snapshot;
          if (predicate(nowSnapshot)) return nowSnapshot;
          return yield* Stream.runHead(bot.streamChanges.pipe(Stream.filter(predicate))).pipe(
            Effect.map(Option.getOrThrow),
          );
        });
      const opened = yield* bot.command({ type: "openDm", assistantId: "lead" });
      const dmLead = opened.channels.find(
        (candidate) => candidate.kind === "dm" && candidate.assistantId === "lead",
      )!;

      // Start a DM message and finish lead's main reply so we have a topic root.
      const afterRoot = yield* bot.command({
        type: "postMessage",
        channelId: dmLead.id,
        text: "先聊聊部署问题",
      });
      const rootMsg = afterRoot.messages.find(
        (message) => message.channelId === dmLead.id && message.by === "user",
      )!;
      const leadMainThread = afterRoot.bindings.find(
        (binding) => binding.channelId === dmLead.id && binding.assistantId === "lead",
      )!.threadId;
      yield* finishTurn(leadMainThread, "好的，我们展开说");
      yield* waitFor((snapshot) =>
        snapshot.messages.some(
          (message) =>
            message.channelId === dmLead.id &&
            message.thread === undefined &&
            message.by === "lead" &&
            message.card?.state === "done",
        ),
      );

      // First message in DM topic without `@` routes to DM owner (`lead`).
      yield* bot.command({
        type: "postMessage",
        channelId: dmLead.id,
        thread: rootMsg.seq,
        text: "具体先看哪块？",
      });
      const afterLeadTopic = yield* waitFor((snapshot) =>
        snapshot.messages.some(
          (message) =>
            message.channelId === dmLead.id &&
            message.thread === rootMsg.seq &&
            message.by === "lead" &&
            message.card?.startedAt !== undefined,
        ),
      );
      const leadTopicThread = afterLeadTopic.bindings.find(
        (binding) =>
          binding.channelId === dmLead.id &&
          binding.thread === rootMsg.seq &&
          binding.assistantId === "lead",
      )!.threadId;
      yield* finishTurn(leadTopicThread, "先看构建日志");
      yield* waitFor((snapshot) =>
        snapshot.messages.some(
          (message) =>
            message.channelId === dmLead.id &&
            message.thread === rootMsg.seq &&
            message.by === "lead" &&
            message.card?.state === "done",
        ),
      );

      // Mentioning `@dev` before `@lead` inside the DM topic routes to `dev` on its own topic binding.
      yield* bot.command({
        type: "postMessage",
        channelId: dmLead.id,
        thread: rootMsg.seq,
        text: "@dev 参考 @lead 的意见查一下日志",
      });
      const afterDevTopic = yield* waitFor((snapshot) =>
        snapshot.messages.some(
          (message) =>
            message.channelId === dmLead.id &&
            message.thread === rootMsg.seq &&
            message.by === "dev" &&
            message.card?.startedAt !== undefined,
        ),
      );
      const devTopicThread = afterDevTopic.bindings.find(
        (binding) =>
          binding.channelId === dmLead.id &&
          binding.thread === rootMsg.seq &&
          binding.assistantId === "dev",
      )!.threadId;
      expect(devTopicThread).not.toBe(leadTopicThread);
      const devPrompt = promptsByThread.get(devTopicThread)?.[0] ?? "";
      expect(devPrompt).toContain(`DM "${dmLead.name}"`);
      expect(devPrompt).toContain("先看构建日志");

      yield* finishTurn(devTopicThread, "日志里发现 3000 端口冲突");
      yield* waitFor((snapshot) =>
        snapshot.messages.some(
          (message) =>
            message.channelId === dmLead.id &&
            message.thread === rootMsg.seq &&
            message.by === "dev" &&
            message.card?.state === "done",
        ),
      );

      // Next message in the DM topic without `@` follows the last replying bot (`dev`).
      yield* bot.command({
        type: "postMessage",
        channelId: dmLead.id,
        thread: rootMsg.seq,
        text: "帮我看下是不是 3000 端口被占用了",
      });
      yield* waitFor(() => (promptsByThread.get(devTopicThread)?.length ?? 0) >= 2);
      expect(promptsByThread.get(leadTopicThread)).toHaveLength(1);
      yield* finishTurn(devTopicThread, "是的，被旧的 node 进程占了");
      yield* waitFor(
        (snapshot) =>
          snapshot.messages.filter(
            (message) =>
              message.channelId === dmLead.id &&
              message.thread === rootMsg.seq &&
              message.by === "dev" &&
              message.card?.state === "done",
          ).length >= 2,
      );

      // Explicitly `@lead` switches the DM topic back to DM owner (`lead`) and includes `dev`'s replies.
      yield* bot.command({
        type: "postMessage",
        channelId: dmLead.id,
        thread: rootMsg.seq,
        text: "@lead 按开发助手刚才说的安排处理",
      });
      yield* waitFor(() => (promptsByThread.get(leadTopicThread)?.length ?? 0) >= 2);
      const leadFollowUpPrompt = promptsByThread.get(leadTopicThread)!.at(-1)!;
      expect(leadFollowUpPrompt).toContain("日志里发现 3000 端口冲突");
      expect(leadFollowUpPrompt).toContain("按开发助手刚才说的安排处理");

      yield* finishTurn(leadTopicThread, "收到，我来安排");
      yield* waitFor(
        (snapshot) =>
          snapshot.messages.filter(
            (message) =>
              message.channelId === dmLead.id &&
              message.thread === rootMsg.seq &&
              message.by === "lead" &&
              message.card?.state === "done",
          ).length >= 2,
      );
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          onLaunch: ({ threadId, prompt }) => {
            if (prompt !== undefined) {
              const list = promptsByThread.get(threadId) ?? [];
              list.push(prompt);
              promptsByThread.set(threadId, list);
            }
          },
          sendToThread: ({ threadId, messageId, text }) => {
            const list = promptsByThread.get(threadId) ?? [];
            list.push(text);
            promptsByThread.set(threadId, list);
            const run = makeBotRun(threadId, messageId, "running");
            runsByThread.set(threadId, run);
            return Effect.succeed({
              message: { attachments: [] },
              delivery: "started",
              run,
            } as unknown as ThreadManagementSendResult);
          },
          getThreadRecords: (threadId) => {
            const ans = answersByThread.get(threadId);
            return Effect.succeed({
              turnItems: ans === undefined ? [] : [said(1, ans)],
            } as unknown as OrchestrationV2ThreadProjection);
          },
        }),
      ),
    );
  },
);

it.effect(
  "allows @-mentioning channel members inside a running task topic, preserves channel boundary, and respects autoReply default",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const promptsByThread = new Map<string, string[]>();
    const runsByThread = new Map<string, OrchestrationV2Run>();
    const answersByThread = new Map<string, string>();
    let eventSeq = 0;
    const finishTurn = (threadId: string, answerText: string) =>
      Effect.gen(function* () {
        answersByThread.set(threadId, answerText);
        const tid = ThreadId.make(threadId);
        const run = runsByThread.get(threadId) ?? makeBotRun(tid, MessageId.make("m"), "running");
        const queue = events.get(tid)!;
        eventSeq += 1;
        yield* Queue.offer(queue, {
          sequence: eventSeq,
          commandId: null,
          event: {
            id: EventId.make(`done:${run.id}:${eventSeq}`),
            occurredAt: at,
            threadId: tid,
            type: "run.updated",
            payload: { ...run, status: "completed" },
          },
        });
      });

    return Effect.gen(function* () {
      const bot = yield* Bot;
      const waitFor = (
        predicate: (snapshot: Effect.Success<Bot["Service"]["snapshot"]>) => boolean,
      ) =>
        Effect.gen(function* () {
          const nowSnapshot = yield* bot.snapshot;
          if (predicate(nowSnapshot)) return nowSnapshot;
          return yield* Stream.runHead(bot.streamChanges.pipe(Stream.filter(predicate))).pipe(
            Effect.map(Option.getOrThrow),
          );
        });
      yield* bot.command({
        type: "saveAssistant",
        assistant: {
          id: "reviewer",
          name: "评审助手",
          tagline: "代码评审",
          job: "评审",
          canDispatch: false,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "full-access",
        },
      });
      yield* bot.command({
        type: "saveAssistant",
        assistant: {
          id: "outsider",
          name: "外部助手",
          tagline: "频道外助手",
          job: "外部支持",
          canDispatch: false,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "full-access",
        },
      });
      const created = yield* bot.command({
        type: "createChannel",
        name: "研发组",
        memberIds: ["lead", "dev", "reviewer"],
      });
      const channel = created.channels.find((candidate) => candidate.name === "研发组")!;
      yield* bot.command({
        type: "updateChannel",
        channelId: channel.id,
        autoReplyAssistantId: "lead",
      });

      // Trigger lead in the channel and dispatch a running task to `dev`.
      const leadSnap = yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        text: "派个登录改造任务",
      });
      const leadThread = leadSnap.bindings.find(
        (binding) => binding.channelId === channel.id && binding.assistantId === "lead",
      )!.threadId;
      yield* bot.startTask(leadThread, {
        assistant: "dev",
        title: "登录改造",
        brief: "实现 OAuth 登录",
        say: "已派给开发助手",
      });
      const taskSnap = yield* bot.snapshot;
      const task = taskSnap.tasks.find((candidate) => candidate.title === "登录改造")!;
      expect(task.status).toBe("running");

      // While `dev`'s task is still running, `@reviewer` inside the task topic runs independently.
      yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        thread: task.recordSeq,
        text: "@reviewer 顺便看下安全风险",
      });
      const afterReviewer = yield* waitFor((snapshot) =>
        snapshot.messages.some(
          (message) =>
            message.channelId === channel.id &&
            message.thread === task.recordSeq &&
            message.by === "reviewer" &&
            message.card?.startedAt !== undefined,
        ),
      );
      const reviewerThread = afterReviewer.bindings.find(
        (binding) =>
          binding.channelId === channel.id &&
          binding.thread === task.recordSeq &&
          binding.assistantId === "reviewer",
      )!.threadId;
      expect(reviewerThread).not.toBe(task.threadId);
      expect(afterReviewer.tasks.find((candidate) => candidate.id === task.id)?.status).toBe(
        "running",
      );

      yield* finishTurn(reviewerThread, "第 42 行有空指针风险");
      yield* waitFor((snapshot) =>
        snapshot.messages.some(
          (message) =>
            message.channelId === channel.id &&
            message.thread === task.recordSeq &&
            message.by === "reviewer" &&
            message.card?.state === "done",
        ),
      );

      // Mentioning an assistant outside channel members does NOT pull them in; falls back to the last replying bot (`reviewer`).
      const outsiderAttempt = yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        thread: task.recordSeq,
        text: "@outsider 你也来看看",
      });
      expect(
        outsiderAttempt.messages.some(
          (message) =>
            message.channelId === channel.id &&
            message.thread === task.recordSeq &&
            message.by === "outsider",
        ),
      ).toBe(false);
      yield* waitFor(() => (promptsByThread.get(reviewerThread)?.length ?? 0) >= 2);
      yield* finishTurn(reviewerThread, "我这边补充看完了");
      yield* waitFor(
        (snapshot) =>
          snapshot.messages.filter(
            (message) =>
              message.channelId === channel.id &&
              message.thread === task.recordSeq &&
              message.by === "reviewer" &&
              message.card?.state === "done",
          ).length >= 2,
      );

      // Explicitly `@dev` switches back to task doer (`dev`) and queues behind the running task.
      const queuedForDev = yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        thread: task.recordSeq,
        text: "@dev 顺手把空指针也修了",
        delivery: "queue",
      });
      expect(
        queuedForDev.messages.some(
          (message) =>
            message.channelId === channel.id &&
            message.thread === task.recordSeq &&
            message.by === "dev" &&
            message.card?.queued === true,
        ),
      ).toBe(true);

      // Finish the running task; the queued message for `dev` starts and includes `reviewer`'s unseen reply.
      yield* finishTurn(task.threadId!, "初版登录已完成");
      yield* waitFor(() => (promptsByThread.get(task.threadId!)?.length ?? 0) >= 2);
      const doerFollowUpPrompt = promptsByThread.get(task.threadId!)!.at(-1)!;
      expect(doerFollowUpPrompt).toContain("第 42 行有空指针风险");

      // In a non-task topic inside a channel with `autoReplyAssistantId = lead`:
      // after `@dev` replies, an unmentioned follow-up stays with `dev`, and `@lead` switches back to `lead`.
      const regularRootSnap = yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        text: "讨论发版节奏",
      });
      const regularRoot = regularRootSnap.messages.findLast(
        (message) => message.channelId === channel.id && message.by === "user",
      )!;
      yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        thread: regularRoot.seq,
        text: "@dev 评估下构建耗时",
      });
      const afterDevRegular = yield* waitFor((snapshot) =>
        snapshot.messages.some(
          (message) =>
            message.channelId === channel.id &&
            message.thread === regularRoot.seq &&
            message.by === "dev" &&
            message.card?.startedAt !== undefined,
        ),
      );
      const devRegularThread = afterDevRegular.bindings.find(
        (binding) =>
          binding.channelId === channel.id &&
          binding.thread === regularRoot.seq &&
          binding.assistantId === "dev",
      )!.threadId;
      yield* finishTurn(devRegularThread, "构建大约需要 5 分钟");
      yield* waitFor((snapshot) =>
        snapshot.messages.some(
          (message) =>
            message.channelId === channel.id &&
            message.thread === regularRoot.seq &&
            message.by === "dev" &&
            message.card?.state === "done",
        ),
      );

      yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        thread: regularRoot.seq,
        text: "能再压缩一下构建时间吗",
      });
      yield* waitFor(() => (promptsByThread.get(devRegularThread)?.length ?? 0) >= 2);
      yield* finishTurn(devRegularThread, "开缓存可以压到 2 分钟");
      yield* waitFor(
        (snapshot) =>
          snapshot.messages.filter(
            (message) =>
              message.channelId === channel.id &&
              message.thread === regularRoot.seq &&
              message.by === "dev" &&
              message.card?.state === "done",
          ).length >= 2,
      );

      yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        thread: regularRoot.seq,
        text: "@lead 那定在今晚八点发版吧",
      });
      const afterDefaultAutoReply = yield* waitFor((snapshot) =>
        snapshot.messages.some(
          (message) =>
            message.channelId === channel.id &&
            message.thread === regularRoot.seq &&
            message.by === "lead" &&
            message.card?.startedAt !== undefined,
        ),
      );
      expect(
        afterDefaultAutoReply.messages.some(
          (message) =>
            message.channelId === channel.id &&
            message.thread === regularRoot.seq &&
            message.by === "lead",
        ),
      ).toBe(true);

      const leadRegularThread = afterDefaultAutoReply.bindings.find(
        (binding) =>
          binding.channelId === channel.id &&
          binding.thread === regularRoot.seq &&
          binding.assistantId === "lead",
      )!.threadId;
      yield* finishTurn(leadRegularThread, "好的，今晚八点发版");
      yield* waitFor((snapshot) =>
        snapshot.messages.some(
          (message) =>
            message.channelId === channel.id &&
            message.thread === regularRoot.seq &&
            message.by === "lead" &&
            message.card?.state === "done",
        ),
      );
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          onLaunch: ({ threadId, prompt }) => {
            if (prompt !== undefined) {
              const list = promptsByThread.get(threadId) ?? [];
              list.push(prompt);
              promptsByThread.set(threadId, list);
            }
          },
          sendToThread: ({ threadId, messageId, text }) => {
            const list = promptsByThread.get(threadId) ?? [];
            list.push(text);
            promptsByThread.set(threadId, list);
            const run = makeBotRun(threadId, messageId, "running");
            runsByThread.set(threadId, run);
            return Effect.succeed({
              message: { attachments: [] },
              delivery: "started",
              run,
            } as unknown as ThreadManagementSendResult);
          },
          getThreadRecords: (threadId) => {
            const ans = answersByThread.get(threadId);
            return Effect.succeed({
              turnItems: ans === undefined ? [] : [said(1, ans)],
            } as unknown as OrchestrationV2ThreadProjection);
          },
        }),
      ),
    );
  },
);

it("injects channel notice into public channel persona only, never DM or task sessions", () => {
  const lead: BotAssistant = {
    id: "lead",
    name: "主管",
    tagline: "拆解需求并派活",
    job: "统筹调度",
    canDispatch: true,
    workspaceRoot: "",
    modelSelection: null,
    runtimeMode: "full-access",
  };
  const notice = "## 项目目录\n- `/Volumes/work/t3-mira-bot`";

  const channelPersona = persona({
    assistant: lead,
    assistants: [lead],
    channelName: "研发群",
    channelKind: "channel",
    channelNotice: notice,
  });
  expect(channelPersona).toContain(
    "## Channel Notice (shared rules & context for all assistants in this channel)",
  );
  expect(channelPersona).toContain(notice);

  const dmPersona = persona({
    assistant: lead,
    assistants: [lead],
    channelName: "主管",
    channelKind: "dm",
    channelNotice: notice,
  });
  expect(dmPersona).not.toContain("## Channel Notice");

  const taskPersona = persona({
    assistant: lead,
    assistants: [lead],
    channelName: "研发群",
    channelKind: "channel",
    channelNotice: notice,
    inTask: true,
  });
  expect(taskPersona).not.toContain("## Channel Notice");
});

it.effect(
  "persists channel notice updates, supports supervisor MCP edits, and pushes delta to active channel sessions without injecting into tasks",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const promptsByThread = new Map<string, string[]>();
    const botOriginsByThread = new Map<string, { personaText?: string }>();
    const runsByThread = new Map<string, OrchestrationV2Run>();
    const answersByThread = new Map<string, string>();
    let eventSeq = 0;

    const finishTurn = (threadId: string, answerText: string) =>
      Effect.gen(function* () {
        answersByThread.set(threadId, answerText);
        const tid = ThreadId.make(threadId);
        const run = runsByThread.get(threadId) ?? makeBotRun(tid, MessageId.make("m"), "running");
        const queue = events.get(tid)!;
        eventSeq += 1;
        yield* Queue.offer(queue, {
          sequence: eventSeq,
          commandId: null,
          event: {
            id: EventId.make(`done:${run.id}:${eventSeq}`),
            occurredAt: at,
            threadId: tid,
            type: "run.updated",
            payload: { ...run, status: "completed" },
          },
        });
      });

    return Effect.gen(function* () {
      const bot = yield* Bot;
      const waitFor = (
        predicate: (snapshot: Effect.Success<Bot["Service"]["snapshot"]>) => boolean,
      ) =>
        Effect.gen(function* () {
          const nowSnapshot = yield* bot.snapshot;
          if (predicate(nowSnapshot)) return nowSnapshot;
          return yield* Stream.runHead(bot.streamChanges.pipe(Stream.filter(predicate))).pipe(
            Effect.map(Option.getOrThrow),
          );
        });

      yield* bot.command({
        type: "saveAssistant",
        assistant: {
          id: "dev",
          name: "开发助手",
          tagline: "写代码",
          job: "开发",
          canDispatch: false,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "full-access",
        },
      });
      const created = yield* bot.command({
        type: "createChannel",
        name: "客户端研发群",
        memberIds: ["lead", "dev"],
      });
      const channel = created.channels.find((candidate) => candidate.name === "客户端研发群")!;
      yield* bot.command({
        type: "updateChannel",
        channelId: channel.id,
        autoReplyAssistantId: "lead",
      });

      // Turn 1 before any notice exists.
      const firstSnap = yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        text: "先聊聊需求",
      });
      const leadThread = firstSnap.bindings.find(
        (binding) => binding.channelId === channel.id && binding.assistantId === "lead",
      )!.threadId;
      expect(botOriginsByThread.get(leadThread)?.personaText).not.toContain("## Channel Notice");
      yield* finishTurn(leadThread, "好的，我们开始。");
      yield* waitFor((snap) =>
        snap.messages.some(
          (message) =>
            message.channelId === channel.id &&
            message.by === "lead" &&
            message.card?.state === "done",
        ),
      );

      // User sets the channel notice via updateChannel.
      const withNotice = yield* bot.command({
        type: "updateChannel",
        channelId: channel.id,
        notice: "## 项目目录\n- `/Volumes/work/t3-mira-bot`",
      });
      const updatedChannel = withNotice.channels.find((candidate) => candidate.id === channel.id)!;
      expect(updatedChannel.notice).toBe("## 项目目录\n- `/Volumes/work/t3-mira-bot`");
      expect(updatedChannel.noticeUpdatedBy).toBe("user");
      expect(updatedChannel.noticeUpdatedAt).toBeTruthy();

      // Turn 2 on the existing session receives the updated persona + incremental delta once.
      yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        text: "按群公告准备开工",
      });
      expect(botOriginsByThread.get(leadThread)?.personaText).toContain("## Channel Notice");
      const turn2Prompt = promptsByThread.get(leadThread)?.at(-1) ?? "";
      expect(turn2Prompt).toContain("[Channel notice updated]");
      expect(turn2Prompt).toContain("/Volumes/work/t3-mira-bot");
      yield* finishTurn(leadThread, "收到。");
      yield* waitFor(
        (snap) =>
          snap.messages.filter(
            (message) =>
              message.channelId === channel.id &&
              message.by === "lead" &&
              message.card?.state === "done",
          ).length >= 2,
      );

      // Turn 3 with no notice change does not repeat the notice delta.
      yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        text: "继续下一步",
      });
      const turn3Prompt = promptsByThread.get(leadThread)?.at(-1) ?? "";
      expect(turn3Prompt).not.toContain("[Channel notice updated]");

      // Supervisor updates the notice via MCP tool; dispatched task does NOT get the notice in personaText.
      const mcpReply = yield* bot.updateChannelNoticeFromThread(leadThread, {
        notice: "## 发版规范\n- 提交前跑 `vp run check:changed`",
      });
      expect(mcpReply).toContain("已更新频道「客户端研发群」的群公告");
      const afterMcp = yield* bot.snapshot;
      expect(
        afterMcp.channels.find((candidate) => candidate.id === channel.id)?.noticeUpdatedBy,
      ).toBe("lead");

      yield* bot.startTask(leadThread, {
        assistant: "dev",
        title: "修复样式",
        brief: "在 `/Volumes/work/t3-mira-bot` 下修复抽屉样式",
        say: "已派给开发助手",
      });
      const taskSnap = yield* bot.snapshot;
      const task = taskSnap.tasks.find((candidate) => candidate.title === "修复样式")!;
      expect(botOriginsByThread.get(task.threadId!)?.personaText).not.toContain(
        "## Channel Notice",
      );

      // A task thread can update its owning public channel's notice,
      // while cross-channel updates from a task thread are rejected.
      const otherCreated = yield* bot.command({
        type: "createChannel",
        name: "另一个频道",
        memberIds: ["lead", "dev"],
      });
      const otherChannel = otherCreated.channels.find(
        (candidate) => candidate.name === "另一个频道",
      )!;
      const taskCrossChannelAttempt = yield* bot.updateChannelNoticeFromThread(task.threadId!, {
        channel: otherChannel.id,
        notice: "不应生效",
      });
      expect(taskCrossChannelAttempt).toContain("只能修改所属频道");
      const afterCrossAttempt = yield* bot.snapshot;
      expect(
        afterCrossAttempt.channels.find((candidate) => candidate.id === otherChannel.id)?.notice,
      ).toBeUndefined();

      const taskOwnAttempt = yield* bot.updateChannelNoticeFromThread(task.threadId!, {
        notice: "## 任务补充\n- 样式已修复",
      });
      expect(taskOwnAttempt).toContain("已更新频道「客户端研发群」的群公告");
      const afterTaskOwn = yield* bot.snapshot;
      expect(
        afterTaskOwn.channels.find((candidate) => candidate.id === channel.id)?.noticeUpdatedBy,
      ).toBe("dev");

      // A non-dispatching channel member (`dev`) can also update the channel notice from the channel.
      yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        text: "@开发助手 把构建命令也记进群公告",
      });
      const withDevSnap = yield* bot.snapshot;
      const devChannelThread = withDevSnap.bindings.find(
        (binding) => binding.channelId === channel.id && binding.assistantId === "dev",
      )!.threadId;
      const devReply = yield* bot.updateChannelNoticeFromThread(devChannelThread, {
        notice: "## 构建与验证\n- `vp run check:changed`",
      });
      expect(devReply).toContain("已更新频道「客户端研发群」的群公告");
      const afterDev = yield* bot.snapshot;
      expect(
        afterDev.channels.find((candidate) => candidate.id === channel.id)?.noticeUpdatedBy,
      ).toBe("dev");

      // Clearing the notice via updateChannel removes it.
      const cleared = yield* bot.command({
        type: "updateChannel",
        channelId: channel.id,
        notice: null,
      });
      expect(
        cleared.channels.find((candidate) => candidate.id === channel.id)?.notice,
      ).toBeUndefined();
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          onLaunch: ({ threadId, botOrigin, prompt }) => {
            if (botOrigin !== undefined) {
              botOriginsByThread.set(threadId, botOrigin);
            }
            if (prompt !== undefined) {
              const list = promptsByThread.get(threadId) ?? [];
              list.push(prompt);
              promptsByThread.set(threadId, list);
            }
          },
          dispatch: (command) => {
            if (command.type === "thread.bot-origin.set") {
              botOriginsByThread.set(command.threadId, {
                personaText: command.personaText,
              });
            }
            return Effect.succeed({ sequence: 0, storedEvents: [] });
          },
          sendToThread: ({ threadId, messageId, text }) => {
            const list = promptsByThread.get(threadId) ?? [];
            list.push(text);
            promptsByThread.set(threadId, list);
            const run = makeBotRun(threadId, messageId, "running");
            runsByThread.set(threadId, run);
            return Effect.succeed({
              message: { attachments: [] },
              delivery: "started",
              run,
            } as unknown as ThreadManagementSendResult);
          },
          getThreadRecords: (threadId) => {
            const ans = answersByThread.get(threadId);
            return Effect.succeed({
              turnItems: ans === undefined ? [] : [said(1, ans)],
            } as unknown as OrchestrationV2ThreadProjection);
          },
        }),
      ),
    );
  },
);

it.effect(
  "hands off work inside a matter via chat_mention without creating a new task and refuses chat_start_task from inside the matter",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const answersByThread = new Map<string, string>();
    const promptsByThread = new Map<string, string[]>();

    return Effect.gen(function* () {
      const bot = yield* Bot;
      const withDm = yield* bot.command({ type: "openDm", assistantId: "lead" });
      const leadDm = withDm.channels.find((c) => c.kind === "dm" && c.assistantId === "lead")!;

      yield* bot.command({
        type: "saveAssistant",
        assistant: {
          id: "qa",
          name: "测试助手",
          job: "质量测试",
          tagline: "负责验证与回归",
          canDispatch: false,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "full-access",
        },
      });

      // 1. User talks to lead in DM; lead dispatches a handoff task to dev.
      const afterPost = yield* bot.command({
        type: "postMessage",
        channelId: leadDm.id,
        text: "做一个新年快乐网页",
      });
      const leadBinding = afterPost.bindings.find(
        (b) => b.channelId === leadDm.id && b.assistantId === "lead",
      )!;
      answersByThread.set(leadBinding.threadId, "已安排开发助手处理。");

      yield* bot.startTask(leadBinding.threadId, {
        assistant: "dev",
        title: "制作新年快乐网页",
        brief: "做一个新年快乐网页，完成后请 @测试助手 验证",
        say: "交给开发助手",
        mode: "handoff",
      });

      const afterDispatch = yield* bot.snapshot;
      const task = afterDispatch.tasks.find((t) => t.title === "制作新年快乐网页")!;
      const taskThreadId = task.threadId!;

      // Complete lead's dispatch turn.
      yield* Queue.offer(events.get(ThreadId.make(leadBinding.threadId))!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("lead-dispatch-done"),
          occurredAt: at,
          threadId: ThreadId.make(leadBinding.threadId),
          type: "run.updated",
          payload: makeBotRun(
            ThreadId.make(leadBinding.threadId),
            MessageId.make("unused"),
            "completed",
          ),
        },
      });

      // 2. Inside the matter, dev calling chat_start_task is refused.
      const refusedFromDoer = yield* bot.startTask(taskThreadId, {
        assistant: "qa",
        title: "不要新建事项",
        brief: "验证网页",
        say: "交给测试",
        mode: "handoff",
      });
      expect(refusedFromDoer).toContain("不要通过 chat_start_task 新建事项");

      // 3. Dev completes its turn and calls chat_mention to wake 测试助手 inside the same matter.
      const devMentionRes = yield* bot.mentionAssistant(taskThreadId, {
        assistant: "qa",
        text: "网页已写好，请帮忙验证一下页面效果。",
      });
      expect(devMentionRes).toContain("已通知 测试助手（qa）");
      answersByThread.set(taskThreadId, "网页已写好，已通知测试助手验证。");
      yield* Queue.offer(events.get(ThreadId.make(taskThreadId))!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("dev-done-1"),
          occurredAt: at,
          threadId: ThreadId.make(taskThreadId),
          type: "run.updated",
          payload: makeBotRun(ThreadId.make(taskThreadId), MessageId.make("unused"), "completed"),
        },
      });

      const waitSnapshot = (predicate: (s: typeof afterPost) => boolean) =>
        Stream.concat(Stream.fromEffect(bot.snapshot), bot.streamChanges).pipe(
          Stream.filter(predicate),
          Stream.runHead,
          Effect.map(Option.getOrThrow),
        );

      // QA should automatically get a topic binding inside the SAME matter without creating a new task.
      const afterQaStarted = yield* waitSnapshot((s) =>
        s.bindings.some(
          (b) => b.channelId === leadDm.id && b.assistantId === "qa" && b.thread === task.recordSeq,
        ),
      );
      expect(afterQaStarted.tasks).toHaveLength(1);
      expect(afterQaStarted.tasks[0]!.archived).not.toBe(true);
      const qaTopicBinding = afterQaStarted.bindings.find(
        (b) => b.channelId === leadDm.id && b.assistantId === "qa" && b.thread === task.recordSeq,
      )!;
      expect(qaTopicBinding.threadId).not.toBe(taskThreadId);

      // 4. Guest bot (qa) calling chat_start_task from inside the matter is also refused.
      const refusedFromGuest = yield* bot.startTask(qaTopicBinding.threadId, {
        assistant: "dev",
        title: "不要新建事项2",
        brief: "修复按钮",
        say: "交给开发",
      });
      expect(refusedFromGuest).toContain("不要通过 chat_start_task 新建事项");

      // 5. QA calls chat_mention to wake 开发助手 back inside the same matter.
      const qaMentionRes = yield* bot.mentionAssistant(qaTopicBinding.threadId, {
        assistant: "dev",
        text: "验证发现按钮偏移，请修复一下。",
      });
      expect(qaMentionRes).toContain("已通知 开发助手（dev）");
      answersByThread.set(qaTopicBinding.threadId, "验证发现按钮偏移，已通知开发助手修复。");
      yield* Queue.offer(events.get(ThreadId.make(qaTopicBinding.threadId))!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("qa-done-1"),
          occurredAt: at,
          threadId: ThreadId.make(qaTopicBinding.threadId),
          type: "run.updated",
          payload: makeBotRun(
            ThreadId.make(qaTopicBinding.threadId),
            MessageId.make("unused"),
            "completed",
          ),
        },
      });

      // Dev should be woken in its existing taskThreadId with QA's @mention prompt.
      yield* waitSnapshot(() => (promptsByThread.get(taskThreadId)?.length ?? 0) >= 2);
      const devFollowUpPrompt = promptsByThread.get(taskThreadId)!.at(-1)!;
      expect(devFollowUpPrompt).toContain(
        '测试助手 mentioned you in the topic for task "制作新年快乐网页"',
      );
      expect(devFollowUpPrompt).toContain("验证发现按钮偏移");

      // Still only the single original task exists.
      const finalSnap = yield* bot.snapshot;
      expect(finalSnap.tasks).toHaveLength(1);
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          onLaunch: ({ threadId, prompt }) => {
            if (prompt !== undefined) {
              const list = promptsByThread.get(threadId) ?? [];
              list.push(prompt);
              promptsByThread.set(threadId, list);
            }
          },
          sendToThread: ({ threadId, messageId, text }) => {
            const list = promptsByThread.get(threadId) ?? [];
            list.push(text);
            promptsByThread.set(threadId, list);
            return Effect.succeed({
              message: { attachments: [] },
              delivery: "started",
              run: makeBotRun(threadId, messageId, "running"),
            } as unknown as ThreadManagementSendResult);
          },
          getThreadRecords: (threadId) => {
            const ans = answersByThread.get(threadId);
            return Effect.succeed({
              turnItems: ans === undefined ? [] : [said(1, ans)],
            } as unknown as OrchestrationV2ThreadProjection);
          },
        }),
      ),
    );
  },
);

it.effect(
  "mentioning a guest assistant in a topic puts the topic root in background history instead of quoting it above the user's words",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const promptsByThread = new Map<string, string[]>();
    const answersByThread = new Map<string, string>();

    return Effect.gen(function* () {
      const bot = yield* Bot;
      const initial = yield* bot.snapshot;
      const waitSnapshot = (predicate: (s: typeof initial) => boolean) =>
        Stream.concat(Stream.fromEffect(bot.snapshot), bot.streamChanges).pipe(
          Stream.filter(predicate),
          Stream.runHead,
          Effect.map(Option.getOrThrow),
        );
      const lobby = initial.channels.find((c) => c.kind === "channel")!;
      const supervisor = initial.assistants.find((a) => a.canDispatch)!;
      const guest = initial.assistants.find((a) => !a.canDispatch)!;

      // Create a multiline root message in the main timeline.
      const rootSnap = yield* bot.command({
        type: "postMessage",
        channelId: lobby.id,
        text: `@${supervisor.name} 小游戏网页已经派给开发助手了。\n\n目前要求是：单文件 game.html。\n\n刚才我检查了一下，还没生成。`,
      });
      const rootSeq = rootSnap.messages.findLast((m) => m.by === "user")!.seq;

      // Inside that topic, @mention a guest assistant without explicitly quoting the root message.
      yield* bot.command({
        type: "postMessage",
        channelId: lobby.id,
        thread: rootSeq,
        text: `@${guest.name} 你好`,
      });
      const afterFirst = yield* waitSnapshot((s) => {
        const binding = s.bindings.find(
          (b) => b.channelId === lobby.id && b.assistantId === guest.id && b.thread === rootSeq,
        );
        return binding !== undefined && (promptsByThread.get(binding.threadId)?.length ?? 0) >= 1;
      });
      const guestBinding = afterFirst.bindings.find(
        (b) => b.channelId === lobby.id && b.assistantId === guest.id && b.thread === rootSeq,
      )!;
      const firstPrompt = promptsByThread.get(guestBinding.threadId)![0]!;
      expect(firstPrompt.startsWith(`@${guest.name} 你好`)).toBe(true);
      expect(firstPrompt).not.toContain("> 引用");
      expect(firstPrompt).toContain("<quoted_room_history>");
      expect(firstPrompt).toContain(`#${rootSeq}`);
      expect(firstPrompt).toContain("目前要求是：单文件 game.html。");

      // Complete turn 1 for guest assistant.
      answersByThread.set(guestBinding.threadId, "你好，请问需要帮什么忙？");
      yield* Queue.offer(events.get(ThreadId.make(guestBinding.threadId))!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("guest-topic-done-1"),
          occurredAt: at,
          threadId: ThreadId.make(guestBinding.threadId),
          type: "run.updated",
          payload: makeBotRun(
            ThreadId.make(guestBinding.threadId),
            MessageId.make("unused"),
            "completed",
          ),
        },
      });
      yield* waitSnapshot((s) =>
        s.messages.some(
          (m) =>
            m.thread === rootSeq &&
            m.by === guest.id &&
            m.text.includes("你好，请问需要帮什么忙？"),
        ),
      );

      // Turn 2 in the same topic: root message is not repeated as a quote or history.
      yield* bot.command({
        type: "postMessage",
        channelId: lobby.id,
        thread: rootSeq,
        text: `@${guest.name} 看看当前磁盘空间`,
      });
      yield* waitSnapshot(() => (promptsByThread.get(guestBinding.threadId)?.length ?? 0) >= 2);
      const secondPrompt = promptsByThread.get(guestBinding.threadId)![1]!;
      expect(secondPrompt.startsWith(`@${guest.name} 看看当前磁盘空间`)).toBe(true);
      expect(secondPrompt).not.toContain("> 引用");
      expect(secondPrompt).not.toContain("目前要求是：单文件 game.html。");
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          onLaunch: ({ threadId, prompt }) => {
            if (prompt !== undefined) {
              const list = promptsByThread.get(threadId) ?? [];
              list.push(prompt);
              promptsByThread.set(threadId, list);
            }
          },
          sendToThread: ({ threadId, messageId, text }) => {
            const list = promptsByThread.get(threadId) ?? [];
            list.push(text);
            promptsByThread.set(threadId, list);
            return Effect.succeed({
              message: { attachments: [] },
              delivery: "started",
              run: makeBotRun(threadId, messageId, "running"),
            } as unknown as ThreadManagementSendResult);
          },
          getThreadRecords: (threadId) => {
            const ans = answersByThread.get(threadId);
            return Effect.succeed({
              turnItems: ans === undefined ? [] : [said(1, ans)],
            } as unknown as OrchestrationV2ThreadProjection);
          },
        }),
      ),
    );
  },
);

it("extractTextTopicRefs matches explicit topic mentions, task ids, and topic seq refs without false positives", () => {
  const iso = DateTime.formatIso(DateTime.makeUnsafe(1_700_000_000_000));
  const state = {
    channels: [
      { id: "ch-main", name: "大厅", kind: "channel" as const, createdAt: iso },
      { id: "ch-dev", name: "开发", kind: "channel" as const, createdAt: iso },
    ],
    tasks: [
      {
        id: "t-a1b2c3d4",
        title: "主播列表默认排序逻辑",
        brief: "梳理排序逻辑",
        requesterId: "lead",
        doerId: "dev",
        channelId: "ch-main",
        requestSeq: 1,
        recordSeq: 12,
        threadId: "bot:task:t-a1b2c3d4",
        projectId: "proj-1",
        status: "running" as const,
        createdAt: iso,
      },
      {
        id: "t-deadbeef",
        title: "重构构建脚本",
        brief: "优化构建",
        requesterId: "lead",
        doerId: "dev",
        channelId: "ch-dev",
        requestSeq: 3,
        recordSeq: 20,
        threadId: "bot:task:t-deadbeef",
        projectId: "proj-1",
        status: "done" as const,
        createdAt: iso,
      },
    ],
    messages: [
      {
        seq: 12,
        channelId: "ch-main",
        by: "lead",
        text: "开始梳理排序逻辑",
        mentions: [],
        createdAt: iso,
      },
      {
        seq: 21,
        channelId: "ch-dev",
        by: "dev",
        thread: 20,
        text: "脚本优化完成",
        mentions: [],
        createdAt: iso,
      },
      {
        seq: 42,
        channelId: "ch-main",
        by: "user",
        text: "普通闲聊消息",
        mentions: [],
        createdAt: iso,
      },
    ],
  };

  expect(
    extractTextTopicRefs(
      state,
      "ch-main",
      "已同步到 @话题[主播列表默认排序逻辑]（t-a1b2c3d4，话题 #12），另见 ch-dev#21。PR #42 不应被误识别。",
    ),
  ).toEqual([
    {
      channelId: "ch-main",
      recordSeq: 12,
      title: "主播列表默认排序逻辑",
      taskId: "t-a1b2c3d4",
    },
    {
      channelId: "ch-dev",
      recordSeq: 20,
      title: "重构构建脚本",
      taskId: "t-deadbeef",
    },
  ]);

  expect(extractTextTopicRefs(state, "ch-main", "话题 #42 和 PR #12 都不应匹配")).toEqual([]);
});

it.effect(
  "attaches topicRefs on supervisor answers when tellTask or startTask(topic) reuses an existing topic",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const answersByThread = new Map<string, string>();

    return Effect.gen(function* () {
      const bot = yield* Bot;
      const waitFor = (
        predicate: (snapshot: Effect.Success<Bot["Service"]["snapshot"]>) => boolean,
      ) =>
        Effect.gen(function* () {
          const nowSnapshot = yield* bot.snapshot;
          if (predicate(nowSnapshot)) return nowSnapshot;
          return yield* Stream.runHead(bot.streamChanges.pipe(Stream.filter(predicate))).pipe(
            Effect.map(Option.getOrThrow),
          );
        });

      const snap0 = yield* bot.snapshot;
      const lobby = snap0.channels.find((c) => c.kind !== "dm")!;
      const lead = snap0.assistants.find((a) => a.canDispatch)!;

      // Turn 1: lead opens a collaborative topic.
      const snap1 = yield* bot.command({
        type: "postMessage",
        channelId: lobby.id,
        text: `@${lead.name} 帮我梳理主播列表默认排序逻辑`,
      });
      const leadThread = snap1.bindings.find(
        (b) => b.channelId === lobby.id && b.assistantId === lead.id && b.thread === undefined,
      )!.threadId;

      yield* bot.startTask(leadThread, {
        title: "主播列表默认排序逻辑",
        brief: "梳理默认排序逻辑",
        say: "已安排梳理排序逻辑",
        mode: "collaborate",
      });
      const task1 = (yield* bot.snapshot).tasks[0]!;
      const topicSeq = task1.recordSeq;

      answersByThread.set(leadThread, "已安排开始梳理。");
      yield* Queue.offer(events.get(ThreadId.make(leadThread))!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("topic-refs-lead-done-1"),
          occurredAt: at,
          threadId: ThreadId.make(leadThread),
          type: "run.updated",
          payload: makeBotRun(ThreadId.make(leadThread), MessageId.make("m1"), "completed"),
        },
      });
      const afterLead1 = yield* waitFor((s) =>
        s.messages.some((m) => m.seq === topicSeq && m.card?.state === "done"),
      );
      expect(afterLead1.messages.find((m) => m.seq === topicSeq)?.topicRefs).toBeUndefined();
      yield* Effect.yieldNow;

      // Turn 2: user adds requirements in lobby; lead calls tellTask on task1.
      const snap2 = yield* bot.command({
        type: "postMessage",
        channelId: lobby.id,
        text: `@${lead.name} 补充一下差值相同的按本月营收倒排`,
      });
      const leadCard2 = snap2.messages.findLast(
        (m) => m.thread === undefined && m.by === lead.id && m.card?.state === "working",
      );
      expect(leadCard2).toBeDefined();
      const tellReply = yield* bot.tellTask(leadThread, task1.id, "差值相同的按本月营收倒排");
      expect(tellReply).toContain("已经转给");

      answersByThread.set(leadThread, "排序逻辑已补充给原任务继续梳理。");
      yield* Queue.offer(events.get(ThreadId.make(leadThread))!, {
        sequence: 2,
        commandId: null,
        event: {
          id: EventId.make("topic-refs-lead-done-2"),
          occurredAt: at,
          threadId: ThreadId.make(leadThread),
          type: "run.updated",
          payload: makeBotRun(ThreadId.make(leadThread), MessageId.make("m2"), "completed"),
        },
      });
      const afterLead2 = yield* waitFor((s) =>
        s.messages.some((m) => m.seq === leadCard2!.seq && m.card?.state === "done"),
      );
      const tellAnswer = afterLead2.messages.find((m) => m.seq === leadCard2!.seq)!;
      expect(tellAnswer.text).toBe("排序逻辑已补充给原任务继续梳理。");
      expect(tellAnswer.topicRefs).toEqual([
        {
          channelId: lobby.id,
          recordSeq: topicSeq,
          title: "主播列表默认排序逻辑",
          taskId: task1.id,
        },
      ]);
      yield* Effect.yieldNow;

      // Turn 3: user asks for follow-up task; same assistant in the same topic is refused,
      // while a different assistant can join the existing topic `#topicSeq`.
      yield* bot.command({
        type: "saveAssistant",
        assistant: {
          id: "qa",
          name: "测试助手",
          tagline: "边界校验与测试",
          job: "负责边界校验与测试",
          canDispatch: false,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "full-access",
        },
      });
      const snap3 = yield* bot.command({
        type: "postMessage",
        channelId: lobby.id,
        text: `@${lead.name} 顺便再派个校验任务到刚才那个话题`,
      });
      const leadCard3 = snap3.messages.findLast(
        (m) => m.thread === undefined && m.by === lead.id && m.card?.state === "working",
      )!;
      const refusedSameAssistant = yield* bot.startTask(leadThread, {
        assistant: task1.doerId,
        title: "校验排序边界 case",
        brief: "补充边界校验",
        say: "已并入原话题补充校验",
        topic: `#${topicSeq}`,
        mode: "handoff",
      });
      expect(refusedSameAssistant).toContain("必须复用原任务会话");
      expect(refusedSameAssistant).toContain(`chat_tell_task(task: "${task1.id}"`);

      const acceptedOtherAssistant = yield* bot.startTask(leadThread, {
        assistant: "qa",
        title: "校验排序边界 case",
        brief: "补充边界校验",
        say: "已并入原话题补充校验",
        topic: `#${topicSeq}`,
        mode: "handoff",
      });
      expect(acceptedOtherAssistant).toContain("已经派给测试助手");
      answersByThread.set(leadThread, "已并入原话题安排边界校验。");
      yield* Queue.offer(events.get(ThreadId.make(leadThread))!, {
        sequence: 3,
        commandId: null,
        event: {
          id: EventId.make("topic-refs-lead-done-3"),
          occurredAt: at,
          threadId: ThreadId.make(leadThread),
          type: "run.updated",
          payload: makeBotRun(ThreadId.make(leadThread), MessageId.make("m3"), "completed"),
        },
      });
      const afterLead3 = yield* waitFor((s) =>
        s.messages.some((m) => m.seq === leadCard3.seq && m.card?.state === "done"),
      );
      const reuseAnswer = afterLead3.messages.find((m) => m.seq === leadCard3.seq)!;
      expect(reuseAnswer.text).toBe("已并入原话题安排边界校验。");
      expect(reuseAnswer.topicRefs).toHaveLength(1);
      expect(reuseAnswer.topicRefs?.[0]?.channelId).toBe(lobby.id);
      expect(reuseAnswer.topicRefs?.[0]?.recordSeq).toBe(topicSeq);
      expect(reuseAnswer.topicRefs?.[0]?.title).toBe("主播列表默认排序逻辑");
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          getThreadRecords: (threadId) => {
            const ans = answersByThread.get(threadId);
            return Effect.succeed({
              turnItems: ans === undefined ? [] : [said(1, ans)],
            } as unknown as OrchestrationV2ThreadProjection);
          },
        }),
      ),
    );
  },
);

it.effect(
  "enforces one task session per assistant per topic and supports chat_tell_task by topic number",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const answersByThread = new Map<string, string>();
    return Effect.gen(function* () {
      const bot = yield* Bot;
      yield* bot.command({
        type: "saveAssistant",
        assistant: {
          id: "qa",
          name: "测试助手",
          tagline: "回归测试",
          job: "负责回归测试",
          canDispatch: false,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "full-access",
        },
      });
      const snap0 = yield* bot.snapshot;
      const lobby = snap0.channels.find((c) => c.kind !== "dm")!;
      const lead = snap0.assistants.find((a) => a.canDispatch)!;

      const snap1 = yield* bot.command({
        type: "postMessage",
        channelId: lobby.id,
        text: `@${lead.name} 先出技术方案`,
      });
      const leadThread = snap1.bindings.find(
        (b) => b.channelId === lobby.id && b.assistantId === lead.id && b.thread === undefined,
      )!.threadId;

      yield* bot.startTask(leadThread, {
        assistant: "dev",
        title: "输出技术方案",
        brief: "输出 Arena search IDL 技术方案",
        say: "交给开发出技术方案",
        mode: "collaborate",
      });
      const task1 = (yield* bot.snapshot).tasks[0]!;
      const topicSeq = task1.recordSeq;

      // Same-turn second dispatch for the same assistant without `topic` opens its own independent topic.
      yield* bot.startTask(leadThread, {
        assistant: "dev",
        title: "独立排查另一个问题",
        brief: "排查缓存命中率",
        say: "另开话题交给开发排查",
        mode: "collaborate",
      });
      const afterIndependent = yield* bot.snapshot;
      const taskIndependent = afterIndependent.tasks.find((t) => t.title === "独立排查另一个问题")!;
      expect(taskIndependent.recordSeq).not.toBe(topicSeq);

      // Explicitly passing `topic` for the same assistant who already has a session there is refused.
      const refused = yield* bot.startTask(leadThread, {
        assistant: "dev",
        title: "并行落地 Arena search IDL 字段",
        brief: "实现 IDL 改动",
        say: "继续交给开发实现",
        topic: `#${topicSeq}`,
        mode: "handoff",
      });
      expect(refused).toContain("必须复用原任务会话");
      expect(refused).toContain(`chat_tell_task(task: "${task1.id}"`);
      expect((yield* bot.snapshot).tasks.filter((t) => t.recordSeq === topicSeq)).toHaveLength(1);

      // `chat_tell_task` accepts `#topicSeq` when unambiguous and continues the existing task session.
      const tellByTopic = yield* bot.tellTask(
        leadThread,
        `#${topicSeq}`,
        "按方案直接落地 IDL 字段",
      );
      expect(tellByTopic).toContain("已经转给开发助手");
      expect((yield* bot.snapshot).tasks.filter((t) => t.recordSeq === topicSeq)).toHaveLength(1);

      // A different assistant without a session in `#topicSeq` can join it.
      const qaJoin = yield* bot.startTask(leadThread, {
        assistant: "qa",
        title: "验证 IDL 改动",
        brief: "回归验证",
        say: "交给测试验证",
        topic: `#${topicSeq}`,
        mode: "handoff",
      });
      expect(qaJoin).toContain("已经派给测试助手");
      expect((yield* bot.snapshot).tasks.filter((t) => t.recordSeq === topicSeq)).toHaveLength(2);

      // When multiple open tasks exist in `#topicSeq`, `chat_tell_task("#topicSeq")` asks for an exact task id.
      const ambiguousTell = yield* bot.tellTask(leadThread, `#${topicSeq}`, "补充说明");
      expect(ambiguousTell).toContain("有多个未收尾任务");
      expect(ambiguousTell).toContain(task1.id);
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          getThreadRecords: (threadId) => {
            const ans = answersByThread.get(threadId);
            return Effect.succeed({
              turnItems: ans === undefined ? [] : [said(1, ans)],
            } as unknown as OrchestrationV2ThreadProjection);
          },
        }),
      ),
    );
  },
);

it("buildAssistantIntroMessages formats greeting and self-introduction for full and minimal profiles", () => {
  const full = buildAssistantIntroMessages({
    id: "coder",
    name: "开发助手",
    tagline: "代码开发与调试",
    job: "负责功能开发、重构与缺陷排查",
    ways: ["先复现问题再给根因", "小步提交、可回溯"],
    rules: ["涉及删除数据前先确认"],
    needs: "目标仓库、分支和改动范围",
    canDispatch: true,
    workspaceRoot: "",
    modelSelection: null,
    runtimeMode: "full-access",
  });
  expect(full).toHaveLength(2);
  expect(full[0]).toBe("哈喽，我是开发助手，负责代码开发与调试，幸会幸会~");
  expect(full[1]).toContain("我负责功能开发、重构与缺陷排查。");
  expect(full[1]).toContain("平时我会按这些做法推进：先复现问题再给根因；小步提交、可回溯。");
  expect(full[1]).toContain("开工前如果需要，我会先确认：目标仓库、分支和改动范围。");
  expect(full[1]).toContain("我也会守好这些规矩：涉及删除数据前先确认。");
  expect(full[1]).toContain("拆成任务派给合适的助手");
  expect(full[1]).toContain("你可以随时点开顶部我的名字");

  const minimal = buildAssistantIntroMessages({
    id: "helper",
    name: "产品助理",
    tagline: "",
    job: "",
    canDispatch: false,
    workspaceRoot: "",
    modelSelection: null,
    runtimeMode: "full-access",
  });
  expect(minimal).toHaveLength(2);
  expect(minimal[0]).toBe("哈喽，我是产品助理，刚加入空间，幸会幸会~");
  expect(minimal[1]).toContain("直接把需求、问题或相关上下文发给我就行");
  expect(minimal[1]).not.toContain("拆成任务派给合适的助手");

  const secondPerson = buildAssistantIntroMessages({
    id: "pm",
    name: "项目总管",
    tagline: "你的项目协调员",
    job: "你是项目总管，负责跟进进度。",
    canDispatch: false,
    workspaceRoot: "",
    modelSelection: null,
    runtimeMode: "full-access",
  });
  expect(secondPerson[0]).toBe("哈喽，我是项目总管，你的项目协调员，幸会幸会~");
  expect(secondPerson[1]).toContain("我是项目总管，负责跟进进度。");
});

it.effect("posts a DM self-introduction once when a new assistant is created", () => {
  const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
  return Effect.gen(function* () {
    const bot = yield* Bot;
    const created = yield* bot.command({
      type: "saveAssistant",
      assistant: {
        id: "qa-bot",
        name: "测试助手",
        tagline: "自动化测试与回归",
        job: "负责编写和执行回归测试",
        ways: ["优先覆盖核心路径"],
        canDispatch: false,
        workspaceRoot: "",
        modelSelection: null,
        runtimeMode: "full-access",
      },
    });
    const dm = created.channels.find(
      (channel) => channel.kind === "dm" && channel.assistantId === "qa-bot",
    );
    expect(dm).toBeDefined();
    const introMessages = created.messages.filter((message) => message.channelId === dm!.id);
    expect(introMessages).toHaveLength(2);
    expect(introMessages.every((message) => message.by === "qa-bot")).toBe(true);
    expect(introMessages.every((message) => message.card === undefined)).toBe(true);
    expect(introMessages[0]!.text).toContain("哈喽，我是测试助手，负责自动化测试与回归");
    expect(introMessages[1]!.text).toContain("我负责编写和执行回归测试");

    // Updating the existing assistant or reopening its DM must not duplicate the self-introduction.
    const updated = yield* bot.command({
      type: "saveAssistant",
      assistant: {
        id: "qa-bot",
        name: "测试助手",
        tagline: "自动化测试与回归",
        job: "负责编写和执行回归测试以及性能压测",
        canDispatch: false,
        workspaceRoot: "",
        modelSelection: null,
        runtimeMode: "full-access",
      },
    });
    expect(updated.messages.filter((message) => message.channelId === dm!.id)).toHaveLength(2);

    const reopened = yield* bot.command({ type: "openDm", assistantId: "qa-bot" });
    expect(reopened.messages.filter((message) => message.channelId === dm!.id)).toHaveLength(2);
  }).pipe(Effect.provide(makeBotTestLayer(events)));
});

it.effect("persists topic subscriptions and auto-subscribes when replying in a topic", () => {
  const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
  return Effect.gen(function* () {
    const bot = yield* Bot;
    const initial = yield* bot.snapshot;
    const lobby = initial.channels.find((channel) => channel.kind === "channel")!;

    const posted = yield* bot.command({
      type: "postMessage",
      channelId: lobby.id,
      text: "主消息作为话题起点",
    });
    const rootSeq = posted.messages.findLast(
      (message) => message.channelId === lobby.id && message.by === "user",
    )!.seq;
    const key = `${lobby.id}:${rootSeq}`;

    const unsubscribed = yield* bot.command({
      type: "setTopicSubscription",
      channelId: lobby.id,
      thread: rootSeq,
      subscribed: false,
    });
    expect(unsubscribed.topicSubscriptions?.[key]).toBe(false);

    const resubscribedByReply = yield* bot.command({
      type: "postMessage",
      channelId: lobby.id,
      thread: rootSeq,
      text: "我来回复一下这个话题",
    });
    expect(resubscribedByReply.topicSubscriptions?.[key]).toBe(true);
  }).pipe(Effect.provide(makeBotTestLayer(events)));
});

it.effect(
  "archives and reopens user-initiated plain topics, reopens on new reply, and rejects in-progress topics",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    return Effect.gen(function* () {
      const bot = yield* Bot;
      const initial = yield* bot.snapshot;
      const lobby = initial.channels.find((channel) => channel.kind === "channel")!;

      const posted = yield* bot.command({
        type: "postMessage",
        channelId: lobby.id,
        text: "我自己发起的普通话题",
      });
      const rootSeq = posted.messages.findLast(
        (message) => message.channelId === lobby.id && message.by === "user",
      )!.seq;
      const key = `${lobby.id}:${rootSeq}`;

      // Archive the plain topic even though it has no tasks.
      const archived = yield* bot.command({
        type: "archiveTopic",
        channelId: lobby.id,
        thread: rootSeq,
        archived: true,
      });
      expect(archived.archivedTopics?.[key]).toBe(true);

      // Explicit reopen clears archivedTopics.
      const reopened = yield* bot.command({
        type: "archiveTopic",
        channelId: lobby.id,
        thread: rootSeq,
        archived: false,
      });
      expect(reopened.archivedTopics?.[key]).toBeUndefined();

      // Archive again, then post a new reply — topic auto-reopens.
      yield* bot.command({
        type: "archiveTopic",
        channelId: lobby.id,
        thread: rootSeq,
        archived: true,
      });
      const replied = yield* bot.command({
        type: "postMessage",
        channelId: lobby.id,
        thread: rootSeq,
        text: "补充一条新消息",
      });
      expect(replied.archivedTopics?.[key]).toBeUndefined();

      // Start an active reply inside the topic -> archiveTopic must reject while in progress.
      yield* bot.command({
        type: "postMessage",
        channelId: lobby.id,
        thread: rootSeq,
        text: "@主管 帮忙看一下这个话题",
      });
      const blocked = yield* Effect.flip(
        bot.command({
          type: "archiveTopic",
          channelId: lobby.id,
          thread: rootSeq,
          archived: true,
        }),
      );
      expect(blocked.message).toContain("进行中");
    }).pipe(Effect.provide(makeBotTestLayer(events)));
  },
);

it.effect(
  "posts the supervisor wake-up summary only on the main timeline without mirroring it into the topic",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const promptsByThread = new Map<string, string[]>();
    const summaryText = "结论：统一主播列表 IDL 草案已完成，静态校验通过。";
    return Effect.gen(function* () {
      const bot = yield* Bot;
      const initial = yield* bot.snapshot;
      const lobby = initial.channels.find((channel) => channel.kind === "channel")!;

      const started = yield* bot.command({
        type: "postMessage",
        channelId: lobby.id,
        text: "@主管 按 PRD 字段结构起草统一主播列表 IDL",
      });
      const leadBinding = started.bindings.find(
        (binding) => binding.channelId === lobby.id && binding.assistantId === "lead",
      )!;
      const leadThread = ThreadId.make(leadBinding.threadId);

      yield* bot.startTask(leadBinding.threadId, {
        assistant: "dev",
        title: "按 PRD 字段结构起草统一主播列表 IDL",
        brief: "起草 IDL 并静态校验",
        say: "已派给开发助手处理",
        mode: "collaborate",
      });

      yield* Queue.offer(events.get(leadThread)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("lead-dispatch-done"),
          occurredAt: at,
          threadId: leadThread,
          type: "run.updated",
          payload: makeBotRun(leadThread, MessageId.make("unused"), "completed"),
        },
      });

      const afterDispatch = yield* bot.snapshot;
      const devTask = afterDispatch.tasks.find(
        (task) => task.title === "按 PRD 字段结构起草统一主播列表 IDL",
      )!;
      const devThread = ThreadId.make(devTask.threadId!);

      yield* Queue.offer(events.get(devThread)!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("dev-task-done"),
          occurredAt: at,
          threadId: devThread,
          type: "run.updated",
          payload: makeBotRun(devThread, MessageId.make("unused"), "completed"),
        },
      });
      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((snapshot) =>
            snapshot.tasks.some(
              (task) =>
                task.id === devTask.id && task.status === "done" && task.endedAt !== undefined,
            ),
          ),
        ),
      );
      yield* TestClock.adjust("300 millis");

      yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter(
            (snapshot) =>
              (promptsByThread.get(leadBinding.threadId)?.length ?? 0) >= 2 &&
              snapshot.messages.some(
                (message) =>
                  message.channelId === lobby.id &&
                  message.thread === undefined &&
                  message.by === "lead" &&
                  message.card?.kind === "answer" &&
                  message.card.state === "working",
              ),
          ),
        ),
      );
      yield* Effect.yieldNow;

      yield* Queue.offer(events.get(leadThread)!, {
        sequence: 2,
        commandId: null,
        event: {
          id: EventId.make("lead-wake-done"),
          occurredAt: at,
          threadId: leadThread,
          type: "run.updated",
          payload: makeBotRun(leadThread, MessageId.make("unused"), "completed"),
        },
      });

      const afterWake = yield* Stream.runHead(
        bot.streamChanges.pipe(
          Stream.filter((snapshot) =>
            snapshot.messages.some(
              (message) =>
                message.channelId === lobby.id &&
                message.thread === undefined &&
                message.by === "lead" &&
                message.text === summaryText &&
                message.card?.state === "done",
            ),
          ),
        ),
      );
      const finalState = afterWake._tag === "Some" ? afterWake.value : yield* bot.snapshot;

      const mainSummaries = finalState.messages.filter(
        (message) =>
          message.channelId === lobby.id &&
          message.thread === undefined &&
          message.by === "lead" &&
          message.text === summaryText,
      );
      expect(mainSummaries).toHaveLength(1);
      expect(mainSummaries[0]!.replyTo).toBe(devTask.recordSeq);
      expect(mainSummaries[0]!.topicRefs?.[0]?.recordSeq).toBe(devTask.recordSeq);

      const topicMirrors = finalState.messages.filter(
        (message) =>
          message.channelId === lobby.id &&
          message.thread === devTask.recordSeq &&
          message.by === "lead" &&
          message.text === summaryText,
      );
      expect(topicMirrors).toHaveLength(0);
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          sendToThread: ({ threadId, messageId, text }) => {
            const list = promptsByThread.get(threadId) ?? [];
            list.push(text);
            promptsByThread.set(threadId, list);
            return Effect.succeed({
              message: { attachments: [] },
              delivery: "started",
              run: makeBotRun(threadId, messageId, "running"),
            } as unknown as ThreadManagementSendResult);
          },
          getThreadRecords: (threadId) =>
            Effect.succeed({
              turnItems:
                (promptsByThread.get(threadId)?.length ?? 0) >= 2 ? [said(1, summaryText)] : [],
            } as unknown as OrchestrationV2ThreadProjection),
        }),
      ),
    );
  },
);

it.effect(
  "adapts chat_start_task inside a task topic for supervisors to pull new collaborators without creating new tasks",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const promptsByThread = new Map<string, string[]>();

    return Effect.gen(function* () {
      const bot = yield* Bot;
      const withDm = yield* bot.command({ type: "openDm", assistantId: "lead" });
      const leadDm = withDm.channels.find((c) => c.kind === "dm" && c.assistantId === "lead")!;

      for (const extra of [
        { id: "qa", name: "测试助手", tagline: "负责验证与回归" },
        { id: "ops", name: "运维助手", tagline: "负责部署与监控" },
        { id: "doc", name: "文档助手", tagline: "负责文档整理" },
        { id: "sec", name: "安全助手", tagline: "负责安全审计" },
      ]) {
        yield* bot.command({
          type: "saveAssistant",
          assistant: {
            id: extra.id,
            name: extra.name,
            job: extra.tagline,
            tagline: extra.tagline,
            canDispatch: false,
            workspaceRoot: "",
            modelSelection: null,
            runtimeMode: "full-access",
          },
        });
      }

      // 1. Supervisor starts a handoff task to dev in DM.
      const afterPost = yield* bot.command({
        type: "postMessage",
        channelId: leadDm.id,
        text: "调研 TTKB 接入方案",
      });
      const leadMainBinding = afterPost.bindings.find(
        (b) => b.channelId === leadDm.id && b.assistantId === "lead" && b.thread === undefined,
      )!;
      yield* bot.startTask(leadMainBinding.threadId, {
        assistant: "dev",
        title: "调研 TTKB 接入方案",
        brief: "调研并输出接入方案",
        say: "交给开发助手调研",
        mode: "handoff",
      });
      const afterDispatch = yield* bot.snapshot;
      const task = afterDispatch.tasks.find((t) => t.title === "调研 TTKB 接入方案")!;
      yield* Queue.offer(events.get(ThreadId.make(leadMainBinding.threadId))!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("lead-main-done"),
          occurredAt: at,
          threadId: ThreadId.make(leadMainBinding.threadId),
          type: "run.updated",
          payload: makeBotRun(
            ThreadId.make(leadMainBinding.threadId),
            MessageId.make("unused"),
            "completed",
          ),
        },
      });
      yield* Queue.offer(events.get(ThreadId.make(task.threadId!))!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("dev-research-done"),
          occurredAt: at,
          threadId: ThreadId.make(task.threadId!),
          type: "run.updated",
          payload: makeBotRun(ThreadId.make(task.threadId!), MessageId.make("unused"), "completed"),
        },
      });

      const waitSnapshot = (predicate: (s: typeof afterPost) => boolean) =>
        Stream.concat(Stream.fromEffect(bot.snapshot), bot.streamChanges).pipe(
          Stream.filter(predicate),
          Stream.runHead,
          Effect.map(Option.getOrThrow),
        );

      yield* waitSnapshot((s) => s.tasks.find((t) => t.id === task.id)?.status === "done");

      // 2. User asks lead inside the topic to continue with the next stage.
      yield* bot.command({
        type: "postMessage",
        channelId: leadDm.id,
        thread: task.recordSeq,
        text: "@主管 那你帮忙升级 ttkb 并按路径 A 接入吧",
      });
      const afterLeadTopicStart = yield* waitSnapshot((s) => {
        const binding = s.bindings.find(
          (b) =>
            b.channelId === leadDm.id && b.assistantId === "lead" && b.thread === task.recordSeq,
        );
        return (
          binding !== undefined &&
          (promptsByThread.get(binding.threadId)?.length ?? 0) >= 1 &&
          s.messages.some(
            (m) =>
              m.channelId === leadDm.id &&
              m.thread === task.recordSeq &&
              m.by === "lead" &&
              m.card?.state === "working" &&
              m.card.queued !== true,
          )
        );
      });
      const leadTopicBinding = afterLeadTopicStart.bindings.find(
        (b) => b.channelId === leadDm.id && b.assistantId === "lead" && b.thread === task.recordSeq,
      )!;

      // Supervisor's topic prompt carries main task info and anti-DIY dispatch guidance.
      const leadTopicPrompt = promptsByThread.get(leadTopicBinding.threadId)?.at(-1) ?? "";
      expect(leadTopicPrompt).toContain(task.id);
      expect(leadTopicPrompt).toContain("do not edit code, run commands, or research yourself");
      expect(leadTopicPrompt).toContain("chat_start_task");
      expect(leadTopicPrompt).toContain("chat_tell_task");

      // 3. Disallowed main-timeline parameters are rejected in topic mode.
      const rejectedParams = yield* bot.startTask(leadTopicBinding.threadId, {
        assistant: "qa",
        title: "验证接入",
        brief: "跑回归验证",
        say: "请测试协助",
        workspaceRoot: "/tmp",
        channel: "lobby",
      });
      expect(rejectedParams).toContain("不支持传入");
      expect(rejectedParams).toContain("channel");
      expect(rejectedParams).toContain("workspaceRoot");

      // 4. Re-dispatching to the existing task doer points to chat_tell_task.
      const rejectedDoer = yield* bot.startTask(leadTopicBinding.threadId, {
        assistant: "dev",
        title: "继续接入",
        brief: "按路径 A 升级并接入",
        say: "请开发继续",
      });
      expect(rejectedDoer).toContain("已经是当前话题的任务执行者");
      expect(rejectedDoer).toContain(`chat_tell_task(task: "${task.id}"`);

      // 5. Pulling a new collaborator (qa) succeeds without creating a new BotTask.
      const pullQa = yield* bot.startTask(leadTopicBinding.threadId, {
        assistant: "qa",
        title: "验证路径 A 接入",
        brief: "请协助验证路径 A 的配置与回归测试",
        say: "拉测试助手进话题协助验证",
      });
      expect(pullQa).toContain("拉入当前话题");
      expect(pullQa).toContain("不新建独立任务或新话题");

      // 6. Re-dispatching to qa (already in topic) is rejected.
      const rejectedDupQa = yield* bot.startTask(leadTopicBinding.threadId, {
        assistant: "qa",
        title: "再次拉测试",
        brief: "再查一遍",
        say: "再拉测试",
      });
      expect(rejectedDupQa).toContain("已经在当前话题里了");

      // 7. Pulling 2nd and 3rd collaborators succeeds; 4th hits the max-3 topic handoff limit.
      const pullOps = yield* bot.startTask(leadTopicBinding.threadId, {
        assistant: "ops",
        title: "检查环境",
        brief: "核对升级后的 CLI 环境",
        say: "拉运维助手检查",
      });
      expect(pullOps).toContain("拉入当前话题");

      const pullDoc = yield* bot.startTask(leadTopicBinding.threadId, {
        assistant: "doc",
        title: "更新文档",
        brief: "同步接入说明",
        say: "拉文档助手更新",
      });
      expect(pullDoc).toContain("剩余可转交 0 次");

      const rejectedLimit = yield* bot.startTask(leadTopicBinding.threadId, {
        assistant: "sec",
        title: "安全复核",
        brief: "检查权限配置",
        say: "拉安全助手复核",
      });
      expect(rejectedLimit).toContain("转交协作上限（最多 3 次）");

      // Complete lead's topic turn; its temporary working card is cleaned up and still only 1 task exists.
      yield* Queue.offer(events.get(ThreadId.make(leadTopicBinding.threadId))!, {
        sequence: 1,
        commandId: null,
        event: {
          id: EventId.make("lead-topic-done"),
          occurredAt: at,
          threadId: ThreadId.make(leadTopicBinding.threadId),
          type: "run.updated",
          payload: makeBotRun(
            ThreadId.make(leadTopicBinding.threadId),
            MessageId.make("unused"),
            "completed",
          ),
        },
      });

      const finalSnap = yield* waitSnapshot(
        (s) =>
          s.bindings.some(
            (b) =>
              b.channelId === leadDm.id && b.assistantId === "qa" && b.thread === task.recordSeq,
          ) &&
          !s.messages.some(
            (m) =>
              m.channelId === leadDm.id &&
              m.thread === task.recordSeq &&
              m.by === "lead" &&
              m.card?.kind === "answer" &&
              m.card.state === "working",
          ),
      );
      expect(finalSnap.tasks).toHaveLength(1);
      expect(
        finalSnap.messages.some(
          (m) =>
            m.channelId === leadDm.id &&
            m.thread === task.recordSeq &&
            m.by === "lead" &&
            m.card?.kind === "task-note" &&
            m.mentions.includes("qa"),
        ),
      ).toBe(true);
    }).pipe(
      Effect.provide(
        makeBotTestLayer(events, {
          onLaunch: ({ threadId, prompt }) => {
            if (prompt !== undefined) {
              const list = promptsByThread.get(threadId) ?? [];
              list.push(prompt);
              promptsByThread.set(threadId, list);
            }
          },
          sendToThread: ({ threadId, messageId, text }) => {
            const list = promptsByThread.get(threadId) ?? [];
            list.push(text);
            promptsByThread.set(threadId, list);
            return Effect.succeed({
              message: { attachments: [] },
              delivery: "started",
              run: makeBotRun(threadId, messageId, "running"),
            } as unknown as ThreadManagementSendResult);
          },
          getThreadRecords: () =>
            Effect.succeed({
              turnItems: [said(1, "已完成。")],
            } as unknown as OrchestrationV2ThreadProjection),
        }),
      ),
    );
  },
);

it.effect(
  "proposes new assistants in one merged confirmation list, supports cancel/reopen and edited confirmation, while updating existing assistants immediately",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    return Effect.gen(function* () {
      const bot = yield* Bot;
      const withDm = yield* bot.command({ type: "openDm", assistantId: "lead" });
      const leadDm = withDm.channels.find((c) => c.kind === "dm" && c.assistantId === "lead")!;

      const afterPost = yield* bot.command({
        type: "postMessage",
        channelId: leadDm.id,
        text: "帮我建两个助手：生活管家和健身私教",
      });
      const leadBinding = afterPost.bindings.find(
        (b) => b.channelId === leadDm.id && b.assistantId === "lead" && b.thread === undefined,
      )!;

      // 1. Proposing two new assistants in the same turn merges them into one pending proposal message.
      const res1 = yield* bot.saveAssistantFromThread(leadBinding.threadId, {
        id: "butler",
        name: "生活管家",
        tagline: "打理日常琐事",
        job: "管理日程与采购清单",
        canDispatch: false,
        workspaceRoot: "",
        modelSelection: null,
        runtimeMode: "approval-required",
      });
      expect(res1).toContain("待确认清单");

      const res2 = yield* bot.saveAssistantFromThread(leadBinding.threadId, {
        id: "coach",
        name: "健身私教",
        tagline: "制定训练计划",
        job: "安排每周力量训练并督促打卡",
        canDispatch: false,
        workspaceRoot: "",
        modelSelection: null,
        runtimeMode: "approval-required",
      });
      expect(res2).toContain("待确认清单");

      const afterPropose = yield* bot.snapshot;
      expect(afterPropose.assistants.some((a) => a.id === "butler")).toBe(false);
      expect(afterPropose.assistants.some((a) => a.id === "coach")).toBe(false);

      const proposalMsgs = afterPropose.messages.filter(
        (m) => m.channelId === leadDm.id && m.assistantProposal !== undefined,
      );
      expect(proposalMsgs).toHaveLength(1);
      const proposalMsg = proposalMsgs[0]!;
      expect(proposalMsg.assistantProposal?.state).toBe("pending");
      expect(proposalMsg.assistantProposal?.assistants.map((a) => a.id)).toEqual([
        "butler",
        "coach",
      ]);

      // 2. Cancel and reopen transitions cleanly.
      const afterCancel = yield* bot.command({
        type: "resolveAssistantProposal",
        channelId: leadDm.id,
        seq: proposalMsg.seq,
        action: "cancel",
      });
      expect(
        afterCancel.messages.find((m) => m.channelId === leadDm.id && m.seq === proposalMsg.seq)
          ?.assistantProposal?.state,
      ).toBe("cancelled");

      const afterReopen = yield* bot.command({
        type: "resolveAssistantProposal",
        channelId: leadDm.id,
        seq: proposalMsg.seq,
        action: "reopen",
      });
      expect(
        afterReopen.messages.find((m) => m.channelId === leadDm.id && m.seq === proposalMsg.seq)
          ?.assistantProposal?.state,
      ).toBe("pending");

      // 3. Confirming only one edited assistant creates only that assistant + DM + intro, and marks proposal confirmed.
      const afterConfirm = yield* bot.command({
        type: "resolveAssistantProposal",
        channelId: leadDm.id,
        seq: proposalMsg.seq,
        action: "confirm",
        assistants: [
          {
            id: "butler",
            name: "小满管家",
            job: "帮我管理日程、采购清单和水电提醒",
            avatarInk: "#fbbf24",
            avatarShape: "cat",
          },
        ],
      });
      const createdButler = afterConfirm.assistants.find((a) => a.id === "butler");
      expect(createdButler).toBeDefined();
      expect(createdButler?.name).toBe("小满管家");
      expect(createdButler?.job).toBe("帮我管理日程、采购清单和水电提醒");
      expect(createdButler?.avatarShape).toBe("cat");
      expect(createdButler?.avatarInk).toBe("#fbbf24");
      expect(afterConfirm.assistants.some((a) => a.id === "coach")).toBe(false);
      expect(afterConfirm.channels.some((c) => c.kind === "dm" && c.assistantId === "butler")).toBe(
        true,
      );

      const confirmedMsg = afterConfirm.messages.find(
        (m) => m.channelId === leadDm.id && m.seq === proposalMsg.seq,
      );
      expect(confirmedMsg?.assistantProposal?.state).toBe("confirmed");
      expect(confirmedMsg?.assistantProposal?.assistants.map((a) => a.id)).toEqual(["butler"]);

      // 4. Updating an already-existing assistant applies immediately without a new proposal.
      const updateRes = yield* bot.saveAssistantFromThread(leadBinding.threadId, {
        ...createdButler!,
        tagline: "居家生活小助手",
      });
      expect(updateRes).toContain("已保存");
      const afterUpdate = yield* bot.snapshot;
      expect(afterUpdate.assistants.find((a) => a.id === "butler")?.tagline).toBe("居家生活小助手");
    }).pipe(Effect.provide(makeBotTestLayer(events)));
  },
);

it.effect(
  "mirrors direct native-session turns back into their topic and respects the setSessionSync toggle",
  () =>
    Effect.gen(function* () {
      const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
      const domainEvents = yield* Queue.unbounded<OrchestrationV2DomainEvent>();
      const turnItemsByThread = new Map<string, Array<OrchestrationV2TurnItem>>();
      const layer = makeBotTestLayer(events, {
        domainEvents,
        getThreadRecords: (threadId) =>
          Effect.succeed({
            turnItems: turnItemsByThread.get(String(threadId)) ?? [],
            runs: [],
          } as unknown as OrchestrationV2ThreadProjection),
      });

      yield* Effect.gen(function* () {
        const bot = yield* Bot;
        const waitFor = (
          predicate: (snapshot: Effect.Success<Bot["Service"]["snapshot"]>) => boolean,
        ) =>
          Effect.gen(function* () {
            const initial = yield* bot.snapshot;
            if (predicate(initial)) return initial;
            return yield* bot.streamChanges.pipe(
              Stream.filter(predicate),
              Stream.take(1),
              Stream.runHead,
              Effect.flatMap(Option.match({ onNone: () => bot.snapshot, onSome: Effect.succeed })),
            );
          });

        const base = yield* bot.snapshot;
        const lead = base.assistants[0]!;
        const dev = base.assistants.find((a) => a.id !== lead.id) ?? lead;
        const openedDm = yield* bot.command({ type: "openDm", assistantId: lead.id });
        const leadDm = openedDm.channels.find((c) => c.kind === "dm" && c.assistantId === lead.id)!;

        // Open lead's DM session and dispatch a task topic to dev.
        const posted = yield* bot.command({
          type: "postMessage",
          channelId: leadDm.id,
          text: "帮我修个样式",
        });
        const leadBinding = posted.bindings.find(
          (b) => b.channelId === leadDm.id && b.assistantId === lead.id,
        )!;
        const leadThreadId = ThreadId.make(leadBinding.threadId);
        const leadCard = posted.messages.find(
          (m) => m.channelId === leadDm.id && m.card?.kind === "answer",
        )!;
        yield* bot.startTask(leadBinding.threadId, {
          assistant: dev.id,
          title: "修登录页样式",
          brief: "修一下 Safari 塌陷",
          say: "",
        });
        const afterStart = yield* bot.snapshot;
        const task = afterStart.tasks.find((t) => t.title === "修登录页样式")!;
        expect(task.threadId).not.toBeNull();
        const taskThreadId = ThreadId.make(task.threadId!);

        // Settle the initial bot-driven turns.
        yield* Queue.offer(events.get(leadThreadId)!, {
          sequence: 1,
          event: {
            id: EventId.make("end:lead-init"),
            occurredAt: at,
            threadId: leadThreadId,
            type: "run.updated",
            payload: makeBotRun(leadThreadId, MessageId.make("bot:first:lead"), "completed"),
          },
        } as unknown as OrchestrationV2StoredEvent);
        turnItemsByThread.set(task.threadId!, [
          {
            id: "item-init-1",
            type: "assistant_message",
            ordinal: 1,
            runId: RunId.make(`run:${task.threadId}`),
            text: "已修复 Safari 塌陷",
            streaming: false,
          } as unknown as OrchestrationV2TurnItem,
        ]);
        yield* Queue.offer(events.get(taskThreadId)!, {
          sequence: 1,
          event: {
            id: EventId.make("end:task-init"),
            occurredAt: at,
            threadId: taskThreadId,
            type: "run.updated",
            payload: makeBotRun(taskThreadId, MessageId.make("bot:first:task"), "completed"),
          },
        } as unknown as OrchestrationV2StoredEvent);
        yield* waitFor((snap) => {
          const t = snap.tasks.find((c) => c.id === task.id);
          return t?.status === "done";
        });

        const reportsBefore = (yield* bot.snapshot).messages.filter(
          (m) => m.channelId === task.channelId && m.card?.kind === "task-report",
        ).length;

        // 1. User chats directly inside the task's native session (non-"bot:" userMessageId).
        const nativeMsgId = MessageId.make("user-native-1");
        const nativeRunId = RunId.make("run:native-1");
        const nativeRun = {
          ...makeBotRun(taskThreadId, nativeMsgId, "running"),
          id: nativeRunId,
        };
        turnItemsByThread.set(task.threadId!, [
          {
            id: "item-u1",
            type: "user_message",
            ordinal: 2,
            runId: nativeRunId,
            messageId: nativeMsgId,
            text: "暗色模式边框能加深一点吗？",
            attachments: [],
          } as unknown as OrchestrationV2TurnItem,
        ]);
        yield* Queue.offer(domainEvents, {
          type: "run.created",
          payload: nativeRun,
        } as unknown as OrchestrationV2DomainEvent);

        const duringSync = yield* waitFor((snap) =>
          snap.messages.some(
            (m) =>
              m.channelId === task.channelId &&
              m.thread === task.recordSeq &&
              m.by === "user" &&
              m.fromSession === task.threadId &&
              m.text === "暗色模式边框能加深一点吗？",
          ),
        );
        expect(
          duringSync.messages.some(
            (m) =>
              m.channelId === task.channelId &&
              m.thread === task.recordSeq &&
              m.by === dev.id &&
              m.fromSession === task.threadId &&
              m.card?.state === "working",
          ),
        ).toBe(true);

        // Complete the native session run.
        turnItemsByThread.set(task.threadId!, [
          ...(turnItemsByThread.get(task.threadId!) ?? []),
          {
            id: "item-a1",
            type: "assistant_message",
            ordinal: 3,
            runId: nativeRunId,
            text: "已把暗色边框对比度提高到 22%。",
            streaming: false,
          } as unknown as OrchestrationV2TurnItem,
        ]);
        yield* Queue.offer(events.get(taskThreadId)!, {
          sequence: 2,
          event: {
            id: EventId.make("end:native-1"),
            occurredAt: at,
            threadId: taskThreadId,
            type: "run.updated",
            payload: { ...nativeRun, status: "completed" },
          },
        } as unknown as OrchestrationV2StoredEvent);

        const afterSync = yield* waitFor((snap) =>
          snap.messages.some(
            (m) =>
              m.channelId === task.channelId &&
              m.thread === task.recordSeq &&
              m.by === dev.id &&
              m.fromSession === task.threadId &&
              m.card?.state === "done" &&
              m.text.includes("22%"),
          ),
        );
        // Should not emit an extra main-timeline task-report.
        const reportsAfter = afterSync.messages.filter(
          (m) => m.channelId === task.channelId && m.card?.kind === "task-report",
        ).length;
        expect(reportsAfter).toBe(reportsBefore);
        // unseenRoomMessages skips messages mirrored from the assistant's own session, but shows them to others.
        const topicMsgs = afterSync.messages.filter(
          (m) => m.channelId === task.channelId && m.thread === task.recordSeq,
        );
        expect(
          unseenRoomMessages({
            messages: topicMsgs,
            assistantId: dev.id,
            channelKind: "dm",
            isTopic: true,
            isFirstTurn: false,
            lastSeenSeq: leadCard.seq,
            sessionThreadId: task.threadId!,
          }).some((m) => m.fromSession === task.threadId),
        ).toBe(false);
        expect(
          unseenRoomMessages({
            messages: topicMsgs,
            assistantId: lead.id,
            channelKind: "dm",
            isTopic: true,
            isFirstTurn: false,
            lastSeenSeq: leadCard.seq,
            sessionThreadId: leadBinding.threadId,
          }).some((m) => m.fromSession === task.threadId),
        ).toBe(true);

        // 2. Disable sync via setSessionSync(false) -> subsequent native turns do not mirror.
        const disabled = yield* bot.command({ type: "setSessionSync", enabled: false });
        expect(disabled.syncSessionMessages).toBe(false);
        const countBeforeDisabled = disabled.messages.length;
        const nativeMsgId2 = MessageId.make("user-native-2");
        const nativeRunId2 = RunId.make("run:native-2");
        turnItemsByThread.set(task.threadId!, [
          ...(turnItemsByThread.get(task.threadId!) ?? []),
          {
            id: "item-u2",
            type: "user_message",
            ordinal: 4,
            runId: nativeRunId2,
            messageId: nativeMsgId2,
            text: "这条不应该被同步",
            attachments: [],
          } as unknown as OrchestrationV2TurnItem,
        ]);
        yield* Queue.offer(domainEvents, {
          type: "run.created",
          payload: { ...makeBotRun(taskThreadId, nativeMsgId2, "running"), id: nativeRunId2 },
        } as unknown as OrchestrationV2DomainEvent);
        // Re-enable to ensure the event loop has processed preceding events cleanly.
        const reEnabled = yield* bot.command({ type: "setSessionSync", enabled: true });
        expect(reEnabled.syncSessionMessages).toBeUndefined();
        expect(reEnabled.messages.some((m) => m.text === "这条不应该被同步")).toBe(false);
        expect(reEnabled.messages.length).toBe(countBeforeDisabled);
      }).pipe(Effect.provide(layer));
    }),
);

it.effect("mirrors direct native-session turns back into a public channel main timeline", () =>
  Effect.gen(function* () {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const domainEvents = yield* Queue.unbounded<OrchestrationV2DomainEvent>();
    const turnItemsByThread = new Map<string, Array<OrchestrationV2TurnItem>>();
    const layer = makeBotTestLayer(events, {
      domainEvents,
      getThreadRecords: (threadId) =>
        Effect.succeed({
          turnItems: turnItemsByThread.get(String(threadId)) ?? [],
          runs: [],
        } as unknown as OrchestrationV2ThreadProjection),
    });

    yield* Effect.gen(function* () {
      const bot = yield* Bot;
      const waitFor = (
        predicate: (snapshot: Effect.Success<Bot["Service"]["snapshot"]>) => boolean,
      ) =>
        Effect.gen(function* () {
          const initial = yield* bot.snapshot;
          if (predicate(initial)) return initial;
          return yield* bot.streamChanges.pipe(
            Stream.filter(predicate),
            Stream.take(1),
            Stream.runHead,
            Effect.flatMap(Option.match({ onNone: () => bot.snapshot, onSome: Effect.succeed })),
          );
        });

      const base = yield* bot.snapshot;
      const lead = base.assistants[0]!;
      const dev = base.assistants.find((a) => a.id !== lead.id) ?? lead;
      const created = yield* bot.command({
        type: "createChannel",
        name: "简历投递",
        memberIds: [lead.id, dev.id],
      });
      const channel = created.channels.find((c) => c.kind === "channel" && c.name === "简历投递")!;

      // Open lead's public channel main-timeline session and settle the initial bot-driven turn.
      const posted = yield* bot.command({
        type: "postMessage",
        channelId: channel.id,
        text: `@${lead.name} 准备一下`,
      });
      const leadBinding = posted.bindings.find(
        (b) => b.channelId === channel.id && b.assistantId === lead.id && b.thread === undefined,
      )!;
      const leadThreadId = ThreadId.make(leadBinding.threadId);
      const leadCard = posted.messages.find(
        (m) => m.channelId === channel.id && m.by === lead.id && m.card?.kind === "answer",
      )!;
      yield* Queue.offer(events.get(leadThreadId)!, {
        sequence: 1,
        event: {
          id: EventId.make("end:lobby-init"),
          occurredAt: at,
          threadId: leadThreadId,
          type: "run.updated",
          payload: makeBotRun(leadThreadId, MessageId.make("bot:first:lobby"), "completed"),
        },
      } as unknown as OrchestrationV2StoredEvent);
      yield* waitFor((snap) =>
        snap.messages.some(
          (m) =>
            m.channelId === channel.id && m.seq === leadCard.seq && m.card?.state !== "working",
        ),
      );
      // Round-trip a command and yield so finish()'s Effect.ensuring clears the settled turn.
      yield* bot.command({ type: "setSessionSync", enabled: true });
      yield* Effect.yieldNow;

      // User chats directly inside the public channel lead's native session.
      const nativeMsgId = MessageId.make("user-lobby-native-1");
      const nativeRunId = RunId.make("run:lobby-native-1");
      const nativeRun = {
        ...makeBotRun(leadThreadId, nativeMsgId, "running"),
        id: nativeRunId,
      };
      turnItemsByThread.set(leadBinding.threadId, [
        {
          id: "item-lobby-u1",
          type: "user_message",
          ordinal: 1,
          runId: nativeRunId,
          messageId: nativeMsgId,
          text: "可以",
          attachments: [],
        } as unknown as OrchestrationV2TurnItem,
      ]);
      yield* Queue.offer(domainEvents, {
        type: "run.created",
        payload: nativeRun,
      } as unknown as OrchestrationV2DomainEvent);

      const duringSync = yield* waitFor((snap) =>
        snap.messages.some(
          (m) =>
            m.channelId === channel.id &&
            m.thread === undefined &&
            m.by === "user" &&
            m.fromSession === leadBinding.threadId &&
            m.text === "可以",
        ),
      );
      expect(
        duringSync.messages.some(
          (m) =>
            m.channelId === channel.id &&
            m.thread === undefined &&
            m.by === lead.id &&
            m.fromSession === leadBinding.threadId &&
            m.card?.state === "working",
        ),
      ).toBe(true);

      // Complete the native session run.
      turnItemsByThread.set(leadBinding.threadId, [
        ...(turnItemsByThread.get(leadBinding.threadId) ?? []),
        {
          id: "item-lobby-a1",
          type: "assistant_message",
          ordinal: 2,
          runId: nativeRunId,
          text: "好的，这就处理。",
          streaming: false,
        } as unknown as OrchestrationV2TurnItem,
      ]);
      yield* Queue.offer(events.get(leadThreadId)!, {
        sequence: 2,
        event: {
          id: EventId.make("end:lobby-native-1"),
          occurredAt: at,
          threadId: leadThreadId,
          type: "run.updated",
          payload: { ...nativeRun, status: "completed" },
        },
      } as unknown as OrchestrationV2StoredEvent);

      const afterSync = yield* waitFor((snap) =>
        snap.messages.some(
          (m) =>
            m.channelId === channel.id &&
            m.thread === undefined &&
            m.by === lead.id &&
            m.fromSession === leadBinding.threadId &&
            m.card?.state === "done" &&
            m.text.includes("好的，这就处理。"),
        ),
      );

      // Same assistant skips its own mirrored messages, while other channel members still see them.
      const lobbyMsgs = afterSync.messages.filter(
        (m) => m.channelId === channel.id && m.thread === undefined,
      );
      expect(
        unseenRoomMessages({
          messages: lobbyMsgs,
          assistantId: lead.id,
          channelKind: "channel",
          isTopic: false,
          isFirstTurn: false,
          lastSeenSeq: leadCard.seq,
          sessionThreadId: leadBinding.threadId,
        }).some((m) => m.fromSession === leadBinding.threadId),
      ).toBe(false);
      expect(
        unseenRoomMessages({
          messages: lobbyMsgs,
          assistantId: dev.id,
          channelKind: "channel",
          isTopic: false,
          isFirstTurn: false,
          lastSeenSeq: leadCard.seq,
          sessionThreadId: "other-session",
        }).some((m) => m.fromSession === leadBinding.threadId),
      ).toBe(true);
    }).pipe(Effect.provide(layer));
  }),
);

it.effect(
  "reflects active session subagents in live message status and holds completion until wake run finishes",
  () =>
    Effect.gen(function* () {
      const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
      const sends = yield* Queue.unbounded<{
        readonly text: string;
        readonly run: OrchestrationV2Run;
      }>();
      const turnItemsByThread = new Map<string, Array<OrchestrationV2TurnItem>>();
      const layer = makeBotTestLayer(events, {
        sendToThread: ({ threadId, messageId, text }) =>
          Effect.gen(function* () {
            const run = {
              ...makeBotRun(threadId, messageId, "running"),
              id: RunId.make(`run:${messageId}`),
            };
            yield* Queue.offer(sends, { text, run });
            return {
              message: { attachments: [] },
              delivery: "started",
              run,
            } as unknown as ThreadManagementSendResult;
          }),
        getThreadRecords: (threadId, _records, filter) =>
          Effect.sync(() => {
            const all = turnItemsByThread.get(String(threadId)) ?? [];
            const filtered =
              filter?.turnItemRunIds !== undefined
                ? all.filter(
                    (item) => item.runId !== null && filter.turnItemRunIds!.includes(item.runId),
                  )
                : all;
            return { turnItems: filtered, runs: [] } as unknown as ReturnType<
              ThreadManagementService["Service"]["getThreadRecords"]
            > extends Effect.Effect<infer A, any, any>
              ? A
              : never;
          }),
      });
      yield* Effect.gen(function* () {
        const bot = yield* Bot;
        const waitFor = (
          predicate: (snapshot: Effect.Success<Bot["Service"]["snapshot"]>) => boolean,
        ) =>
          Effect.gen(function* () {
            const nowSnapshot = yield* bot.snapshot;
            if (predicate(nowSnapshot)) return nowSnapshot;
            return yield* Stream.runHead(bot.streamChanges.pipe(Stream.filter(predicate))).pipe(
              Effect.map(Option.getOrThrow),
            );
          });

        yield* bot.command({
          type: "postMessage",
          channelId: "general",
          text: "@dev 帮我并发查一下代码",
        });
        const first = yield* Queue.take(sends);
        const threadEvents = events.get(first.run.threadId)!;
        const subId = NodeId.make("sub-e2e-1");
        const wakeRunId = RunId.make("run:wake-e2e-2");

        const subagentPayload = {
          id: subId,
          threadId: first.run.threadId,
          runId: first.run.id,
          parentNodeId: NodeId.make("root-1"),
          origin: "app_owned" as const,
          createdBy: "agent" as const,
          driver: "codex",
          providerInstanceId: modelSelection.instanceId,
          providerThreadId: null,
          childThreadId: ThreadId.make("thread:child-e2e-1"),
          nativeTaskRef: null,
          prompt: "检查 liveProgress.ts",
          title: "代码审查",
          model: null,
          status: "running" as const,
          progress: "正在检查 liveProgress.ts",
          result: null,
          startedAt: at,
          completedAt: null,
          updatedAt: at,
        };

        // 1. Session spawns a subagent -> live message status immediately reflects it.
        yield* Queue.offer(threadEvents, {
          sequence: 1,
          commandId: null,
          event: {
            id: EventId.make("evt:sub-start"),
            occurredAt: at,
            threadId: first.run.threadId,
            runId: first.run.id,
            type: "subagent.updated",
            payload: subagentPayload,
          } as unknown as OrchestrationV2DomainEvent,
        });
        const whileSubagentRunning = yield* waitFor((snapshot) =>
          snapshot.messages.some(
            (m) =>
              m.card?.state === "working" &&
              m.card.statusText === "子代理「代码审查」：正在检查 liveProgress.ts",
          ),
        );
        const liveCard = whileSubagentRunning.messages.find((m) => m.card?.state === "working")!;
        expect(liveCard.card?.trail).toEqual([
          {
            k: "subagent",
            target: "代码审查",
            driver: "codex",
            providerInstanceId: String(modelSelection.instanceId),
          },
        ]);

        // 2. Parent run completes while subagent is still running -> card MUST stay working
        // and continue reflecting subsequent subagent progress updates.
        yield* Queue.offer(threadEvents, {
          sequence: 2,
          commandId: null,
          event: {
            id: EventId.make("evt:parent-done"),
            occurredAt: at,
            threadId: first.run.threadId,
            runId: first.run.id,
            type: "run.updated",
            payload: { ...first.run, status: "completed" },
          },
        });
        yield* Queue.offer(threadEvents, {
          sequence: 3,
          commandId: null,
          event: {
            id: EventId.make("evt:sub-progress-2"),
            occurredAt: at,
            threadId: first.run.threadId,
            runId: first.run.id,
            type: "subagent.updated",
            payload: { ...subagentPayload, progress: "正在验证单测" },
          } as unknown as OrchestrationV2DomainEvent,
        });
        const afterParentCompleted = yield* waitFor((snapshot) =>
          snapshot.messages.some(
            (m) =>
              m.seq === liveCard.seq &&
              m.card?.state === "working" &&
              m.card.statusText === "子代理「代码审查」：正在验证单测",
          ),
        );
        const heldCard = afterParentCompleted.messages.find((m) => m.seq === liveCard.seq)!;
        expect(heldCard.card?.state).toBe("working");
        expect(heldCard.card?.statusText).toBe("子代理「代码审查」：正在验证单测");

        // 3. Subagent finishes, then continuation wake run starts and produces final answer.
        turnItemsByThread.set(String(first.run.threadId), [
          {
            id: TurnItemId.make("ti-sub-1"),
            threadId: first.run.threadId,
            runId: first.run.id,
            ordinal: 1,
            type: "subagent",
            subagentId: subId,
            driver: "codex",
            providerInstanceId: modelSelection.instanceId,
            title: "代码审查",
            prompt: "检查 liveProgress.ts",
            status: "completed",
            result: "ok",
          } as unknown as OrchestrationV2TurnItem,
          {
            id: TurnItemId.make("ti-handoff-1"),
            threadId: first.run.threadId,
            runId: first.run.id,
            ordinal: 2,
            type: "assistant_message",
            messageId: MessageId.make("msg-handoff"),
            text: "已启动代码审查子代理，请稍候。",
            streaming: false,
            status: "completed",
          } as unknown as OrchestrationV2TurnItem,
          {
            id: TurnItemId.make("ti-final-2"),
            threadId: first.run.threadId,
            runId: wakeRunId,
            ordinal: 3,
            type: "assistant_message",
            messageId: MessageId.make("msg-final"),
            text: "子代理已完成审查，未发现问题。",
            streaming: false,
            status: "completed",
          } as unknown as OrchestrationV2TurnItem,
        ]);
        yield* Queue.offer(threadEvents, {
          sequence: 3,
          commandId: null,
          event: {
            id: EventId.make("evt:sub-done"),
            occurredAt: at,
            threadId: first.run.threadId,
            runId: first.run.id,
            type: "subagent.updated",
            payload: { ...subagentPayload, status: "completed", completedAt: at },
          } as unknown as OrchestrationV2DomainEvent,
        });
        const wakeRun: OrchestrationV2Run = {
          ...makeBotRun(first.run.threadId, MessageId.make("wake-msg"), "running"),
          id: wakeRunId,
          ordinal: 2,
        };
        yield* Queue.offer(threadEvents, {
          sequence: 4,
          commandId: null,
          event: {
            id: EventId.make("evt:wake-start"),
            occurredAt: at,
            threadId: first.run.threadId,
            runId: wakeRunId,
            type: "run.created",
            payload: wakeRun,
          },
        });
        yield* Queue.offer(threadEvents, {
          sequence: 5,
          commandId: null,
          event: {
            id: EventId.make("evt:wake-done"),
            occurredAt: at,
            threadId: first.run.threadId,
            runId: wakeRunId,
            type: "run.updated",
            payload: { ...wakeRun, status: "completed" },
          },
        });

        const settled = yield* waitFor(
          (snapshot) =>
            snapshot.messages.find((m) => m.seq === liveCard.seq)?.card?.state === "done",
        );
        const doneCard = settled.messages.find((m) => m.seq === liveCard.seq)!;
        expect(doneCard.text).toBe("子代理已完成审查，未发现问题。");
        expect(doneCard.card?.trail).toEqual([
          {
            k: "subagent",
            target: "代码审查",
            driver: "codex",
            providerInstanceId: String(modelSelection.instanceId),
          },
        ]);
        expect(doneCard.card?.process).toEqual([
          {
            kind: "step",
            step: {
              k: "subagent",
              target: "代码审查",
              driver: "codex",
              providerInstanceId: String(modelSelection.instanceId),
            },
          },
          { kind: "message", text: "已启动代码审查子代理，请稍候。" },
        ]);
      }).pipe(Effect.provide(layer));
    }),
);

it.effect(
  "forwardMessages bundles selected messages for new_topic, channel, and temp_channel and preserves lazy-fork metadata",
  () =>
    Effect.gen(function* () {
      const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
      const layer = makeBotTestLayer(events);

      yield* Effect.gen(function* () {
        const bot = yield* Bot;
        const waitFor = (
          predicate: (snapshot: Effect.Success<Bot["Service"]["snapshot"]>) => boolean,
        ) =>
          Effect.gen(function* () {
            const initial = yield* bot.snapshot;
            if (predicate(initial)) return initial;
            return yield* bot.streamChanges.pipe(
              Stream.filter(predicate),
              Stream.take(1),
              Stream.runHead,
              Effect.flatMap(Option.match({ onNone: () => bot.snapshot, onSome: Effect.succeed })),
            );
          });

        const base = yield* bot.snapshot;
        const lead = base.assistants[0]!;
        const other = base.assistants.find((a) => a.id !== lead.id) ?? lead;

        // Post a question in general and settle lead's reply so it records sourceRunId.
        const posted = yield* bot.command({
          type: "postMessage",
          channelId: "general",
          text: `@${lead.name} 帮我评估下同步方案`,
        });
        const userMsg = posted.messages.find((m) => m.channelId === "general" && m.by === "user")!;
        const leadBinding = posted.bindings.find(
          (b) => b.channelId === "general" && b.assistantId === lead.id && b.thread === undefined,
        )!;
        const leadThreadId = ThreadId.make(leadBinding.threadId);
        const replyCard = posted.messages.find(
          (m) => m.channelId === "general" && m.card?.kind === "answer",
        )!;
        yield* Queue.offer(events.get(leadThreadId)!, {
          sequence: 1,
          event: {
            id: EventId.make("end:fwd-source"),
            occurredAt: at,
            threadId: leadThreadId,
            type: "run.updated",
            payload: makeBotRun(leadThreadId, MessageId.make("bot:fwd-source"), "completed"),
          },
        } as unknown as OrchestrationV2StoredEvent);

        const settled = yield* waitFor(
          (snapshot) =>
            snapshot.messages.find((m) => m.channelId === "general" && m.seq === replyCard.seq)
              ?.card?.state === "done",
        );
        const settledReply = settled.messages.find(
          (m) => m.channelId === "general" && m.seq === replyCard.seq,
        )!;
        expect(settledReply.sourceRunId).toBeDefined();

        // 1. new_topic with contiguous prefix: creates a bundle card with lazy-fork metadata and no auto-reply.
        const afterNewTopic = yield* bot.command({
          type: "forwardMessages",
          mode: "new_topic",
          sourceChannelId: "general",
          messageSeqs: [userMsg.seq, settledReply.seq],
          clientRef: "fwd-ref-topic",
        });
        const newTopicRoot = afterNewTopic.messages.find(
          (m) => m.channelId === "general" && m.clientRef === "fwd-ref-topic",
        )!;
        expect(newTopicRoot).toBeDefined();
        expect(newTopicRoot.forwardedBundle?.items.map((item) => item.seq)).toEqual([
          userMsg.seq,
          settledReply.seq,
        ]);
        expect(newTopicRoot.forwardedBundle?.contiguousPrefix).toBe(true);
        expect(newTopicRoot.forwardedBundle?.sourceAssistantId).toBe(lead.id);
        expect(newTopicRoot.forwardedBundle?.sourceRunId).toBe(settledReply.sourceRunId);
        expect(
          afterNewTopic.messages.filter(
            (m) => m.channelId === "general" && m.thread === newTopicRoot.seq,
          ),
        ).toHaveLength(0);

        // 2. Posting inside the new topic without @mention stays quiet so the user can choose who to @.
        const afterQuietNote = yield* bot.command({
          type: "postMessage",
          channelId: "general",
          thread: newTopicRoot.seq,
          text: "先记个想法，待会再喊助手",
        });
        expect(
          afterQuietNote.messages.filter(
            (m) =>
              m.channelId === "general" &&
              m.thread === newTopicRoot.seq &&
              m.card?.kind === "answer",
          ),
        ).toHaveLength(0);

        // 3. temp_channel creates a temporary channel with the bundled messages.
        const afterTemp = yield* bot.command({
          type: "forwardMessages",
          mode: "temp_channel",
          sourceChannelId: "general",
          messageSeqs: [settledReply.seq],
          title: "方案评审临时群",
          memberIds: [other.id],
          note: "一起看下这段方案",
          clientRef: "fwd-ref-temp",
        });
        const tempChannel = afterTemp.channels.find((c) => c.name === "方案评审临时群");
        expect(tempChannel?.temporary).toBe(true);
        const tempMsg = afterTemp.messages.find((m) => m.clientRef === "fwd-ref-temp");
        expect(tempMsg?.channelId).toBe(tempChannel?.id);
        expect(tempMsg?.forwardedBundle?.items).toHaveLength(1);
        expect(tempMsg?.forwardedBundle?.contiguousPrefix).toBeUndefined();
      }).pipe(Effect.provide(layer));
    }),
);

it.effect(
  "forkTopic records per-assistant forkSources across multi-assistant topics and auto-routes without @mention",
  () =>
    Effect.gen(function* () {
      const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
      const layer = makeBotTestLayer(events);

      yield* Effect.gen(function* () {
        const bot = yield* Bot;
        const waitFor = (
          predicate: (snapshot: Effect.Success<Bot["Service"]["snapshot"]>) => boolean,
        ) =>
          Effect.gen(function* () {
            const initial = yield* bot.snapshot;
            if (predicate(initial)) return initial;
            return yield* bot.streamChanges.pipe(
              Stream.filter(predicate),
              Stream.take(1),
              Stream.runHead,
              Effect.flatMap(Option.match({ onNone: () => bot.snapshot, onSome: Effect.succeed })),
            );
          });

        const base = yield* bot.snapshot;
        const assistantA = base.assistants[0]!;
        const assistantB = base.assistants.find((a) => a.id !== assistantA.id)!;

        // Start a topic in general and have assistantA reply, then assistantB reply, then assistantA reply again.
        const rootPosted = yield* bot.command({
          type: "postMessage",
          channelId: "general",
          text: "磁盘空间清理讨论",
        });
        const rootMsg = rootPosted.messages.find(
          (m) => m.channelId === "general" && m.text === "磁盘空间清理讨论",
        )!;

        yield* bot.command({
          type: "postMessage",
          channelId: "general",
          thread: rootMsg.seq,
          text: `@${assistantA.name} 先看下占用`,
        });
        const postA1 = yield* waitFor(
          (snapshot) =>
            snapshot.bindings.some(
              (b) =>
                b.channelId === "general" &&
                b.assistantId === assistantA.id &&
                b.thread === rootMsg.seq,
            ) &&
            snapshot.messages.some(
              (m) =>
                m.channelId === "general" &&
                m.thread === rootMsg.seq &&
                m.by === assistantA.id &&
                m.card?.kind === "answer",
            ),
        );
        const bindingA = postA1.bindings.find(
          (b) =>
            b.channelId === "general" &&
            b.assistantId === assistantA.id &&
            b.thread === rootMsg.seq,
        )!;
        const threadA = ThreadId.make(bindingA.threadId);
        const cardA1 = postA1.messages.find(
          (m) =>
            m.channelId === "general" &&
            m.thread === rootMsg.seq &&
            m.by === assistantA.id &&
            m.card?.kind === "answer",
        )!;
        yield* Queue.offer(events.get(threadA)!, {
          sequence: 1,
          event: {
            id: EventId.make("end:fork-a1"),
            occurredAt: at,
            threadId: threadA,
            type: "run.updated",
            payload: makeBotRun(threadA, MessageId.make("bot:fork-a1"), "completed"),
          },
        } as unknown as OrchestrationV2StoredEvent);
        yield* waitFor(
          (snapshot) =>
            snapshot.messages.find((m) => m.channelId === "general" && m.seq === cardA1.seq)?.card
              ?.state === "done",
        );

        yield* bot.command({
          type: "postMessage",
          channelId: "general",
          thread: rootMsg.seq,
          text: `@${assistantB.name} 补充清理建议`,
        });
        const postB1 = yield* waitFor(
          (snapshot) =>
            snapshot.bindings.some(
              (b) =>
                b.channelId === "general" &&
                b.assistantId === assistantB.id &&
                b.thread === rootMsg.seq,
            ) &&
            snapshot.messages.some(
              (m) =>
                m.channelId === "general" &&
                m.thread === rootMsg.seq &&
                m.by === assistantB.id &&
                m.card?.kind === "answer",
            ),
        );
        const bindingB = postB1.bindings.find(
          (b) =>
            b.channelId === "general" &&
            b.assistantId === assistantB.id &&
            b.thread === rootMsg.seq,
        )!;
        const threadB = ThreadId.make(bindingB.threadId);
        const cardB1 = postB1.messages.find(
          (m) =>
            m.channelId === "general" &&
            m.thread === rootMsg.seq &&
            m.by === assistantB.id &&
            m.card?.kind === "answer",
        )!;
        yield* Queue.offer(events.get(threadB)!, {
          sequence: 1,
          event: {
            id: EventId.make("end:fork-b1"),
            occurredAt: at,
            threadId: threadB,
            type: "run.updated",
            payload: makeBotRun(threadB, MessageId.make("bot:fork-b1"), "completed"),
          },
        } as unknown as OrchestrationV2StoredEvent);
        const afterB1 = yield* waitFor(
          (snapshot) =>
            snapshot.messages.find((m) => m.channelId === "general" && m.seq === cardB1.seq)?.card
              ?.state === "done",
        );
        const settledA1 = afterB1.messages.find(
          (m) => m.channelId === "general" && m.seq === cardA1.seq,
        )!;
        const settledB1 = afterB1.messages.find(
          (m) => m.channelId === "general" && m.seq === cardB1.seq,
        )!;

        // Fork the topic at cardB1.
        const afterFork = yield* bot.command({
          type: "forkTopic",
          channelId: "general",
          threadSeq: rootMsg.seq,
          cutoffSeq: settledB1.seq,
          clientRef: "fork-topic-ref-1",
        });
        const forkedRoot = afterFork.messages.find(
          (m) => m.channelId === "general" && m.clientRef === "fork-topic-ref-1",
        )!;
        expect(forkedRoot).toBeDefined();
        expect(forkedRoot.forwardedBundle?.kind).toBe("fork");
        expect(forkedRoot.forwardedBundle?.sourceThread).toBe(rootMsg.seq);
        expect(forkedRoot.forwardedBundle?.cutoffSeq).toBe(settledB1.seq);
        expect(forkedRoot.forwardedBundle?.sourceAssistantId).toBe(assistantB.id);
        expect(forkedRoot.forwardedBundle?.forkSources?.[assistantB.id]).toEqual({
          threadId: bindingB.threadId,
          runId: settledB1.sourceRunId,
          seenUpToSeq: settledB1.seq,
        });
        expect(forkedRoot.forwardedBundle?.forkSources?.[assistantA.id]).toEqual({
          threadId: bindingA.threadId,
          runId: settledA1.sourceRunId,
          seenUpToSeq: settledA1.seq,
        });

        // Replying in the forked topic without @mention auto-routes to assistantB.
        yield* bot.command({
          type: "postMessage",
          channelId: "general",
          thread: forkedRoot.seq,
          text: "沿着这个分支继续",
        });
        const afterAutoReply = yield* waitFor((snapshot) =>
          snapshot.messages.some(
            (m) =>
              m.channelId === "general" && m.thread === forkedRoot.seq && m.card?.kind === "answer",
          ),
        );
        const autoAnswer = afterAutoReply.messages.find(
          (m) =>
            m.channelId === "general" && m.thread === forkedRoot.seq && m.card?.kind === "answer",
        );
        expect(autoAnswer?.by).toBe(assistantB.id);
      }).pipe(Effect.provide(layer));
    }),
);

it.effect(
  "forkTopic falls back to underlying thread runs when legacy task-result messages lack sourceRunId, and triggers native thread.fork with delta-only prompt",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const baseDir = yield* Effect.acquireRelease(
          fs.makeTempDirectory({ prefix: "t3-bot-legacy-fork-" }),
          (dir) => fs.remove(dir, { recursive: true }).pipe(Effect.ignore),
        );
        const botDir = path.join(baseDir, "bot");
        const roomDir = path.join(botDir, "rooms", "c-policy");
        yield* fs.makeDirectory(roomDir, { recursive: true });

        const legacyTaskThreadId = ThreadId.make("bot:task:legacy-weapon-1");
        const legacyProjectId = ProjectId.make("project:dev-workspace");
        const run1Id = RunId.make("run:legacy-weapon:1");
        const run2Id = RunId.make("run:legacy-weapon:2");

        const assistants: ReadonlyArray<BotAssistant> = [lead, dev];
        const channels = [
          {
            id: "c-policy",
            name: "经营管理新政策",
            kind: "channel",
            createdAt: "2026-12-30T09:00:00.000Z",
          },
        ];
        const tasks: ReadonlyArray<BotTask> = [
          {
            id: "task-weapon-1",
            channelId: "c-policy",
            requestSeq: 1,
            recordSeq: 1,
            requesterId: lead.id,
            doerId: dev.id,
            title: "汇总本次需求中 weapon 相关代码的全部变动",
            brief: "对照 origin/master 梳理 weapon 相关代码改动",
            status: "done",
            threadId: String(legacyTaskThreadId),
            projectId: String(legacyProjectId),
            createdAt: "2026-12-30T10:00:00.000Z",
            endedAt: "2026-12-30T10:06:00.000Z",
          },
        ];
        const legacyMessages: ReadonlyArray<BotMessage> = [
          {
            seq: 1,
            channelId: "c-policy",
            by: lead.id,
            text: "已直接派发开发助手在独立话题对照 origin/master 梳理 weapon 改动",
            mentions: [dev.id],
            card: {
              kind: "task",
              state: "done",
              notes: [],
              taskId: "task-weapon-1",
              title: "汇总本次需求中 weapon 相关代码的全部变动",
            },
            createdAt: "2026-12-30T10:00:00.000Z",
          },
          {
            seq: 2,
            channelId: "c-policy",
            by: dev.id,
            thread: 1,
            replyTo: 1,
            text: "第一轮交付：app/agency_management_strategy 全部改动清单",
            mentions: [],
            // Intentionally omit sourceRunId to simulate pre-v0.1.66 persisted task-result messages.
            card: {
              kind: "task-result",
              state: "done",
              notes: [],
              taskId: "task-weapon-1",
              title: "汇总本次需求中 weapon 相关代码的全部变动",
            },
            createdAt: "2026-12-30T10:01:00.000Z",
          },
          {
            seq: 3,
            channelId: "c-policy",
            by: "user",
            thread: 1,
            text: "只需要梳理 xxx_weapon 的变化即可",
            mentions: [dev.id],
            createdAt: "2026-12-30T10:03:00.000Z",
          },
          {
            seq: 4,
            channelId: "c-policy",
            by: dev.id,
            thread: 1,
            replyTo: 3,
            text: "第二轮交付：xxx_weapon 精准变动说明",
            mentions: [],
            // Also omit sourceRunId here.
            card: {
              kind: "task-result",
              state: "done",
              notes: [],
              taskId: "task-weapon-1",
              title: "汇总本次需求中 weapon 相关代码的全部变动",
            },
            createdAt: "2026-12-30T10:05:30.000Z",
          },
          {
            seq: 5,
            channelId: "c-policy",
            by: "user",
            thread: 1,
            text: "顺便也确认下接口兼容风险",
            mentions: [],
            createdAt: "2026-12-30T10:07:00.000Z",
          },
        ];

        yield* fs.writeFileString(path.join(botDir, "assistants.json"), JSON.stringify(assistants));
        yield* fs.writeFileString(path.join(botDir, "channels.json"), JSON.stringify(channels));
        yield* fs.writeFileString(path.join(botDir, "tasks.json"), JSON.stringify(tasks));
        yield* fs.writeFileString(path.join(botDir, "bindings.json"), JSON.stringify({}));
        yield* fs.writeFileString(path.join(botDir, "inbox.json"), JSON.stringify([]));
        yield* fs.writeFileString(
          path.join(roomDir, "log.jsonl"),
          `${legacyMessages.map((message) => JSON.stringify({ v: 1, kind: "message", message })).join("\n")}\n`,
        );

        const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
        const dispatchedForks: Array<
          Extract<OrchestrationV2ServerCommand, { readonly type: "thread.fork" }>
        > = [];
        const launchedIds: Array<string> = [];
        const sentPrompts: Array<{ readonly threadId: string; readonly text: string }> = [];

        const threadRuns: ReadonlyArray<OrchestrationV2Run> = [
          {
            ...makeBotRun(legacyTaskThreadId, MessageId.make("legacy:m1"), "completed"),
            id: run1Id,
            ordinal: 1,
            requestedAt: DateTime.makeUnsafe("2026-12-30T10:00:01.000Z"),
            startedAt: DateTime.makeUnsafe("2026-12-30T10:00:02.000Z"),
            completedAt: DateTime.makeUnsafe("2026-12-30T10:00:58.000Z"),
          },
          {
            ...makeBotRun(legacyTaskThreadId, MessageId.make("legacy:m2"), "completed"),
            id: run2Id,
            ordinal: 2,
            requestedAt: DateTime.makeUnsafe("2026-12-30T10:03:01.000Z"),
            startedAt: DateTime.makeUnsafe("2026-12-30T10:03:02.000Z"),
            completedAt: DateTime.makeUnsafe("2026-12-30T10:05:28.000Z"),
          },
        ];

        const layer = makeBotTestLayer(events, {
          baseDir,
          initialThreadProjectIds: {
            [String(legacyTaskThreadId)]: legacyProjectId,
          },
          dispatch: (command) => {
            if (command.type === "thread.fork") {
              dispatchedForks.push(command);
            }
            return Effect.succeed({ sequence: 0, storedEvents: [] });
          },
          getThreadRecords: (threadId) =>
            Effect.succeed({
              runs: String(threadId) === String(legacyTaskThreadId) ? threadRuns : [],
              turnItems: [],
            } as unknown as OrchestrationV2ThreadProjection),
          onLaunch: ({ threadId }) => {
            launchedIds.push(String(threadId));
          },
          sendToThread: ({ threadId, messageId, text }) => {
            sentPrompts.push({ threadId: String(threadId), text });
            return Effect.succeed({
              message: { attachments: [] },
              delivery: "started",
              run: makeBotRun(threadId, messageId, "running"),
            } as unknown as ThreadManagementSendResult);
          },
        });

        yield* Effect.gen(function* () {
          const bot = yield* Bot;
          const waitFor = (
            predicate: (snapshot: Effect.Success<Bot["Service"]["snapshot"]>) => boolean,
          ) =>
            Effect.gen(function* () {
              const initial = yield* bot.snapshot;
              if (predicate(initial)) return initial;
              return yield* bot.streamChanges.pipe(
                Stream.filter(predicate),
                Stream.take(1),
                Stream.runHead,
                Effect.flatMap(
                  Option.match({ onNone: () => bot.snapshot, onSome: Effect.succeed }),
                ),
              );
            });

          // 1. Mid-topic fork at seq 3 (after dev's first reply #2, before #4) must match run1Id by timestamp.
          const midFork = yield* bot.command({
            type: "forkTopic",
            channelId: "c-policy",
            threadSeq: 1,
            cutoffSeq: 3,
            clientRef: "legacy-mid-fork",
          });
          const midRoot = midFork.messages.find((m) => m.clientRef === "legacy-mid-fork")!;
          expect(midRoot.forwardedBundle?.forkSources?.[dev.id]).toEqual({
            threadId: String(legacyTaskThreadId),
            runId: String(run1Id),
            seenUpToSeq: 2,
          });
          // Lead's task dispatch card (#1) must NOT create a bogus fork anchor for lead.
          expect(midRoot.forwardedBundle?.forkSources?.[lead.id]).toBeUndefined();

          // 2. Full-topic fork at seq 5 (after dev's latest reply #4 + trailing user note #5) matches run2Id.
          const fullFork = yield* bot.command({
            type: "forkTopic",
            channelId: "c-policy",
            threadSeq: 1,
            cutoffSeq: 5,
            clientRef: "legacy-full-fork",
          });
          const fullRoot = fullFork.messages.find((m) => m.clientRef === "legacy-full-fork")!;
          expect(fullRoot.forwardedBundle?.forkSources?.[dev.id]).toEqual({
            threadId: String(legacyTaskThreadId),
            runId: String(run2Id),
            seenUpToSeq: 4,
          });

          // 3. Mentioning dev in the forked topic must dispatch native thread.fork, NOT launch a fresh thread,
          //    mark the bundle as forked, and send only the unseen delta (#5) rather than the full 1..4 history.
          yield* bot.command({
            type: "postMessage",
            channelId: "c-policy",
            thread: fullRoot.seq,
            text: `@${dev.name} 你好`,
          });
          const afterMention = yield* waitFor((snapshot) =>
            snapshot.bindings.some(
              (b) =>
                b.channelId === "c-policy" &&
                b.assistantId === dev.id &&
                b.thread === fullRoot.seq &&
                b.lastSeenSeq !== undefined,
            ),
          );
          const updatedRoot = afterMention.messages.find(
            (m) => m.channelId === "c-policy" && m.seq === fullRoot.seq,
          )!;
          expect(updatedRoot.forwardedBundle?.forked).toBe(true);
          expect(updatedRoot.forwardedBundle?.forkSources?.[dev.id]?.forked).toBe(true);
          expect(dispatchedForks).toHaveLength(1);
          expect(dispatchedForks[0]!.sourceThreadId).toBe(legacyTaskThreadId);
          expect(dispatchedForks[0]!.sourcePoint).toEqual({ type: "run", runId: run2Id });
          expect(launchedIds).toHaveLength(0);

          expect(sentPrompts).toHaveLength(1);
          expect(sentPrompts[0]!.threadId).toBe(String(dispatchedForks[0]!.targetThreadId));
          expect(sentPrompts[0]!.text).toContain("顺便也确认下接口兼容风险");
          expect(sentPrompts[0]!.text).not.toContain("app/agency_management_strategy");
          expect(sentPrompts[0]!.text).not.toContain("xxx_weapon 精准变动说明");
        }).pipe(Effect.provide(layer));
      }).pipe(Effect.provide(NodeServices.layer)),
    ),
);

it.effect(
  "forkTopic resolves outer-channel binding for main-timeline root replies, omits quoted history when fully seen, and stamps sourceRunId on chat_report",
  () =>
    Effect.gen(function* () {
      const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
      const dispatchedForks: Array<
        Extract<OrchestrationV2ServerCommand, { readonly type: "thread.fork" }>
      > = [];
      const sentPrompts: Array<{ readonly threadId: string; readonly text: string }> = [];
      const layer = makeBotTestLayer(events, {
        dispatch: (command) => {
          if (command.type === "thread.fork") {
            dispatchedForks.push(command);
          }
          return Effect.succeed({ sequence: 0, storedEvents: [] });
        },
        sendToThread: ({ threadId, messageId, text }) => {
          sentPrompts.push({ threadId: String(threadId), text });
          return Effect.succeed({
            message: { attachments: [] },
            delivery: "started",
            run: makeBotRun(threadId, messageId, "running"),
          } as unknown as ThreadManagementSendResult);
        },
      });

      yield* Effect.gen(function* () {
        const bot = yield* Bot;
        const waitFor = (
          predicate: (snapshot: Effect.Success<Bot["Service"]["snapshot"]>) => boolean,
        ) =>
          Effect.gen(function* () {
            const initial = yield* bot.snapshot;
            if (predicate(initial)) return initial;
            return yield* bot.streamChanges.pipe(
              Stream.filter(predicate),
              Stream.take(1),
              Stream.runHead,
              Effect.flatMap(Option.match({ onNone: () => bot.snapshot, onSome: Effect.succeed })),
            );
          });

        const base = yield* bot.snapshot;
        const leadAssistant = base.assistants[0]!;
        const devAssistant = base.assistants.find((a) => a.id !== leadAssistant.id)!;

        // 1. Main-timeline reply from leadAssistant becomes the root of a topic; forking it must resolve
        //    the outer-channel bindingKey(general, leadAssistant.id, undefined).
        const posted = yield* bot.command({
          type: "postMessage",
          channelId: "general",
          text: `@${leadAssistant.name} 给个方案结论`,
        });
        const leadOuterBinding = posted.bindings.find(
          (b) =>
            b.channelId === "general" &&
            b.assistantId === leadAssistant.id &&
            b.thread === undefined,
        )!;
        const leadOuterThreadId = ThreadId.make(leadOuterBinding.threadId);
        const leadMainReply = posted.messages.find(
          (m) =>
            m.channelId === "general" &&
            m.thread === undefined &&
            m.by === leadAssistant.id &&
            m.card?.kind === "answer",
        )!;
        yield* Queue.offer(events.get(leadOuterThreadId)!, {
          sequence: 1,
          event: {
            id: EventId.make("end:outer-root-reply"),
            occurredAt: at,
            threadId: leadOuterThreadId,
            type: "run.updated",
            payload: makeBotRun(leadOuterThreadId, MessageId.make("bot:outer-root"), "completed"),
          },
        } as unknown as OrchestrationV2StoredEvent);
        const settledMain = yield* waitFor(
          (snapshot) =>
            snapshot.messages.find((m) => m.channelId === "general" && m.seq === leadMainReply.seq)
              ?.card?.state === "done",
        );
        const settledMainReply = settledMain.messages.find(
          (m) => m.channelId === "general" && m.seq === leadMainReply.seq,
        )!;
        expect(settledMainReply.sourceRunId).toBeDefined();

        const forked = yield* bot.command({
          type: "forkTopic",
          channelId: "general",
          threadSeq: settledMainReply.seq,
          cutoffSeq: settledMainReply.seq,
          clientRef: "outer-root-fork",
        });
        const forkedRoot = forked.messages.find((m) => m.clientRef === "outer-root-fork")!;
        expect(forkedRoot.forwardedBundle?.forkSources?.[leadAssistant.id]).toEqual({
          threadId: leadOuterBinding.threadId,
          runId: settledMainReply.sourceRunId,
          seenUpToSeq: settledMainReply.seq,
        });

        // Follow up directly in the forked topic: native fork succeeds and skips <quoted_room_history> completely.
        const promptsBefore = sentPrompts.length;
        yield* bot.command({
          type: "postMessage",
          channelId: "general",
          thread: forkedRoot.seq,
          text: "继续细化第一步",
        });
        yield* waitFor((snapshot) =>
          snapshot.bindings.some(
            (b) =>
              b.channelId === "general" &&
              b.assistantId === leadAssistant.id &&
              b.thread === forkedRoot.seq &&
              b.lastSeenSeq !== undefined,
          ),
        );
        expect(dispatchedForks).toHaveLength(1);
        expect(dispatchedForks[0]!.sourceThreadId).toBe(leadOuterThreadId);
        expect(sentPrompts.length).toBeGreaterThan(promptsBefore);
        expect(sentPrompts.at(-1)!.text).not.toContain("<quoted_room_history>");

        // 2. chat_report inside a running task stamps sourceRunId on the task-report message.
        yield* bot.command({
          type: "postMessage",
          channelId: "general",
          text: `@${leadAssistant.name} 派个排查任务`,
        });
        yield* bot.startTask(leadOuterBinding.threadId, {
          title: "阶段汇报 sourceRunId 验证",
          brief: "汇报进度",
          say: `交给 ${devAssistant.name}`,
          assistant: devAssistant.id,
          channel: "general",
        });
        const afterTaskLaunch = yield* waitFor((snapshot) =>
          snapshot.tasks.some(
            (task) => task.title === "阶段汇报 sourceRunId 验证" && task.threadId !== null,
          ),
        );
        const runningTask = afterTaskLaunch.tasks.find(
          (task) => task.title === "阶段汇报 sourceRunId 验证",
        )!;
        yield* bot.reportTask(runningTask.threadId!, "已完成阶段排查", false);
        const afterReport = yield* bot.snapshot;
        const reportMsg = afterReport.messages.find(
          (m) =>
            m.channelId === "general" &&
            m.thread === runningTask.recordSeq &&
            m.card?.kind === "task-report",
        );
        expect(reportMsg?.sourceRunId).toBeDefined();
      }).pipe(Effect.provide(layer));
    }),
);

it("preserves full forwarded topic content and speaker names in topic context, quotes, and messageWords", () => {
  const lead: BotAssistant = {
    id: "lead",
    name: "主管",
    tagline: "协调与拆分",
    job: "",
    canDispatch: true,
    workspaceRoot: "",
    modelSelection: null,
    runtimeMode: "full-access",
  };
  const researcher: BotAssistant = {
    id: "researcher",
    name: "技术方案与调研",
    tagline: "调研技术方案",
    job: "",
    canDispatch: false,
    workspaceRoot: "",
    modelSelection: null,
    runtimeMode: "full-access",
  };
  const longFirst = `第一段详细背景：${"策略配置全量切换步骤说明。".repeat(45)}结尾标记ALPHA`;
  const longSecond = `第二段技术结论：${"reward_type 由任务引擎侧驱动，字段含义如下。".repeat(45)}结尾标记BETA`;
  const forwardedRoot: BotMessage = {
    seq: 10,
    channelId: "general",
    by: "user",
    text: "",
    mentions: [],
    forwardedBundle: {
      title: "来自「解读 management_strategy_config TCC 全量」的聊天记录",
      sourceChannelId: "policy",
      sourceThread: 3,
      items: [
        { seq: 3, by: lead.id, text: longFirst, createdAt: "2026-01-01T00:00:00.000Z" },
        { seq: 4, by: researcher.id, text: longSecond, createdAt: "2026-01-01T00:01:00.000Z" },
      ],
    },
    createdAt: "2026-01-01T00:02:00.000Z",
  };
  const followUp: BotMessage = {
    seq: 11,
    channelId: "general",
    thread: 10,
    by: "user",
    text: "@开发助手 总结一下进度",
    mentions: [],
    createdAt: "2026-01-01T00:03:00.000Z",
  };
  const quotedFollowUp: BotMessage = {
    seq: 11,
    channelId: "general",
    replyTo: 10,
    by: "user",
    text: "@开发助手 总结一下进度",
    mentions: [],
    createdAt: "2026-01-01T00:03:00.000Z",
  };

  // Topic root in `earlier` must NOT be chopped to 400 chars by channelContext.
  const prompt = messageTurnPrompt({
    assistant: lead,
    assistants: [lead, researcher],
    channelName: "常规",
    channelKind: "channel",
    earlier: [forwardedRoot],
    message: followUp,
    quoted: undefined,
    isFirstTurn: true,
  });
  expect(prompt).toContain("[主管] #3:");
  expect(prompt).toContain("[技术方案与调研] #4:");
  expect(prompt).toContain("结尾标记ALPHA");
  expect(prompt).toContain("结尾标记BETA");
  expect(prompt).toContain("from policy topic #3");

  // Quoting a forwarded bundle message must also include its full transcript rather than a 200-char stub.
  const quotedPrompt = messageTurnPrompt({
    assistant: lead,
    assistants: [lead, researcher],
    channelName: "常规",
    channelKind: "channel",
    earlier: [],
    message: quotedFollowUp,
    quoted: forwardedRoot,
    isFirstTurn: true,
  });
  expect(quotedPrompt).toContain("结尾标记ALPHA");
  expect(quotedPrompt).toContain("结尾标记BETA");
});

it.effect(
  "reconciles a working turn when the underlying run has already completed without a stream event",
  () =>
    Effect.gen(function* () {
      const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
      const runsByThread = new Map<string, Array<OrchestrationV2Run>>();
      const itemsByThread = new Map<string, Array<OrchestrationV2TurnItem>>();
      const layer = makeBotTestLayer(events, {
        sendToThread: ({ threadId, messageId }) =>
          Effect.sync(() => {
            const run = makeBotRun(threadId, messageId, "running");
            // Simulate a run that already completed on the thread before follow() receives a stream event.
            runsByThread.set(String(threadId), [{ ...run, status: "completed" }]);
            itemsByThread.set(String(threadId), [
              {
                id: "item-reconcile-1",
                type: "assistant_message",
                ordinal: 1,
                runId: run.id,
                text: "底层其实已经跑完了",
                streaming: false,
              } as unknown as OrchestrationV2TurnItem,
            ]);
            return {
              message: { attachments: [] },
              delivery: "started",
              run,
            } as unknown as ThreadManagementSendResult;
          }),
        getThreadRecords: (threadId) =>
          Effect.succeed({
            runs: runsByThread.get(String(threadId)) ?? [],
            turnItems: itemsByThread.get(String(threadId)) ?? [],
          } as unknown as OrchestrationV2ThreadProjection),
      });

      yield* Effect.gen(function* () {
        const bot = yield* Bot;
        const base = yield* bot.snapshot;
        const lead = base.assistants[0]!;
        const openedDm = yield* bot.command({ type: "openDm", assistantId: lead.id });
        const leadDm = openedDm.channels.find((c) => c.kind === "dm" && c.assistantId === lead.id)!;

        yield* bot.command({
          type: "postMessage",
          channelId: leadDm.id,
          text: "帮我查个东西",
        });

        const settled = yield* Effect.gen(function* () {
          const snap = yield* bot.snapshot;
          if (
            snap.messages.some(
              (m) =>
                m.channelId === leadDm.id &&
                m.by === lead.id &&
                m.card?.state === "done" &&
                m.text === "底层其实已经跑完了",
            )
          ) {
            return snap;
          }
          return yield* Stream.runHead(
            bot.streamChanges.pipe(
              Stream.filter((s) =>
                s.messages.some(
                  (m) =>
                    m.channelId === leadDm.id &&
                    m.by === lead.id &&
                    m.card?.state === "done" &&
                    m.text === "底层其实已经跑完了",
                ),
              ),
            ),
          ).pipe(Effect.map(Option.getOrThrow));
        });

        expect(
          settled.messages.some(
            (m) =>
              m.channelId === leadDm.id &&
              m.by === lead.id &&
              m.card?.state === "done" &&
              m.text === "底层其实已经跑完了",
          ),
        ).toBe(true);
      }).pipe(Effect.provide(layer));
    }),
);

it.effect("force-settles a stuck working turn via stopTurn when run.interrupt fails", () =>
  Effect.gen(function* () {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    const layer = makeBotTestLayer(events, {
      dispatch: (cmd) =>
        cmd.type === "run.interrupt"
          ? Effect.fail({ message: "run already inactive" } as never)
          : Effect.succeed({ sequence: 0, storedEvents: [] }),
      getThreadRecords: () =>
        Effect.succeed({
          runs: [],
          turnItems: [],
        } as unknown as OrchestrationV2ThreadProjection),
    });

    yield* Effect.gen(function* () {
      const bot = yield* Bot;
      const base = yield* bot.snapshot;
      const lead = base.assistants[0]!;
      const openedDm = yield* bot.command({ type: "openDm", assistantId: lead.id });
      const leadDm = openedDm.channels.find((c) => c.kind === "dm" && c.assistantId === lead.id)!;

      const posted = yield* bot.command({
        type: "postMessage",
        channelId: leadDm.id,
        text: "一直卡住不回消息",
      });
      const workingCard = posted.messages.find(
        (m) => m.channelId === leadDm.id && m.by === lead.id && m.card?.state === "working",
      )!;
      expect(workingCard).toBeDefined();

      // Stopping must force-settle the card even when run.interrupt rejects and no terminal event arrives.
      yield* bot.command({
        type: "stopTurn",
        channelId: leadDm.id,
        seq: workingCard.seq,
      });

      const settled = yield* Effect.gen(function* () {
        const snap = yield* bot.snapshot;
        if (
          snap.messages.find((m) => m.channelId === leadDm.id && m.seq === workingCard.seq)?.card
            ?.state === "failed"
        ) {
          return snap;
        }
        return yield* Stream.runHead(
          bot.streamChanges.pipe(
            Stream.filter(
              (s) =>
                s.messages.find((m) => m.channelId === leadDm.id && m.seq === workingCard.seq)?.card
                  ?.state === "failed",
            ),
          ),
        ).pipe(Effect.map(Option.getOrThrow));
      });

      const stoppedCard = settled.messages.find(
        (m) => m.channelId === leadDm.id && m.seq === workingCard.seq,
      )!;
      expect(stoppedCard.card?.state).toBe("failed");
    }).pipe(Effect.provide(layer));
  }),
);

it("outerChannelContext formats up to 10 outer messages with first-person self label and noise filtering", () => {
  const assistant = { id: "mira", name: "米拉" };
  const speaker = (id: string) => (id === "user" ? "用户" : id === "mira" ? "米拉" : id);
  const baseMessage = (
    seq: number,
    by: string,
    text: string,
    card?: BotMessage["card"],
  ): BotMessage => ({
    channelId: "general",
    seq,
    by,
    text,
    mentions: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    ...(card === undefined ? {} : { card }),
  });

  const messages: Array<BotMessage> = [];
  for (let seq = 1; seq <= 12; seq += 1) {
    messages.push(baseMessage(seq, seq % 2 === 0 ? "mira" : "user", `外层消息-${seq}`));
  }
  messages.push(
    baseMessage(13, "mira", "", { kind: "answer", state: "failed", notes: [], reason: "boom" }),
    baseMessage(14, "user", "任务补充", { kind: "task-note", state: "done", notes: [] }),
    baseMessage(15, "mira", "A".repeat(450)),
    baseMessage(16, "user", "B".repeat(450)),
  );

  const formatted = outerChannelContext(messages, assistant, speaker);
  const lines = formatted.split("\n");
  expect(lines).toHaveLength(10);
  expect(formatted).not.toContain("#1 ");
  expect(formatted).not.toContain("#4 ");
  expect(formatted).toContain("[用户] #5 外层消息-5");
  expect(formatted).toContain("[You (米拉)] #6 外层消息-6");
  expect(formatted).not.toContain("#13");
  expect(formatted).not.toContain("#14");
  // Self messages allow up to 700 chars; others truncate at 300 chars.
  expect(formatted).toContain(`[You (米拉)] #15 ${"A".repeat(450)}`);
  expect(formatted).toContain(`[用户] #16 ${"B".repeat(300)}…`);
});

it.effect(
  "injects up to 10 outer channel messages on first topic turn only for assistants who chatted in the outer channel, not follow-ups or dispatched tasks",
  () =>
    Effect.gen(function* () {
      const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
      const promptsByThread = new Map<string, Array<string>>();
      const launchPromptByThread = new Map<string, string>();
      const layer = makeBotTestLayer(events, {
        onLaunch: ({ threadId, prompt }) => {
          if (prompt !== undefined) {
            launchPromptByThread.set(String(threadId), prompt);
          }
        },
        sendToThread: ({ threadId, messageId, text }) => {
          const list = promptsByThread.get(String(threadId)) ?? [];
          list.push(text);
          promptsByThread.set(String(threadId), list);
          return Effect.succeed({
            message: { attachments: [] },
            delivery: "started",
            run: makeBotRun(threadId, messageId, "running"),
          } as unknown as ThreadManagementSendResult);
        },
        getThreadRecords: () =>
          Effect.succeed({
            turnItems: [said(1, "外层回复结论")],
          } as unknown as OrchestrationV2ThreadProjection),
      });

      yield* Effect.gen(function* () {
        const bot = yield* Bot;
        const waitFor = (
          predicate: (snapshot: Effect.Success<Bot["Service"]["snapshot"]>) => boolean,
        ) =>
          Effect.gen(function* () {
            const initial = yield* bot.snapshot;
            if (predicate(initial)) return initial;
            return yield* bot.streamChanges.pipe(
              Stream.filter(predicate),
              Stream.take(1),
              Stream.runHead,
              Effect.flatMap(Option.match({ onNone: () => bot.snapshot, onSome: Effect.succeed })),
            );
          });

        const base = yield* bot.snapshot;
        const lead = base.assistants[0]!;
        const other = base.assistants.find((a) => a.id !== lead.id)!;
        const withHelper = yield* bot.command({
          type: "saveAssistant",
          assistant: {
            ...other,
            id: "helper",
            name: "小帮手",
          },
        });
        const helper = withHelper.assistants.find((a) => a.id === "helper")!;
        const created = yield* bot.command({
          type: "createChannel",
          name: "研发讨论",
          memberIds: [other.id, helper.id, lead.id],
        });
        const channelId = created.channels.find((c) => c.name === "研发讨论")!.id;

        // 1. Post 6 early outer messages to helper, then chat with other and settle other's reply,
        // then post 4 more messages to helper so other's reply is inside the latest 10 outer
        // messages before topicRoot while the earliest messages fall outside the 10-message cap.
        for (let i = 1; i <= 6; i += 1) {
          yield* bot.command({
            type: "postMessage",
            channelId,
            text: `@${helper.name} 更早的外层消息-${i}`,
          });
        }
        const firstOuter = yield* bot.command({
          type: "postMessage",
          channelId,
          text: `@${other.name} 外层最近讨论`,
        });
        const otherOuterBinding = firstOuter.bindings.find(
          (b) => b.channelId === channelId && b.assistantId === other.id && b.thread === undefined,
        )!;
        const otherOuterThreadId = ThreadId.make(otherOuterBinding.threadId);
        const otherOuterCard = firstOuter.messages.findLast(
          (m) => m.channelId === channelId && m.by === other.id && m.card?.kind === "answer",
        )!;
        yield* Queue.offer(events.get(otherOuterThreadId)!, {
          sequence: 1,
          event: {
            id: EventId.make("end:outer-other"),
            occurredAt: at,
            threadId: otherOuterThreadId,
            type: "run.updated",
            payload: makeBotRun(otherOuterThreadId, MessageId.make("bot:outer-other"), "completed"),
          },
        } as unknown as OrchestrationV2StoredEvent);
        yield* waitFor(
          (snapshot) =>
            snapshot.messages.find((m) => m.channelId === channelId && m.seq === otherOuterCard.seq)
              ?.card?.state === "done",
        );

        let latest = yield* bot.snapshot;
        for (let i = 1; i <= 5; i += 1) {
          latest = yield* bot.command({
            type: "postMessage",
            channelId,
            text: `@${helper.name} 群里背景消息-${i}`,
          });
        }
        const topicRoot = latest.messages.find(
          (m) => m.channelId === channelId && m.text === `@${helper.name} 群里背景消息-5`,
        )!;

        // 2. Open a topic on topicRoot and @other (who chatted within the recent 10 outer messages).
        yield* bot.command({
          type: "postMessage",
          channelId,
          thread: topicRoot.seq,
          text: `@${other.name} 顺着刚才聊的继续展开`,
        });
        const topicTurn1 = yield* waitFor((snapshot) =>
          snapshot.bindings.some(
            (b) =>
              b.channelId === channelId &&
              b.assistantId === other.id &&
              b.thread === topicRoot.seq &&
              b.lastSeenSeq !== undefined,
          ),
        );
        const otherTopicBinding = topicTurn1.bindings.find(
          (b) =>
            b.channelId === channelId && b.assistantId === other.id && b.thread === topicRoot.seq,
        )!;
        const otherTopicPrompts = promptsByThread.get(otherTopicBinding.threadId) ?? [];
        expect(otherTopicPrompts).toHaveLength(1);
        expect(otherTopicPrompts[0]).toContain("<outer_channel_background>");
        const outerSection = otherTopicPrompts[0]!
          .split("<outer_channel_background>")[1]!
          .split("</outer_channel_background>")[0]!;
        expect(outerSection).toContain("外层最近讨论");
        expect(outerSection).toContain(`[You (${other.name})]`);
        expect(outerSection).toContain("外层回复结论");
        expect(outerSection).toContain("群里背景消息-4");
        expect(outerSection).not.toContain("更早的外层消息-1");
        expect(outerSection).not.toContain("更早的外层消息-2");
        expect(outerSection).not.toContain("群里背景消息-5");

        // Settle other's first topic turn, then send a follow-up in the same topic: no re-injection.
        const otherTopicThreadId = ThreadId.make(otherTopicBinding.threadId);
        const otherTopicCard1 = topicTurn1.messages.find(
          (m) =>
            m.channelId === channelId &&
            m.thread === topicRoot.seq &&
            m.by === other.id &&
            m.card?.kind === "answer",
        )!;
        yield* Queue.offer(events.get(otherTopicThreadId)!, {
          sequence: 1,
          event: {
            id: EventId.make("end:topic-other-1"),
            occurredAt: at,
            threadId: otherTopicThreadId,
            type: "run.updated",
            payload: makeBotRun(
              otherTopicThreadId,
              MessageId.make("bot:topic-other-1"),
              "completed",
            ),
          },
        } as unknown as OrchestrationV2StoredEvent);
        yield* waitFor(
          (snapshot) =>
            snapshot.messages.find(
              (m) => m.channelId === channelId && m.seq === otherTopicCard1.seq,
            )?.card?.state === "done",
        );

        yield* bot.command({
          type: "postMessage",
          channelId,
          thread: topicRoot.seq,
          text: `@${other.name} 第二轮追问`,
        });
        yield* waitFor((snapshot) =>
          snapshot.bindings.some(
            (b) =>
              b.channelId === channelId &&
              b.assistantId === other.id &&
              b.thread === topicRoot.seq &&
              (promptsByThread.get(b.threadId)?.length ?? 0) >= 2,
          ),
        );
        expect(promptsByThread.get(otherTopicBinding.threadId)).toHaveLength(2);
        expect(promptsByThread.get(otherTopicBinding.threadId)![1]).not.toContain(
          "<outer_channel_background>",
        );

        // 3. @lead (who never chatted in this outer channel) in the same topic: no outer background injected.
        yield* bot.command({
          type: "postMessage",
          channelId,
          thread: topicRoot.seq,
          text: `@${lead.name} 你也来看看`,
        });
        const leadTurn = yield* waitFor((snapshot) =>
          snapshot.bindings.some(
            (b) =>
              b.channelId === channelId &&
              b.assistantId === lead.id &&
              b.thread === topicRoot.seq &&
              b.lastSeenSeq !== undefined,
          ),
        );
        const leadTopicBinding = leadTurn.bindings.find(
          (b) =>
            b.channelId === channelId && b.assistantId === lead.id && b.thread === topicRoot.seq,
        )!;
        const leadTopicPrompts = promptsByThread.get(leadTopicBinding.threadId) ?? [];
        expect(leadTopicPrompts).toHaveLength(1);
        expect(leadTopicPrompts[0]).not.toContain("<outer_channel_background>");

        // 4. Push 7 more unrelated outer messages so other's outer reply falls outside the recent 10;
        // opening a new topic now should NOT inject unrelated outer messages for other.
        for (let i = 6; i <= 12; i += 1) {
          latest = yield* bot.command({
            type: "postMessage",
            channelId,
            text: `@${helper.name} 群里背景消息-${i}`,
          });
        }
        const staleTopicRoot = latest.messages.find(
          (m) => m.channelId === channelId && m.text === `@${helper.name} 群里背景消息-12`,
        )!;
        yield* bot.command({
          type: "postMessage",
          channelId,
          thread: staleTopicRoot.seq,
          text: `@${other.name} 很久以后开的新话题`,
        });
        const staleTurn = yield* waitFor((snapshot) =>
          snapshot.bindings.some(
            (b) =>
              b.channelId === channelId &&
              b.assistantId === other.id &&
              b.thread === staleTopicRoot.seq &&
              b.lastSeenSeq !== undefined,
          ),
        );
        const staleBinding = staleTurn.bindings.find(
          (b) =>
            b.channelId === channelId &&
            b.assistantId === other.id &&
            b.thread === staleTopicRoot.seq,
        )!;
        const stalePrompts = promptsByThread.get(staleBinding.threadId) ?? [];
        expect(stalePrompts).toHaveLength(1);
        expect(stalePrompts[0]).not.toContain("<outer_channel_background>");

        // 5. Dispatched task assistant (chat_start_task) does not get outer channel background either.
        const leadPost = yield* bot.command({
          type: "postMessage",
          channelId: "general",
          text: `@${lead.name} 派个任务`,
        });
        const leadGeneralBinding = leadPost.bindings.find(
          (b) => b.channelId === "general" && b.assistantId === lead.id && b.thread === undefined,
        )!;
        yield* bot.startTask(leadGeneralBinding.threadId, {
          title: "独立派活测试",
          brief: "处理这个任务",
          say: `交给 ${other.name}`,
          assistant: other.id,
          channel: channelId,
        });
        const afterTask = yield* waitFor((snapshot) =>
          snapshot.tasks.some((task) => task.title === "独立派活测试" && task.threadId !== null),
        );
        const dispatchedTask = afterTask.tasks.find((task) => task.title === "独立派活测试")!;
        const taskPrompt = launchPromptByThread.get(dispatchedTask.threadId!);
        expect(taskPrompt).toBeDefined();
        expect(taskPrompt).not.toContain("<outer_channel_background>");
      }).pipe(Effect.provide(layer));
    }),
);

it.effect(
  "deleteAssistant archives former assistant identity, drops empty DMs, keeps non-empty DM history read-only, and clears archive on re-create",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    return Effect.gen(function* () {
      const bot = yield* Bot;

      // Create an assistant (which also creates a DM channel with intro messages).
      yield* bot.command({
        type: "saveAssistant",
        assistant: {
          id: "architect",
          name: "技术方案与调研",
          tagline: "架构与调研",
          avatarInk: "#fb7185",
          avatarShape: "pillow",
          job: "做方案调研",
          canDispatch: false,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "full-access",
        },
      });

      // Offboard the assistant: its DM has intro messages so the DM history stays,
      // while the assistant moves to formerAssistants with its name and avatar intact.
      const afterDelete = yield* bot.command({
        type: "deleteAssistant",
        id: "architect",
      });
      expect(afterDelete.assistants.some((a) => a.id === "architect")).toBe(false);
      expect(afterDelete.formerAssistants).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: "architect",
            name: "技术方案与调研",
            avatarInk: "#fb7185",
            avatarShape: "pillow",
          }),
        ]),
      );
      expect(afterDelete.channels.some((c) => c.id === "dm-architect")).toBe(true);

      // Sending new top-level messages to a departed assistant's DM is rejected.
      const exitPost = yield* Effect.exit(
        bot.command({
          type: "postMessage",
          channelId: "dm-architect",
          text: "还能发消息吗？",
        }),
      );
      expect(exitPost._tag).toBe("Failure");

      // Re-creating the assistant clears it from formerAssistants.
      const recreated = yield* bot.command({
        type: "saveAssistant",
        assistant: {
          id: "architect",
          name: "技术方案与调研",
          tagline: "回归",
          job: "做方案调研",
          canDispatch: false,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "full-access",
        },
      });
      expect(recreated.assistants.some((a) => a.id === "architect")).toBe(true);
      expect(recreated.formerAssistants?.some((a) => a.id === "architect") ?? false).toBe(false);

      // Clearing the DM history and deleting again removes the now-empty DM channel.
      yield* bot.command({ type: "clearChannelHistory", channelId: "dm-architect" });
      const afterEmptyDelete = yield* bot.command({
        type: "deleteAssistant",
        id: "architect",
      });
      expect(afterEmptyDelete.channels.some((c) => c.id === "dm-architect")).toBe(false);
      expect(afterEmptyDelete.formerAssistants?.some((a) => a.id === "architect")).toBe(true);
    }).pipe(Effect.provide(makeBotTestLayer(events)));
  },
);

it.effect(
  "persists lastBriefingDate on triggerBriefingNow and preserves it across saveProactive",
  () => {
    const events = new Map<ThreadId, Queue.Queue<OrchestrationV2StoredEvent>>();
    return Effect.gen(function* () {
      const bot = yield* Bot;
      const initial = yield* bot.snapshot;
      expect(initial.proactive?.lastBriefingDate).toBeUndefined();

      yield* bot.command({ type: "triggerBriefingNow" });
      yield* Effect.yieldNow;
      yield* TestClock.adjust("50 millis");

      const afterBriefing = yield* bot.snapshot;
      const persistedDate = afterBriefing.proactive?.lastBriefingDate;
      expect(persistedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      // Saving user proactive settings without lastBriefingDate must preserve the persisted date.
      const { lastBriefingDate: _omitted, ...configWithoutDate } = afterBriefing.proactive!;
      const afterSave = yield* bot.command({
        type: "saveProactive",
        config: {
          ...configWithoutDate,
          briefingTime: "10:30",
        },
      });
      expect(afterSave.proactive?.briefingTime).toBe("10:30");
      expect(afterSave.proactive?.lastBriefingDate).toBe(persistedDate);
    }).pipe(Effect.provide(makeBotTestLayer(events)));
  },
);
