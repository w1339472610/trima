import type { BotSnapshot } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { adaptBotSnapshot } from "./adaptBotSnapshot";
import {
  ME,
  isDepartedAssistant,
  roomMessages,
  roomPreview,
  spaceTasks,
  speakerName,
} from "./messengerModel";

describe("adaptBotSnapshot", () => {
  it("maps channels, DMs, unread counts, live progress, and task results", () => {
    const snapshot: BotSnapshot = {
      seq: 3,
      assistants: [
        {
          id: "lead",
          name: "主管",
          tagline: "接需求、派活",
          job: "主管职责",
          canDispatch: true,
          workspaceRoot: "/tmp/lead",
          modelSelection: null,
          runtimeMode: "full-access",
          builtin: true,
        },
        {
          id: "dev",
          name: "开发助手",
          tagline: "写代码",
          job: "开发职责",
          canDispatch: false,
          workspaceRoot: "/tmp/dev",
          modelSelection: null,
          runtimeMode: "full-access",
          builtin: true,
        },
      ],
      channels: [
        {
          id: "general",
          name: "大厅",
          kind: "channel",
          readSeq: 1,
          createdAt: "2026-12-05T03:00:00.000Z",
        },
        {
          id: "dm-lead",
          name: "主管",
          kind: "dm",
          assistantId: "lead",
          readSeq: 0,
          createdAt: "2026-12-05T03:00:00.000Z",
        },
      ],
      messages: [
        {
          seq: 1,
          channelId: "general",
          by: "user",
          text: "@主管 帮忙查一下",
          mentions: ["lead"],
          createdAt: "2026-12-05T03:01:00.000Z",
        },
        {
          seq: 2,
          channelId: "general",
          by: "lead",
          text: "交给开发助手",
          replyTo: 1,
          mentions: ["dev"],
          card: {
            kind: "task",
            state: "working",
            notes: [],
            taskId: "t-1",
            title: "查一下",
          },
          createdAt: "2026-12-05T03:01:05.000Z",
        },
        {
          seq: 3,
          channelId: "general",
          by: "dev",
          text: "查完了，一切正常。",
          thread: 2,
          replyTo: 2,
          mentions: [],
          card: {
            kind: "task-result",
            state: "done",
            notes: [],
            tookMs: 4200,
            trail: [{ k: "read", target: "README.md" }],
            taskId: "t-1",
            title: "查一下",
          },
          createdAt: "2026-12-05T03:01:10.000Z",
        },
        {
          seq: 4,
          channelId: "general",
          by: "lead",
          text: "查完了，一切正常。",
          replyTo: 1,
          mentions: [],
          card: {
            kind: "task-report",
            state: "done",
            notes: [],
            taskId: "t-1",
            title: "查一下",
          },
          createdAt: "2026-12-05T03:01:10.000Z",
        },
      ],
      tasks: [
        {
          id: "t-1",
          title: "查一下",
          brief: "检查状态",
          requesterId: "lead",
          doerId: "dev",
          channelId: "general",
          requestSeq: 1,
          recordSeq: 2,
          threadId: "bot:task:1",
          projectId: "proj:1",
          status: "done",
          result: "查完了，一切正常。",
          createdAt: "2026-12-05T03:01:05.000Z",
          endedAt: "2026-12-05T03:01:10.000Z",
        },
      ],
      inbox: [],
      bindings: [],
    };

    const space = adaptBotSnapshot(snapshot, Date.parse("2026-12-05T03:02:00.000Z"));
    expect(space.rooms).toHaveLength(2);
    expect(space.rooms[0]).toMatchObject({
      id: "general",
      kind: "channel",
      unread: 3,
    });
    expect(space.rooms[1]).toMatchObject({
      id: "dm-lead",
      kind: "dm",
      assistantId: "lead",
      members: [ME, "lead"],
    });
    expect(space.messages[0]?.by).toBe(ME);
    expect(space.messages[1]?.kind).toBe("dispatch");
    expect(space.messages[1]?.task?.recordSeq).toBe(2);
    expect(space.messages[1]?.task?.threadId).toBe("bot:task:1");
    expect(space.messages[2]).toMatchObject({
      kind: "answer",
      thread: 2,
      tookMs: 4200,
      trail: [{ k: "read", target: "README.md" }],
    });
    expect(space.messages[3]).toMatchObject({
      kind: "report",
      replyTo: 1,
      task: { id: "t-1", recordSeq: 2 },
    });

    // Marking the report read clears the room's unread badge.
    const read = adaptBotSnapshot(
      {
        ...snapshot,
        channels: snapshot.channels.map((channel) =>
          channel.id === "general" ? { ...channel, readSeq: 4 } : channel,
        ),
      },
      Date.parse("2026-12-05T03:02:00.000Z"),
    );
    expect(read.rooms[0]).toMatchObject({ id: "general", unread: 0 });
  });

  it("projects channel memberIds into room.members and ignores unknown assistant ids", () => {
    const snapshot: BotSnapshot = {
      seq: 1,
      assistants: [
        {
          id: "lead",
          name: "主管",
          tagline: "派活",
          job: "",
          canDispatch: true,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "full-access",
          builtin: true,
        },
        {
          id: "dev",
          name: "开发助手",
          tagline: "写代码",
          job: "",
          canDispatch: false,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "full-access",
          builtin: true,
        },
      ],
      channels: [
        {
          id: "general",
          name: "大厅",
          kind: "channel",
          createdAt: "2026-12-05T03:00:00.000Z",
        },
        {
          id: "c-custom",
          name: "专项",
          kind: "channel",
          memberIds: ["lead", "deleted-id"],
          avatar: { kind: "emoji", emoji: "🚀", ink: "#9a74f7" },
          createdAt: "2026-12-05T03:00:00.000Z",
        },
      ],
      messages: [],
      tasks: [],
      inbox: [],
      bindings: [],
    };

    const space = adaptBotSnapshot(snapshot, Date.parse("2026-12-05T03:02:00.000Z"));
    expect(space.rooms[0]?.members).toEqual([ME, "lead", "dev"]);
    expect(space.rooms[0]?.avatar).toBeUndefined();
    expect(space.rooms[1]?.members).toEqual([ME, "lead"]);
    expect(space.rooms[1]?.avatar).toEqual({ kind: "emoji", emoji: "🚀", ink: "#9a74f7" });
  });

  it("folds superseded task-reports out of roomMessages and marks dispatch as reported", () => {
    const snapshot: BotSnapshot = {
      seq: 2,
      assistants: [
        {
          id: "lead",
          name: "主管",
          tagline: "派活",
          job: "",
          canDispatch: true,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "full-access",
          builtin: true,
        },
        {
          id: "dev",
          name: "开发助手",
          tagline: "写代码",
          job: "",
          canDispatch: false,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "full-access",
          builtin: true,
        },
      ],
      channels: [
        {
          id: "general",
          name: "大厅",
          kind: "channel",
          readSeq: 1,
          createdAt: "2026-12-05T03:00:00.000Z",
        },
      ],
      messages: [
        {
          seq: 1,
          channelId: "general",
          by: "user",
          text: "看看这个方案",
          mentions: ["lead"],
          createdAt: "2026-12-05T03:01:00.000Z",
        },
        {
          seq: 2,
          channelId: "general",
          by: "lead",
          text: "已交给开发助手",
          replyTo: 1,
          mentions: [],
          card: {
            kind: "task",
            state: "done",
            notes: [],
            taskId: "t-1",
            title: "评审方案",
          },
          createdAt: "2026-12-05T03:01:05.000Z",
        },
        {
          seq: 3,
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
          createdAt: "2026-12-05T03:02:00.000Z",
        },
        {
          seq: 4,
          channelId: "general",
          by: "lead",
          text: "第二轮更新后的结论",
          replyTo: 1,
          mentions: [],
          card: {
            kind: "task-report",
            state: "done",
            notes: [],
            supersedes: 3,
            taskId: "t-1",
            title: "评审方案",
          },
          createdAt: "2026-12-05T03:05:00.000Z",
        },
      ],
      tasks: [
        {
          id: "t-1",
          title: "评审方案",
          brief: "评审",
          requesterId: "lead",
          doerId: "dev",
          channelId: "general",
          requestSeq: 1,
          recordSeq: 2,
          threadId: "bot:task:1",
          projectId: "proj:1",
          status: "done",
          result: "第二轮更新后的结论",
          createdAt: "2026-12-05T03:01:05.000Z",
          endedAt: "2026-12-05T03:05:00.000Z",
        },
      ],
      inbox: [],
      bindings: [],
    };

    const space = adaptBotSnapshot(snapshot, Date.parse("2026-12-05T03:06:00.000Z"));
    const dispatch = space.messages.find((message) => message.seq === 2);
    const oldReport = space.messages.find((message) => message.seq === 3);
    const latestReport = space.messages.find((message) => message.seq === 4);

    expect(dispatch?.reported).toBe(true);
    expect(oldReport?.superseded).toBe(true);
    expect(latestReport?.superseded).toBeUndefined();
    expect(latestReport?.task?.title).toBe("评审方案");

    expect(roomMessages(space, "general").map((message) => message.seq)).toEqual([1, 2, 4]);
    expect(space.rooms[0]?.unread).toBe(2);
  });

  it("projects task-mirror cards in doer DM without duplicating spaceTasks and preserves topic bindings", () => {
    const snapshot: BotSnapshot = {
      seq: 5,
      assistants: [
        {
          id: "lead",
          name: "主管",
          tagline: "派活",
          job: "",
          canDispatch: true,
          workspaceRoot: "/tmp/lead",
          modelSelection: null,
          runtimeMode: "full-access",
        },
        {
          id: "dev",
          name: "产品研发",
          tagline: "写代码",
          job: "",
          canDispatch: false,
          workspaceRoot: "/tmp/dev",
          modelSelection: null,
          runtimeMode: "full-access",
        },
      ],
      channels: [
        { id: "general", name: "大厅", kind: "channel", createdAt: "2026-12-07T01:00:00.000Z" },
        {
          id: "dm-dev",
          name: "产品研发",
          kind: "dm",
          assistantId: "dev",
          createdAt: "2026-12-07T01:00:00.000Z",
        },
      ],
      messages: [
        {
          seq: 1,
          channelId: "general",
          by: "lead",
          text: "交给产品研发处理",
          mentions: ["dev"],
          card: { kind: "task", state: "working", notes: [], taskId: "t-1", title: "并行话题改造" },
          createdAt: "2026-12-07T01:01:00.000Z",
        },
        {
          seq: 1,
          channelId: "dm-dev",
          by: "dev",
          via: "lead",
          text: "",
          mentions: [],
          card: {
            kind: "task-mirror",
            state: "working",
            notes: [],
            taskId: "t-1",
            title: "并行话题改造",
          },
          createdAt: "2026-12-07T01:01:00.000Z",
        },
      ],
      tasks: [
        {
          id: "t-1",
          title: "并行话题改造",
          brief: "实现并行派活",
          requesterId: "lead",
          doerId: "dev",
          channelId: "general",
          requestSeq: 1,
          recordSeq: 1,
          doerDm: { channelId: "dm-dev", seq: 1 },
          threadId: "bot:task:1",
          projectId: "proj:1",
          workspaceRoot: "/Volumes/work/sample-repo",
          modelSelection: { instanceId: "codex", model: "gpt-5" },
          status: "running",
          createdAt: "2026-12-07T01:01:00.000Z",
        },
      ],
      inbox: [],
      bindings: [
        {
          channelId: "general",
          assistantId: "dev",
          thread: 10,
          threadId: "bot:general:t10:dev",
          projectId: "proj:1",
        },
      ],
    };

    const space = adaptBotSnapshot(snapshot, Date.parse("2026-12-07T01:02:00.000Z"));
    const mirror = roomMessages(space, "dm-dev")[0];
    expect(mirror?.kind).toBe("task-mirror");
    expect(mirror?.task?.id).toBe("t-1");
    expect(mirror?.task?.workspaceRoot).toBe("/Volumes/work/sample-repo");
    expect(mirror?.task?.modelSelection).toEqual({ instanceId: "codex", model: "gpt-5" });
    expect(spaceTasks(space)).toHaveLength(1);
    const dmRoom = space.rooms.find((room) => room.id === "dm-dev");
    expect(dmRoom).toBeDefined();
    expect(roomPreview(space, dmRoom!)).toBe("主管 交来：并行话题改造");
    expect(space.bindings).toEqual([
      { roomId: "general", assistantId: "dev", thread: 10, threadId: "bot:general:t10:dev" },
    ]);
  });

  it("projects autoReplyAssistantId only when enabled for an assistant in the channel", () => {
    const snapshot: BotSnapshot = {
      seq: 1,
      assistants: [
        {
          id: "lead",
          name: "主管",
          tagline: "派活",
          job: "",
          canDispatch: true,
          workspaceRoot: "/tmp/lead",
          modelSelection: null,
          runtimeMode: "full-access",
        },
        {
          id: "dev",
          name: "产品研发",
          tagline: "写代码",
          job: "",
          canDispatch: false,
          workspaceRoot: "/tmp/dev",
          modelSelection: null,
          runtimeMode: "full-access",
        },
      ],
      channels: [
        {
          id: "c-on",
          name: "研发频道",
          kind: "channel",
          memberIds: ["lead", "dev"],
          autoReplyAssistantId: "dev",
          createdAt: "2026-12-07T01:00:00.000Z",
        },
        {
          id: "c-stale",
          name: "过期配置",
          kind: "channel",
          memberIds: ["lead"],
          autoReplyAssistantId: "dev",
          createdAt: "2026-12-07T01:00:00.000Z",
        },
        {
          id: "c-off",
          name: "默认关闭",
          kind: "channel",
          memberIds: ["lead", "dev"],
          createdAt: "2026-12-07T01:00:00.000Z",
        },
      ],
      messages: [],
      tasks: [],
      inbox: [],
      bindings: [],
    };

    const space = adaptBotSnapshot(snapshot, Date.parse("2026-12-07T01:02:00.000Z"));
    expect(space.rooms.find((room) => room.id === "c-on")?.autoReplyAssistantId).toBe("dev");
    expect(space.rooms.find((room) => room.id === "c-stale")?.autoReplyAssistantId).toBeUndefined();
    expect(space.rooms.find((room) => room.id === "c-off")?.autoReplyAssistantId).toBeUndefined();
  });

  it("preserves files and htmlRenders on task-report and answer messages", () => {
    const snapshot: BotSnapshot = {
      seq: 1,
      assistants: [
        {
          id: "lead",
          name: "主管",
          tagline: "协调",
          job: "协调",
          canDispatch: true,
          workspaceRoot: "/tmp/lead",
          modelSelection: null,
          runtimeMode: "full-access",
          builtin: true,
        },
      ],
      channels: [
        {
          id: "dm-lead",
          name: "主管",
          kind: "dm",
          assistantId: "lead",
          createdAt: "2026-12-07T01:00:00.000Z",
        },
      ],
      messages: [
        {
          seq: 1,
          channelId: "dm-lead",
          by: "lead",
          text: "网页已做好。",
          files: [
            { path: "happy-birthday-page/index.html", workspace: "/tmp/lead", name: "index.html" },
          ],
          htmlRenders: [{ attachmentId: "att-html-1", title: "Happy Birthday", height: 480 }],
          topicRefs: [
            {
              channelId: "dm-lead",
              recordSeq: 12,
              title: "主播列表默认排序逻辑",
              taskId: "t-sort1234",
            },
          ],
          mentions: [],
          card: {
            kind: "task-report",
            state: "done",
            notes: [],
            taskId: "t-1",
            title: "制作生日快乐网页",
          },
          createdAt: "2026-12-07T01:01:00.000Z",
        },
      ],
      tasks: [],
      inbox: [],
      bindings: [],
    };

    const space = adaptBotSnapshot(snapshot, Date.parse("2026-12-07T01:02:00.000Z"));
    expect(space.messages[0]?.fileRefs).toEqual([
      { path: "happy-birthday-page/index.html", workspace: "/tmp/lead", name: "index.html" },
    ]);
    expect(space.messages[0]?.htmlRenders).toEqual([
      { attachmentId: "att-html-1", title: "Happy Birthday", height: 480 },
    ]);
    expect(space.messages[0]?.topicRefs).toEqual([
      {
        channelId: "dm-lead",
        recordSeq: 12,
        title: "主播列表默认排序逻辑",
        taskId: "t-sort1234",
      },
    ]);
  });

  it("counts unread user mentions separately per room", () => {
    const snapshot: BotSnapshot = {
      seq: 3,
      assistants: [
        {
          id: "lead",
          name: "主管",
          job: "把需求拆开",
          tagline: "负责推进",
          canDispatch: true,
          workspaceRoot: "/tmp/lead",
          modelSelection: null,
          runtimeMode: "full-access",
        },
      ],
      channels: [
        {
          id: "eng",
          name: "研发大厅",
          kind: "channel",
          readSeq: 1,
          createdAt: "2026-12-07T01:00:00.000Z",
        },
      ],
      messages: [
        {
          seq: 1,
          channelId: "eng",
          by: "lead",
          text: "@我 已读旧提醒",
          mentions: ["user"],
          createdAt: "2026-12-07T01:01:00.000Z",
        },
        {
          seq: 2,
          channelId: "eng",
          by: "lead",
          text: "普通未读消息",
          mentions: [],
          createdAt: "2026-12-07T01:02:00.000Z",
        },
        {
          seq: 3,
          channelId: "eng",
          by: "lead",
          text: "@我 请审批",
          mentions: ["user"],
          createdAt: "2026-12-07T01:03:00.000Z",
        },
      ],
      tasks: [],
      inbox: [],
      bindings: [],
    };

    const space = adaptBotSnapshot(snapshot, Date.parse("2026-12-07T01:05:00.000Z"));
    expect(space.rooms[0]?.unread).toBe(2);
    expect(space.rooms[0]?.unreadMentions).toBe(1);
  });

  it("adapts discovered remote assistants, keeps default channel members local, and preserves remote task/binding environmentId", () => {
    const remoteId = "remote:env-mac-studio:ops" as const;
    const snapshot: BotSnapshot = {
      seq: 5,
      assistants: [
        {
          id: "lead",
          name: "主管",
          tagline: "协调与派活",
          job: "主管",
          canDispatch: true,
          workspaceRoot: "",
          modelSelection: null,
          runtimeMode: "full-access",
          builtin: true,
        },
      ],
      remoteAssistants: [
        {
          id: remoteId,
          remoteAssistantId: "ops",
          environmentId: "env-mac-studio" as never,
          environmentLabel: "Mac Studio",
          status: "reachable",
          name: "运维助手",
          tagline: "负责远端部署",
          canDispatch: false,
          workspaceRoot: "/srv/app",
          runtimeMode: "auto",
        },
      ],
      remotePeers: [
        {
          environmentId: "env-mac-studio" as never,
          label: "Mac Studio",
          status: "reachable",
          assistantCount: 1,
        },
      ],
      channels: [
        {
          id: "general",
          name: "大厅",
          kind: "channel",
          createdAt: "2026-12-07T01:00:00.000Z",
        },
        {
          id: `dm-${remoteId}`,
          name: "运维助手 · Mac Studio",
          kind: "dm",
          assistantId: remoteId,
          createdAt: "2026-12-07T01:01:00.000Z",
        },
      ],
      messages: [
        {
          seq: 1,
          channelId: "general",
          by: "lead",
          text: "派给远端运维助手",
          mentions: [remoteId],
          card: {
            kind: "task",
            state: "working",
            notes: [],
            taskId: "t-remote-1",
            title: "检查远端服务",
          },
          createdAt: "2026-12-07T01:02:00.000Z",
        },
      ],
      tasks: [
        {
          id: "t-remote-1",
          title: "检查远端服务",
          brief: "检查 systemd 状态",
          requesterId: "lead",
          doerId: remoteId,
          channelId: "general",
          environmentId: "env-mac-studio",
          requestSeq: 1,
          recordSeq: 1,
          threadId: "thread:remote-1",
          projectId: "project:remote-1",
          status: "running",
          createdAt: "2026-12-07T01:02:00.000Z",
        },
      ],
      inbox: [],
      bindings: [
        {
          channelId: `dm-${remoteId}`,
          assistantId: remoteId,
          environmentId: "env-mac-studio" as never,
          threadId: "thread:remote-dm-1",
          projectId: "project:remote-1",
        },
      ],
    };

    const space = adaptBotSnapshot(snapshot, Date.parse("2026-12-07T01:05:00.000Z"));
    const remoteAssistant = space.assistants.find((assistant) => assistant.id === remoteId);
    expect(remoteAssistant).toMatchObject({
      id: remoteId,
      name: "运维助手",
      canDispatch: false,
      remote: {
        environmentId: "env-mac-studio",
        environmentLabel: "Mac Studio",
        status: "reachable",
        remoteAssistantId: "ops",
      },
    });
    // Default public channels without explicit memberIds only include local assistants.
    const general = space.rooms.find((room) => room.id === "general");
    expect(general?.members).toEqual([ME, "lead"]);
    // Remote DM includes the remote assistant.
    const dm = space.rooms.find((room) => room.id === `dm-${remoteId}`);
    expect(dm?.members).toEqual([ME, remoteId]);
    // Task & binding keep their remote environmentId for linked-thread navigation.
    const tasks = spaceTasks(space);
    expect(tasks[0]?.task.environmentId).toBe("env-mac-studio");
    expect(space.bindings?.[0]?.environmentId).toBe("env-mac-studio");
    expect(space.remotePeers).toHaveLength(1);
  });

  it("maps fromSession on messages and syncSessionMessages=false on the space", () => {
    const snapshot: BotSnapshot = {
      seq: 12,
      assistants: [
        {
          id: "lead",
          name: "主管",
          job: "统筹",
          tagline: "负责推进",
          canDispatch: true,
          workspaceRoot: "/tmp/lead",
          runtimeMode: "full-access",
          modelSelection: null,
        },
      ],
      channels: [
        {
          id: "dm-lead",
          name: "主管",
          kind: "dm",
          assistantId: "lead",
          createdAt: "2026-12-07T01:00:00.000Z",
        },
      ],
      messages: [
        {
          seq: 1,
          channelId: "dm-lead",
          by: "user",
          text: "在会话里补问一句",
          thread: 1,
          fromSession: "bot:task:abc",
          mentions: ["lead"],
          createdAt: "2026-12-07T01:01:00.000Z",
        },
      ],
      tasks: [],
      inbox: [],
      bindings: [],
      syncSessionMessages: false,
    };

    const space = adaptBotSnapshot(snapshot, Date.parse("2026-12-07T01:02:00.000Z"));
    expect(space.syncSessionMessages).toBe(false);
    expect(space.messages[0]?.fromSession).toBe("bot:task:abc");
  });

  it("retains former assistants for historical speaker names and departed flags without adding them to active assistants", () => {
    const snapshot: BotSnapshot = {
      seq: 2,
      assistants: [
        {
          id: "lead",
          name: "主管",
          tagline: "派活",
          job: "",
          canDispatch: true,
          workspaceRoot: "/tmp/lead",
          modelSelection: null,
          runtimeMode: "full-access",
          builtin: true,
        },
      ],
      formerAssistants: [
        {
          id: "architect",
          name: "技术方案与调研",
          avatarInk: "#fb7185",
          avatarShape: "pillow",
          departedAt: "2026-12-07T01:05:00.000Z",
        },
      ],
      channels: [
        {
          id: "general",
          name: "大厅",
          kind: "channel",
          createdAt: "2026-12-07T01:00:00.000Z",
        },
        {
          id: "dm-architect",
          name: "技术方案与调研",
          kind: "dm",
          assistantId: "architect",
          createdAt: "2026-12-07T01:00:00.000Z",
        },
      ],
      messages: [
        {
          seq: 1,
          channelId: "general",
          by: "architect",
          text: "这是当时的技术拆解。",
          mentions: [],
          createdAt: "2026-12-07T01:02:00.000Z",
        },
      ],
      tasks: [],
      inbox: [],
      bindings: [],
    };

    const space = adaptBotSnapshot(snapshot, Date.parse("2026-12-07T01:10:00.000Z"));
    expect(space.assistants.map((a) => a.id)).toEqual(["lead"]);
    expect(
      space.formerAssistants?.map((a) => ({ id: a.id, name: a.name, departed: a.departed })),
    ).toEqual([{ id: "architect", name: "技术方案与调研", departed: true }]);
    expect(speakerName(space, "architect", "你")).toBe("技术方案与调研");
    expect(isDepartedAssistant(space, "architect")).toBe(true);
    expect(isDepartedAssistant(space, "unknown-former")).toBe(true);
    expect(isDepartedAssistant(space, "lead")).toBe(false);
    expect(isDepartedAssistant(space, ME)).toBe(false);
    expect(isDepartedAssistant(space, "remote:env-1:dev")).toBe(false);
    expect(roomPreview(space, space.rooms[0]!)).toBe("技术方案与调研：这是当时的技术拆解。");
  });
});
