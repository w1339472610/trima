import {
  EventId,
  MessageId,
  NodeId,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2Run,
  type OrchestrationV2Subagent,
  type OrchestrationV2TurnItem,
  ProviderDriverKind,
  ProviderInstanceId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  applyDomainEvent,
  createLiveProgress,
  describeLiveStatus,
  extractFinalProcess,
  resetProgressForSegment,
  snapshotProcess,
  snapshotTrail,
} from "./liveProgress.ts";

const THREAD_ID = ThreadId.make("thread-1");
const RUN_ID = RunId.make("run-1");
const NOW = DateTime.makeUnsafe("2026-12-14T14:00:00.000Z");

function baseItem(id: string, ordinal: number) {
  return {
    id: TurnItemId.make(id),
    threadId: THREAD_ID,
    runId: RUN_ID,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal,
    status: "completed" as const,
    title: null,
    startedAt: NOW,
    completedAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function wrapTurnItemEvent(item: OrchestrationV2TurnItem): OrchestrationV2DomainEvent {
  return {
    id: EventId.make(`evt-${item.id}-${item.ordinal}`),
    threadId: THREAD_ID,
    runId: RUN_ID,
    occurredAt: NOW,
    type: "turn-item.updated",
    payload: item,
  };
}

describe("liveProgress process tracking", () => {
  it("tracks chronological steps, reasoning, and streaming intermediate messages and resets on steer", () => {
    const progress = createLiveProgress(RUN_ID);

    const readItem: OrchestrationV2TurnItem = {
      ...baseItem("item-1", 1),
      type: "dynamic_tool",
      toolName: "read_file",
      title: "docs/practice.md",
      input: null,
      status: "completed",
    };
    const thoughtItem: OrchestrationV2TurnItem = {
      ...baseItem("item-2", 2),
      type: "reasoning",
      text: "First line\nChecking full-stack workflow",
      streaming: true,
      status: "running",
    };
    const msgItem: OrchestrationV2TurnItem = {
      ...baseItem("item-3", 3),
      type: "assistant_message",
      messageId: MessageId.make("msg-1"),
      text: "已梳理完仓库结构，准备重写教学版。",
      streaming: true,
      status: "running",
    };

    expect(applyDomainEvent(progress, wrapTurnItemEvent(readItem)).changed).toBe(true);
    expect(applyDomainEvent(progress, wrapTurnItemEvent(thoughtItem)).changed).toBe(true);
    expect(applyDomainEvent(progress, wrapTurnItemEvent(msgItem)).changed).toBe(true);

    expect(snapshotProcess(progress)).toEqual([
      {
        kind: "step",
        step: { k: "read", target: "docs/practice.md", detail: "docs/practice.md" },
      },
      { kind: "thought", text: "Checking full-stack workflow", active: true },
      { kind: "message", text: "已梳理完仓库结构，准备重写教学版。", streaming: true },
    ]);

    resetProgressForSegment(progress);
    expect(snapshotProcess(progress)).toEqual([]);
    expect(snapshotTrail(progress)).toEqual([]);
  });

  it("extracts final process excluding the final conclusion assistant message after the last tool", () => {
    const items: OrchestrationV2TurnItem[] = [
      {
        ...baseItem("i-1", 1),
        type: "reasoning",
        text: "Inspecting docs",
        streaming: false,
        status: "completed",
      },
      {
        ...baseItem("i-2", 2),
        type: "command_execution",
        input: "git status",
        status: "completed",
      },
      {
        ...baseItem("i-3", 3),
        type: "assistant_message",
        messageId: MessageId.make("m-1"),
        text: "已完成目录梳理，接下来改文档。",
        streaming: false,
        status: "completed",
      },
      {
        ...baseItem("i-4", 4),
        type: "file_change",
        fileName: "docs/practice.md",
        status: "completed",
      },
      {
        ...baseItem("i-5", 5),
        type: "assistant_message",
        messageId: MessageId.make("m-2"),
        text: "最终结论：已重写 docs/practice.md。",
        streaming: false,
        status: "completed",
      },
    ];

    expect(extractFinalProcess(items)).toEqual([
      { kind: "thought", text: "Inspecting docs" },
      { kind: "step", step: { k: "git", detail: "git status" } },
      { kind: "message", text: "已完成目录梳理，接下来改文档。" },
      {
        kind: "step",
        step: { k: "edit", target: "docs/practice.md", detail: "docs/practice.md" },
      },
    ]);
  });

  it("populates reasoning summary, strips redundant Read prefix, and relaxes shell 44-char truncation", () => {
    const progress = createLiveProgress(RUN_ID);
    const longCommand =
      "ego-browser nodejs <<'EOF' const NAME = \"boss-zhipin\"; const task = await useTaskSpace(NAME); EOF";
    const items: OrchestrationV2TurnItem[] = [
      {
        ...baseItem("r-1", 1),
        type: "reasoning",
        text: "Target environment access confirmed.\nMore details about pagination.",
        streaming: false,
        status: "completed",
      },
      {
        ...baseItem("d-1", 2),
        type: "dynamic_tool",
        toolName: "read_file",
        title: "Read /Users/wcl/.t3/userdata/providers/antigravity/248ffb52e76cad/shot-1.png",
        input: {},
        status: "completed",
      },
      {
        ...baseItem("c-1", 3),
        type: "command_execution",
        input: longCommand,
        status: "completed",
      },
    ];
    for (const item of items) {
      applyDomainEvent(progress, wrapTurnItemEvent(item));
    }
    const trail = snapshotTrail(progress);
    expect(trail[0]).toMatchObject({
      k: "think",
      target: "Target environment access confirmed.",
      detail: "Target environment access confirmed.\nMore details about pagination.",
    });
    expect(trail[1]).toMatchObject({
      k: "read",
      target: "/Users/wcl/.t3/userdata/providers/antigravity/248ffb52e76cad/shot-1.png",
    });
    expect(trail[2]?.k).toBe("shell");
    expect((trail[2]?.target ?? "").length).toBeGreaterThan(44);
    expect(trail[2]?.detail).toBe(longCommand);
  });

  it("tracks subagent.updated and turn-item subagents, deduplicates steps, and describes live status", () => {
    const progress = createLiveProgress(RUN_ID);
    const subId1 = NodeId.make("sub-1");
    const subId2 = NodeId.make("sub-2");
    const driver = ProviderDriverKind.make("codex");
    const providerInstanceId = ProviderInstanceId.make("codex");

    const subagentRecord = (
      id: NodeId,
      title: string,
      status: OrchestrationV2Subagent["status"],
      progressText?: string,
    ): OrchestrationV2Subagent => ({
      id,
      threadId: THREAD_ID,
      runId: RUN_ID,
      parentNodeId: NodeId.make("root-1"),
      origin: "app_owned",
      createdBy: "agent",
      driver,
      providerInstanceId,
      providerThreadId: null,
      childThreadId: ThreadId.make(`child-${id}`),
      nativeTaskRef: null,
      prompt: `prompt for ${title}`,
      title,
      model: null,
      status,
      ...(progressText === undefined ? {} : { progress: progressText }),
      result: null,
      startedAt: NOW,
      completedAt: status === "completed" ? NOW : null,
      updatedAt: NOW,
    });

    const sub1Started: OrchestrationV2DomainEvent = {
      id: EventId.make("evt-sub-1-start"),
      threadId: THREAD_ID,
      runId: RUN_ID,
      occurredAt: NOW,
      type: "subagent.updated",
      payload: subagentRecord(subId1, "代码审查", "running"),
    };
    expect(applyDomainEvent(progress, sub1Started).changed).toBe(true);
    expect(describeLiveStatus(progress)).toBe("子代理执行中：代码审查");
    expect(snapshotTrail(progress)).toEqual([
      { k: "subagent", target: "代码审查", driver: "codex", providerInstanceId: "codex" },
    ]);

    // Matching turn-item update should deduplicate on the same step and reflect progress text.
    const sub1TurnItem: OrchestrationV2TurnItem = {
      ...baseItem("turn-item-sub-1", 10),
      type: "subagent",
      subagentId: subId1,
      origin: "app_owned",
      driver,
      providerInstanceId,
      childThreadId: ThreadId.make("child-sub-1"),
      prompt: "prompt for 代码审查",
      title: "代码审查",
      status: "running",
      progress: "正在检查 liveProgress.ts",
      result: null,
    };
    expect(applyDomainEvent(progress, wrapTurnItemEvent(sub1TurnItem)).changed).toBe(true);
    expect(snapshotTrail(progress)).toEqual([
      { k: "subagent", target: "代码审查", driver: "codex", providerInstanceId: "codex" },
    ]);
    expect(describeLiveStatus(progress)).toBe("子代理「代码审查」：正在检查 liveProgress.ts");

    // Second concurrent subagent switches live status to a count.
    const sub2Started: OrchestrationV2DomainEvent = {
      id: EventId.make("evt-sub-2-start"),
      threadId: THREAD_ID,
      runId: RUN_ID,
      occurredAt: NOW,
      type: "subagent.updated",
      payload: subagentRecord(subId2, "补测试", "running"),
    };
    expect(applyDomainEvent(progress, sub2Started).changed).toBe(true);
    expect(describeLiveStatus(progress)).toBe("正在运行 2 个子代理");
    expect(snapshotTrail(progress)).toEqual([
      { k: "subagent", target: "代码审查", driver: "codex", providerInstanceId: "codex" },
      { k: "subagent", target: "补测试", driver: "codex", providerInstanceId: "codex" },
    ]);
  });

  it("holds completion while background subagents are active and adopts the wake continuation run", () => {
    const progress = createLiveProgress(RUN_ID);
    const run2Id = RunId.make("run-2");
    const subId = NodeId.make("sub-bg-1");
    const driver = ProviderDriverKind.make("codex");
    const providerInstanceId = ProviderInstanceId.make("codex");

    const makeRun = (
      id: RunId,
      ordinal: number,
      status: OrchestrationV2Run["status"],
    ): OrchestrationV2Run => ({
      id,
      threadId: THREAD_ID,
      ordinal,
      providerInstanceId,
      modelSelection: { instanceId: providerInstanceId, model: "gpt-5" },
      providerThreadId: null,
      userMessageId: MessageId.make(`user-msg-${ordinal}`),
      rootNodeId: NodeId.make(`root-${ordinal}`),
      activeAttemptId: null,
      status,
      queuePosition: null,
      requestedAt: NOW,
      startedAt: NOW,
      completedAt: status === "completed" ? NOW : null,
      checkpointId: null,
      contextHandoffId: null,
    });

    const subPayload: OrchestrationV2Subagent = {
      id: subId,
      threadId: THREAD_ID,
      runId: RUN_ID,
      parentNodeId: NodeId.make("root-1"),
      origin: "app_owned",
      createdBy: "agent",
      driver,
      providerInstanceId,
      providerThreadId: null,
      childThreadId: ThreadId.make("child-bg-1"),
      nativeTaskRef: null,
      prompt: "run analysis",
      title: "异步分析",
      model: null,
      status: "running",
      result: null,
      startedAt: NOW,
      completedAt: null,
      updatedAt: NOW,
    };
    const subStarted: OrchestrationV2DomainEvent = {
      id: EventId.make("evt-bg-sub-start"),
      threadId: THREAD_ID,
      runId: RUN_ID,
      occurredAt: NOW,
      type: "subagent.updated",
      payload: subPayload,
    };
    applyDomainEvent(progress, subStarted, { holdForActiveSubagents: true });

    // Parent run completes while background subagent is still running: hold completion.
    const parentCompleted = applyDomainEvent(
      progress,
      {
        id: EventId.make("evt-run-1-done"),
        threadId: THREAD_ID,
        runId: RUN_ID,
        occurredAt: NOW,
        type: "run.updated",
        payload: makeRun(RUN_ID, 1, "completed"),
      },
      { holdForActiveSubagents: true },
    );
    expect(parentCompleted.terminalRun).toBeUndefined();
    expect(progress.awaitingSubagentWake).toBe(true);
    expect(describeLiveStatus(progress)).toBe("子代理执行中：异步分析");

    // Background subagent finishes.
    applyDomainEvent(
      progress,
      {
        id: EventId.make("evt-bg-sub-done"),
        threadId: THREAD_ID,
        runId: RUN_ID,
        occurredAt: NOW,
        type: "subagent.updated",
        payload: {
          ...subPayload,
          status: "completed",
          completedAt: NOW,
        },
      },
      { holdForActiveSubagents: true },
    );
    expect(progress.activeSubagents.size).toBe(0);

    // Continuation wake run starts and gets adopted.
    const wakeStarted = applyDomainEvent(
      progress,
      {
        id: EventId.make("evt-run-2-start"),
        threadId: THREAD_ID,
        runId: run2Id,
        occurredAt: NOW,
        type: "run.created",
        payload: makeRun(run2Id, 2, "running"),
      },
      { holdForActiveSubagents: true },
    );
    expect(wakeStarted.changed).toBe(true);
    expect(progress.activeRunId).toBe(run2Id);
    expect(progress.awaitingSubagentWake).toBe(false);
    expect([...progress.trackedRunIds]).toEqual([RUN_ID, run2Id]);

    // Continuation wake run completes -> turn terminates with run-2.
    const wakeDone = applyDomainEvent(
      progress,
      {
        id: EventId.make("evt-run-2-done"),
        threadId: THREAD_ID,
        runId: run2Id,
        occurredAt: NOW,
        type: "run.updated",
        payload: makeRun(run2Id, 2, "completed"),
      },
      { holdForActiveSubagents: true },
    );
    expect(wakeDone.terminalRun?.id).toBe(run2Id);

    // Multi-run final process keeps run-1's intermediate message and subagent step, excluding run-2's final answer.
    const multiRunItems: OrchestrationV2TurnItem[] = [
      {
        ...baseItem("m-1", 1),
        runId: RUN_ID,
        type: "subagent",
        subagentId: subId,
        origin: "app_owned",
        driver,
        providerInstanceId,
        childThreadId: ThreadId.make("child-bg-1"),
        prompt: "run analysis",
        title: "异步分析",
        status: "completed",
        result: "done",
      },
      {
        ...baseItem("m-2", 2),
        runId: RUN_ID,
        type: "assistant_message",
        messageId: MessageId.make("msg-handoff"),
        text: "已启动异步分析子代理，稍等结果。",
        streaming: false,
        status: "completed",
      },
      {
        ...baseItem("m-3", 3),
        runId: run2Id,
        type: "assistant_message",
        messageId: MessageId.make("msg-final"),
        text: "分析完成，最终结论如下。",
        streaming: false,
        status: "completed",
      },
    ];
    expect(extractFinalProcess(multiRunItems, run2Id)).toEqual([
      {
        kind: "step",
        step: { k: "subagent", target: "异步分析", driver: "codex", providerInstanceId: "codex" },
      },
      { kind: "message", text: "已启动异步分析子代理，稍等结果。" },
    ]);
  });
});
