import type {
  BotCommand,
  BotModelSelection,
  BotSnapshot,
  ServerProvider,
} from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import appStyles from "../../index.css?inline";
import { applyThemePalette } from "../../themePalette";
import { AssistantsDrawer } from "./AssistantsDrawer";
import { ME, type MxAssistant, type MxSpace } from "./messengerModel";
import type { BotSpaceConnection } from "./useBotSpace";
import "./messenger.css";

const LEAD_ASSISTANT: MxAssistant = {
  id: "lead",
  name: "Mira Bot",
  tagline: "总助理",
  canDispatch: true,
  ink: "#3b82f6",
  shape: "orb",
};

const SPACE: MxSpace = {
  assistants: [LEAD_ASSISTANT],
  rooms: [
    {
      id: "dm-lead",
      kind: "dm",
      title: "Mira Bot",
      assistantId: "lead",
      members: [ME, "lead"],
      lastAt: 1,
      unread: 0,
    },
  ],
  messages: [],
  now: 1,
};

const CODEX_PROVIDER = {
  instanceId: "codex",
  driver: "codex",
  enabled: true,
  installed: true,
  version: null,
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-12-13T00:00:00.000Z",
  models: [
    {
      slug: "glm-flash",
      name: "GLM-5.3-Flash",
      isCustom: false,
      capabilities: {
        optionDescriptors: [
          {
            id: "reasoningEffort",
            label: "Reasoning",
            type: "select",
            options: [
              { id: "low", label: "低" },
              { id: "high", label: "高", isDefault: true },
            ],
          },
        ],
      },
    },
  ],
} as unknown as ServerProvider;

function makeSnapshot(modelSelection: BotModelSelection | null = null): BotSnapshot {
  return {
    seq: 1,
    assistants: [
      {
        id: "lead",
        name: "Mira Bot",
        tagline: "总助理",
        job: "统筹协调",
        canDispatch: true,
        workspaceRoot: "",
        modelSelection,
        runtimeMode: "full-access",
      },
    ],
    channels: [
      {
        id: "general",
        name: "大厅",
        kind: "channel",
        createdAt: "2026-12-09T00:00:00.000Z",
      },
    ],
    messages: [],
    tasks: [],
    inbox: [],
    bindings: [],
    notes: {
      lead: "# Mira Bot 笔记\n\n## Lessons\n\n- 优先走 `vp test run` 验证\n",
    },
    memoryHistory: {
      lead: [
        {
          id: "hist-1",
          assistantId: "lead",
          kind: "tidy",
          summary: "自动整理（经验 1 · 背景 0 · 记录 0 · 归档 2 条）",
          at: "2026-12-10T01:00:00.000Z",
          previousRaw: "# Mira Bot 笔记\n\n## Lessons\n\n- 12-08 旧经验\n",
          nextRaw: "# Mira Bot 笔记\n\n## Lessons\n\n- 优先走 `vp test run` 验证\n",
        },
      ],
    },
    proactive: {
      enabled: true,
      briefingEnabled: true,
      briefingTime: "09:00",
      briefingDays: "weekdays",
      onInterrupted: "auto_resume",
      onStall: "notify",
      stallMinutes: 60,
      systemAlerts: true,
      quietEnabled: true,
      quietStart: "22:00",
      quietEnd: "09:00",
      syncFeishu: true,
      backgroundModel: null,
      dailyRunLimit: 20,
    },
  };
}

it("toggles assistant memory, triggers manual tidy, and toggles proactive auto-tidy", async () => {
  await page.viewport(1400, 900);
  const commands: Array<BotCommand> = [];
  const botSpace: BotSpaceConnection = {
    snapshot: makeSnapshot(),
    error: null,
    command: async (input) => {
      commands.push(input);
      return null;
    },
  };

  await using screen = await render(
    <AssistantsDrawer
      space={SPACE}
      botSpace={botSpace}
      providers={[]}
      activeAssistantId="lead"
      onLeaveCreate={vi.fn()}
      onClose={vi.fn()}
    />,
  );

  await userEvent.click(screen.getByRole("button", { name: /长期记忆/ }));

  const memorySwitch = screen.getByRole("switch", { name: "开启 Trima 跨会话记忆" });
  await expect.element(memorySwitch).toHaveAttribute("aria-checked", "true");

  // Quick-add a lesson card
  const quickInput = screen.getByPlaceholder("快速添加一条偏好、规矩或避坑经验…");
  await userEvent.fill(quickInput, "修改后跑 typecheck");
  await userEvent.click(screen.getByRole("button", { name: "添加" }));
  expect(commands.at(-1)).toMatchObject({
    type: "saveNotes",
    assistantId: "lead",
  });
  expect((commands.at(-1) as Extract<BotCommand, { type: "saveNotes" }>).raw).toContain(
    "修改后跑 typecheck",
  );
  expect((commands.at(-1) as Extract<BotCommand, { type: "saveNotes" }>).raw).not.toContain(
    "## Lessons",
  );

  // Switch to History tab and trigger Undo
  await userEvent.click(screen.getByRole("tab", { name: /变更历史/ }));
  const undoButton = screen.getByRole("button", { name: "撤销" });
  await userEvent.click(undoButton);
  expect(commands.at(-1)).toEqual({
    type: "undoMemoryChange",
    assistantId: "lead",
    historyId: "hist-1",
  });

  const tidyButton = screen.getByRole("button", { name: "立即整理" });
  await expect.element(tidyButton).toBeEnabled();
  await userEvent.click(tidyButton);
  expect(commands.at(-1)).toEqual({ type: "tidyMemory", assistantId: "lead" });

  await userEvent.click(memorySwitch);
  expect(commands.at(-1)).toEqual({
    type: "saveAssistant",
    assistant: expect.objectContaining({
      id: "lead",
      memoryEnabled: false,
    }),
  });
  await expect.element(memorySwitch).toHaveAttribute("aria-checked", "false");
  await expect.element(tidyButton).toBeDisabled();

  await userEvent.click(screen.getByRole("button", { name: "常规" }));
  await expect.element(screen.getByText("已关闭")).toBeVisible();

  await userEvent.click(screen.getByRole("tab", { name: "例行" }));
  await userEvent.click(screen.getByRole("button", { name: /早报与自动续跑/ }));
  const autoTidySwitch = screen.getByRole("switch", { name: "自动整理助手记忆" });
  await expect.element(autoTidySwitch).toHaveAttribute("aria-checked", "true");

  await userEvent.click(autoTidySwitch);
  expect(commands.at(-1)).toEqual({
    type: "saveProactive",
    config: expect.objectContaining({
      autoTidyMemory: false,
    }),
  });

  // Return to 常规 and open 自动收尾与人工判定 directly from General tab
  await userEvent.click(screen.getByRole("button", { name: "例行" }));
  await userEvent.click(screen.getByRole("tab", { name: "常规" }));
  await userEvent.click(screen.getByRole("button", { name: /自动收尾与人工判定/ }));

  // Needs-you prompt is always editable even while auto-close is off by default
  const autoCloseSwitch = screen.getByRole("switch", { name: "Agent 自动收尾" });
  await expect.element(autoCloseSwitch).toHaveAttribute("aria-checked", "false");
  expect(screen.getByRole("textbox", { name: "自动收尾提词" }).query()).toBeNull();

  const needsYouTextarea = screen.getByRole("textbox", { name: "需要人工处理提词" });
  await expect.element(needsYouTextarea).toBeVisible();
  await userEvent.clear(needsYouTextarea);
  await userEvent.fill(needsYouTextarea, "涉及接口字段变更或线上发布一律标为需要你。");
  await userEvent.click(screen.getByRole("button", { name: "保存需要人工处理提词" }));
  expect(commands.at(-1)).toEqual({
    type: "saveProactive",
    config: expect.objectContaining({
      needsYouPrompt: "涉及接口字段变更或线上发布一律标为需要你。",
    }),
  });

  // Turning Agent auto-close on dispatches briefingAutoClose: true; once snapshot reflects it,
  // the auto-close prompt editor becomes visible and savable.
  await userEvent.click(autoCloseSwitch);
  expect(commands.at(-1)).toEqual({
    type: "saveProactive",
    config: expect.objectContaining({
      briefingAutoClose: true,
    }),
  });

  const enabledSnapshot = makeSnapshot();
  await screen.rerender(
    <AssistantsDrawer
      space={SPACE}
      botSpace={{
        ...botSpace,
        snapshot: {
          ...enabledSnapshot,
          proactive: {
            ...enabledSnapshot.proactive!,
            briefingAutoClose: true,
          },
        },
      }}
      providers={[]}
      activeAssistantId="lead"
      onLeaveCreate={vi.fn()}
      onClose={vi.fn()}
    />,
  );

  const promptTextarea = screen.getByRole("textbox", { name: "自动收尾提词" });
  await expect.element(promptTextarea).toBeVisible();
  await userEvent.clear(promptTextarea);
  await userEvent.fill(promptTextarea, "只有纯文档整理才自动收尾，代码和网页留给人看。");
  await userEvent.click(screen.getByRole("button", { name: "保存自动收尾提词" }));
  expect(commands.at(-1)).toEqual({
    type: "saveProactive",
    config: expect.objectContaining({
      briefingAutoClosePrompt: "只有纯文档整理才自动收尾，代码和网页留给人看。",
    }),
  });
});

it("saves an assistant's reasoning effort", async () => {
  await page.viewport(1400, 900);
  const commands: Array<BotCommand> = [];
  const botSpace: BotSpaceConnection = {
    snapshot: makeSnapshot({ instanceId: "codex", model: "glm-flash" }),
    error: null,
    command: async (input) => {
      commands.push(input);
      return null;
    },
  };

  await using screen = await render(
    <AssistantsDrawer
      space={SPACE}
      botSpace={botSpace}
      providers={[CODEX_PROVIDER]}
      activeAssistantId="lead"
      onLeaveCreate={vi.fn()}
      onClose={vi.fn()}
    />,
  );

  await expect.element(screen.getByRole("button", { name: "保存" })).not.toBeInTheDocument();

  const effortGroup = screen.getByRole("group", { name: "思考程度" });
  await expect
    .element(effortGroup.getByRole("button", { name: "默认" }))
    .toHaveAttribute("aria-pressed", "true");
  await userEvent.click(effortGroup.getByRole("button", { name: "高" }));

  await vi.waitFor(() => {
    expect(commands.at(-1)).toMatchObject({
      type: "saveAssistant",
      assistant: {
        modelSelection: {
          instanceId: "codex",
          model: "glm-flash",
          options: [{ id: "reasoningEffort", value: "high" }],
        },
      },
    });
  });
});

it("renders as a full-screen mobile drawer with back navigation and assistant creation", async () => {
  await page.viewport(390, 844);
  const onClose = vi.fn();
  const botSpace: BotSpaceConnection = {
    snapshot: makeSnapshot({ instanceId: "codex", model: "glm-flash" }),
    error: null,
    command: async () => null,
  };

  await using screen = await render(
    <AssistantsDrawer
      space={SPACE}
      botSpace={botSpace}
      providers={[CODEX_PROVIDER]}
      activeAssistantId="lead"
      onLeaveCreate={vi.fn()}
      onClose={onClose}
    />,
  );

  await expect.element(screen.getByRole("complementary", { name: "助手设置" })).toBeVisible();
  await expect.element(screen.getByText("驱动模型")).toBeVisible();
  await expect.element(screen.getByText("习惯与记忆")).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "全部助手" }));
  await expect.element(screen.getByRole("button", { name: "新建" })).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "返回" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("reveals memory actions on hover and focus and supports keyboard tab navigation at both widths", async () => {
  const botSpace: BotSpaceConnection = {
    snapshot: makeSnapshot(),
    error: null,
    command: async () => null,
  };

  for (const [width, height] of [
    [1400, 900],
    [390, 844],
  ] as const) {
    await page.viewport(width, height);
    await using screen = await render(
      <div className="mx-conv" style={{ width: "100vw", height: "100vh" }}>
        <AssistantsDrawer
          space={SPACE}
          botSpace={botSpace}
          providers={[]}
          activeAssistantId="lead"
          onLeaveCreate={vi.fn()}
          onClose={vi.fn()}
        />
      </div>,
    );

    await userEvent.click(screen.getByRole("button", { name: /长期记忆/ }));

    const cardsTab = screen.getByRole("tab", { name: /记忆条目/ });
    const rawTab = screen.getByRole("tab", { name: "Markdown 原文" });
    const historyTab = screen.getByRole("tab", { name: /变更历史/ });
    await expect.element(cardsTab).toHaveAttribute("aria-selected", "true");

    const factText = screen.getByText("优先走 `vp test run` 验证");
    const edit = screen.getByRole("button", { name: "编辑第 1 条" });
    const remove = screen.getByRole("button", { name: "删除第 1 条" });
    await userEvent.hover(cardsTab);
    await expect.element(edit).toHaveStyle({ pointerEvents: "none" });
    await userEvent.hover(factText);
    await expect.element(edit).toHaveStyle({ pointerEvents: "auto" });
    await userEvent.click(edit);
    await expect.element(screen.getByRole("textbox", { name: "编辑第 1 条" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await userEvent.hover(cardsTab);
    (remove.element() as HTMLButtonElement).focus();
    await expect.element(remove).toHaveStyle({ pointerEvents: "auto" });

    await userEvent.click(cardsTab);
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(rawTab).toHaveFocus();
    await expect.element(rawTab).toHaveAttribute("aria-selected", "true");
    await expect.element(screen.getByRole("tabpanel", { name: "Markdown 原文" })).toBeVisible();
    await userEvent.click(historyTab);
    await expect.element(historyTab).toHaveAttribute("aria-selected", "true");
    await expect.element(cardsTab).toHaveAttribute("aria-selected", "false");

    const historySummary = screen
      .getByText("自动整理（经验 1 · 背景 0 · 记录 0 · 归档 2 条）")
      .element();
    const undoBtn = screen.getByRole("button", { name: "撤销" }).element();
    expect(undoBtn.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      historySummary.getBoundingClientRect().right - 1,
    );

    const drawer = screen.getByRole("complementary", { name: "助手设置" }).element();
    expect(drawer.scrollWidth).toBeLessThanOrEqual(drawer.clientWidth + 1);
  }
});

it("notifies onCreatedAssistant with the new assistant id after saving a new assistant", async () => {
  await page.viewport(1400, 900);
  const commands: Array<BotCommand> = [];
  const onCreatedAssistant = vi.fn();
  const botSpace: BotSpaceConnection = {
    snapshot: makeSnapshot(null),
    error: null,
    command: async (input) => {
      commands.push(input);
      return null;
    },
  };

  await using screen = await render(
    <AssistantsDrawer
      space={SPACE}
      botSpace={botSpace}
      providers={[]}
      createAssistant
      onLeaveCreate={vi.fn()}
      onCreatedAssistant={onCreatedAssistant}
      onClose={vi.fn()}
    />,
  );

  await userEvent.fill(screen.getByPlaceholder("例如：调研员"), "开发助手");
  await userEvent.click(screen.getByRole("button", { name: "保存" }));

  const saved = commands.at(-1);
  expect(saved).toMatchObject({
    type: "saveAssistant",
    assistant: { name: "开发助手" },
  });
  if (saved?.type === "saveAssistant") {
    expect(onCreatedAssistant).toHaveBeenCalledExactlyOnceWith(saved.assistant.id);
  }
});

it("keeps the badge until deletion succeeds and the assistant finishes leaving", async () => {
  await page.viewport(1280, 820);
  const snapshot = makeSnapshot();
  const result = Promise.withResolvers<string | null>();
  const command = vi
    .fn<BotSpaceConnection["command"]>()
    .mockResolvedValueOnce("offline")
    .mockReturnValue(result.promise);
  const drawer = (current: BotSnapshot) => (
    <div className="mx-root" style={{ height: 780 }}>
      <style>{appStyles}</style>
      <AssistantsDrawer
        space={SPACE}
        botSpace={{ snapshot: current, error: null, command }}
        providers={[]}
        activeAssistantId="lead"
        onLeaveCreate={vi.fn()}
        onClose={vi.fn()}
      />
    </div>
  );
  await using screen = await render(drawer(snapshot), { locale: "zh" });
  const remove = screen.getByRole("button", { name: "删除", exact: true });
  const confirm = screen.getByRole("button", { name: "确认离职" });
  await userEvent.click(remove);
  await userEvent.click(screen.getByRole("button", { name: "留下来" }));
  expect(command).not.toHaveBeenCalled();
  await userEvent.click(remove);
  await userEvent.click(confirm);
  await expect.element(remove).toBeVisible();
  await userEvent.click(remove);
  await userEvent.click(confirm);
  expect(command).toHaveBeenLastCalledWith({ type: "deleteAssistant", id: "lead" });
  await screen.rerender(drawer({ ...snapshot, assistants: [] }));
  await expect.element(screen.getByText("正在删除…")).toBeVisible();
  await expect.element(screen.getByText("MIRA · LEAD")).toBeVisible();
  result.resolve(null);
  await expect.element(screen.getByRole("status")).toHaveTextContent("回头见！");
  const panel = screen.getByRole("complementary", { name: "助手设置" }).element();
  const rig = panel.querySelector(".mx-botset-key-rig");
  expect(rig?.querySelector(".mx-botset-box")).not.toBeNull();
  for (const animation of rig?.getAnimations() ?? []) animation.finish();
  await expect.element(screen.getByText("助手 0")).toBeVisible();
});

it("renders the anodized aluminum keychain badge, cycles runtime mode, and switches three curved tabs", async () => {
  await page.viewport(390, 844);
  const commands: Array<BotCommand> = [];
  const botSpace: BotSpaceConnection = {
    snapshot: makeSnapshot(),
    error: null,
    command: async (input) => {
      commands.push(input);
      return null;
    },
  };

  await using screen = await render(
    <AssistantsDrawer
      space={SPACE}
      botSpace={botSpace}
      providers={[]}
      activeAssistantId="lead"
      onLeaveCreate={vi.fn()}
      onClose={vi.fn()}
    />,
  );

  await expect.element(screen.getByText("MIRA · LEAD")).toBeVisible();
  await expect.element(screen.getByText("待命中")).not.toBeInTheDocument();

  const chipButton = screen.getByRole("button", { name: /切换运行权限，当前：完全访问/ });
  await userEvent.click(chipButton);
  await expect
    .element(screen.getByRole("button", { name: /切换运行权限，当前：每步需确认/ }))
    .toBeVisible();

  await vi.waitFor(() => {
    expect(commands.at(-1)).toMatchObject({
      type: "saveAssistant",
      assistant: {
        id: "lead",
        runtimeMode: "approval-required",
      },
    });
  });

  const generalTab = screen.getByRole("tab", { name: "常规" });
  const routinesTab = screen.getByRole("tab", { name: "例行" });
  const collabTab = screen.getByRole("tab", { name: "协作" });
  await expect.element(generalTab).toHaveAttribute("aria-selected", "true");
  await expect.element(screen.getByRole("tab", { name: "会话" })).not.toBeInTheDocument();

  await userEvent.click(routinesTab);
  await expect.element(routinesTab).toHaveAttribute("aria-selected", "true");
  await expect.element(generalTab).toHaveAttribute("aria-selected", "false");
  await expect.element(screen.getByRole("button", { name: /早报与自动续跑/ })).toBeVisible();

  await userEvent.click(collabTab);
  await expect.element(collabTab).toHaveAttribute("aria-selected", "true");
  await expect.element(screen.getByRole("button", { name: /目录与调度范围/ })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: /飞书机器人/ })).toBeVisible();

  const drawer = screen.getByRole("complementary", { name: "助手设置" }).element();
  expect(drawer.scrollWidth).toBeLessThanOrEqual(drawer.clientWidth + 1);
});

it("slides the curved tab arch horizontally at full height instead of collapsing and expanding", async () => {
  await page.viewport(390, 844);
  const botSpace: BotSpaceConnection = {
    snapshot: makeSnapshot(),
    error: null,
    command: async () => null,
  };

  await using screen = await render(
    <AssistantsDrawer
      space={SPACE}
      botSpace={botSpace}
      providers={[]}
      activeAssistantId="lead"
      onLeaveCreate={vi.fn()}
      onClose={vi.fn()}
    />,
  );

  const tablist = screen.getByRole("tablist", { name: "助手设置页签" }).element();
  const path = tablist.querySelector("svg path");
  expect(path).not.toBeNull();

  const detailBtn = screen.getByRole("tab", { name: "常规" }).element() as HTMLButtonElement;
  const routinesBtn = screen.getByRole("tab", { name: "例行" }).element() as HTMLButtonElement;

  const parseArch = (d: string) => {
    const hMatches = [...d.matchAll(/H(-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
    const vMatches = [...d.matchAll(/V(-?\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
    return { hMatches, vMatches };
  };

  const initial = parseArch(path?.getAttribute("d") ?? "");
  // Single arch has 3 H commands (left fillet start, top flat, bar end) and 2 V commands (up, down).
  expect(initial.vMatches).toHaveLength(2);
  expect(initial.vMatches[0]).toBeCloseTo(13.8, 1);

  let now = 1_000;
  const queuedFrames: Array<FrameRequestCallback> = [];
  const nowSpy = vi.spyOn(performance, "now").mockImplementation(() => now);
  const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    queuedFrames.push(cb);
    return queuedFrames.length;
  });
  const cancelSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {
    queuedFrames.length = 0;
  });

  try {
    await userEvent.click(routinesBtn);
    expect(queuedFrames).toHaveLength(1);

    // Advance halfway through the 240ms slide.
    now = 1_120;
    const midFrame = queuedFrames.shift();
    expect(midFrame).toBeDefined();
    midFrame?.(now);

    const mid = parseArch(path?.getAttribute("d") ?? "");
    // Still a single full-height arch (no collapse/re-expand, no dual arches).
    expect(mid.vMatches).toHaveLength(2);
    expect(mid.vMatches[0]).toBeCloseTo(13.8, 1);
    const startLeft = detailBtn.offsetLeft + 0.5 - 11.5;
    const targetLeft = routinesBtn.offsetLeft + 0.5 - 11.5;
    expect(mid.hMatches[0]).toBeGreaterThan(startLeft);
    expect(mid.hMatches[0]).toBeLessThan(targetLeft);

    // Finish the slide.
    now = 1_240;
    const endFrame = queuedFrames.shift();
    expect(endFrame).toBeDefined();
    endFrame?.(now);

    const end = parseArch(path?.getAttribute("d") ?? "");
    expect(end.vMatches).toHaveLength(2);
    expect(end.hMatches[0]).toBeCloseTo(targetLeft, 1);
    expect(queuedFrames).toHaveLength(0);
  } finally {
    nowSpy.mockRestore();
    rafSpy.mockRestore();
    cancelSpy.mockRestore();
  }
});

it("auto-saves text edits on blur and hides the footer for builtin assistants", async () => {
  await page.viewport(1400, 900);
  const commands: Array<BotCommand> = [];
  const snapshot = makeSnapshot();
  const builtinSnapshot: BotSnapshot = {
    ...snapshot,
    assistants: snapshot.assistants.map((assistant) => ({ ...assistant, builtin: true })),
  };
  const botSpace: BotSpaceConnection = {
    snapshot: builtinSnapshot,
    error: null,
    command: async (input) => {
      commands.push(input);
      return null;
    },
  };

  await using screen = await render(
    <AssistantsDrawer
      space={SPACE}
      botSpace={botSpace}
      providers={[CODEX_PROVIDER]}
      activeAssistantId="lead"
      onLeaveCreate={vi.fn()}
      onClose={vi.fn()}
    />,
  );

  await expect.element(screen.getByRole("button", { name: "保存" })).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "删除" })).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "编辑" }));
  const jobInput = screen.getByPlaceholder("描述助手的核心职责、风格与交付边界…");
  await userEvent.clear(jobInput);
  await userEvent.fill(jobInput, "只派任务，不直接改代码");
  await userEvent.click(screen.getByRole("button", { name: "常规" }));

  await vi.waitFor(() => {
    expect(commands.at(-1)).toMatchObject({
      type: "saveAssistant",
      assistant: {
        id: "lead",
        job: "只派任务，不直接改代码",
      },
    });
  });
});

it("adapts the keychain badge surface and text colors when switching themes", async () => {
  await page.viewport(1024, 750);
  const botSpace: BotSpaceConnection = {
    snapshot: makeSnapshot(),
    error: null,
    command: async () => null,
  };

  try {
    document.documentElement.classList.add("no-transitions");
    await using screen = await render(
      <>
        <style>{appStyles}</style>
        <div className="mx-root" style={{ height: 750 }}>
          <AssistantsDrawer
            space={SPACE}
            botSpace={botSpace}
            providers={[]}
            activeAssistantId="lead"
            onLeaveCreate={vi.fn()}
            onClose={vi.fn()}
          />
        </div>
      </>,
    );

    const drawer = screen.getByRole("complementary", { name: "助手设置" }).element();
    const tag = drawer.querySelector<HTMLElement>(".mx-botset-key-tag");
    const name = drawer.querySelector<HTMLElement>(".mx-botset-key-name");
    const perm = drawer.querySelector<HTMLElement>(".mx-botset-key-perm");
    const activePip = drawer.querySelector<HTMLElement>('.mx-botset-key-pip[data-on="true"]');
    expect(tag).not.toBeNull();
    expect(name).not.toBeNull();
    expect(perm).not.toBeNull();
    expect(activePip).not.toBeNull();

    const readStyles = () => ({
      tagBg: getComputedStyle(tag!).backgroundImage,
      tagBorder: getComputedStyle(tag!).borderColor,
      nameColor: getComputedStyle(name!).color,
      permBg: getComputedStyle(perm!).backgroundColor,
      pipBg: getComputedStyle(activePip!).backgroundColor,
    });

    applyThemePalette("light", "light");
    document.documentElement.classList.toggle("dark", false);
    const light = readStyles();

    applyThemePalette("dark", "dark");
    document.documentElement.classList.toggle("dark", true);
    const dark = readStyles();

    applyThemePalette("t3-chat", "dark");
    document.documentElement.classList.toggle("dark", true);
    const t3Dark = readStyles();

    expect(dark.tagBg).not.toBe(light.tagBg);
    expect(dark.nameColor).not.toBe(light.nameColor);
    expect(dark.permBg).not.toBe(light.permBg);
    expect(dark.pipBg).not.toBe(light.pipBg);
    expect(t3Dark.tagBg).not.toBe(dark.tagBg);
    expect(t3Dark.tagBorder).not.toBe(dark.tagBorder);
  } finally {
    applyThemePalette("light", "light");
    document.documentElement.classList.remove("dark", "no-transitions");
  }
});

it("configures independent Feishu bots per assistant without cross-assistant blocking", async () => {
  await page.viewport(1400, 900);
  const commands: Array<BotCommand> = [];
  const devAssistant: MxAssistant = {
    id: "dev",
    name: "开发助手",
    tagline: "写代码",
    canDispatch: false,
    ink: "#10b981",
    shape: "orb",
  };
  const multiSpace: MxSpace = {
    ...SPACE,
    assistants: [LEAD_ASSISTANT, devAssistant],
  };
  const base = makeSnapshot();
  const snapshot: BotSnapshot = {
    ...base,
    assistants: [
      ...base.assistants,
      {
        id: "dev",
        name: "开发助手",
        tagline: "写代码",
        job: "实现功能",
        canDispatch: false,
        workspaceRoot: "",
        modelSelection: null,
        runtimeMode: "full-access",
      },
    ],
    feishu: {
      configured: true,
      service: "feishu",
      appId: "cli_lead",
      ownerOpenId: "ou_lead_12345678",
      assistantId: "lead",
      status: "connected",
    },
    feishuByAssistant: {
      lead: {
        configured: true,
        service: "feishu",
        appId: "cli_lead",
        ownerOpenId: "ou_lead_12345678",
        assistantId: "lead",
        status: "connected",
      },
    },
  };

  const botSpace: BotSpaceConnection = {
    snapshot,
    error: null,
    command: async (input) => {
      commands.push(input);
      return null;
    },
  };

  await using screen = await render(
    <AssistantsDrawer
      space={multiSpace}
      botSpace={botSpace}
      providers={[]}
      onLeaveCreate={vi.fn()}
      onClose={vi.fn()}
    />,
  );

  // List view shows lead's Feishu status and leaves dev unconfigured.
  await expect.element(screen.getByText(/飞书（已连接）/)).toBeVisible();

  // Open dev assistant -> 协作 -> 飞书机器人: shows 未接入 and allows manual setup for dev.
  await userEvent.click(screen.getByRole("button", { name: /开发助手/ }));
  await userEvent.click(screen.getByRole("tab", { name: "协作" }));
  await expect.element(screen.getByText("未接入")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: /飞书机器人/ }));

  await expect.element(screen.getByText(/已绑定到/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "已有应用，手动填写" }));
  await userEvent.fill(screen.getByPlaceholder("cli_xxxxxxxxxxxxxxxx"), "cli_dev");
  await userEvent.fill(screen.getByPlaceholder("输入应用 App Secret"), "sec_dev");
  await userEvent.click(screen.getByRole("button", { name: "保存并连接" }));

  expect(commands.at(-1)).toEqual({
    type: "feishuConnect",
    service: "feishu",
    appId: "cli_dev",
    appSecret: "sec_dev",
    assistantId: "dev",
  });

  // Switch back to list, open lead, and verify reconnect/disconnect carry assistantId: "lead".
  await userEvent.click(screen.getByRole("button", { name: "全部助手" }));
  await userEvent.click(screen.getByRole("button", { name: /Mira Bot/ }));
  await userEvent.click(screen.getByRole("tab", { name: "协作" }));
  await expect.element(screen.getByText("飞书 · 已连接")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: /飞书机器人/ }));

  await expect.element(screen.getByText("cli_lead")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "重新连接" }));
  expect(commands.at(-1)).toEqual({
    type: "feishuReconnect",
    assistantId: "lead",
  });
  await userEvent.click(screen.getByRole("button", { name: "解绑机器人" }));
  expect(commands.at(-1)).toEqual({
    type: "feishuDisconnect",
    assistantId: "lead",
  });
});

it("shows clear chat history button in assistant settings with confirmation and clears the DM channel", async () => {
  const commands: BotCommand[] = [];
  const snapshot: BotSnapshot = {
    ...makeSnapshot(),
    channels: [
      {
        id: "dm-lead",
        name: "Mira Bot",
        kind: "dm",
        assistantId: "lead",
        createdAt: "2026-12-13T00:00:00.000Z" as BotSnapshot["channels"][number]["createdAt"],
      },
    ],
  };

  const botSpace: BotSpaceConnection = {
    snapshot,
    error: null,
    command: async (input) => {
      commands.push(input);
      return null;
    },
  };

  await using screen = await render(
    <AssistantsDrawer
      space={SPACE}
      botSpace={botSpace}
      providers={[]}
      activeAssistantId="lead"
      onLeaveCreate={vi.fn()}
      onClose={vi.fn()}
    />,
  );

  await userEvent.click(screen.getByRole("button", { name: "清空聊天记录" }));
  const dialog = screen.getByRole("dialog", { name: "清空与「Mira Bot」的聊天记录" });
  await expect.element(dialog).toBeVisible();
  await userEvent.click(dialog.getByRole("button", { name: "清空聊天记录" }));

  expect(commands).toContainEqual({
    type: "clearChannelHistory",
    channelId: "dm-lead",
  });
});

it("sorts memory facts newest-first, prepends quick-add items, and configures tidy schedule and threshold", async () => {
  await page.viewport(1400, 900);
  const commands: Array<BotCommand> = [];
  const baseSnap = makeSnapshot();
  const snapshot: BotSnapshot = {
    ...baseSnap,
    notes: {
      lead: [
        "# Memory",
        "",
        "One line per fact, newest first.",
        "",
        "- 2026-12-01 Fact: 较早的事实",
        "- 2026-12-15 Lesson: 最新的经验",
        "- 2026-12-08 Rule: 中间的规矩",
      ].join("\n"),
    },
    memoryTidyStatus: {
      lead: {
        runCount: 2,
        lastTidiedAt: Date.UTC(2026, 11, 18, 2, 30, 0),
        lastOutcome: "noop",
        lastArchivedCount: 0,
        lastTrigger: "schedule",
        lastModel: "codex · glm-flash",
        lastMessage: "无需删减",
      },
    },
  };

  const botSpace: BotSpaceConnection = {
    snapshot,
    error: null,
    command: async (input) => {
      commands.push(input);
      return null;
    },
  };

  await using screen = await render(
    <AssistantsDrawer
      space={SPACE}
      botSpace={botSpace}
      providers={[CODEX_PROVIDER]}
      activeAssistantId="lead"
      onLeaveCreate={vi.fn()}
      onClose={vi.fn()}
    />,
  );

  await userEvent.click(screen.getByRole("button", { name: /长期记忆/ }));

  // Tidy status summary is visible without opening settings
  await expect.element(screen.getByText(/已整理 2 次/)).toBeVisible();
  await expect.element(screen.getByText(/无需删减/)).toBeVisible();

  // Facts are displayed newest-first by date
  const renderedTexts = Array.from(document.querySelectorAll(".mx-mem-fact-text")).map(
    (node) => node.textContent,
  );
  expect(renderedTexts).toEqual(["最新的经验", "中间的规矩", "较早的事实"]);

  // Quick-add prepends to the top of the serialized file
  const quickInput = screen.getByPlaceholder("快速添加一条偏好、规矩或避坑经验…");
  await userEvent.fill(quickInput, "刚加的新偏好");
  await userEvent.click(screen.getByRole("button", { name: "添加" }));
  const saveNotesCmd = commands.at(-1) as Extract<BotCommand, { type: "saveNotes" }>;
  expect(saveNotesCmd.type).toBe("saveNotes");
  const lines = saveNotesCmd.raw.split("\n").filter((line) => line.startsWith("- "));
  expect(lines[0]).toContain("刚加的新偏好");

  // Open collapsible tidy settings and change schedule + threshold
  await userEvent.click(screen.getByRole("button", { name: "整理设置" }));
  const scheduleSelect = screen.getByRole("combobox", { name: "自动整理周期" });
  await userEvent.selectOptions(scheduleSelect, "daily");
  expect(commands.at(-1)).toEqual({
    type: "saveAssistant",
    assistant: expect.objectContaining({
      id: "lead",
      memoryTidySchedule: "daily",
    }),
  });

  const thresholdSelect = screen.getByRole("combobox", { name: "触发条目阈值" });
  await userEvent.selectOptions(thresholdSelect, "40");
  expect(commands.at(-1)).toEqual({
    type: "saveAssistant",
    assistant: expect.objectContaining({
      id: "lead",
      memoryTidyThreshold: 40,
    }),
  });
});
