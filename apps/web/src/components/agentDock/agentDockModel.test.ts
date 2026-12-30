import { DEFAULT_CLIENT_SETTINGS, type BotSnapshot, type ClientSettings } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildAgentDockProjection,
  clampAgentDockScale,
  clampAgentDockVerticalRatio,
  classifyOverlayExtentChange,
  decodeAgentDockPinKey,
  detectNewCompletedNotices,
  encodeAgentDockPinKey,
  mergeGrownOverlayExtent,
  pinnedAssistantsForEnvironment,
} from "./agentDockModel";

function makeSnapshot(overrides?: Partial<BotSnapshot>): BotSnapshot {
  return {
    seq: 10,
    assistants: [
      {
        id: "lead",
        name: "Mira",
        tagline: "Team lead",
        job: "Coordinate work",
        canDispatch: true,
        workspaceRoot: "",
        modelSelection: null,
        runtimeMode: "full-access",
      },
      {
        id: "dev",
        name: "Dev",
        tagline: "Engineer",
        job: "Write code",
        canDispatch: false,
        workspaceRoot: "",
        modelSelection: null,
        runtimeMode: "full-access",
      },
    ],
    channels: [
      {
        id: "dm-lead",
        name: "Mira",
        kind: "dm",
        assistantId: "lead",
        readSeq: 1,
        createdAt: "2026-12-06T00:00:00.000Z",
      },
      {
        id: "dm-dev",
        name: "Dev",
        kind: "dm",
        assistantId: "dev",
        readSeq: 0,
        createdAt: "2026-12-06T00:00:00.000Z",
      },
      {
        id: "general",
        name: "大厅",
        kind: "channel",
        readSeq: 10,
        createdAt: "2026-12-06T00:00:00.000Z",
      },
      {
        id: "ch-release",
        name: "发布频道",
        kind: "channel",
        memberIds: ["dev"],
        readSeq: 0,
        createdAt: "2026-12-06T00:00:00.000Z",
      },
    ],
    messages: [
      {
        seq: 1,
        channelId: "dm-lead",
        by: "user",
        text: "Hi",
        mentions: [],
        createdAt: "2026-12-06T00:00:01.000Z",
      },
      {
        seq: 2,
        channelId: "dm-lead",
        by: "lead",
        text: "Hello!",
        mentions: [],
        createdAt: "2026-12-06T00:00:02.000Z",
      },
      {
        seq: 3,
        channelId: "dm-dev",
        by: "dev",
        text: "Should I deploy?",
        mentions: [],
        card: {
          kind: "answer",
          state: "working",
          notes: [],
          waiting: true,
        },
        createdAt: "2026-12-06T00:00:03.000Z",
      },
    ],
    tasks: [],
    inbox: [],
    bindings: [],
    ...overrides,
  };
}

describe("agentDockModel clamps", () => {
  it("clamps dock scale within [0.75, 1.5]", () => {
    expect(clampAgentDockScale(0.2)).toBe(0.75);
    expect(clampAgentDockScale(2.5)).toBe(1.5);
    expect(clampAgentDockScale(1.15)).toBe(1.15);
  });

  it("clamps vertical ratio within [0.08, 0.92]", () => {
    expect(clampAgentDockVerticalRatio(-1)).toBe(0.08);
    expect(clampAgentDockVerticalRatio(1.5)).toBe(0.92);
    expect(clampAgentDockVerticalRatio(0.42)).toBe(0.42);
  });
});

describe("buildAgentDockProjection", () => {
  it("keeps Agent Dock off by default and preserves the default lead pin", () => {
    expect(DEFAULT_CLIENT_SETTINGS.agentDockEnabled).toBe(false);
    expect(pinnedAssistantsForEnvironment(DEFAULT_CLIENT_SETTINGS, "env-1")).toEqual(["lead"]);

    const projection = buildAgentDockProjection({
      environmentId: "env-1",
      settings: DEFAULT_CLIENT_SETTINGS,
      snapshot: makeSnapshot(),
      completedNotices: [],
      theme: "dark",
    });

    expect(projection.settings.enabled).toBe(false);
    expect(projection.items.map((item) => `${item.kind}:${item.id}`)).toEqual(["assistant:lead"]);
    expect(projection.items[0]?.pinned).toBe(true);
  });

  it("respects an explicit empty pin list when the user unpins the default lead assistant", () => {
    const settings: ClientSettings = {
      ...DEFAULT_CLIENT_SETTINGS,
      agentDockPinnedAssistantsByEnvironment: { "env-1": [] },
      agentDockShowAgentsWithNewMessages: false,
    };

    expect(pinnedAssistantsForEnvironment(settings, "env-1")).toEqual([]);
    const projection = buildAgentDockProjection({
      environmentId: "env-1",
      settings,
      snapshot: makeSnapshot(),
      completedNotices: [],
      theme: "dark",
    });

    expect(projection.items).toEqual([]);
  });

  it("projects pinned assistants per environment with unread counts", () => {
    const settings: ClientSettings = {
      ...DEFAULT_CLIENT_SETTINGS,
      agentDockEnabled: true,
      agentDockPinnedAssistantsByEnvironment: { "env-1": ["lead"] },
      agentDockShowAgentsWithNewMessages: false,
    };

    const projection = buildAgentDockProjection({
      environmentId: "env-1",
      settings,
      snapshot: makeSnapshot(),
      completedNotices: [],
      theme: "dark",
    });

    expect(projection.items).toHaveLength(1);
    expect(projection.items[0]?.kind).toBe("assistant");
    expect(projection.items[0]?.id).toBe("lead");
    expect(projection.items[0]?.pinned).toBe(true);
    expect(projection.items[0]?.unreadCount).toBe(1);
    expect(projection.allChannels).toEqual([
      { id: "general", name: "大厅", memberCount: 2 },
      { id: "ch-release", name: "发布频道", memberCount: 1 },
    ]);
    expect(projection.hasWaiting).toBe(true);
  });

  it("round-trips assistant and channel pin keys", () => {
    expect(encodeAgentDockPinKey("assistant", "lead")).toBe("lead");
    expect(encodeAgentDockPinKey("channel", "general")).toBe("channel:general");
    expect(decodeAgentDockPinKey("lead")).toEqual({ kind: "assistant", id: "lead" });
    expect(decodeAgentDockPinKey("channel:general")).toEqual({ kind: "channel", id: "general" });
  });

  it("projects pinned channels alongside assistants with unread, working, and waiting state", () => {
    const base = makeSnapshot();
    const snapshot = makeSnapshot({
      messages: [
        ...base.messages,
        {
          seq: 11,
          channelId: "general",
          by: "lead",
          text: "频道更新",
          mentions: [],
          createdAt: "2026-12-06T00:01:00.000Z",
        },
        {
          seq: 12,
          channelId: "ch-release",
          by: "dev",
          text: "准备发布吗？",
          mentions: [],
          card: {
            kind: "answer",
            state: "working",
            notes: [],
            waiting: true,
          },
          createdAt: "2026-12-06T00:02:00.000Z",
        },
      ],
    });
    const settings: ClientSettings = {
      ...DEFAULT_CLIENT_SETTINGS,
      agentDockEnabled: true,
      agentDockPinnedAssistantsByEnvironment: { "env-1": ["channel:general", "lead"] },
      agentDockShowAgentsWithNewMessages: false,
    };

    const projection = buildAgentDockProjection({
      environmentId: "env-1",
      settings,
      snapshot,
      completedNotices: [],
      theme: "dark",
    });

    expect(projection.items.map((item) => `${item.kind}:${item.id}`)).toEqual([
      "channel:general",
      "assistant:lead",
    ]);
    expect(projection.items[0]).toMatchObject({
      kind: "channel",
      id: "general",
      name: "大厅",
      pinned: true,
      unreadCount: 1,
      channelId: "general",
      working: false,
      waiting: false,
    });
  });

  it("includes unpinned agents and channels with unread or waiting state when showAgentsWithNewMessages is enabled", () => {
    const base = makeSnapshot();
    const snapshot = makeSnapshot({
      messages: [
        ...base.messages,
        {
          seq: 12,
          channelId: "ch-release",
          by: "dev",
          text: "准备发布吗？",
          mentions: [],
          card: {
            kind: "answer",
            state: "working",
            notes: [],
            waiting: true,
          },
          createdAt: "2026-12-06T00:02:00.000Z",
        },
      ],
    });
    const settings: ClientSettings = {
      ...DEFAULT_CLIENT_SETTINGS,
      agentDockEnabled: true,
      agentDockPinnedAssistantsByEnvironment: { "env-1": ["lead"] },
      agentDockShowAgentsWithNewMessages: true,
    };

    const projection = buildAgentDockProjection({
      environmentId: "env-1",
      settings,
      snapshot,
      completedNotices: [],
      theme: "dark",
    });

    expect(projection.items.map((item) => `${item.kind}:${item.id}`)).toEqual([
      "assistant:lead",
      "assistant:dev",
      "channel:ch-release",
    ]);
    expect(projection.items[1]?.pinned).toBe(false);
    expect(projection.items[1]?.waiting).toBe(true);
    expect(projection.items[1]?.unreadCount).toBe(1);
    expect(projection.items[2]).toMatchObject({
      kind: "channel",
      id: "ch-release",
      pinned: false,
      waiting: true,
      working: true,
      unreadCount: 1,
    });
  });
});

describe("detectNewCompletedNotices", () => {
  it("detects tasks transitioning to done and avoids duplicates when inbox also records them", () => {
    const previous = makeSnapshot({
      tasks: [
        {
          id: "t1",
          title: "Build Agent Dock",
          brief: "Implement dock",
          requesterId: "lead",
          doerId: "dev",
          channelId: "dm-dev",
          requestSeq: 1,
          recordSeq: 2,
          threadId: null,
          projectId: null,
          status: "running",
          createdAt: "2026-12-06T00:00:00.000Z",
        },
      ],
    });
    const current = makeSnapshot({
      tasks: [
        {
          id: "t1",
          title: "Build Agent Dock",
          brief: "Implement dock",
          requesterId: "lead",
          doerId: "dev",
          channelId: "dm-dev",
          requestSeq: 1,
          recordSeq: 2,
          threadId: null,
          projectId: null,
          status: "done",
          result: "Done and verified.",
          createdAt: "2026-12-06T00:00:00.000Z",
          endedAt: "2026-12-06T00:05:00.000Z",
        },
      ],
      inbox: [
        {
          id: "in-1",
          taskId: "t1",
          title: "Build Agent Dock",
          excerpt: "Done and verified.",
          channelId: "dm-dev",
          state: "pending",
          createdAt: "2026-12-06T00:05:00.000Z",
        },
      ],
    });

    const notices = detectNewCompletedNotices({ previous, current });
    expect(notices).toHaveLength(1);
    expect(notices[0]?.id).toBe("inbox:in-1");
    expect(notices[0]?.assistantId).toBe("dev");
  });
});

describe("overlay extent change classification", () => {
  it("grows immediately on initial or larger extents and ignores small jitter within slack", () => {
    expect(classifyOverlayExtentChange(undefined, { width: 80, height: 120 })).toBe("grow");
    expect(
      classifyOverlayExtentChange({ width: 80, height: 120 }, { width: 420, height: 120 }),
    ).toBe("grow");
    expect(
      classifyOverlayExtentChange({ width: 80, height: 120 }, { width: 78, height: 117 }),
    ).toBe("keep");
    expect(
      classifyOverlayExtentChange({ width: 420, height: 500 }, { width: 80, height: 120 }),
    ).toBe("shrink");
    expect(classifyOverlayExtentChange({ width: 80, height: 120 }, null)).toBe("grow");
    expect(classifyOverlayExtentChange(null, null)).toBe("keep");
    expect(classifyOverlayExtentChange(null, { width: 80, height: 120 })).toBe("shrink");
  });

  it("merges growth using the max of each dimension", () => {
    expect(
      mergeGrownOverlayExtent({ width: 100, height: 300 }, { width: 420, height: 200 }),
    ).toEqual({
      width: 420,
      height: 300,
    });
    expect(mergeGrownOverlayExtent({ width: 100, height: 300 }, null)).toBeNull();
  });
});
