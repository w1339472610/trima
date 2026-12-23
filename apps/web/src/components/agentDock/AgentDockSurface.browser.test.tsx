import type {
  AgentDockCompletedNotice,
  AgentDockItem,
  AgentDockProjection,
  BotSnapshot,
} from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { AgentDockSurface } from "./AgentDockSurface";

const assistant: AgentDockItem = {
  kind: "assistant",
  id: "dev",
  name: "开发助手",
  tagline: "写代码",
  pinned: true,
  working: false,
  waiting: false,
  unreadCount: 0,
  channelId: "dm-dev",
  recentMessages: [],
};

const channelItem: AgentDockItem = {
  kind: "channel",
  id: "general",
  name: "大厅",
  tagline: "",
  pinned: true,
  working: false,
  waiting: false,
  unreadCount: 0,
  channelId: "general",
  recentMessages: [],
};

const sampleSnapshot: BotSnapshot = {
  seq: 10,
  assistants: [
    {
      id: "dev",
      name: "开发助手",
      tagline: "写代码",
      job: "Write code",
      canDispatch: false,
      workspaceRoot: "",
      modelSelection: null,
      runtimeMode: "full-access",
    },
    {
      id: "lead",
      name: "Mira",
      tagline: "总控",
      job: "Coordinate",
      canDispatch: true,
      workspaceRoot: "",
      modelSelection: null,
      runtimeMode: "full-access",
    },
  ],
  channels: [
    {
      id: "dm-dev",
      name: "开发助手",
      kind: "dm",
      assistantId: "dev",
      readSeq: 0,
      createdAt: "2026-12-06T00:00:00.000Z",
    },
    {
      id: "general",
      name: "大厅",
      kind: "channel",
      readSeq: 1,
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
      channelId: "general",
      by: "lead",
      text: "欢迎来到大厅",
      mentions: [],
      createdAt: "2026-12-06T00:00:01.000Z",
    },
  ],
  tasks: [],
  inbox: [],
  bindings: [],
};

const completedNotice: AgentDockCompletedNotice = {
  id: "notice-1",
  assistantId: "dev",
  assistantName: "开发助手",
  title: "检查例行任务错误并评估修复",
  excerpt: "做完了",
  channelId: "dm-dev",
  taskId: "task-1",
  completedAt: "2026-12-06T15:13:58.000Z",
};

function makeProjection(
  completedNotices: readonly AgentDockCompletedNotice[],
  overrides?: Partial<AgentDockProjection["settings"]>,
  projectionOverrides?: Partial<AgentDockProjection>,
): AgentDockProjection {
  return {
    environmentId: null,
    settings: {
      enabled: true,
      placement: "overlay",
      displayId: "follow-main",
      edge: "right",
      scale: 1,
      quickChatScale: 1,
      verticalRatio: 0.5,
      autoHide: false,
      showEdgeStrip: true,
      showCompletedWork: true,
      showAgentsWithNewMessages: true,
      ...overrides,
    },
    items: [assistant],
    allAssistants: [{ id: assistant.id, name: assistant.name, tagline: assistant.tagline }],
    allChannels: [
      { id: "general", name: "大厅", memberCount: 2 },
      { id: "ch-release", name: "发布频道", memberCount: 1 },
    ],
    hasWaiting: false,
    completedNotices,
    snapshot: null,
    theme: "dark",
    ...projectionOverrides,
  };
}

function setupOverlayDock(overrides?: Partial<AgentDockProjection["settings"]>) {
  const onAction = vi.fn();
  const onOverlayPointerPolicy = vi.fn();
  const dock = (notices: readonly AgentDockCompletedNotice[]) => (
    <AgentDockSurface
      projection={makeProjection(notices, overrides)}
      overlay
      onAction={onAction}
      onOverlayPointerPolicy={onOverlayPointerPolicy}
    />
  );
  return { dock, onAction, onOverlayPointerPolicy };
}

it("releases the overlay once the completed-work card clicked under the pointer is gone", async () => {
  const { dock, onAction, onOverlayPointerPolicy } = setupOverlayDock();
  await using screen = await render(dock([completedNotice]), {
    // The overlay window renders only the dock: no links, no routes.
    router: false,
  });
  const card = screen.getByRole("button", { name: /检查例行任务错误并评估修复/ });

  await userEvent.hover(card);
  const policyWithCard = onOverlayPointerPolicy.mock.lastCall?.[0];
  expect(policyWithCard).toMatchObject({
    ignoreMouseEvents: false,
  });
  expect(policyWithCard?.extent?.width).toBeGreaterThan(300);
  expect(policyWithCard?.extent?.height).toBeGreaterThan(64);
  expect(policyWithCard?.extent?.height).toBeLessThan(window.innerHeight);

  await userEvent.click(card);
  expect(onAction.mock.calls.map(([action]) => action.type)).toEqual([
    "openCompletedWork",
    "dismissCompletedNotice",
  ]);

  // The dismissal lands while the pointer still rests where the card was.
  await screen.rerender(dock([]));

  await vi.waitFor(() => {
    const released = onOverlayPointerPolicy.mock.lastCall?.[0];
    expect(released).toMatchObject({
      ignoreMouseEvents: true,
    });
    expect(released?.extent?.width).toBeLessThan(150);
    expect(released?.extent?.height).toBeGreaterThan(64);
    expect(released?.extent?.height).toBeLessThan(window.innerHeight);
  });
});

it("passes mouse events through transparent areas around an open quick-chat popover and fits extent tightly", async () => {
  const { dock, onOverlayPointerPolicy } = setupOverlayDock({ quickChatScale: 0.75 });
  await using screen = await render(dock([]), {
    router: false,
  });

  const agentButton = screen.getByRole("button", { name: /开发助手/ });
  await userEvent.click(agentButton);

  const dialog = screen.getByRole("dialog", { name: "开发助手" });
  expect(dialog).toBeVisible();

  await vi.waitFor(() => {
    const openPolicy = onOverlayPointerPolicy.mock.lastCall?.[0];
    expect(openPolicy).toMatchObject({
      ignoreMouseEvents: false,
    });
    // Scaled quick chat (0.75) should fit tightly instead of reserving the full 520px width.
    expect(openPolicy?.extent?.width).toBeLessThan(420);
    expect(openPolicy?.extent?.height).toBeLessThan(460);
  });

  // Moving onto the transparent area outside the popover should immediately restore click-through.
  document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 2, clientY: 2 }));

  await vi.waitFor(() => {
    const outsidePolicy = onOverlayPointerPolicy.mock.lastCall?.[0];
    expect(outsidePolicy).toMatchObject({
      ignoreMouseEvents: true,
    });
  });

  // Moving back onto the popover re-enables pointer capture without re-stealing window focus.
  await userEvent.hover(dialog);

  await vi.waitFor(() => {
    const insidePolicy = onOverlayPointerPolicy.mock.lastCall?.[0];
    expect(insidePolicy).toMatchObject({
      ignoreMouseEvents: false,
    });
    expect(insidePolicy?.focusWindow).toBeUndefined();
  });
});

it("lets users pin and unpin channels from the dock picker", async () => {
  const onAction = vi.fn();
  await using screen = await render(
    <AgentDockSurface
      projection={makeProjection([], undefined, {
        items: [assistant, channelItem],
        snapshot: sampleSnapshot,
      })}
      overlay={false}
      onAction={onAction}
    />,
    { router: false },
  );

  await userEvent.click(screen.getByRole("button", { name: "Add agents or channels to dock" }));
  const picker = screen.getByRole("dialog", { name: "Agents & Channels" });
  expect(picker).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: /发布频道/ }));
  expect(onAction).toHaveBeenLastCalledWith({ type: "pinChannel", channelId: "ch-release" });

  await userEvent.click(screen.getByRole("button", { name: /大厅.*2 agents/ }));
  expect(onAction).toHaveBeenLastCalledWith({ type: "unpinChannel", channelId: "general" });
});

it("opens a pinned channel in quick chat with @mentions, message send, and openChannel", async () => {
  const onAction = vi.fn();
  await using screen = await render(
    <AgentDockSurface
      projection={makeProjection([], undefined, {
        items: [assistant, channelItem],
        snapshot: sampleSnapshot,
      })}
      overlay={false}
      onAction={onAction}
    />,
    { router: false },
  );

  await userEvent.click(screen.getByRole("button", { name: "大厅" }));
  const dialog = screen.getByRole("dialog", { name: "大厅" });
  expect(dialog).toBeVisible();
  expect(screen.getByText("欢迎来到大厅")).toBeVisible();

  const input = screen.getByPlaceholder("Message #大厅…");
  await userEvent.click(input);
  await userEvent.type(input, "@Mir");

  const mentionOption = screen.getByRole("option", { name: /Mira/ });
  expect(mentionOption).toBeVisible();
  await userEvent.click(mentionOption);

  await userEvent.type(input, "看一下{Enter}");
  expect(onAction).toHaveBeenCalledWith({
    type: "sendMessage",
    channelId: "general",
    text: "@Mira 看一下",
  });

  await userEvent.click(screen.getByRole("button", { name: "Open 大厅 in main window" }));
  expect(onAction).toHaveBeenLastCalledWith({ type: "openChannel", channelId: "general" });
});

it("keeps overlay focusable only while a panel is open and debounces shrinking after close", async () => {
  const { dock, onOverlayPointerPolicy } = setupOverlayDock({ quickChatScale: 0.75 });
  await using screen = await render(dock([]), {
    router: false,
  });

  await vi.waitFor(() => {
    const idlePolicy = onOverlayPointerPolicy.mock.lastCall?.[0];
    expect(idlePolicy).toMatchObject({
      ignoreMouseEvents: true,
      keyboardInteractive: false,
    });
  });

  await userEvent.click(screen.getByRole("button", { name: /开发助手/ }));
  await vi.waitFor(() => {
    const openPolicy = onOverlayPointerPolicy.mock.lastCall?.[0];
    expect(openPolicy).toMatchObject({
      keyboardInteractive: true,
    });
    expect(openPolicy?.extent?.width).toBeGreaterThan(300);
  });

  const expandedWidth = onOverlayPointerPolicy.mock.lastCall?.[0]?.extent?.width ?? 0;

  await userEvent.click(screen.getByRole("button", { name: "Close" }));

  // Closing immediately releases keyboard focus while holding window bounds until settled.
  await vi.waitFor(() => {
    const closingPolicy = onOverlayPointerPolicy.mock.lastCall?.[0];
    expect(closingPolicy).toMatchObject({
      keyboardInteractive: false,
    });
    expect(closingPolicy?.extent?.width).toBe(expandedWidth);
  });

  // Once settled, the overlay shrinks cleanly back to the resting pill size.
  await vi.waitFor(() => {
    const settledPolicy = onOverlayPointerPolicy.mock.lastCall?.[0];
    expect(settledPolicy?.extent?.width).toBeLessThan(150);
  });
});

it("keeps completed-work toast unclipped and clickable to open its channel while auto-hidden", async () => {
  const { dock, onAction, onOverlayPointerPolicy } = setupOverlayDock({ autoHide: true });
  await using screen = await render(dock([completedNotice]), {
    router: false,
  });

  // Even while the pill is auto-hidden, the overlay extent includes the pill offset + toast width.
  await vi.waitFor(() => {
    const policy = onOverlayPointerPolicy.mock.lastCall?.[0];
    expect(policy?.extent?.width).toBeGreaterThan(340);
  });

  const card = screen.getByRole("button", { name: /检查例行任务错误并评估修复/ });
  await userEvent.click(card);
  expect(onAction.mock.calls.map(([action]) => action)).toEqual([
    {
      type: "openCompletedWork",
      channelId: "dm-dev",
      taskId: "task-1",
    },
    {
      type: "dismissCompletedNotice",
      id: "notice-1",
    },
  ]);
});

it("centers the quick-chat frosted glass header pill and opens the assistant page on click", async () => {
  const onAction = vi.fn();
  await using screen = await render(
    <AgentDockSurface
      projection={makeProjection([], undefined, {
        items: [assistant],
        snapshot: sampleSnapshot,
      })}
      overlay={false}
      onAction={onAction}
    />,
    { router: false },
  );

  await userEvent.click(screen.getByRole("button", { name: /开发助手/ }));
  const dialog = screen.getByRole("dialog", { name: "开发助手" });
  expect(dialog).toBeVisible();

  const headerButton = screen.getByRole("button", {
    name: "Open 开发助手 in main window: 写代码",
  });
  expect(headerButton).toBeVisible();

  const dialogRect = dialog.element().getBoundingClientRect();
  const buttonRect = headerButton.element().getBoundingClientRect();
  const dialogCenterX = dialogRect.left + dialogRect.width / 2;
  const buttonCenterX = buttonRect.left + buttonRect.width / 2;
  expect(Math.abs(buttonCenterX - dialogCenterX)).toBeLessThanOrEqual(2);

  const buttonStyle = window.getComputedStyle(headerButton.element());
  expect(buttonStyle.backdropFilter).toContain("blur(");
  expect(buttonStyle.borderRadius).toBe("999px");

  await userEvent.click(headerButton);
  expect(onAction).toHaveBeenLastCalledWith({
    type: "openAssistant",
    assistantId: "dev",
    channelId: "dm-dev",
  });
});

it("keeps the floating quick-chat header above focused or hovered scrolled messages", async () => {
  const longMessageText = Array.from(
    { length: 24 },
    (_, index) => `平台迁移记录第 ${index + 1} 行：这是一段用于折叠的长消息内容。`,
  ).join("\n\n");
  const fillerMessages = Array.from({ length: 8 }, (_, index) => ({
    seq: index + 2,
    channelId: "general",
    by: index % 2 === 0 ? "user" : "lead",
    text: `后续跟进消息 ${index + 1}`,
    mentions: [] as string[],
    createdAt: `2026-12-06T00:0${index + 1}:00.000Z`,
  }));

  await using screen = await render(
    <AgentDockSurface
      projection={makeProjection([], undefined, {
        items: [channelItem],
        snapshot: {
          ...sampleSnapshot,
          messages: [
            {
              seq: 1,
              channelId: "general",
              by: "lead",
              text: longMessageText,
              mentions: [],
              createdAt: "2026-12-06T00:00:01.000Z",
            },
            ...fillerMessages,
          ],
        },
      })}
      overlay={false}
      onAction={vi.fn()}
    />,
    { router: false },
  );

  await userEvent.click(screen.getByRole("button", { name: "大厅" }));
  const dialog = screen.getByRole("dialog", { name: "大厅" });
  expect(dialog).toBeVisible();

  const headerButton = screen.getByRole("button", { name: "Open 大厅 in main window" });
  const showFullButton = screen.getByRole("button", { name: "Show full message" });
  await vi.waitFor(() => {
    expect(showFullButton).toBeVisible();
  });

  const stream = dialog.element().querySelector<HTMLElement>(".adock-chat-stream");
  expect(stream).not.toBeNull();

  const headerRect = headerButton.element().getBoundingClientRect();
  const buttonRectBefore = showFullButton.element().getBoundingClientRect();
  stream!.scrollTop += buttonRectBefore.top - headerRect.top;

  // Focusing the collapsed message toggle activates `.mx-msg:focus-within { z-index: 30 }`.
  (showFullButton.element() as HTMLElement).focus({ preventScroll: true });

  const headerCenterX = headerRect.left + headerRect.width / 2;
  const headerCenterY = headerRect.top + headerRect.height / 2;
  const hit = document.elementFromPoint(headerCenterX, headerCenterY);
  expect(hit).not.toBeNull();
  expect(headerButton.element().contains(hit)).toBe(true);
});

it("renders docked topic cards and topic chips in quick chat and jumps to the main window on click", async () => {
  const onAction = vi.fn();
  const topicSnapshot: BotSnapshot = {
    ...sampleSnapshot,
    messages: [
      {
        seq: 1,
        channelId: "general",
        by: "lead",
        text: "已派给开发助手制作情人节网页。",
        mentions: [],
        createdAt: "2026-12-06T02:00:00.000Z",
        card: {
          kind: "task",
          taskId: "task-valentine",
          title: "制作情人节网页",
          state: "done",
          notes: [],
        },
      },
      {
        seq: 2,
        channelId: "general",
        thread: 1,
        by: "dev",
        text: "网页已经做好了，路径是 valentines-day/index.html。",
        mentions: [],
        createdAt: "2026-12-06T02:02:00.000Z",
      },
      {
        seq: 3,
        channelId: "general",
        thread: 1,
        by: "user",
        text: "辛苦了，我看看。",
        mentions: [],
        createdAt: "2026-12-06T02:03:00.000Z",
      },
      {
        seq: 4,
        channelId: "general",
        by: "lead",
        text: "情人节网页已交付。",
        mentions: [],
        createdAt: "2026-12-06T02:04:00.000Z",
        topicRefs: [
          {
            channelId: "general",
            recordSeq: 1,
            taskId: "task-valentine",
            title: "制作情人节网页",
          },
        ],
      },
    ],
    tasks: [
      {
        id: "task-valentine",
        channelId: "general",
        requestSeq: 1,
        recordSeq: 1,
        threadId: "thread-valentine",
        projectId: "proj-valentine",
        requesterId: "lead",
        doerId: "dev",
        title: "制作情人节网页",
        brief: "制作一个情人节网页",
        status: "done",
        createdAt: "2026-12-06T02:00:00.000Z",
        endedAt: "2026-12-06T02:03:00.000Z",
      },
    ],
  };

  await using screen = await render(
    <AgentDockSurface
      projection={makeProjection([], undefined, {
        items: [channelItem],
        snapshot: topicSnapshot,
      })}
      overlay={false}
      onAction={onAction}
    />,
    { router: false },
  );

  await userEvent.click(screen.getByRole("button", { name: "大厅" }));
  const dialog = screen.getByRole("dialog", { name: "大厅" });
  expect(dialog).toBeVisible();

  const dockedThreadButton = dialog
    .element()
    .querySelector<HTMLButtonElement>(".mx-thread[data-docked]");
  expect(dockedThreadButton).not.toBeNull();
  expect(dockedThreadButton?.textContent).toContain("✓ 已完成 · 2 条");
  expect(dockedThreadButton?.textContent).toContain("网页已经做好了");

  // Docked topic card should align flush with the compact bubble edges.
  const parentBubble = dockedThreadButton?.closest<HTMLElement>(".mx-bubble");
  expect(parentBubble).not.toBeNull();
  const bubbleRect = parentBubble!.getBoundingClientRect();
  const threadRect = dockedThreadButton!.getBoundingClientRect();
  expect(Math.abs(threadRect.left - bubbleRect.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(threadRect.right - bubbleRect.right)).toBeLessThanOrEqual(1);
  expect(Math.abs(threadRect.bottom - bubbleRect.bottom)).toBeLessThanOrEqual(1);

  await userEvent.click(dockedThreadButton!);
  expect(onAction).toHaveBeenLastCalledWith({
    type: "openThread",
    channelId: "general",
    seq: 1,
  });
  expect(screen.getByRole("dialog", { name: "大厅" }).query()).toBeNull();

  // Re-open quick chat and click the topic chip under the follow-up message.
  await userEvent.click(screen.getByRole("button", { name: "大厅" }));
  const reopenedDialog = screen.getByRole("dialog", { name: "大厅" });
  const topicChip = reopenedDialog.element().querySelector<HTMLButtonElement>(".mx-topic-chip");
  expect(topicChip).not.toBeNull();
  expect(topicChip?.textContent).toContain("制作情人节网页");

  await userEvent.click(topicChip!);
  expect(onAction).toHaveBeenLastCalledWith({
    type: "openThread",
    channelId: "general",
    seq: 1,
  });
  expect(screen.getByRole("dialog", { name: "大厅" }).query()).toBeNull();
});
