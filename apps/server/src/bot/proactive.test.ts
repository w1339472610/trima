import type { BotMessage, BotRoutine, BotTask } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "@effect/vitest";

import {
  buildBriefingDigestCard,
  buildBriefingTriagePrompt,
  buildStallDigestCard,
  buildRoutinePrompt,
  collectBriefingCandidates,
  DEFAULT_BOT_PROACTIVE_CONFIG,
  detectStalledItems,
  formatBriefingMessage,
  formatDurationZh,
  formatRoutineSchedule,
  formatStallDigestText,
  isBriefingDue,
  isInQuietHours,
  isQuietNoUpdateAnswer,
  isRecoverableInterruption,
  isRoutineDue,
  normalizeProactiveConfig,
  parseBriefingTriageResult,
  ROUTINE_NO_UPDATE_MARKER,
  routineFromInput,
  summarizeChoiceTitle,
} from "./proactive.ts";

const localDt = (y: number, m: number, d: number, hh: number, mm: number) =>
  DateTime.makeUnsafe(
    `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+08:00`,
  );

describe("bot proactive engine", () => {
  it("evaluates overnight and daytime quiet hours accurately", () => {
    const overnight = {
      ...DEFAULT_BOT_PROACTIVE_CONFIG,
      quietEnabled: true,
      quietStart: "22:00",
      quietEnd: "09:00",
    };
    expect(isInQuietHours(localDt(2026, 11, 7, 23, 30), overnight)).toBe(true);
    expect(isInQuietHours(localDt(2026, 11, 8, 8, 59), overnight)).toBe(true);
    expect(isInQuietHours(localDt(2026, 11, 8, 9, 0), overnight)).toBe(false);
    expect(isInQuietHours(localDt(2026, 11, 8, 14, 0), overnight)).toBe(false);

    const disabled = { ...overnight, quietEnabled: false };
    expect(isInQuietHours(localDt(2026, 11, 7, 23, 30), disabled)).toBe(false);
  });

  it("triggers weekday briefing once per day at or after configured time", () => {
    const cfg = {
      ...DEFAULT_BOT_PROACTIVE_CONFIG,
      briefingTime: "09:00",
      briefingDays: "weekdays" as const,
    };
    // 2026-12-06 is Sunday, 2026-12-07 is Monday
    expect(isBriefingDue(cfg, null, localDt(2026, 11, 6, 9, 30))).toBe(false);
    expect(isBriefingDue(cfg, null, localDt(2026, 11, 7, 8, 59))).toBe(false);
    expect(isBriefingDue(cfg, null, localDt(2026, 11, 7, 9, 0))).toBe(true);
    expect(isBriefingDue(cfg, "2026-12-07", localDt(2026, 11, 7, 10, 0))).toBe(false);
  });

  it("evaluates routine schedules and collapses missed occurrences to one run", () => {
    const base: BotRoutine = {
      id: "r1",
      assistantId: "chief",
      name: "巡检",
      prompt: "检查报错",
      scheduleKind: "weekdays",
      time: "09:30",
      quiet: true,
      delivery: "dm",
      syncFeishu: true,
      enabled: true,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };

    expect(isRoutineDue(base, localDt(2026, 11, 7, 9, 29))).toBe(false);
    expect(isRoutineDue(base, localDt(2026, 11, 7, 9, 30))).toBe(true);
    expect(
      isRoutineDue(
        { ...base, lastRunAt: DateTime.formatIso(localDt(2026, 11, 7, 9, 31)) },
        localDt(2026, 11, 7, 11, 0),
      ),
    ).toBe(false);

    const intervalRoutine: BotRoutine = {
      ...base,
      scheduleKind: "interval",
      intervalMinutes: 60,
      lastRunAt: DateTime.formatIso(localDt(2026, 11, 7, 9, 0)),
    };
    expect(isRoutineDue(intervalRoutine, localDt(2026, 11, 7, 9, 59))).toBe(false);
    expect(isRoutineDue(intervalRoutine, localDt(2026, 11, 7, 10, 0))).toBe(true);
  });

  it("recognizes quiet no-update markers and injects silent protocol into prompt", () => {
    expect(isQuietNoUpdateAnswer(ROUTINE_NO_UPDATE_MARKER)).toBe(true);
    expect(isQuietNoUpdateAnswer("  [silent]  ")).toBe(true);
    expect(isQuietNoUpdateAnswer("暂无更新。")).toBe(true);
    expect(isQuietNoUpdateAnswer("发现 2 个失败的 CI 构建")).toBe(false);

    const prompt = buildRoutinePrompt({
      id: "r1",
      assistantId: "chief",
      name: "巡检",
      prompt: "检查 CI",
      scheduleKind: "daily",
      time: "09:00",
      quiet: true,
      delivery: "dm",
      syncFeishu: false,
      enabled: true,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(prompt).toContain(ROUTINE_NO_UPDATE_MARKER);
  });

  it("classifies recoverable interruptions", () => {
    expect(isRecoverableInterruption("服务重启，中途被打断")).toBe(true);
    expect(isRecoverableInterruption("Provider rate limit 429")).toBe(true);
    expect(isRecoverableInterruption("Network fetch failed")).toBe(true);
    expect(isRecoverableInterruption("缺少用户提供的 API Key")).toBe(false);
  });

  it("detects stalled tasks and returns null briefing when nothing needs attention", () => {
    const nowMs = Date.parse("2026-12-07T12:00:00.000Z");
    const waitingTask: BotTask = {
      id: "t1",
      title: "发布评审",
      brief: "检查发布单",
      requesterId: "chief",
      doerId: "coder",
      channelId: "general",
      requestSeq: 1,
      recordSeq: 2,
      threadId: "bot:task:1",
      projectId: "proj-1",
      status: "waiting",
      createdAt: "2026-12-07T10:00:00.000Z",
    };

    const alerts = detectStalledItems({
      tasks: [waitingTask],
      inbox: [],
      messages: [],
      assistants: [],
      nowMs,
      stallMinutes: 60,
    });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.kind).toBe("waiting");

    expect(
      formatBriefingMessage({
        pendingInbox: [],
        stalled: [],
        failedTasks: [],
        deferredNotes: [],
      }),
    ).toBeNull();

    const briefing = formatBriefingMessage({
      pendingInbox: [],
      stalled: alerts,
      failedTasks: [],
      deferredNotes: [],
    });
    expect(briefing).toContain("发布评审");
  });

  it("summarizes raw shell approval titles, filters dead runtime choice cards, and aggregates stall alerts into one digest card", () => {
    expect(summarizeChoiceTitle("/bin/zsh -lc 'df -h' cwd /Volumes/work/t3-mira-bot")).toBe(
      "命令确认：df -h",
    );
    expect(formatDurationZh(551)).toBe("9 小时 11 分钟");
    expect(formatDurationZh(120)).toBe("2 小时");

    const nowMs = Date.parse("2026-12-07T12:00:00.000Z");
    const doneTask: BotTask = {
      id: "t-done",
      title: "已结束任务",
      brief: "完成",
      requesterId: "chief",
      doerId: "coder",
      channelId: "general",
      requestSeq: 1,
      recordSeq: 10,
      threadId: "bot:task:done",
      projectId: "proj-1",
      status: "done",
      createdAt: "2026-12-07T02:00:00.000Z",
    };
    const deadRuntimeChoice: BotMessage = {
      seq: 11,
      channelId: "general",
      by: "host",
      text: "",
      mentions: ["user"],
      choice: {
        title: "/bin/zsh -lc 'df -h' cwd /Volumes/work/t3-mira-bot",
        options: [{ label: "允许" }],
        runtimeRequestId: "req-dead",
        runtimeThreadId: "bot:dead-thread",
      },
      createdAt: "2026-12-07T03:00:00.000Z",
    };
    const doneTaskChoice: BotMessage = {
      seq: 12,
      channelId: "general",
      by: "coder",
      text: "",
      thread: 10,
      mentions: ["user"],
      choice: {
        title: "是否继续",
        options: [{ label: "继续" }],
      },
      createdAt: "2026-12-07T03:00:00.000Z",
    };
    const activeRuntimeChoice: BotMessage = {
      seq: 13,
      channelId: "general",
      by: "coder",
      text: "",
      mentions: ["user"],
      choice: {
        title: "/bin/zsh -lc 'du -sh /Applications/*.app' cwd /Volumes/work/t3-mira-bot",
        options: [{ label: "允许" }],
        runtimeRequestId: "req-live",
        runtimeThreadId: "bot:live-thread",
      },
      createdAt: "2026-12-07T09:30:00.000Z",
    };
    const waitingTask: BotTask = {
      id: "t-wait",
      title: "发布评审",
      brief: "检查发布单",
      requesterId: "chief",
      doerId: "coder",
      channelId: "general",
      requestSeq: 20,
      recordSeq: 21,
      threadId: "bot:task:wait",
      projectId: "proj-1",
      status: "waiting",
      createdAt: "2026-12-07T09:00:00.000Z",
    };

    const alerts = detectStalledItems({
      tasks: [doneTask, waitingTask],
      inbox: [],
      messages: [deadRuntimeChoice, doneTaskChoice, activeRuntimeChoice],
      assistants: [],
      nowMs,
      stallMinutes: 60,
      activeRuntimeThreadIds: new Set(["bot:live-thread"]),
    });

    expect(alerts).toHaveLength(2);
    expect(alerts.map((alert) => alert.title)).toEqual([
      "发布评审",
      "命令确认：du -sh /Applications/*.app",
    ]);

    const card = buildStallDigestCard(alerts);
    expect(card.kind).toBe("stall");
    expect(card.items).toHaveLength(2);
    expect(card.items[1]?.title).toBe("命令确认：du -sh /Applications/*.app");
    expect(card.items[1]?.meta).toBe("已等 2 小时 30 分钟");

    const text = formatStallDigestText(alerts);
    expect(text).toContain("以下 2 项事项需要留意");
    expect(text).toContain("发布评审");
    expect(text).toContain("命令确认：du -sh /Applications/*.app");
  });
});

describe("routine save input", () => {
  const channels = new Set(["general", "ops"]);
  const options = (existing?: BotRoutine) => ({
    assistantId: "chief",
    id: "routine-abc",
    nowIso: "2026-12-07T01:00:00.000Z",
    channelIds: channels,
    existing,
  });

  it("creates a routine with defaults and a normalized time", () => {
    const built = routineFromInput(
      { name: "巡检", prompt: "检查部署状态", scheduleKind: "daily", time: "9:30" },
      options(),
    );
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.routine.time).toBe("09:30");
      expect(built.routine.quiet).toBe(true);
      expect(built.routine.delivery).toBe("dm");
      expect(built.routine.enabled).toBe(true);
      expect(built.routine.createdAt).toBe(built.routine.updatedAt);
    }
  });

  it("rejects invalid times, short intervals and unknown channels", () => {
    expect(
      routineFromInput({ name: "x", prompt: "y", scheduleKind: "daily", time: "25:00" }, options())
        .ok,
    ).toBe(false);
    expect(
      routineFromInput({ name: "x", prompt: "y", scheduleKind: "daily", time: "九点半" }, options())
        .ok,
    ).toBe(false);
    expect(
      routineFromInput(
        { name: "x", prompt: "y", scheduleKind: "interval", intervalMinutes: 5 },
        options(),
      ).ok,
    ).toBe(false);
    expect(
      routineFromInput(
        {
          name: "x",
          prompt: "y",
          scheduleKind: "daily",
          delivery: "channel",
          deliveryChannelId: "nope",
        },
        options(),
      ).ok,
    ).toBe(false);
  });

  it("updates keep run history and drop stale schedule fields", () => {
    const existing: BotRoutine = {
      id: "r1",
      assistantId: "chief",
      name: "周报",
      prompt: "旧提示词",
      scheduleKind: "weekly",
      time: "08:00",
      weekday: 3,
      quiet: false,
      delivery: "dm",
      syncFeishu: true,
      enabled: true,
      lastRunAt: "2026-12-06T00:00:00.000Z",
      lastStatus: "failed",
      lastSummary: "超时",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-06T00:00:00.000Z",
    };
    const built = routineFromInput(
      { name: "周报", prompt: "新提示词", scheduleKind: "daily", time: "09:00" },
      options(existing),
    );
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.routine.scheduleKind).toBe("daily");
      expect("weekday" in built.routine).toBe(false);
      expect(built.routine.intervalMinutes).toBeUndefined();
      expect(built.routine.quiet).toBe(false);
      expect(built.routine.lastRunAt).toBe(existing.lastRunAt);
      expect(built.routine.lastStatus).toBe("failed");
      expect(built.routine.createdAt).toBe(existing.createdAt);
      expect(built.routine.updatedAt).toBe("2026-12-07T01:00:00.000Z");
    }
  });

  it("formats schedules for people", () => {
    const base = {
      id: "r",
      assistantId: "chief",
      name: "n",
      prompt: "p",
      quiet: true,
      delivery: "dm",
      syncFeishu: true,
      enabled: true,
      createdAt: "",
      updatedAt: "",
    } as const;
    expect(formatRoutineSchedule({ ...base, scheduleKind: "interval", intervalMinutes: 30 })).toBe(
      "每 30 分钟",
    );
    expect(formatRoutineSchedule({ ...base, scheduleKind: "weekdays", time: "09:30" })).toBe(
      "工作日 09:30",
    );
    expect(
      formatRoutineSchedule({ ...base, scheduleKind: "weekly", time: "09:30", weekday: 3 }),
    ).toBe("每周三 09:30");
    expect(
      formatRoutineSchedule({
        ...base,
        scheduleKind: "once",
        runAt: "2026-12-10T18:30:00.000Z",
        waitForTaskId: "t-12345678",
      }),
    ).toBe("一次性等待 2026-12-10 18:30（监听任务 t-12345678）");
  });

  it("supports once one-shot wait schedules with runAt, waitForTaskId, and single firing", () => {
    expect(
      routineFromInput({ name: "提醒", prompt: "检查超时", scheduleKind: "once" }, options()).ok,
    ).toBe(false);

    const built = routineFromInput(
      {
        name: "等开发超时",
        prompt: "开发任务超过截止时间仍未完成，请催促",
        scheduleKind: "once",
        runAt: "2026-12-10T10:00:00.000Z",
        waitForTaskId: "t-dev1",
      },
      options(),
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.routine.scheduleKind).toBe("once");
    expect(built.routine.runAt).toBe("2026-12-10T10:00:00.000Z");
    expect(built.routine.waitForTaskId).toBe("t-dev1");
    expect(built.routine.deleteAfterRun).toBe(true);
    expect(built.routine.quiet).toBe(false);

    const before = DateTime.makeUnsafe(Date.parse("2026-12-10T09:59:00.000Z"));
    const atRun = DateTime.makeUnsafe(Date.parse("2026-12-10T10:00:00.000Z"));
    expect(isRoutineDue(built.routine, before)).toBe(false);
    expect(isRoutineDue(built.routine, atRun)).toBe(true);
    expect(
      isRoutineDue(
        { ...built.routine, lastRunAt: "2026-12-10T10:00:01.000Z", lastStatus: "delivered" },
        atRun,
      ),
    ).toBe(false);
  });

  it("deduplicates briefing signals, respects snoozedUntil, and applies agent triage with auto-close guard", () => {
    const nowMs = Date.parse("2026-12-10T09:00:00+08:00");
    const doneTask: BotTask = {
      id: "t-hello",
      title: "创建简单的 Hello 网页",
      brief: "做一个 Hello 网页",
      requesterId: "chief",
      doerId: "coder",
      channelId: "general",
      requestSeq: 1,
      recordSeq: 2,
      threadId: "bot:task:hello",
      projectId: "proj-1",
      status: "done",
      result: "已创建简单网页 index.html，按要求显示 Hello, you!",
      createdAt: "2026-12-09T20:00:00+08:00",
    };
    const snoozedTask: BotTask = {
      id: "t-snoozed",
      title: "稍后再看的任务",
      brief: "等待明天处理",
      requesterId: "chief",
      doerId: "coder",
      channelId: "general",
      requestSeq: 3,
      recordSeq: 4,
      threadId: "bot:task:snoozed",
      projectId: "proj-1",
      status: "waiting",
      snoozedUntil: "2026-12-11T09:00:00+08:00",
      createdAt: "2026-12-09T20:00:00+08:00",
    };
    const pendingInbox = [
      {
        id: "in-1",
        taskId: "t-hello",
        title: "创建简单的 Hello 网页",
        excerpt: "你好！你的 Hello 网页已经做好了，可以打开 index.html 查看。",
        channelId: "general",
        state: "pending" as const,
        createdAt: "2026-12-09T20:55:00+08:00",
      },
    ];
    const stalled = detectStalledItems({
      tasks: [doneTask, snoozedTask],
      inbox: pendingInbox,
      messages: [
        {
          seq: 20,
          channelId: "general",
          by: "coder",
          text: "",
          mentions: ["user"],
          choice: {
            title: "/bin/zsh -lc 'rm -rf dist' cwd /tmp",
            options: [{ label: "允许" }],
            runtimeRequestId: "req-1",
            runtimeThreadId: "bot:live",
            runtimeKind: "approval",
          },
          createdAt: "2026-12-10T07:00:00+08:00",
        },
      ],
      assistants: [],
      nowMs,
      stallMinutes: 60,
      activeRuntimeThreadIds: new Set(["bot:live"]),
    });

    // Snoozed task should be excluded from stall alerts
    expect(stalled.some((a) => a.taskId === "t-snoozed")).toBe(false);

    const candidates = collectBriefingCandidates({
      pendingInbox,
      stalled,
      failedTasks: [],
      deferredNotes: [
        "【停顿提醒】待拍板事项「创建简单的 Hello 网页」已停留 12 小时",
        "夜间定时备份已完成",
      ],
      tasks: [doneTask, snoozedTask],
      nowMs,
    });

    // Duplicate inbox + stall + deferred echo for t-hello collapsed into 1 candidate!
    const helloCandidates = candidates.filter((c) => c.title.includes("Hello"));
    expect(helloCandidates).toHaveLength(1);
    expect(helloCandidates[0]?.defaultTier).toBe("auto_closed");

    // Approval cannot be auto-closed even if LLM tries to mark it auto_closed
    const approvalCandidate = candidates.find((c) => c.defaultApproval);
    expect(approvalCandidate).toBeDefined();
    const triage = parseBriefingTriageResult(
      JSON.stringify([
        {
          id: approvalCandidate!.id,
          tier: "auto_closed",
          reason: "尝试误关审批",
        },
        {
          id: helloCandidates[0]!.id,
          tier: "auto_closed",
          reason: "网页已交付且无待决问题",
        },
      ]),
      candidates,
    );

    const card = buildBriefingDigestCard({
      pendingInbox,
      stalled,
      failedTasks: [],
      deferredNotes: ["夜间定时备份已完成"],
      tasks: [doneTask, snoozedTask],
      nowMs,
      triage,
    });
    expect(card).not.toBeNull();
    // Approval stays in needs_you & pinned first
    expect(card!.items[0]?.tier).toBe("needs_you");
    expect(card!.items[0]?.approval).toBe(true);
    // Auto-closed item has status auto_closed
    const autoItem = card!.items.find((i) => i.taskId === "t-hello");
    expect(autoItem?.tier).toBe("auto_closed");
    expect(autoItem?.status).toBe("auto_closed");
    // Quiet-hours note is low priority
    const lowItem = card!.items.find((i) => i.title.includes("夜间定时备份"));
    expect(lowItem?.tier).toBe("low");
  });

  it("respects briefingAutoClose=false and injects custom auto-close prompt", () => {
    const nowMs = Date.parse("2026-12-10T09:00:00+08:00");
    const doneTask: BotTask = {
      id: "t-done",
      title: "制作情人节网页",
      brief: "做一个情人节网页",
      requesterId: "lead",
      doerId: "coder",
      channelId: "general",
      requestSeq: 10,
      recordSeq: 11,
      threadId: null,
      projectId: null,
      status: "done",
      result: "情人节网页已完成并放在 valentines-day/。",
      createdAt: "2026-12-09T20:50:00+08:00",
      endedAt: "2026-12-09T20:55:00+08:00",
    };
    const pendingInbox = [
      {
        id: "in-1",
        taskId: "t-done",
        title: "制作情人节网页",
        excerpt: "情人节网页已完成，放在 valentines-day/。",
        channelId: "general",
        state: "pending" as const,
        createdAt: "2026-12-09T20:55:00+08:00",
      },
    ];

    const disabledCandidates = collectBriefingCandidates({
      pendingInbox,
      stalled: [],
      failedTasks: [],
      deferredNotes: [],
      tasks: [doneTask],
      nowMs,
      autoCloseEnabled: false,
    });
    expect(disabledCandidates[0]?.canAutoClose).toBe(false);
    expect(disabledCandidates[0]?.defaultTier).toBe("needs_you");

    const disabledPrompt = buildBriefingTriagePrompt(disabledCandidates, {
      autoCloseEnabled: false,
    });
    expect(disabledPrompt).toContain("Agent auto-close is currently disabled");
    expect(disabledPrompt).toContain('"tier":"needs_you|low"');

    // Even if LLM attempts to return auto_closed, it is clamped to needs_you
    const triage = parseBriefingTriageResult(
      JSON.stringify([{ id: disabledCandidates[0]!.id, tier: "auto_closed", reason: "已完成" }]),
      disabledCandidates,
    );
    expect(triage[0]?.tier).toBe("needs_you");

    const card = buildBriefingDigestCard({
      pendingInbox,
      stalled: [],
      failedTasks: [],
      deferredNotes: [],
      tasks: [doneTask],
      nowMs,
      autoCloseEnabled: false,
      triage,
    });
    expect(card?.items[0]?.tier).toBe("needs_you");
    expect(card?.items[0]?.status).toBe("open");

    // When enabled with a custom prompt, the prompt includes the user's criteria
    const enabledCandidates = collectBriefingCandidates({
      pendingInbox,
      stalled: [],
      failedTasks: [],
      deferredNotes: [],
      tasks: [doneTask],
      nowMs,
      autoCloseEnabled: true,
    });
    const customPrompt = buildBriefingTriagePrompt(enabledCandidates, {
      autoCloseEnabled: true,
      autoClosePrompt: "只有文档类小改动可以自动收尾，网页交付一律留给人验收。",
      needsYouPrompt: "涉及线上变更、数据库迁移或 UI 改版都必须标为需要你。",
    });
    expect(customPrompt).toContain("只有文档类小改动可以自动收尾，网页交付一律留给人验收。");
    expect(customPrompt).toContain("涉及线上变更、数据库迁移或 UI 改版都必须标为需要你。");

    const disabledCustomNeedsYouPrompt = buildBriefingTriagePrompt(disabledCandidates, {
      autoCloseEnabled: false,
      needsYouPrompt: "只有报错和需要我拍板的才标需要你。",
    });
    expect(disabledCustomNeedsYouPrompt).toContain("Agent auto-close is currently disabled");
    expect(disabledCustomNeedsYouPrompt).toContain("只有报错和需要我拍板的才标需要你。");

    // normalizeProactiveConfig defaults briefingAutoClose=false and drops blank custom prompts
    expect(DEFAULT_BOT_PROACTIVE_CONFIG.briefingAutoClose).toBe(false);
    const { briefingAutoClose: _omittedAutoClose, ...baseWithoutAutoClose } =
      DEFAULT_BOT_PROACTIVE_CONFIG;
    const normalizedBlank = normalizeProactiveConfig({
      ...baseWithoutAutoClose,
      briefingAutoClosePrompt: "   ",
      needsYouPrompt: "   ",
    });
    expect(normalizedBlank.briefingAutoClose).toBe(false);
    expect(normalizedBlank.briefingAutoClosePrompt).toBeUndefined();
    expect(normalizedBlank.needsYouPrompt).toBeUndefined();

    const normalizedCustom = normalizeProactiveConfig({
      ...DEFAULT_BOT_PROACTIVE_CONFIG,
      briefingAutoClose: true,
      briefingAutoClosePrompt: "  仅自动收尾纯文档任务  ",
      needsYouPrompt: "  只要改动超过 3 个文件就需要我验收  ",
    });
    expect(normalizedCustom.briefingAutoClose).toBe(true);
    expect(normalizedCustom.briefingAutoClosePrompt).toBe("仅自动收尾纯文档任务");
    expect(normalizedCustom.needsYouPrompt).toBe("只要改动超过 3 个文件就需要我验收");
  });
});
