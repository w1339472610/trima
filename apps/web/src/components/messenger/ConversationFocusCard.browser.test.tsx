import {
  ProjectId,
  ScheduledTaskId,
  type BotRoutine,
  type ScheduledTask,
} from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { SharedTooltipProvider } from "../ui/shared-tooltip";
import {
  ConversationFocusCard,
  collectRoomScheduledEntries,
  groupFocusTopics,
  type FocusTopicEntry,
} from "./ConversationFocusCard";
import type { MxActions, MxMessage, MxRoom, MxSpace, MxTask } from "./messengerModel";
import "./messenger.css";

const SPACE: MxSpace = {
  now: 1_700_000_000_000,
  assistants: [
    {
      id: "mira",
      name: "Mira",
      tagline: "总调度",
      canDispatch: true,
      ink: "#e87b35",
      shape: "orb",
    },
    {
      id: "code",
      name: "小码",
      tagline: "开发",
      canDispatch: false,
      ink: "#4da3ff",
      shape: "squircle",
    },
  ],
  rooms: [
    {
      id: "dm-mira",
      kind: "dm",
      title: "Mira",
      assistantId: "mira",
      members: ["me", "mira"],
      lastAt: 1,
      unread: 0,
    },
  ],
  messages: [],
};

function makeTask(partial: Partial<MxTask> & Pick<MxTask, "id" | "title" | "status">): MxTask {
  return {
    requesterId: "mira",
    doerId: "code",
    roomId: "dm-mira",
    brief: "",
    startedAt: 1_700_000_000_000,
    ...partial,
  };
}

function makeTopic(
  task: MxTask,
  recordSeq: number,
  extraTasks: ReadonlyArray<MxTask> = [],
): FocusTopicEntry {
  const buckets = groupFocusTopics(SPACE, [
    { task, recordSeq },
    ...extraTasks.map((extra) => ({ task: extra, recordSeq })),
  ]);
  return (
    buckets.waitingTopics[0] ??
    buckets.runningTopics[0] ??
    buckets.queuedTopics[0] ??
    buckets.completedTopics[0] ??
    buckets.settledTopics[0]!
  );
}

function makeActions(): MxActions {
  return {
    openRoom: vi.fn(),
    openThread: vi.fn(),
    closePanel: vi.fn(),
    openTasks: vi.fn(),
    replyTo: vi.fn(),
    toggleReaction: vi.fn(),
    answer: vi.fn(),
    archiveTask: vi.fn(),
    send: vi.fn(async () => null),
    openSession: vi.fn(),
  };
}

it("renders collapsible active, completed, and settled groups with bot status avatars and archive/restore actions", async () => {
  const actions = makeActions();
  const waitingTask = makeTask({ id: "t-wait", title: "OAuth 回调超时修复", status: "waiting" });
  const runningTask = makeTask({
    id: "t-run",
    title: "整理 Notion 发布清单",
    status: "running",
    doerId: "mira",
    step: { index: 2, total: 3, label: "汇总中", since: 1 },
  });
  const completedTask = makeTask({
    id: "t-completed",
    title: "修复登录按钮对齐",
    status: "done",
  });
  const settledTask = makeTask({
    id: "t-settled",
    title: "修复头像裁剪",
    status: "done",
    archived: true,
  });

  await using screen = await render(
    <SharedTooltipProvider>
      <div className="mx-root">
        <ConversationFocusCard
          space={SPACE}
          waitingTopics={[makeTopic(waitingTask, 10)]}
          unansweredChoices={[]}
          runningTopics={[makeTopic(runningTask, 12)]}
          queuedTopics={[]}
          completedTopics={[makeTopic(completedTask, 11)]}
          settledTopics={[makeTopic(settledTask, 13)]}
          mode="inline"
          actions={actions}
        />
      </div>
    </SharedTooltipProvider>,
    { router: false },
  );

  // Three collapsible groups: 进行中 (expanded), 已完成 (expanded, with waiting items pinned at top), 已收尾 (collapsed by default).
  const activeToggle = screen.getByRole("button", { name: /^进行中/ });
  const completedToggle = screen.getByRole("button", { name: "已完成 2" });
  const settledToggle = screen.getByRole("button", { name: "已收尾 1" });
  await expect.element(activeToggle).toHaveAttribute("aria-expanded", "true");
  await expect.element(completedToggle).toHaveAttribute("aria-expanded", "true");
  await expect.element(settledToggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByRole("button", { name: /^待处理/ }).query()).toBeNull();

  // Status icons render with distinct status attributes; completed row does not repeat 已完成.
  expect(screen.container.querySelector('.mx-fc-status-ico[data-status="waiting"]')).not.toBeNull();
  expect(screen.container.querySelector('.mx-fc-status-ico[data-status="running"]')).not.toBeNull();
  expect(screen.container.querySelector('.mx-fc-status-ico[data-status="done"]')).not.toBeNull();
  await expect.element(screen.getByText("去处理")).toBeVisible();
  await expect.element(screen.getByText("2/3")).toBeVisible();
  await expect.element(screen.getByText("修复登录按钮对齐")).toBeVisible();
  expect(
    screen.getByText("修复登录按钮对齐").element().closest(".mx-fc-row-wrap")?.textContent,
  ).not.toContain("已完成");
  expect(screen.getByText("修复头像裁剪").query()).toBeNull();

  // Collapsing 进行中 hides running items without hiding items in 已完成.
  await userEvent.click(activeToggle);
  await expect.element(activeToggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByText("整理 Notion 发布清单").query()).toBeNull();
  await expect.element(screen.getByText("OAuth 回调超时修复")).toBeVisible();
  await userEvent.click(activeToggle);
  await expect.element(screen.getByText("整理 Notion 发布清单")).toBeVisible();

  // Collapsing 已完成 hides both waiting and completed items and shows an amber warning dot.
  await userEvent.click(completedToggle);
  await expect.element(completedToggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByText("OAuth 回调超时修复").query()).toBeNull();
  expect(screen.getByText("修复登录按钮对齐").query()).toBeNull();
  expect(screen.container.querySelector(".mx-fc-warn-dot")).not.toBeNull();
  await userEvent.click(completedToggle);
  await expect.element(screen.getByText("OAuth 回调超时修复")).toBeVisible();
  await expect.element(screen.getByText("修复登录按钮对齐")).toBeVisible();

  // Hovering a waiting item exposes the 收尾 action alongside 去处理.
  const waitingRow = screen.getByText("OAuth 回调超时修复").element().closest(".mx-fc-row-wrap")!;
  await userEvent.hover(waitingRow);
  const waitingArchiveBtn = waitingRow.querySelector<HTMLButtonElement>(
    "button[aria-label='收尾']",
  )!;
  await userEvent.click(waitingArchiveBtn);
  expect(actions.archiveTask).toHaveBeenCalledWith("t-wait", true);
  expect(actions.openThread).not.toHaveBeenCalled();

  // Hovering a completed item exposes the 收尾 action.
  const completedRow = screen.getByText("修复登录按钮对齐").element().closest(".mx-fc-row-wrap")!;
  await userEvent.hover(completedRow);
  const archiveBtn = completedRow.querySelector<HTMLButtonElement>("button[aria-label='收尾']")!;
  await userEvent.click(archiveBtn);
  expect(actions.archiveTask).toHaveBeenCalledWith("t-completed", true);

  // Expanding 已收尾 shows settled items and exposes 恢复 on hover.
  await userEvent.click(settledToggle);
  await expect.element(settledToggle).toHaveAttribute("aria-expanded", "true");
  await expect.element(screen.getByText("修复头像裁剪")).toBeVisible();
  const settledRow = screen.getByText("修复头像裁剪").element().closest(".mx-fc-row-wrap")!;
  await userEvent.hover(settledRow);
  const restoreBtn = settledRow.querySelector<HTMLButtonElement>("button[aria-label='恢复']")!;
  await userEvent.click(restoreBtn);
  expect(actions.archiveTask).toHaveBeenCalledWith("t-settled", false);

  await userEvent.click(screen.getByText("OAuth 回调超时修复"));
  expect(actions.openThread).toHaveBeenCalledWith("dm-mira", 10);
});

it("paginates large active and completed groups in batches of 10 and enables scrollbar-free scrolling", async () => {
  const actions = makeActions();
  const runningTopics = Array.from({ length: 18 }, (_, index) =>
    makeTopic(
      makeTask({
        id: `t-run-${index + 1}`,
        title: `进行中任务-${index + 1}`,
        status: "running",
        startedAt: SPACE.now - index * 1000,
      }),
      100 + index,
    ),
  );
  const completedTopics = Array.from({ length: 14 }, (_, index) =>
    makeTopic(
      makeTask({
        id: `t-done-${index + 1}`,
        title: `已完成任务-${index + 1}`,
        status: "done",
        startedAt: SPACE.now - index * 1000,
      }),
      200 + index,
    ),
  );

  await using screen = await render(
    <SharedTooltipProvider>
      <div className="mx-root">
        <ConversationFocusCard
          space={SPACE}
          waitingTopics={[]}
          unansweredChoices={[]}
          runningTopics={runningTopics}
          queuedTopics={[]}
          completedTopics={completedTopics}
          settledTopics={[]}
          mode="inline"
          actions={actions}
        />
      </div>
    </SharedTooltipProvider>,
    { router: false },
  );

  // Initial quotas: 5 active, 3 completed (when active items exist).
  const activeGroup = screen.container.querySelector('[data-focus-group="active"]')!;
  const completedGroup = screen.container.querySelector('[data-focus-group="completed"]')!;
  expect(activeGroup.querySelectorAll(".mx-fc-sub-row")).toHaveLength(5);
  expect(completedGroup.querySelectorAll(".mx-fc-sub-row")).toHaveLength(3);
  expect(activeGroup.querySelector(".mx-fc-sub-list[data-scrollable]")).toBeNull();

  // First click expands active by +10 (5 -> 15) and enables scrollable container.
  await userEvent.click(screen.getByRole("button", { name: /展开其余 13 项/ }));
  expect(activeGroup.querySelectorAll(".mx-fc-sub-row")).toHaveLength(15);
  expect(activeGroup.querySelector(".mx-fc-sub-list[data-scrollable]")).not.toBeNull();

  // Second click expands remaining 3 (15 -> 18).
  await userEvent.click(screen.getByRole("button", { name: /展开其余 3 项/ }));
  expect(activeGroup.querySelectorAll(".mx-fc-sub-row")).toHaveLength(18);

  // Clicking 收起 resets back to the default 5 items.
  await userEvent.click(screen.getByRole("button", { name: "收起" }));
  expect(activeGroup.querySelectorAll(".mx-fc-sub-row")).toHaveLength(5);
});

it("keeps a compact card when there are no tasks", async () => {
  const actions = makeActions();

  await using screen = await render(
    <div className="mx-root">
      <ConversationFocusCard
        space={SPACE}
        waitingTopics={[]}
        unansweredChoices={[]}
        runningTopics={[]}
        queuedTopics={[]}
        completedTopics={[]}
        settledTopics={[]}
        mode="inline"
        actions={actions}
      />
    </div>,
    { router: false },
  );

  await expect.element(screen.getByText("暂无事项话题")).toBeVisible();
  expect(screen.getByRole("button", { name: /收件箱/ }).query()).toBeNull();
  expect(screen.getByRole("button", { name: /已收尾/ }).query()).toBeNull();
});

it("shows a detail hover card for active tasks and unanswered choices", async () => {
  const actions = makeActions();
  const detailedTask = makeTask({
    id: "t-detail",
    title: "基于 opc 创建 sea_tw_100 完整环境并验证回滚流程",
    status: "waiting",
    needsYou: true,
    brief: "拉起 sea_tw_100 测试环境，跑通登录与回滚检查。",
    result: "已完成部署并通过 3 项核心冒烟测试。",
    startedAt: SPACE.now - 125_000,
    endedAt: SPACE.now - 5_000,
  });
  const choiceMessage: MxMessage = {
    seq: 42,
    roomId: "dm-mira",
    by: "mira",
    at: SPACE.now - 60_000,
    text: "请确认目标部署环境",
    kind: "text",
    choice: {
      title: "选择发布环境",
      options: [{ label: "PPE 预发" }, { label: "生产灰度" }],
    },
  };

  await using screen = await render(
    <SharedTooltipProvider>
      <div className="mx-root" style={{ paddingLeft: 360 }}>
        <ConversationFocusCard
          space={SPACE}
          waitingTopics={[makeTopic(detailedTask, 30)]}
          unansweredChoices={[choiceMessage]}
          runningTopics={[]}
          queuedTopics={[]}
          completedTopics={[]}
          settledTopics={[]}
          mode="inline"
          actions={actions}
        />
      </div>
    </SharedTooltipProvider>,
    { router: false },
  );

  // Waiting items appear in 已完成 and do not render an empty 进行中 section.
  await expect.element(screen.getByRole("button", { name: /^已完成/ })).toBeVisible();
  expect(screen.getByRole("button", { name: /^进行中/ }).query()).toBeNull();

  const taskRow = screen
    .getByText("基于 opc 创建 sea_tw_100 完整环境并验证回滚流程")
    .element()
    .closest(".mx-fc-row-wrap")!;
  await userEvent.hover(taskRow);

  await expect
    .poll(() => document.querySelector("[data-slot='tooltip-popup']")?.textContent ?? "")
    .toContain("已完成部署并通过 3 项核心冒烟测试。");
  const popupText = document.querySelector("[data-slot='tooltip-popup']")?.textContent ?? "";
  expect(popupText).toContain("基于 opc 创建 sea_tw_100 完整环境并验证回滚流程");
  expect(popupText).toContain("小码");
  expect(popupText).toContain("拉起 sea_tw_100 测试环境，跑通登录与回滚检查。");
  expect(popupText).toContain("由 Mira 交办");
  expect(popupText).toContain("耗时");
  expect(popupText).not.toContain("已运行");

  const choiceRow = screen.getByText("选择发布环境").element().closest(".mx-fc-row-wrap")!;
  await userEvent.hover(choiceRow);

  await expect
    .poll(() => document.querySelector("[data-slot='tooltip-popup']")?.textContent ?? "")
    .toContain("PPE 预发");
  const choicePopupText = document.querySelector("[data-slot='tooltip-popup']")?.textContent ?? "";
  expect(choicePopupText).toContain("等你选择");
  expect(choicePopupText).toContain("生产灰度");
});

it("renders pinned messages in a collapsible block that jumps to the original message and supports unpinning", async () => {
  const actions = makeActions();
  const onToggleNotice = vi.fn();
  const onDismissPopover = vi.fn();

  const settledTask = makeTask({
    id: "t-settled-for-notice-order",
    title: "整理发布记录",
    status: "done",
    archived: true,
  });

  await using screen = await render(
    <SharedTooltipProvider>
      <div className="mx-root" style={{ width: 280 }}>
        <ConversationFocusCard
          space={SPACE}
          waitingTopics={[]}
          unansweredChoices={[]}
          runningTopics={[]}
          queuedTopics={[]}
          completedTopics={[]}
          settledTopics={[makeTopic(settledTask, 50)]}
          mode="popover"
          actions={actions}
          onDismissPopover={onDismissPopover}
          onToggleMedia={vi.fn()}
          hasNotice
          onToggleNotice={onToggleNotice}
        />
      </div>
    </SharedTooltipProvider>,
    { router: false },
  );

  // Two zones: topics zone (empty state + settled group) and tools zone (media + notice).
  const sections = [...screen.container.querySelectorAll(".mx-fc-sec")];
  expect(sections).toHaveLength(2);
  expect(sections[0]?.querySelector(".mx-fc-empty")?.textContent).toBe("当前无待办");
  expect(sections[0]?.querySelector(".mx-fc-group-title")?.textContent).toBe("已收尾");
  const toolLabels = [...(sections[1]?.querySelectorAll(".mx-fc-label") ?? [])].map(
    (el) => el.textContent,
  );
  expect(toolLabels).toStrictEqual(["图片、文件和链接", "群公告"]);

  const noticeToggle = screen.getByRole("button", { name: "群公告 已设置" });
  await expect.element(noticeToggle).toBeVisible();

  await userEvent.click(noticeToggle);
  expect(onToggleNotice).toHaveBeenCalledTimes(1);
  expect(onDismissPopover).toHaveBeenCalledTimes(1);
});

it("renders media action and dismisses popover on click", async () => {
  const actions = makeActions();
  const onToggleMedia = vi.fn();
  const onDismissPopover = vi.fn();

  await using screen = await render(
    <SharedTooltipProvider>
      <div className="mx-root" style={{ width: 280 }}>
        <ConversationFocusCard
          space={SPACE}
          waitingTopics={[]}
          unansweredChoices={[]}
          runningTopics={[]}
          queuedTopics={[]}
          completedTopics={[]}
          settledTopics={[]}
          mode="popover"
          actions={actions}
          mediaOpen={false}
          onToggleMedia={onToggleMedia}
          onDismissPopover={onDismissPopover}
        />
      </div>
    </SharedTooltipProvider>,
    { router: false },
  );

  const mediaBtn = screen.getByRole("button", { name: "图片、文件和链接" });

  await expect.element(mediaBtn).toBeVisible();

  await userEvent.click(mediaBtn);
  expect(onToggleMedia).toHaveBeenCalledTimes(1);
  expect(onDismissPopover).toHaveBeenCalledTimes(1);
});

it("groups multi-assistant tasks in the same topic into one topic row and settles all of them together", async () => {
  const actions = makeActions();
  const createTask = makeTask({
    id: "t-create",
    title: "创建并核对 topic-verify.txt",
    doerId: "mira",
    status: "done",
    startedAt: 1_700_000_001_000,
    endedAt: 1_700_000_010_000,
  });
  const verifyTask = makeTask({
    id: "t-verify",
    title: "独立核对 topic-verify.txt",
    doerId: "code",
    status: "done",
    startedAt: 1_700_000_011_000,
    endedAt: 1_700_000_020_000,
    result: "核对通过",
  });
  const runningCreate = makeTask({
    id: "t-serial-create",
    title: "创建 serial-demo.txt",
    doerId: "mira",
    status: "done",
    startedAt: 1_700_000_030_000,
    endedAt: 1_700_000_040_000,
  });
  const runningVerify = makeTask({
    id: "t-serial-verify",
    title: "串行核对 serial-demo.txt",
    doerId: "code",
    status: "running",
    startedAt: 1_700_000_041_000,
  });

  const buckets = groupFocusTopics(SPACE, [
    { task: verifyTask, recordSeq: 10 },
    { task: createTask, recordSeq: 10 },
    { task: runningVerify, recordSeq: 20 },
    { task: runningCreate, recordSeq: 20 },
  ]);

  expect(buckets.runningTopics).toHaveLength(1);
  expect(buckets.completedTopics).toHaveLength(1);
  expect(buckets.runningTopics[0]?.title).toBe("创建 serial-demo.txt");
  expect(buckets.completedTopics[0]?.title).toBe("创建并核对 topic-verify.txt");

  await using screen = await render(
    <SharedTooltipProvider>
      <div className="mx-root" style={{ paddingLeft: 360 }}>
        <ConversationFocusCard
          space={SPACE}
          waitingTopics={buckets.waitingTopics}
          unansweredChoices={[]}
          runningTopics={buckets.runningTopics}
          queuedTopics={buckets.queuedTopics}
          completedTopics={buckets.completedTopics}
          settledTopics={buckets.settledTopics}
          mode="inline"
          actions={actions}
        />
      </div>
    </SharedTooltipProvider>,
    { router: false },
  );

  // Running topic sits in 进行中 and completed topic sits in 已完成, without repeating status words.
  const groupTitles = [...screen.container.querySelectorAll(".mx-fc-group-title")].map(
    (el) => el.textContent,
  );
  expect(groupTitles).toStrictEqual(["进行中", "已完成"]);
  await expect.element(screen.getByText("创建 serial-demo.txt")).toBeVisible();
  await expect.element(screen.getByText("创建并核对 topic-verify.txt")).toBeVisible();

  // Running task without step uses a calm status icon and omits redundant 进行中 text.
  const runningRow = screen.getByText("创建 serial-demo.txt").element().closest("button")!;
  expect(runningRow.textContent).not.toContain("进行中");
  expect(runningRow.querySelector('.mx-fc-status-ico[data-status="running"]')).not.toBeNull();

  // Hovering a multi-task topic reveals all subtasks in the hover card.
  await userEvent.hover(runningRow);
  await expect
    .poll(() => document.querySelector("[data-slot='tooltip-popup']")?.textContent ?? "")
    .toContain("串行核对 serial-demo.txt");
});

function makeRoutine(
  partial: Partial<BotRoutine> & Pick<BotRoutine, "id" | "assistantId" | "name">,
): BotRoutine {
  return {
    prompt: "检查服务状态并汇报",
    scheduleKind: "daily",
    time: "09:00",
    quiet: true,
    delivery: "dm",
    syncFeishu: false,
    enabled: true,
    createdAt: "2026-04-01T00:00:00.000Z",
    updatedAt: "2026-04-01T00:00:00.000Z",
    ...partial,
  };
}

function makeScheduledTask(
  partial: Partial<ScheduledTask> & Pick<ScheduledTask, "id" | "title">,
): ScheduledTask {
  return {
    prompt: "生成每日巡检摘要",
    enabled: true,
    schedule: { type: "interval", everyMinutes: 60 },
    projectId: ProjectId.make("proj-1"),
    threadId: null,
    workspaceStrategy: { mode: "project" },
    modelSelection: { provider: "codex", model: "gpt-5.4" },
    runtimeMode: "full-access",
    interactionMode: "default",
    createdBy: { kind: "human" },
    creationSource: "ui",
    createdAt: "2026-04-01T00:00:00.000Z",
    updatedAt: "2026-04-01T00:00:00.000Z",
    nextRunAt: null,
    lastRunAt: null,
    lastRunStatus: "never",
    lastRunError: null,
    runCount: 0,
    ...partial,
  } as ScheduledTask;
}

it("collects channel-bound and bot-bound routines and scheduled tasks accurately", () => {
  const channelRoom: MxRoom = {
    id: "ch-bax",
    kind: "channel",
    title: "bax 工作台",
    members: ["me", "mira", "code"],
    lastAt: 1,
    unread: 0,
  };
  const miraDm: MxRoom = {
    id: "dm-mira",
    kind: "dm",
    title: "Mira",
    assistantId: "mira",
    members: ["me", "mira"],
    lastAt: 1,
    unread: 0,
  };
  const spaceWithRooms: MxSpace = {
    ...SPACE,
    rooms: [channelRoom, miraDm],
  };
  const routines: BotRoutine[] = [
    makeRoutine({
      id: "r-ch",
      assistantId: "code",
      name: "频道日报",
      delivery: "channel",
      deliveryChannelId: "ch-bax",
      scheduleKind: "weekdays",
      time: "18:00",
    }),
    makeRoutine({
      id: "r-other-ch",
      assistantId: "code",
      name: "其他频道巡检",
      delivery: "channel",
      deliveryChannelId: "ch-other",
    }),
    makeRoutine({
      id: "r-mira-dm",
      assistantId: "mira",
      name: "主管早报",
      delivery: "dm",
      scheduleKind: "daily",
      time: "09:00",
    }),
  ];
  const scheduledTasks: ScheduledTask[] = [
    makeScheduledTask({
      id: ScheduledTaskId.make("st-ch"),
      title: "BAX 告警汇总",
      delivery: { mode: "channel", channelId: "ch-bax", assistantId: "mira" },
    }),
    makeScheduledTask({
      id: ScheduledTaskId.make("st-dm-default"),
      title: "默认主助手巡检",
      delivery: { mode: "assistant" },
    }),
    makeScheduledTask({
      id: ScheduledTaskId.make("st-thread"),
      title: "普通线程任务",
      delivery: { mode: "thread" },
    }),
  ];

  const channelEntries = collectRoomScheduledEntries({
    space: spaceWithRooms,
    room: channelRoom,
    routines,
    scheduledTasks,
    formatScheduledTask: () => "每 1 小时",
  });
  expect(channelEntries.map((entry) => entry.title)).toStrictEqual(["频道日报", "BAX 告警汇总"]);

  const dmEntries = collectRoomScheduledEntries({
    space: spaceWithRooms,
    room: miraDm,
    routines,
    scheduledTasks,
    formatScheduledTask: () => "每 1 小时",
  });
  expect(dmEntries.map((entry) => entry.title)).toStrictEqual([
    "默认主助手巡检",
    "主管早报",
    "BAX 告警汇总",
  ]);
});

it("renders scheduled tasks in the focus card with hover details and quick run/toggle actions", async () => {
  const actions = makeActions();
  const onOpenScheduled = vi.fn();
  const onRunScheduledNow = vi.fn();
  const onToggleScheduledEnabled = vi.fn();
  const onDismissPopover = vi.fn();

  const channelRoom: MxRoom = {
    id: "ch-bax",
    kind: "channel",
    title: "bax 工作台",
    members: ["me", "mira", "code"],
    lastAt: 1,
    unread: 0,
  };
  const spaceWithRoom: MxSpace = { ...SPACE, rooms: [channelRoom] };
  const scheduledEntries = collectRoomScheduledEntries({
    space: spaceWithRoom,
    room: channelRoom,
    routines: [
      makeRoutine({
        id: "r-active",
        assistantId: "code",
        name: "每日发布巡检",
        delivery: "channel",
        deliveryChannelId: "ch-bax",
        scheduleKind: "daily",
        time: "09:30",
        enabled: true,
      }),
      makeRoutine({
        id: "r-paused",
        assistantId: "mira",
        name: "周末清理任务",
        delivery: "channel",
        deliveryChannelId: "ch-bax",
        scheduleKind: "weekly",
        weekday: 6,
        time: "22:00",
        enabled: false,
      }),
    ],
    scheduledTasks: [],
    formatScheduledTask: () => "每 1 小时",
  });

  await using screen = await render(
    <SharedTooltipProvider>
      <div className="mx-root" style={{ paddingLeft: 360, width: 640 }}>
        <ConversationFocusCard
          space={spaceWithRoom}
          waitingTopics={[]}
          unansweredChoices={[]}
          runningTopics={[]}
          queuedTopics={[]}
          completedTopics={[]}
          settledTopics={[]}
          scheduledEntries={scheduledEntries}
          mode="popover"
          actions={actions}
          onDismissPopover={onDismissPopover}
          onOpenScheduled={onOpenScheduled}
          onRunScheduledNow={onRunScheduledNow}
          onToggleScheduledEnabled={onToggleScheduledEnabled}
          onToggleMedia={vi.fn()}
          onToggleNotice={vi.fn()}
        />
      </div>
    </SharedTooltipProvider>,
    { router: false },
  );

  const sections = [...screen.container.querySelectorAll(".mx-fc-sec")];
  expect(sections).toHaveLength(2);
  expect(sections[0]?.querySelector(".mx-fc-empty")?.textContent).toBe("暂无事项话题");
  const toolLabels = [...(sections[1]?.querySelectorAll(".mx-fc-label") ?? [])].map(
    (el) => el.textContent,
  );
  expect(toolLabels).toStrictEqual(["定时任务", "图片、文件和链接", "群公告"]);

  await expect.element(screen.getByText("每日发布巡检", { exact: true }).query()).toBeNull();

  await userEvent.click(screen.getByRole("button", { name: "定时任务 2" }));
  await expect.element(screen.getByText("每日发布巡检", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("每天 09:30", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("周末清理任务", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("已暂停", { exact: true })).toBeVisible();

  const activeRow = screen
    .getByText("每日发布巡检", { exact: true })
    .element()
    .closest(".mx-fc-row-wrap")!;
  await userEvent.hover(activeRow);
  await expect
    .poll(() => document.querySelector("[data-slot='tooltip-popup']")?.textContent ?? "")
    .toContain("检查服务状态并汇报");

  const runBtn = activeRow.querySelector<HTMLButtonElement>(
    "button[aria-label='立即运行 每日发布巡检']",
  )!;
  await userEvent.click(runBtn);
  expect(onRunScheduledNow).toHaveBeenCalledTimes(1);
  expect(onRunScheduledNow.mock.calls[0]?.[0]?.id).toBe("r-active");

  const pauseBtn = activeRow.querySelector<HTMLButtonElement>(
    "button[aria-label='暂停 每日发布巡检']",
  )!;
  await userEvent.click(pauseBtn);
  expect(onToggleScheduledEnabled).toHaveBeenCalledTimes(1);
  expect(onToggleScheduledEnabled.mock.calls[0]?.[0]?.id).toBe("r-active");
  expect(onToggleScheduledEnabled.mock.calls[0]?.[1]).toBe(false);

  await userEvent.click(screen.getByText("每日发布巡检", { exact: true }));
  expect(onOpenScheduled).toHaveBeenCalledTimes(1);
  expect(onDismissPopover).toHaveBeenCalledTimes(1);

  await userEvent.click(screen.getByRole("button", { name: "定时任务 2" }));
  expect(screen.getByText("每日发布巡检", { exact: true }).query()).toBeNull();
});
