import { describe, expect, it } from "vite-plus/test";

import {
  dayLabel,
  fullDateTime,
  groupProcessItems,
  isTopicSubscribed,
  listTime,
  ME,
  messageTime,
  partitionLiveProcess,
  pipelineStepsForTopic,
  projectRoomMainFlow,
  quoteChainMessages,
  quoteChainRootSeq,
  resolveTaskModelDisplay,
  resolveTopicState,
  roomLatestSeq,
  roomMessage,
  spaceAllTopics,
  spaceMessageTopics,
  spaceSettledTopics,
  spaceSubscribedTopics,
  spaceTasks,
  summarizeWorkStepGroup,
  type MxSpace,
  type MxTask,
} from "./messengerModel";
import type { BotProcessItem, ServerProvider } from "@t3tools/contracts";

describe("roomMessage", () => {
  it("resolves a quote in its room when message sequences overlap", () => {
    const other = {
      seq: 1,
      roomId: "other",
      by: ME,
      at: 0,
      text: "另一会话",
      kind: "text",
    } as const;
    const selected = { ...other, roomId: "selected", text: "实际引用" };
    const space: MxSpace = {
      assistants: [],
      rooms: [],
      messages: [other, selected],
      now: 0,
    };

    expect(roomMessage(space, selected.roomId, selected.seq)).toBe(selected);
    expect(roomMessage(space, other.roomId, other.seq)).toBe(other);
    expect(roomMessage(space, "unloaded", selected.seq)).toBeUndefined();
    expect(roomMessage(space, selected.roomId, 2)).toBeUndefined();
  });
});

describe("spaceTasks", () => {
  it("roots a task at its dispatch card, not at the report echoed to the main flow", () => {
    const task: MxTask = {
      id: "t-1",
      title: "查一下",
      brief: "检查状态",
      requesterId: "lead",
      doerId: "dev",
      roomId: "dm-lead",
      status: "failed",
      startedAt: 0,
      recordSeq: 2,
    };
    // As the server records a finished task: the card its topic hangs under, the delivery inside
    // the topic, and a summary of it posted at the bottom of the main flow.
    const space: MxSpace = {
      assistants: [],
      rooms: [
        { id: "dm-lead", kind: "dm", title: "主管", members: [ME, "lead"], lastAt: 0, unread: 0 },
      ],
      messages: [
        { seq: 1, roomId: "dm-lead", by: ME, at: 0, text: "帮忙查一下", kind: "text" },
        {
          seq: 2,
          roomId: "dm-lead",
          by: "lead",
          at: 0,
          text: "交给开发助手",
          kind: "dispatch",
          replyTo: 1,
          task,
        },
        {
          seq: 3,
          roomId: "dm-lead",
          by: "dev",
          at: 0,
          text: "查完了，一切正常。",
          kind: "answer",
          thread: 2,
          replyTo: 2,
          task,
        },
        {
          seq: 4,
          roomId: "dm-lead",
          by: "lead",
          at: 0,
          text: "查完了，一切正常。",
          kind: "report",
          replyTo: 1,
          task,
        },
      ],
      now: 0,
    };

    expect(spaceTasks(space)).toEqual([{ task, recordSeq: 2 }]);
  });

  it("includes tasks dispatched inside a shared topic and roots them at the topic recordSeq", () => {
    const devTask: MxTask = {
      id: "t-dev",
      title: "制作一个网页",
      brief: "写网页",
      requesterId: "lead",
      doerId: "dev",
      roomId: "general",
      status: "done",
      startedAt: 100,
      recordSeq: 10,
      threadId: "bot:task:dev",
      sessionTitle: "制作一个网页",
    };
    const reviewTask: MxTask = {
      id: "t-review",
      title: "审阅网页代码",
      brief: "审阅代码",
      requesterId: "lead",
      doerId: "research",
      roomId: "general",
      status: "done",
      startedAt: 200,
      recordSeq: 10,
      threadId: "bot:task:review",
      sessionTitle: "审阅网页代码",
    };
    const space: MxSpace = {
      assistants: [],
      rooms: [
        {
          id: "general",
          kind: "channel",
          title: "大厅",
          members: [ME, "lead", "dev", "research"],
          lastAt: 0,
          unread: 0,
        },
      ],
      messages: [
        { seq: 10, roomId: "general", by: "lead", at: 90, text: "先制作再审阅", kind: "answer" },
        {
          seq: 11,
          roomId: "general",
          by: "lead",
          at: 100,
          text: "交给开发助手",
          kind: "dispatch",
          thread: 10,
          task: devTask,
        },
        {
          seq: 12,
          roomId: "general",
          by: "dev",
          at: 150,
          text: "网页写好了",
          kind: "answer",
          thread: 10,
          task: devTask,
        },
        {
          seq: 13,
          roomId: "general",
          by: "lead",
          at: 200,
          text: "交给调研助手",
          kind: "dispatch",
          thread: 10,
          task: reviewTask,
        },
        {
          seq: 14,
          roomId: "general",
          by: "research",
          at: 250,
          text: "审阅完成",
          kind: "answer",
          thread: 10,
          task: reviewTask,
        },
      ],
      now: 300,
    };

    expect(spaceTasks(space)).toEqual([
      { task: reviewTask, recordSeq: 10 },
      { task: devTask, recordSeq: 10 },
    ]);
  });
});

describe("roomLatestSeq", () => {
  it("includes thread replies newer than the latest top-level message in the room", () => {
    const space: MxSpace = {
      assistants: [],
      rooms: [
        { id: "c-1", kind: "channel", title: "哈哈", members: [ME, "lead"], lastAt: 0, unread: 1 },
      ],
      messages: [
        { seq: 10, roomId: "c-1", by: ME, at: 0, text: "@主管 你好", kind: "text" },
        { seq: 11, roomId: "c-1", by: "lead", at: 0, text: "你好！", kind: "text" },
        { seq: 12, roomId: "c-1", by: "lead", at: 0, text: "补充回复", kind: "text", thread: 11 },
        { seq: 99, roomId: "c-2", by: "lead", at: 0, text: "其他频道", kind: "text" },
      ],
      now: 0,
    };

    expect(roomLatestSeq(space, "c-1")).toBe(12);
    expect(roomLatestSeq(space, "c-empty")).toBe(0);
  });
});

describe("resolveTaskModelDisplay", () => {
  it("resolves provider displayName and model shortName/name, falling back to raw ids", () => {
    const providers = [
      {
        instanceId: "claudeAgent",
        displayName: "Claude",
        models: [
          {
            slug: "claude-opus-4-6",
            name: "Claude Opus 4.6",
            shortName: "Opus 4.6",
            isCustom: false,
            capabilities: null,
          },
        ],
      },
    ] as unknown as ReadonlyArray<ServerProvider>;

    expect(
      resolveTaskModelDisplay({ instanceId: "claudeAgent", model: "claude-opus-4-6" }, providers),
    ).toMatchObject({
      providerLabel: "Claude",
      modelLabel: "Claude Opus 4.6",
      shortModelLabel: "Opus 4.6",
      fullLabel: "Claude / Claude Opus 4.6",
      rawLabel: "claudeAgent/claude-opus-4-6",
    });

    expect(
      resolveTaskModelDisplay({ instanceId: "custom", model: "foo" }, providers),
    ).toMatchObject({
      provider: undefined,
      providerLabel: "custom",
      modelLabel: "foo",
      shortModelLabel: "foo",
      fullLabel: "custom / foo",
      rawLabel: "custom/foo",
    });
  });
});

describe("projectRoomMainFlow", () => {
  it("returns an empty projection when the room has no task pipeline", () => {
    const space: MxSpace = {
      assistants: [],
      rooms: [
        { id: "c-1", kind: "channel", title: "大厅", members: [ME, "lead"], lastAt: 0, unread: 0 },
      ],
      messages: [{ seq: 1, roomId: "c-1", by: ME, at: 0, text: "普通消息", kind: "text" }],
      now: 0,
    };
    const room = space.rooms[0]!;

    expect(projectRoomMainFlow(space, room)).toEqual({
      messages: space.messages,
      flowsByAnchorSeq: new Map(),
      foldedToAnchorSeq: new Map(),
    });
    expect(pipelineStepsForTopic(space, room, 1)).toEqual([]);
  });
});

describe("quoteChainRootSeq / quoteChainMessages", () => {
  it("traces to the earliest root and collects the full branching main-flow quote chain", () => {
    const space: MxSpace = {
      assistants: [],
      rooms: [
        { id: "c-1", kind: "channel", title: "大厅", members: [ME, "lead"], lastAt: 0, unread: 0 },
      ],
      messages: [
        { seq: 1, roomId: "c-1", by: ME, at: 1, text: "创建 handoff-live-test.txt", kind: "text" },
        {
          seq: 2,
          roomId: "c-1",
          by: "lead",
          at: 2,
          text: "开发助手先创建",
          kind: "answer",
          replyTo: 1,
        },
        {
          seq: 3,
          roomId: "c-1",
          by: "lead",
          at: 3,
          text: "已创建并读回核对",
          kind: "report",
          replyTo: 1,
        },
        {
          seq: 4,
          roomId: "c-1",
          by: "lead",
          at: 4,
          text: "开发阶段已完成",
          kind: "answer",
          replyTo: 3,
        },
        { seq: 5, roomId: "c-1", by: ME, at: 5, text: "不相关的另一条", kind: "text" },
        { seq: 6, roomId: "c-1", by: ME, at: 6, text: "话题里的回复", kind: "text", thread: 1 },
      ],
      now: 10,
    };

    expect(quoteChainRootSeq(space, "c-1", 4)).toBe(1);
    expect(quoteChainRootSeq(space, "c-1", 3)).toBe(1);
    expect(quoteChainRootSeq(space, "c-1", 1)).toBe(1);
    expect(quoteChainMessages(space, "c-1", 1).map((m) => m.seq)).toEqual([1, 2, 3, 4]);
    expect(quoteChainMessages(space, "c-1", 5).map((m) => m.seq)).toEqual([5]);
  });
});

describe("resolveTopicState", () => {
  it("reports running and unarchived when a non-doer assistant is actively replying in a finished/archived task topic", () => {
    const task: MxTask = {
      id: "task-1",
      title: "录制 E2E 演示",
      requesterId: "lead",
      doerId: "dev",
      roomId: "c-1",
      status: "done",
      archived: true,
      brief: "录制过程",
      startedAt: 100,
      endedAt: 200,
      recordSeq: 1,
    };
    const space: MxSpace = {
      assistants: [],
      rooms: [
        {
          id: "c-1",
          kind: "channel",
          title: "全栈开发实践",
          members: [ME, "lead", "dev"],
          lastAt: 300,
          unread: 0,
        },
      ],
      messages: [
        { seq: 1, roomId: "c-1", by: "lead", at: 100, text: "已派开发助手", kind: "answer" },
        {
          seq: 2,
          roomId: "c-1",
          by: "dev",
          at: 200,
          text: "环境就绪",
          kind: "dispatch",
          thread: 1,
          task,
        },
        { seq: 3, roomId: "c-1", by: ME, at: 250, text: "用测试账号", kind: "text", thread: 1 },
        {
          seq: 4,
          roomId: "c-1",
          by: "lead",
          at: 260,
          text: "",
          kind: "answer",
          thread: 1,
          state: "working",
        },
      ],
      now: 300,
    };

    const state = resolveTopicState(space, "c-1", 1);
    expect(state.status).toBe("running");
    expect(state.live).toBe(true);
    expect(state.archived).toBe(false);
    expect(state.activeActorId).toBe("lead");
  });

  it("reports archived and done once all replies in a settled topic finish", () => {
    const task: MxTask = {
      id: "task-1",
      title: "录制 E2E 演示",
      requesterId: "lead",
      doerId: "dev",
      roomId: "c-1",
      status: "done",
      archived: true,
      brief: "录制过程",
      startedAt: 100,
      endedAt: 200,
      recordSeq: 1,
    };
    const space: MxSpace = {
      assistants: [],
      rooms: [
        {
          id: "c-1",
          kind: "channel",
          title: "全栈开发实践",
          members: [ME, "lead", "dev"],
          lastAt: 300,
          unread: 0,
        },
      ],
      messages: [
        { seq: 1, roomId: "c-1", by: "lead", at: 100, text: "已派开发助手", kind: "answer" },
        {
          seq: 2,
          roomId: "c-1",
          by: "dev",
          at: 200,
          text: "已完成",
          kind: "dispatch",
          thread: 1,
          task,
        },
      ],
      now: 300,
    };

    const state = resolveTopicState(space, "c-1", 1);
    expect(state.status).toBe("done");
    expect(state.live).toBe(false);
    expect(state.inProgress).toBe(false);
    expect(state.archived).toBe(true);
  });

  it("supports archiving plain user-initiated topics and waiting topics while blocking in-progress ones", () => {
    const plainSpace: MxSpace = {
      assistants: [],
      rooms: [
        {
          id: "dm-lead",
          kind: "dm",
          title: "主管",
          assistantId: "lead",
          members: [ME, "lead"],
          lastAt: 300,
          unread: 0,
        },
      ],
      messages: [
        { seq: 10, roomId: "dm-lead", by: ME, at: 100, text: "已创建电脑管家助手", kind: "text" },
        {
          seq: 11,
          roomId: "dm-lead",
          by: "lead",
          at: 200,
          text: "好的，已创建好",
          kind: "answer",
          thread: 10,
        },
      ],
      archivedTopics: {
        "dm-lead:10": true,
      },
      now: 300,
    };

    const plainArchived = resolveTopicState(plainSpace, "dm-lead", 10);
    expect(plainArchived.archived).toBe(true);
    expect(plainArchived.inProgress).toBe(false);
    expect(plainArchived.live).toBe(false);
    expect(spaceMessageTopics(plainSpace)).toEqual([]);
    expect(spaceSettledTopics(plainSpace).map((topic) => topic.key)).toEqual(["dm-lead:10"]);

    const waitingTask: MxTask = {
      id: "task-wait",
      title: "查找并调研 Rea 软件近期动态",
      requesterId: "lead",
      doerId: "research",
      roomId: "dm-lead",
      status: "waiting",
      archived: false,
      brief: "调研近期动态",
      startedAt: 100,
      recordSeq: 20,
    };
    const waitingSpace: MxSpace = {
      assistants: [],
      rooms: plainSpace.rooms,
      messages: [
        {
          seq: 20,
          roomId: "dm-lead",
          by: ME,
          at: 100,
          text: "我当前的工作进度怎么样啦？",
          kind: "text",
        },
        {
          seq: 21,
          roomId: "dm-lead",
          by: "research",
          at: 200,
          text: "需要确认一下",
          kind: "dispatch",
          thread: 20,
          task: waitingTask,
        },
      ],
      now: 300,
    };

    const waitingOpen = resolveTopicState(waitingSpace, "dm-lead", 20);
    expect(waitingOpen.status).toBe("waiting");
    expect(waitingOpen.live).toBe(true);
    expect(waitingOpen.inProgress).toBe(false);
    expect(waitingOpen.archived).toBe(false);

    const waitingArchived = resolveTopicState(
      { ...waitingSpace, archivedTopics: { "dm-lead:20": true } },
      "dm-lead",
      20,
    );
    expect(waitingArchived.archived).toBe(true);
    expect(waitingArchived.live).toBe(false);
    expect(waitingArchived.inProgress).toBe(false);
  });
});

describe("groupProcessItems / partitionLiveProcess", () => {
  it("groups consecutive tool steps while preserving chronological thoughts and intermediate messages", () => {
    const items: BotProcessItem[] = [
      { kind: "step", step: { k: "read", target: "docs/a.md" } },
      { kind: "step", step: { k: "read", target: "docs/b.md" } },
      { kind: "step", step: { k: "shell", target: "git status" } },
      { kind: "thought", text: "Need to restructure chapters" },
      { kind: "message", text: "已梳理完现有文档，准备重写。" },
      { kind: "step", step: { k: "edit", target: "docs/a.md" } },
    ];

    const grouped = groupProcessItems(items);
    expect(grouped).toHaveLength(4);
    expect(grouped[0]).toMatchObject({
      kind: "steps",
      summary: "读了 2 个文件，执行了 1 条命令",
      hasFailure: false,
    });
    expect(grouped[1]).toMatchObject({ kind: "thought", text: "Need to restructure chapters" });
    expect(grouped[2]).toMatchObject({ kind: "message", text: "已梳理完现有文档，准备重写。" });
    expect(grouped[3]).toMatchObject({ kind: "steps", summary: "改了 docs/a.md" });
  });

  it("folds history before the latest intermediate message and keeps latest message, thought, and active step exposed", () => {
    const items: BotProcessItem[] = [
      { kind: "step", step: { k: "read", target: "docs/practice.md" } },
      { kind: "message", text: "第一段过程说明" },
      { kind: "step", step: { k: "edit", target: "docs/practice.md" } },
      { kind: "message", text: "第二段最新说明", streaming: true },
      { kind: "thought", text: "正在验证 E2E 命令", active: true },
      { kind: "step", step: { k: "shell", target: "pnpm test" }, active: true },
    ];

    const part = partitionLiveProcess(items);
    expect(part.foldedStepCount).toBe(2);
    expect(part.foldedMessageCount).toBe(1);
    expect(part.foldedEntries).toHaveLength(3);
    expect(part.activeMessage).toEqual({
      kind: "message",
      text: "第二段最新说明",
      streaming: true,
    });
    expect(part.activeThought).toEqual({
      kind: "thought",
      text: "正在验证 E2E 命令",
      active: true,
    });
    expect(part.activeStep).toEqual({ k: "shell", target: "pnpm test" });
  });

  it("summarizes single and multi-kind tool groups cleanly", () => {
    expect(summarizeWorkStepGroup([{ k: "read", target: "README.md" }])).toBe("读了 README.md");
    expect(summarizeWorkStepGroup([{ k: "edit" }, { k: "edit" }, { k: "test" }])).toBe(
      "改了 2 个文件，运行了 1 次测试",
    );
  });
});

describe("isTopicSubscribed / spaceSubscribedTopics", () => {
  const baseSpace = (overrides?: Partial<MxSpace>): MxSpace => ({
    assistants: [
      {
        id: "xiaohei",
        name: "小黑",
        tagline: "简报",
        canDispatch: false,
        ink: "#232329",
        shape: "orb",
      },
      {
        id: "dev",
        name: "开发助手",
        tagline: "编码",
        canDispatch: false,
        ink: "#f08a2c",
        shape: "squircle",
      },
    ],
    rooms: [
      {
        id: "dm-xiaohei",
        kind: "dm",
        title: "小黑",
        assistantId: "xiaohei",
        members: [ME, "xiaohei"],
        lastAt: 100,
        unread: 0,
      },
      {
        id: "ch-lobby",
        kind: "channel",
        title: "大厅",
        members: [ME, "xiaohei", "dev"],
        lastAt: 200,
        unread: 0,
      },
    ],
    messages: [
      { seq: 1, roomId: "dm-xiaohei", by: "xiaohei", at: 100, text: "每日简报", kind: "answer" },
      {
        seq: 2,
        roomId: "dm-xiaohei",
        by: "xiaohei",
        at: 120,
        text: "补充提醒",
        kind: "answer",
        thread: 1,
      },
      { seq: 10, roomId: "ch-lobby", by: "dev", at: 200, text: "发布检查", kind: "answer" },
      {
        seq: 11,
        roomId: "ch-lobby",
        by: ME,
        at: 220,
        text: "收到，我看一下",
        kind: "text",
        thread: 10,
      },
    ],
    now: 300,
    ...overrides,
  });

  it("defaults to subscribed when the user sent a message in the topic, and unsubscribed otherwise", () => {
    const space = baseSpace();
    expect(isTopicSubscribed(space, "dm-xiaohei", 1)).toBe(false);
    expect(isTopicSubscribed(space, "ch-lobby", 10)).toBe(true);
    expect(spaceSubscribedTopics(space).map((topic) => topic.key)).toEqual(["ch-lobby:10"]);
  });

  it("does not auto-subscribe a dispatched topic just because its root replies to a user message", () => {
    const space = baseSpace({
      messages: [
        {
          seq: 1,
          roomId: "dm-xiaohei",
          by: ME,
          at: 100,
          text: "我当前的工作进度怎么样啦？",
          kind: "text",
        },
        {
          seq: 2,
          roomId: "dm-xiaohei",
          by: "xiaohei",
          replyTo: 1,
          at: 110,
          text: "已把未完成的调研派给开发助手。",
          kind: "dispatch",
          task: {
            id: "task-dispatch",
            roomId: "dm-xiaohei",
            recordSeq: 2,
            title: "调研进度",
            brief: "调研进度",
            requesterId: "xiaohei",
            doerId: "dev",
            status: "done",
            startedAt: 110,
          },
        },
        {
          seq: 3,
          roomId: "dm-xiaohei",
          by: "dev",
          at: 120,
          text: "已完成调研。",
          kind: "answer",
          thread: 2,
        },
      ],
    });
    expect(isTopicSubscribed(space, "dm-xiaohei", 2)).toBe(false);
    expect(spaceSubscribedTopics(space)).toEqual([]);
  });

  it("honors explicit server-synced subscribe and unsubscribe overrides", () => {
    const space = baseSpace({
      topicSubscriptions: {
        "dm-xiaohei:1": true,
        "ch-lobby:10": false,
      },
    });
    expect(isTopicSubscribed(space, "dm-xiaohei", 1)).toBe(true);
    expect(isTopicSubscribed(space, "ch-lobby", 10)).toBe(false);
    expect(spaceSubscribedTopics(space).map((topic) => topic.key)).toEqual(["dm-xiaohei:1"]);
  });

  it("shows a live unsubscribed topic in message topics without adding idle ones", () => {
    const space = baseSpace({
      messages: [
        { seq: 1, roomId: "dm-xiaohei", by: "xiaohei", at: 100, text: "后台任务", kind: "answer" },
        {
          seq: 2,
          roomId: "dm-xiaohei",
          by: "xiaohei",
          at: 120,
          text: "正在处理",
          kind: "answer",
          thread: 1,
          state: "working",
        },
        { seq: 10, roomId: "ch-lobby", by: "dev", at: 200, text: "普通通知", kind: "answer" },
        {
          seq: 11,
          roomId: "ch-lobby",
          by: "dev",
          at: 220,
          text: "已完成回复",
          kind: "answer",
          thread: 10,
        },
      ],
    });

    expect(spaceMessageTopics(space).map((topic) => topic.key)).toEqual(["dm-xiaohei:1"]);
  });

  it("moves archived topics out of message/subscribed lists into spaceSettledTopics", () => {
    const space = baseSpace({
      messages: [
        {
          seq: 10,
          roomId: "ch-lobby",
          by: "dev",
          at: 200,
          text: "发布检查",
          kind: "dispatch",
          task: {
            id: "task-settled",
            roomId: "ch-lobby",
            recordSeq: 10,
            title: "发布检查",
            brief: "发布检查",
            requesterId: ME,
            doerId: "dev",
            status: "done",
            archived: true,
            startedAt: 200,
          },
        },
        {
          seq: 11,
          roomId: "ch-lobby",
          by: ME,
          at: 220,
          text: "已确认",
          kind: "text",
          thread: 10,
        },
        {
          seq: 20,
          roomId: "ch-lobby",
          by: "dev",
          at: 250,
          text: "活跃话题",
          kind: "dispatch",
          task: {
            id: "task-active",
            roomId: "ch-lobby",
            recordSeq: 20,
            title: "活跃话题",
            brief: "活跃话题",
            requesterId: ME,
            doerId: "dev",
            status: "done",
            archived: false,
            startedAt: 250,
          },
        },
        {
          seq: 21,
          roomId: "ch-lobby",
          by: ME,
          at: 260,
          text: "继续跟进",
          kind: "text",
          thread: 20,
        },
      ],
      topicSubscriptions: {
        "ch-lobby:10": true,
      },
    });

    expect(spaceMessageTopics(space).map((topic) => topic.key)).toEqual(["ch-lobby:20"]);
    expect(spaceSubscribedTopics(space).map((topic) => topic.key)).toEqual(["ch-lobby:20"]);
    expect(spaceSettledTopics(space).map((topic) => topic.key)).toEqual(["ch-lobby:10"]);
  });

  it("ignores orphaned topicSubscriptions and archivedTopics with no messages or tasks", () => {
    const space = baseSpace({
      topicSubscriptions: {
        "dm-xiaohei:1": true,
        "deleted-channel:99": true,
        "ch-lobby:999": true,
      },
      archivedTopics: {
        "deleted-channel:100": true,
        "ch-lobby:998": true,
      },
    });

    expect(spaceAllTopics(space).map((topic) => topic.key)).toEqual([
      "ch-lobby:10",
      "dm-xiaohei:1",
    ]);
    expect(spaceMessageTopics(space).map((topic) => topic.key)).toEqual([
      "ch-lobby:10",
      "dm-xiaohei:1",
    ]);
    expect(spaceSubscribedTopics(space).map((topic) => topic.key)).toEqual([
      "ch-lobby:10",
      "dm-xiaohei:1",
    ]);
    expect(spaceSettledTopics(space)).toEqual([]);
  });
});

describe("time formatting", () => {
  const now = new Date(2026, 11, 24, 22, 15).getTime();
  const todayAt = new Date(2026, 11, 24, 19, 1).getTime();
  const yesterdayAt = new Date(2026, 11, 23, 19, 1).getTime();
  const earlierThisYearAt = new Date(2026, 11, 10, 9, 5).getTime();
  const lastYearAt = new Date(2025, 11, 23, 8, 30).getTime();

  it("uses 今天 for today and exact dates for every earlier day", () => {
    expect(dayLabel(todayAt, now)).toBe("今天");
    expect(dayLabel(yesterdayAt, now)).toBe("12月23日");
    expect(dayLabel(earlierThisYearAt, now)).toBe("12月10日");
    expect(dayLabel(lastYearAt, now)).toBe("2025年12月23日");
  });

  it("shows only HH:MM for today and includes dates for every earlier day", () => {
    expect(messageTime(todayAt, now)).toBe("19:01");
    expect(messageTime(yesterdayAt, now)).toBe("12/23 19:01");
    expect(messageTime(earlierThisYearAt, now)).toBe("12/10 09:05");
    expect(messageTime(lastYearAt, now)).toBe("2025/12/23 08:30");
  });

  it("formats fullDateTime and listTime consistently without relative yesterday labels", () => {
    expect(fullDateTime(yesterdayAt)).toBe("2026年12月23日 19:01");
    expect(listTime(todayAt, now)).toBe("19:01");
    expect(listTime(yesterdayAt, now)).toBe("12月23日");
    expect(listTime(lastYearAt, now)).toBe("2025年12月23日");
  });
});
