import { describe, expect, it } from "vite-plus/test";
import type { BotSnapshot } from "@t3tools/contracts";

import {
  deriveSpaceAllTopics,
  deriveSpaceMentionTopics,
  deriveSpaceMessages,
  deriveSpaceRoomFocus,
  deriveSpaceRooms,
  formatSpaceRelativeTime,
  mergeEarlierMessages,
  spaceMentionQueryAtEnd,
} from "./spaceModel";

function makeSnapshot(): BotSnapshot {
  return {
    seq: 10,
    assistants: [
      {
        id: "lead",
        name: "主管",
        tagline: "统筹拆解与派单",
        avatarShape: "squircle",
        job: "Coordinate work",
        canDispatch: true,
        workspaceRoot: "",
        modelSelection: null,
        runtimeMode: "full-access",
      },
      {
        id: "dev",
        name: "开发助手",
        tagline: "读代码与测试",
        avatarShape: "bot",
        job: "Write code",
        canDispatch: false,
        workspaceRoot: "",
        modelSelection: null,
        runtimeMode: "auto-accept-edits",
      },
    ],
    channels: [
      {
        id: "dm-lead",
        name: "主管",
        kind: "dm",
        assistantId: "lead",
        readSeq: 1,
        createdAt: "2026-12-10T08:00:00.000Z",
      },
      {
        id: "lobby",
        name: "核心协作大厅",
        kind: "channel",
        memberIds: ["lead", "dev"],
        readSeq: 0,
        createdAt: "2026-12-10T07:00:00.000Z",
      },
    ],
    messages: [
      {
        seq: 1,
        channelId: "dm-lead",
        by: "user",
        text: "帮我改通讯录顶栏",
        mentions: [],
        createdAt: "2026-12-10T08:01:00.000Z",
      },
      {
        seq: 2,
        channelId: "dm-lead",
        by: "lead",
        text: "已交给开发助手",
        mentions: ["dev"],
        card: {
          kind: "task",
          state: "working",
          notes: [],
          taskId: "task-1",
          trail: [{ k: "edit", target: "InviteBanner.tsx" }],
        },
        createdAt: "2026-12-10T08:02:00.000Z",
      },
      {
        seq: 3,
        channelId: "lobby",
        by: "dev",
        text: "测试已通过",
        mentions: [],
        createdAt: "2026-12-10T08:00:30.000Z",
      },
    ],
    tasks: [
      {
        id: "task-1",
        title: "移除通讯录顶部 Now",
        brief: "Update header",
        requesterId: "lead",
        doerId: "dev",
        channelId: "dm-lead",
        requestSeq: 1,
        recordSeq: 2,
        threadId: "thread-42",
        projectId: "proj-1",
        status: "running",
        step: {
          index: 2,
          total: 4,
          label: "编辑 InviteBanner.tsx",
          since: "2026-12-10T08:02:00.000Z",
        },
        createdAt: "2026-12-10T08:02:00.000Z",
      },
    ],
    inbox: [],
    bindings: [],
  };
}

describe("spaceModel", () => {
  it("separates active rooms from idle rooms with unread counts and live step previews", () => {
    const shelves = deriveSpaceRooms(makeSnapshot());
    expect(shelves.active).toHaveLength(1);
    expect(shelves.active[0]?.id).toBe("dm-lead");
    expect(shelves.active[0]?.status).toBe("working");
    expect(shelves.active[0]?.unread).toBe(1);
    expect(shelves.active[0]?.preview).toContain("开发助手 · 2/4 · 编辑 InviteBanner.tsx");

    expect(shelves.all).toHaveLength(1);
    expect(shelves.all[0]?.id).toBe("lobby");
    expect(shelves.all[0]?.preview).toBe("开发助手: 测试已通过");
  });

  it("filters rooms by search query across title and preview", () => {
    const filtered = deriveSpaceRooms(makeSnapshot(), "大厅");
    expect(filtered.active).toHaveLength(0);
    expect(filtered.all.map((room) => room.id)).toEqual(["lobby"]);
  });

  it("picks each room's avatar the way the desktop room face does", () => {
    const base = makeSnapshot();
    const shelves = deriveSpaceRooms({
      ...base,
      channels: [
        ...base.channels,
        {
          id: "design",
          name: "设计组",
          kind: "channel",
          memberIds: ["lead"],
          readSeq: 0,
          createdAt: "2026-12-10T07:00:00.000Z",
          avatar: { kind: "cluster" },
        },
        {
          id: "announce",
          name: "公告",
          kind: "channel",
          readSeq: 0,
          createdAt: "2026-12-10T07:00:00.000Z",
        },
        {
          id: "fun",
          name: "闲聊",
          kind: "channel",
          readSeq: 0,
          createdAt: "2026-12-10T07:00:00.000Z",
          avatar: { kind: "emoji", emoji: "🎉" },
        },
        {
          id: "general",
          name: "大厅",
          kind: "channel",
          memberIds: ["lead", "dev"],
          readSeq: 0,
          createdAt: "2026-12-10T07:00:00.000Z",
        },
      ],
    });
    const avatars = new Map(
      [...shelves.active, ...shelves.all].map((room) => [room.id, room.avatar]),
    );
    expect(avatars.get("dm-lead")).toMatchObject({ kind: "face", face: { id: "lead" } });
    expect(avatars.get("lobby")).toMatchObject({ kind: "glyph", label: "核" });
    expect(avatars.get("general")).toMatchObject({ kind: "cluster" });
    expect(avatars.get("design")).toMatchObject({ kind: "face", face: { id: "lead" } });
    expect(avatars.get("announce")).toMatchObject({ kind: "glyph", label: "公" });
    expect(avatars.get("fun")).toMatchObject({ kind: "emoji", emoji: "🎉" });
  });

  it("preserves custom images, logo eyes and existing emoji on message senders", () => {
    const snapshot = makeSnapshot();
    for (const appearance of [
      { avatarImage: "data:image/png;base64,AA==" },
      { avatarEyes: "trima" as const },
      { avatarEmoji: "🤖" },
    ]) {
      const assistants = snapshot.assistants.map((assistant) =>
        assistant.id === "lead" ? { ...assistant, ...appearance } : assistant,
      );
      const message = deriveSpaceMessages({ ...snapshot, assistants }, "dm-lead")[1];
      expect(message?.senderImage).toBe(appearance.avatarImage ?? null);
      expect(message?.senderEyes).toBe(appearance.avatarEyes ?? null);
      expect(message?.senderEmoji).toBe(appearance.avatarEmoji ?? null);
    }
  });

  it("derives main-flow messages with attached task, process trail, and topic summary", () => {
    const messages = deriveSpaceMessages(makeSnapshot(), "dm-lead");
    expect(messages).toHaveLength(2);
    expect(messages[0]?.isUser).toBe(true);
    expect(messages[1]?.senderName).toBe("主管");
    expect(messages[1]?.task?.routeLabel).toBe("主管 → 开发助手");
    expect(messages[1]?.task?.threadId).toBe("thread-42");
    expect(messages[1]?.task?.lastTrailText).toBe("edit InviteBanner.tsx");
    expect(messages[1]?.process).toHaveLength(1);
    expect(messages[1]?.topic?.rootSeq).toBe(2);
    expect(messages[1]?.topic?.status).toBe("working");
  });

  it("derives topic reply streams, forwarded bundles, and room focus buckets", () => {
    const base = makeSnapshot();
    const snapshot: BotSnapshot = {
      ...base,
      messages: [
        ...base.messages,
        {
          seq: 4,
          channelId: "dm-lead",
          thread: 2,
          by: "dev",
          text: "正在调整顶栏间距",
          mentions: [],
          createdAt: "2026-12-10T08:03:00.000Z",
        },
        {
          seq: 5,
          channelId: "dm-lead",
          thread: 2,
          by: "user",
          replyTo: 4,
          text: "顺便检查暗色模式",
          mentions: ["dev"],
          createdAt: "2026-12-10T08:04:00.000Z",
        },
        {
          seq: 6,
          channelId: "lobby",
          by: "user",
          text: "",
          mentions: [],
          forwardedBundle: {
            title: "来自「主管」的聊天记录",
            sourceChannelId: "dm-lead",
            sourceThread: 2,
            forked: true,
            items: [
              {
                seq: 1,
                by: "user",
                text: "帮我改通讯录顶栏",
                createdAt: "2026-12-10T08:01:00.000Z",
              },
            ],
          },
          choice: { title: "Approve release", options: [{ label: "Approve" }] },
          createdAt: "2026-12-10T08:05:00.000Z",
        },
      ],
      bindings: [
        {
          channelId: "lobby",
          assistantId: "dev",
          thread: 6,
          threadId: "thread-forked",
          projectId: "proj-1",
        },
      ],
    };

    const topicMessages = deriveSpaceMessages(snapshot, "dm-lead", 2);
    expect(topicMessages.map((item) => item.seq)).toEqual([2, 4, 5]);
    expect(topicMessages[2]?.replyTo).toEqual({
      seq: 4,
      senderName: "开发助手",
      excerpt: "正在调整顶栏间距",
    });

    const allTopics = deriveSpaceAllTopics(snapshot);
    expect(allTopics.find((t) => t.key === "dm-lead:2")?.replyCount).toBe(2);
    expect(allTopics.find((t) => t.key === "lobby:6")?.forked).toBe(true);

    const dmFocus = deriveSpaceRoomFocus(snapshot, "dm-lead");
    expect(dmFocus.active).toHaveLength(1);
    expect(dmFocus.active[0]?.title).toBe("移除通讯录顶部 Now");

    const lobbyMessages = deriveSpaceMessages(snapshot, "lobby");
    expect(lobbyMessages.at(-1)?.forwardedBundle?.forked).toBe(true);
    expect(lobbyMessages.at(-1)?.choice?.title).toBe("Approve release");
  });

  it("merges earlier paged messages in ascending seq order without duplicates", () => {
    const base = makeSnapshot();
    const merged = mergeEarlierMessages(
      { ...base, olderMessageCounts: { "dm-lead": 3 } },
      {
        "dm-lead": {
          channelId: "dm-lead",
          remaining: 1,
          messages: [
            {
              seq: 0,
              channelId: "dm-lead",
              by: "lead",
              text: "更早的一条消息",
              mentions: [],
              createdAt: "2026-12-10T07:59:00.000Z",
            },
            base.messages[0]!,
          ],
        },
      },
    );
    expect(merged.messages.filter((m) => m.channelId === "dm-lead").map((m) => m.seq)).toEqual([
      0, 1, 2,
    ]);
    expect(merged.olderMessageCounts?.["dm-lead"]).toBe(1);
  });

  it("formats compact relative times", () => {
    const now = Date.parse("2026-12-10T10:00:00.000Z");
    expect(formatSpaceRelativeTime(now - 20_000, now)).toBe("now");
    expect(formatSpaceRelativeTime(now - 5 * 60_000, now)).toBe("5m");
    expect(formatSpaceRelativeTime(now - 3 * 3600_000, now)).toBe("3h");
  });

  it("counts unread user mentions per room and flags messages mentioning the user", () => {
    const base = makeSnapshot();
    const withMention = {
      ...base,
      messages: [
        ...base.messages,
        {
          seq: 4,
          channelId: "lobby",
          by: "dev",
          text: "@我 请审批发布",
          mentions: ["user"],
          createdAt: "2026-12-10T08:06:00.000Z",
        },
      ],
    };
    const shelves = deriveSpaceRooms(withMention);
    const lobby = shelves.all.find((room) => room.id === "lobby");
    expect(lobby?.unreadMentions).toBe(1);

    const messages = deriveSpaceMessages(withMention, "lobby");
    expect(messages.at(-1)?.mentionsUser).toBe(true);
  });

  it("derives recent mentionable topics for the current channel and detects trailing @ queries", () => {
    const base = makeSnapshot();
    const firstTask = base.tasks[0]!;
    const snapshot: BotSnapshot = {
      ...base,
      tasks: [
        firstTask,
        {
          ...firstTask,
          id: "task-2",
          channelId: "lobby",
          recordSeq: 12,
          title: "排查白屏",
          status: "done",
          endedAt: "2026-12-10T09:00:00.000Z",
        },
        {
          ...firstTask,
          id: "task-3",
          channelId: "dm-lead",
          recordSeq: 9,
          title: "整理发布说明",
          status: "done",
          endedAt: "2026-12-10T09:30:00.000Z",
        },
      ],
    };

    const dmTopics = deriveSpaceMentionTopics(snapshot, "dm-lead");
    expect(dmTopics.map((topic) => ({ id: topic.id, insert: topic.insert }))).toEqual([
      { id: "task-3", insert: "@话题[整理发布说明]" },
      { id: "task-1", insert: `@话题[${firstTask.title}]` },
    ]);
    expect(deriveSpaceMentionTopics(snapshot, "lobby").map((topic) => topic.id)).toEqual([
      "task-2",
    ]);

    expect(spaceMentionQueryAtEnd("看看 @排查")).toEqual({ from: 3, query: "排查" });
    expect(spaceMentionQueryAtEnd("@")).toEqual({ from: 0, query: "" });
    expect(spaceMentionQueryAtEnd("me@example.com")).toBeNull();
    expect(spaceMentionQueryAtEnd("@话题[排查白屏] ")).toBeNull();
  });

  it("marks departed assistants on DM rooms and historical messages while preserving display names", () => {
    const base = makeSnapshot();
    const snapshot: BotSnapshot = {
      ...base,
      formerAssistants: [
        {
          id: "architect",
          name: "技术方案与调研",
          avatarInk: "#fb7185",
          avatarShape: "pillow",
          departedAt: "2026-12-10T09:00:00.000Z",
        },
      ],
      channels: [
        ...base.channels,
        {
          id: "dm-architect",
          name: "技术方案与调研",
          kind: "dm",
          assistantId: "architect",
          createdAt: "2026-12-10T07:00:00.000Z",
        },
      ],
      messages: [
        ...base.messages,
        {
          seq: 10,
          channelId: "lobby",
          by: "architect",
          text: "历史架构拆解",
          mentions: [],
          createdAt: "2026-12-10T08:30:00.000Z",
        },
      ],
    };

    const shelves = deriveSpaceRooms(snapshot);
    const rooms = [...shelves.active, ...shelves.all];
    const departedDm = rooms.find((room) => room.id === "dm-architect");
    expect(departedDm?.title).toBe("技术方案与调研");
    expect(departedDm?.assistantDeparted).toBe(true);
    expect(rooms.find((room) => room.id === "dm-lead")?.assistantDeparted).toBe(false);

    const lobbyMessages = deriveSpaceMessages(snapshot, "lobby");
    const historical = lobbyMessages.find((message) => message.seq === 10);
    expect(historical?.senderName).toBe("技术方案与调研");
    expect(historical?.senderDeparted).toBe(true);
    expect(historical?.senderColor).toBe("#fb7185");
  });
});
