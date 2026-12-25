import {
  EnvironmentId,
  ProjectId,
  ThreadId,
  type BotMessage,
  type BotSnapshot,
  type BotTask,
} from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";

import { resolveBotModeIndicator, resolveSessionsModeIndicator } from "./workspaceModeIndicators";

const ENV_ID = EnvironmentId.make("env-1");
const PROJECT_ID = ProjectId.make("proj-1");

function makeBotSnapshot(partial: Partial<BotSnapshot> = {}): BotSnapshot {
  return {
    seq: 1,
    assistants: [],
    channels: [
      {
        id: "ch-1",
        name: "Lobby",
        createdAt: "2026-01-01T00:00:00.000Z",
        readSeq: 1,
      },
    ],
    messages: [],
    tasks: [],
    inbox: [],
    bindings: [],
    ...partial,
  };
}

function makeBotMessage(partial: Partial<BotMessage> = {}): BotMessage {
  return {
    seq: 2,
    channelId: "ch-1",
    by: "mira",
    text: "Hello from bot",
    mentions: [],
    createdAt: "2026-01-01T00:01:00.000Z",
    ...partial,
  };
}

function makeBotTask(partial: Partial<BotTask> = {}): BotTask {
  return {
    id: "task-1",
    title: "Check PR",
    requesterId: "user",
    doerId: "mira",
    channelId: "ch-1",
    projectId: null,
    status: "running",
    requestSeq: 1,
    brief: "Review PR",
    createdAt: "2026-01-01T00:00:00.000Z",
    recordSeq: 1,
    threadId: null,
    ...partial,
  };
}

function makeRuntime(
  status: "ready" | "running" | "failed",
  updatedAt = "2026-01-01T00:00:00.000Z",
  lastErrorClass?: "usage_limit",
): EnvironmentThreadShell["runtime"] {
  return {
    status,
    updatedAt,
    activeRunId: null,
    providerInstanceId: null,
    providerName: null,
    lastError: null,
    ...(lastErrorClass !== undefined ? { lastErrorClass } : {}),
  } as unknown as EnvironmentThreadShell["runtime"];
}

function makeThread(partial: Partial<EnvironmentThreadShell> = {}): EnvironmentThreadShell {
  return {
    id: ThreadId.make("thread-1"),
    environmentId: ENV_ID,
    projectId: PROJECT_ID,
    title: "Test thread",
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    lastVisitedAt: "2026-01-01T00:00:00.000Z",
    latestRun: null,
    runtime: makeRuntime("ready"),
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    blockedOnThreadWait: false,
    connectionPhase: "connected",
    remoteWorking: false,
    lineage: {},
    settledOverride: null,
    snoozedUntil: null,
    snoozedAt: null,
    ...partial,
  } as EnvironmentThreadShell;
}

describe("resolveBotModeIndicator", () => {
  const defaultOptions = {
    mutedRoomIds: [] as string[],
    markedUnreadRoomIds: [] as string[],
    solvedRoomIds: [] as string[],
  };

  it("returns null when snapshot is null or all messages are read", () => {
    expect(resolveBotModeIndicator(null, defaultOptions)).toBeNull();
    expect(
      resolveBotModeIndicator(
        makeBotSnapshot({
          messages: [makeBotMessage({ seq: 1 })],
        }),
        defaultOptions,
      ),
    ).toBeNull();
  });

  it("returns null for already-read choice cards, historical needsYou tasks, and orphaned channel messages", () => {
    expect(
      resolveBotModeIndicator(
        makeBotSnapshot({
          messages: [
            makeBotMessage({
              seq: 1,
              choice: { title: "Old choice", options: [{ label: "A" }] },
            }),
            makeBotMessage({
              seq: 99,
              channelId: "deleted-channel",
            }),
          ],
          tasks: [makeBotTask({ needsYou: true })],
        }),
        defaultOptions,
      ),
    ).toBeNull();
  });

  it("returns unread when a non-muted channel has a new assistant message", () => {
    expect(
      resolveBotModeIndicator(
        makeBotSnapshot({
          messages: [makeBotMessage({ seq: 2 })],
        }),
        defaultOptions,
      ),
    ).toBe("unread");
  });

  it("ignores user messages and in-progress working cards", () => {
    expect(
      resolveBotModeIndicator(
        makeBotSnapshot({
          messages: [
            makeBotMessage({ seq: 2, by: "user" }),
            makeBotMessage({
              seq: 3,
              card: { kind: "answer", state: "working", notes: [] },
            }),
          ],
        }),
        defaultOptions,
      ),
    ).toBeNull();
  });

  it("ignores unread messages in muted rooms unless the user is mentioned", () => {
    const mutedOptions = { ...defaultOptions, mutedRoomIds: ["ch-1"] };
    expect(
      resolveBotModeIndicator(
        makeBotSnapshot({
          messages: [makeBotMessage({ seq: 2 })],
        }),
        mutedOptions,
      ),
    ).toBeNull();

    expect(
      resolveBotModeIndicator(
        makeBotSnapshot({
          messages: [makeBotMessage({ seq: 2, mentions: ["user"] })],
        }),
        mutedOptions,
      ),
    ).toBe("attention");
  });

  it("returns attention for unread unanswered choices", () => {
    expect(
      resolveBotModeIndicator(
        makeBotSnapshot({
          messages: [
            makeBotMessage({
              seq: 2,
              choice: { title: "Pick one", options: [{ label: "A" }] },
            }),
          ],
        }),
        defaultOptions,
      ),
    ).toBe("attention");
  });

  it("returns unread when a non-muted, unsolved channel is manually marked unread", () => {
    expect(
      resolveBotModeIndicator(makeBotSnapshot(), {
        ...defaultOptions,
        markedUnreadRoomIds: ["ch-1"],
      }),
    ).toBe("unread");

    expect(
      resolveBotModeIndicator(makeBotSnapshot(), {
        ...defaultOptions,
        markedUnreadRoomIds: ["ch-1"],
        solvedRoomIds: ["ch-1"],
      }),
    ).toBeNull();
  });
});

describe("resolveSessionsModeIndicator", () => {
  const defaultOptions = {
    delegatedUnderParent: new Set<string>(),
    localLastVisitedAtById: {} as Record<string, string>,
    nowIso: "2026-01-01T01:00:00.000Z",
  };

  it("returns null when threads are idle/read, quietly working, or already visited after failure/limit", () => {
    expect(
      resolveSessionsModeIndicator(
        [
          makeThread(),
          makeThread({
            id: ThreadId.make("thread-2"),
            runtime: makeRuntime("running", "2026-01-01T00:05:00.000Z"),
          }),
          makeThread({
            id: ThreadId.make("thread-3"),
            lastVisitedAt: "2026-01-01T00:10:00.000Z",
            runtime: makeRuntime("failed", "2026-01-01T00:05:00.000Z", "usage_limit"),
            latestRun: {
              status: "failed",
              completedAt: "2026-01-01T00:05:00.000Z",
            } as EnvironmentThreadShell["latestRun"],
          }),
          makeThread({
            id: ThreadId.make("thread-4"),
            lastVisitedAt: "2026-01-01T00:10:00.000Z",
            runtime: makeRuntime("failed", "2026-01-01T00:05:00.000Z"),
            latestRun: null,
          }),
        ],
        defaultOptions,
      ),
    ).toBeNull();
  });

  it("returns unread for unseen completed runs and woken snoozed threads", () => {
    expect(
      resolveSessionsModeIndicator(
        [
          makeThread({
            lastVisitedAt: "2026-01-01T00:00:00.000Z",
            latestRun: {
              status: "completed",
              completedAt: "2026-01-01T00:05:00.000Z",
            } as EnvironmentThreadShell["latestRun"],
          }),
        ],
        defaultOptions,
      ),
    ).toBe("unread");

    expect(
      resolveSessionsModeIndicator(
        [
          makeThread({
            lastVisitedAt: "2026-01-01T00:00:00.000Z",
            snoozedUntil: "2026-01-01T00:30:00.000Z",
          }),
        ],
        defaultOptions,
      ),
    ).toBe("unread");
  });

  it("prioritizes attention over failed over unread", () => {
    const unreadThread = makeThread({
      id: ThreadId.make("t-unread"),
      lastVisitedAt: "2026-01-01T00:00:00.000Z",
      latestRun: {
        status: "completed",
        completedAt: "2026-01-01T00:05:00.000Z",
      } as EnvironmentThreadShell["latestRun"],
    });
    const failedThread = makeThread({
      id: ThreadId.make("t-failed"),
      lastVisitedAt: "2026-01-01T00:00:00.000Z",
      runtime: makeRuntime("failed", "2026-01-01T00:05:00.000Z"),
      latestRun: {
        status: "failed",
        completedAt: "2026-01-01T00:05:00.000Z",
      } as EnvironmentThreadShell["latestRun"],
    });
    const approvalThread = makeThread({
      id: ThreadId.make("t-approval"),
      hasPendingApprovals: true,
    });

    expect(resolveSessionsModeIndicator([unreadThread, failedThread], defaultOptions)).toBe(
      "failed",
    );
    expect(
      resolveSessionsModeIndicator([unreadThread, failedThread, approvalThread], defaultOptions),
    ).toBe("attention");
  });

  it("ignores archived, snoozed, settled, and bot channel threads", () => {
    expect(
      resolveSessionsModeIndicator(
        [
          makeThread({
            id: ThreadId.make("t-archived"),
            archivedAt: "2026-01-01T00:02:00.000Z",
            hasPendingApprovals: true,
          }),
          makeThread({
            id: ThreadId.make("t-snoozed"),
            snoozedUntil: "2026-01-01T02:00:00.000Z",
            lastVisitedAt: "2026-01-01T00:00:00.000Z",
            latestRun: {
              status: "completed",
              completedAt: "2026-01-01T00:05:00.000Z",
            } as EnvironmentThreadShell["latestRun"],
          }),
          makeThread({
            id: ThreadId.make("t-settled"),
            settledOverride: "settled",
            hasPendingApprovals: true,
            lastVisitedAt: "2026-01-01T00:00:00.000Z",
            latestRun: {
              status: "completed",
              completedAt: "2026-01-01T00:05:00.000Z",
            } as EnvironmentThreadShell["latestRun"],
          }),
          makeThread({
            id: ThreadId.make("t-bot-channel"),
            botOrigin: {
              channelId: "ch-1",
              assistantId: "mira",
              kind: "channel",
            } as EnvironmentThreadShell["botOrigin"],
            hasPendingApprovals: true,
          }),
        ],
        defaultOptions,
      ),
    ).toBeNull();
  });

  it("ignores assistant task and routine threads when hideAssistantThreads is enabled", () => {
    const routineLimitThread = makeThread({
      id: ThreadId.make("bot:routine:routine-1:abc"),
      botOrigin: {
        channelId: "dm-lead",
        assistantId: "lead",
        kind: "task",
        taskId: "routine:routine-1",
      } as EnvironmentThreadShell["botOrigin"],
      lastVisitedAt: "2026-01-01T00:00:00.000Z",
      runtime: makeRuntime("failed", "2026-01-01T00:05:00.000Z", "usage_limit"),
      latestRun: {
        status: "failed",
        completedAt: "2026-01-01T00:05:00.000Z",
      } as EnvironmentThreadShell["latestRun"],
    });
    const botTaskUnreadThread = makeThread({
      id: ThreadId.make("bot:task:task-1"),
      botOrigin: {
        channelId: "dm-lead",
        assistantId: "dev",
        kind: "task",
        taskId: "t-1",
      } as EnvironmentThreadShell["botOrigin"],
      lastVisitedAt: "2026-01-01T00:00:00.000Z",
      latestRun: {
        status: "completed",
        completedAt: "2026-01-01T00:05:00.000Z",
      } as EnvironmentThreadShell["latestRun"],
    });

    expect(
      resolveSessionsModeIndicator([routineLimitThread, botTaskUnreadThread], {
        ...defaultOptions,
        hideAssistantThreads: true,
      }),
    ).toBeNull();

    expect(
      resolveSessionsModeIndicator([routineLimitThread, botTaskUnreadThread], {
        ...defaultOptions,
        hideAssistantThreads: false,
      }),
    ).toBe("attention");
  });

  it("does not report a woken thread as unread when a run completed after wake", () => {
    expect(
      resolveSessionsModeIndicator(
        [
          makeThread({
            lastVisitedAt: "2026-01-01T00:45:00.000Z",
            snoozedUntil: "2026-01-01T00:30:00.000Z",
            latestRun: {
              status: "completed",
              completedAt: "2026-01-01T00:40:00.000Z",
            } as EnvironmentThreadShell["latestRun"],
          }),
        ],
        defaultOptions,
      ),
    ).toBeNull();
  });
});
