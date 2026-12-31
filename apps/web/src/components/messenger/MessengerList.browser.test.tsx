import type { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import "./messenger.css";
import { MessengerList } from "./MessengerList";
import { ME, type MxAssistant, type MxRoom, type MxSpace } from "./messengerModel";
import {
  clearMarkUnreadTopic,
  dismissUndoToast,
  getMessengerUiState,
  roomPinKey,
  setGroupRailOpen,
  solveRoom,
  toggleFlagRoom,
  toggleFlagTopic,
  toggleMuteTopic,
  togglePinRoom,
  unsolveRoom,
} from "./messengerUiStore";

const assistant: MxAssistant = {
  id: "research",
  name: "调研助手",
  tagline: "查资料、读论文",
  canDispatch: false,
  ink: "#8b5cf6",
  shape: "orb",
};
const room: MxRoom = {
  id: "general",
  kind: "channel",
  title: "大厅",
  members: [ME],
  lastAt: 0,
  unread: 0,
};
const space: MxSpace = {
  assistants: [assistant],
  rooms: [room],
  messages: [],
  now: 0,
};

it("starts a chat with the assistant picked from the new menu", async () => {
  const onOpenRoom = vi.fn();
  await using screen = await render(
    <MessengerList
      space={space}
      now={0}
      roomId={room.id}
      onOpenRoom={onOpenRoom}
      onOpenThread={vi.fn()}
      onOpenSettings={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onArchiveTask={vi.fn()}
      onDeleteRoom={vi.fn()}
    />,
    // The list renders no links and reads no route.
    { router: false },
  );

  await userEvent.click(screen.getByRole("button", { name: "新建" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "发起聊天" }));

  const pick = screen.getByRole("menuitem", { name: new RegExp(assistant.name) });
  await expect.element(pick).toBeVisible();
  await userEvent.click(pick);
  expect(onOpenRoom).toHaveBeenCalledExactlyOnceWith(`dm-${assistant.id}`);
  await expect.element(screen.getByRole("menu")).not.toBeInTheDocument();
});

it("shows a live unsubscribed topic beside conversations in Messages", async () => {
  const topicSpace: MxSpace = {
    assistants: [assistant],
    rooms: [room],
    messages: [
      { seq: 1, roomId: room.id, by: assistant.id, at: 1, text: "修复后台任务", kind: "answer" },
      {
        seq: 2,
        roomId: room.id,
        by: assistant.id,
        at: 2,
        text: "正在处理",
        kind: "answer",
        thread: 1,
        state: "working",
      },
    ],
    now: 0,
  };
  const onOpenThread = vi.fn();

  await using screen = await render(
    <MessengerList
      space={topicSpace}
      now={0}
      roomId={room.id}
      onOpenRoom={vi.fn()}
      onOpenThread={onOpenThread}
      onOpenSettings={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onDeleteRoom={vi.fn()}
    />,
    { router: false },
  );

  await expect.element(screen.getByText("修复后台任务")).toBeVisible();
  const topicRow = screen.getByText("修复后台任务").element().closest(".mx-v2-row");
  expect(topicRow).toBeInstanceOf(HTMLElement);
  topicRow!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(onOpenThread).toHaveBeenCalledExactlyOnceWith(room.id, 1);
});

it("pins, flags, and collapses rooms independently via hover button and context menu", async () => {
  setGroupRailOpen(false);
  using _cleanup = {
    [Symbol.dispose]: () => {
      setGroupRailOpen(false);
      dismissUndoToast();
      if (getMessengerUiState().pinnedRoomIds.includes(room.id)) togglePinRoom(room.id);
      if (getMessengerUiState().flaggedRoomIds.includes(room.id)) toggleFlagRoom(room.id);
      unsolveRoom(room.id);
    },
  };

  await using screen = await render(
    <MessengerList
      space={space}
      now={0}
      roomId={room.id}
      onOpenRoom={vi.fn()}
      onOpenThread={vi.fn()}
      onOpenSettings={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onArchiveTask={vi.fn()}
      onDeleteRoom={vi.fn()}
    />,
    { router: false },
  );

  await expect.element(screen.getByRole("button", { name: "收尾会话" })).toBeInTheDocument();

  const row = screen.container.querySelector(".mx-v2-row");
  expect(row).toBeInstanceOf(HTMLElement);
  row!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  const menu = page.getByRole("menu");
  await userEvent.click(menu.getByRole("button", { name: "置顶" }));
  expect(getMessengerUiState().pinnedRoomIds).toContain(room.id);

  row!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  await userEvent.click(menu.getByRole("button", { name: "标记" }));
  expect(getMessengerUiState().flaggedRoomIds).toContain(room.id);
  expect(row!.hasAttribute("data-flagged")).toBe(true);

  row!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  await userEvent.click(menu.getByRole("button", { name: "完成并收起" }));
  expect(getMessengerUiState().solvedRoomIds).toContain(room.id);
  expect(getMessengerUiState().pinnedRoomIds).toContain(room.id);
  await expect.element(screen.getByText("当前活跃对话已全部收起")).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "展开分组" }));
  await userEvent.click(screen.getByRole("tab", { name: /标记/ }));
  await expect.element(screen.getByRole("button", { name: new RegExp(room.title) })).toBeVisible();

  await userEvent.click(screen.getByRole("tab", { name: /已完成/ }));
  await expect.element(screen.getByRole("button", { name: new RegExp(room.title) })).toBeVisible();
  await expect.element(screen.getByText("已收起")).toBeVisible();

  await userEvent.click(screen.getByRole("tab", { name: "消息" }));
  const tile = screen.container.querySelector(".mx-v2-pinned-tile");
  expect(tile).toBeInstanceOf(HTMLElement);
  tile!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  await userEvent.click(page.getByRole("menu").getByRole("button", { name: "重新打开" }));
  expect(getMessengerUiState().solvedRoomIds).not.toContain(room.id);
  await expect.element(screen.getByRole("button", { name: "收尾会话" })).toBeInTheDocument();

  // Direct click on the hover solve button collapses the room without opening it.
  screen
    .getByRole("button", { name: "收尾会话" })
    .element()
    .dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(getMessengerUiState().solvedRoomIds).toContain(room.id);

  // Restore via the hover button in the 已完成 tab.
  await userEvent.click(screen.getByRole("tab", { name: /已完成/ }));
  screen
    .getByRole("button", { name: "重新打开会话" })
    .element()
    .dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(getMessengerUiState().solvedRoomIds).not.toContain(room.id);

  // Collapsing and unpinning remain independent.
  solveRoom(room.id);
  togglePinRoom(room.id);
  expect(getMessengerUiState().solvedRoomIds).toContain(room.id);
  expect(getMessengerUiState().pinnedRoomIds).not.toContain(room.id);
});

it("creates a channel with the default assistant and picked assistants from the modal", async () => {
  const lead: MxAssistant = {
    id: "lead",
    name: "Mira Bot",
    tagline: "总助理",
    canDispatch: true,
    ink: "#3b82f6",
    shape: "orb",
  };
  const dev: MxAssistant = {
    id: "dev",
    name: "产品研发",
    tagline: "写代码",
    canDispatch: false,
    ink: "#f59e0b",
    shape: "star",
  };
  const ops: MxAssistant = {
    id: "ops",
    name: "问题排查",
    tagline: "排障",
    canDispatch: false,
    ink: "#10b981",
    shape: "capsule",
  };
  const multiSpace: MxSpace = {
    assistants: [lead, dev, ops],
    rooms: [room],
    messages: [],
    now: 0,
  };
  const onCreateChannel = vi.fn();

  await using screen = await render(
    <MessengerList
      space={multiSpace}
      now={0}
      roomId={room.id}
      onOpenRoom={vi.fn()}
      onOpenThread={vi.fn()}
      onOpenSettings={vi.fn()}
      onCreateChannel={onCreateChannel}
      onCreateAssistant={vi.fn()}
      onArchiveTask={vi.fn()}
      onDeleteRoom={vi.fn()}
    />,
    { router: false },
  );

  await userEvent.click(screen.getByRole("button", { name: "新建" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "创建频道" }));

  const dialog = page.getByRole("dialog", { name: "新建频道" });
  await expect.element(dialog).toBeVisible();
  await expect.element(dialog.getByText("助手 · Mira Bot 默认在")).toBeVisible();

  await userEvent.fill(dialog.getByRole("textbox", { name: "频道名称" }), "增长项目");
  await userEvent.click(dialog.getByRole("checkbox", { name: "产品研发" }));
  await userEvent.click(dialog.getByRole("button", { name: "创建频道" }));

  expect(onCreateChannel).toHaveBeenCalledExactlyOnceWith("增长项目", ["lead", "dev"]);
  await expect.element(dialog).not.toBeInTheDocument();
});

it("hides the filter group rail by default and reveals scope groups when expanded", async () => {
  setGroupRailOpen(false);
  using _resetRail = {
    [Symbol.dispose]: () => {
      setGroupRailOpen(false);
    },
  };

  await using screen = await render(
    <MessengerList
      space={space}
      now={3_000}
      roomId={room.id}
      onOpenRoom={vi.fn()}
      onOpenThread={vi.fn()}
      onOpenSettings={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onDeleteRoom={vi.fn()}
    />,
    { router: false },
  );

  // Collapsed by default: the left group rail is inert/hidden and the top-left trigger is shown.
  expect(screen.getByRole("tab", { name: "消息" }).query()).toBeNull();
  const expandBtn = screen.getByRole("button", { name: "展开分组" });
  await expect.element(expandBtn).toBeVisible();

  await userEvent.click(expandBtn);

  expect(screen.getByRole("tab", { name: "收件箱" }).query()).toBeNull();
  expect(screen.getByRole("tab", { name: /待处理/ }).query()).toBeNull();
  await expect.element(screen.getByRole("tab", { name: "消息" })).toBeVisible();
  await expect.element(screen.getByRole("tab", { name: /未读/ })).toBeVisible();
  await expect.element(screen.getByRole("tab", { name: /标记/ })).toBeVisible();
  await expect.element(screen.getByRole("tab", { name: /助手/ })).toBeVisible();
  await expect.element(screen.getByRole("tab", { name: /频道/ })).toBeVisible();
  await expect.element(screen.getByRole("tab", { name: /话题/ })).toBeVisible();
  await expect.element(screen.getByRole("tab", { name: /已收尾/ })).toBeVisible();
  await expect.element(screen.getByRole("tab", { name: /已完成/ })).toBeVisible();

  // Switch to 助手, collapse the rail, and verify the header reflects the active filter with a reset button.
  await userEvent.click(screen.getByRole("tab", { name: /助手/ }));
  await userEvent.click(screen.getByRole("button", { name: "收起分组" }));

  await expect.element(screen.getByRole("button", { name: "展开分组" })).toHaveTextContent("助手");
  await userEvent.click(screen.getByRole("button", { name: "返回全部消息" }));
  await expect.element(screen.getByRole("button", { name: "展开分组" })).toHaveTextContent("消息");
});

it("positions the new button tooltip below and hides it while the menu is open", async () => {
  await using screen = await render(
    <div className="mx-bot-sidebar">
      <MessengerList
        space={space}
        now={0}
        roomId={room.id}
        onOpenRoom={vi.fn()}
        onOpenThread={vi.fn()}
        onOpenSettings={vi.fn()}
        onCreateChannel={vi.fn()}
        onCreateAssistant={vi.fn()}
        onArchiveTask={vi.fn()}
        onDeleteRoom={vi.fn()}
      />
    </div>,
    { router: false },
  );

  const newButton = screen.getByRole("button", { name: "新建" }).element();
  expect(newButton).toBeInstanceOf(HTMLElement);
  expect(newButton.getAttribute("data-tip")).toBe("新建");
  expect(newButton.getAttribute("data-tip-pos")).toBe("below");
  expect(getComputedStyle(newButton).position).toBe("relative");
  expect(Number.parseFloat(getComputedStyle(newButton, "::after").top)).toBeGreaterThanOrEqual(
    newButton.getBoundingClientRect().height,
  );

  await userEvent.click(newButton);
  expect(newButton.getAttribute("aria-expanded")).toBe("true");
  expect(newButton.getAttribute("data-tip")).toBeNull();
});

it("shows delete action in context menu for custom channels but not for lobby", async () => {
  const customRoom: MxRoom = { ...room, id: "c-custom", title: "自定义频道" };
  const onDeleteRoom = vi.fn();

  await using screen = await render(
    <MessengerList
      space={{ ...space, rooms: [room, customRoom] }}
      now={61_000}
      roomId={customRoom.id}
      onOpenRoom={vi.fn()}
      onOpenThread={vi.fn()}
      onOpenSettings={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onArchiveTask={vi.fn()}
      onDeleteRoom={onDeleteRoom}
    />,
    { router: false },
  );

  const customRow = screen.getByRole("button", { name: new RegExp(customRoom.title) }).element();
  customRow.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  await expect.element(screen.getByRole("button", { name: "删除" })).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "删除" }));
  expect(onDeleteRoom).toHaveBeenCalledExactlyOnceWith(customRoom);

  const lobbyRow = screen.getByRole("button", { name: /大厅/ }).element();
  lobbyRow.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  await expect.element(screen.getByRole("button", { name: "编辑" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "删除" })).not.toBeInTheDocument();
});

it("shows [有人@我] prefix and mention badge when a room has unread user mentions", async () => {
  const mentionedRoom: MxRoom = {
    ...room,
    id: "c-alert",
    title: "发布频道",
    unread: 2,
    unreadMentions: 1,
  };
  const quietRoom: MxRoom = {
    ...room,
    id: "c-quiet",
    title: "普通频道",
    unread: 1,
  };

  await using screen = await render(
    <MessengerList
      space={{ ...space, rooms: [mentionedRoom, quietRoom] }}
      now={61_000}
      roomId={quietRoom.id}
      onOpenRoom={vi.fn()}
      onOpenThread={vi.fn()}
      onOpenSettings={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onArchiveTask={vi.fn()}
      onDeleteRoom={vi.fn()}
    />,
    { router: false },
  );

  const alertRow = screen.getByRole("button", { name: /发布频道/ }).element();
  expect(alertRow.hasAttribute("data-mention-me")).toBe(true);
  expect(alertRow.querySelector(".mx-v2-mention-me")?.textContent).toBe("[有人@我]");
  expect(alertRow.querySelector(".mx-felt-unread")?.hasAttribute("data-mention-me")).toBe(true);

  const quietRow = screen.getByRole("button", { name: /普通频道/ }).element();
  expect(quietRow.hasAttribute("data-mention-me")).toBe(false);
  expect(quietRow.querySelector(".mx-v2-mention-me")).toBeNull();
});

it("toggles the inline search field from the single-row header", async () => {
  await using screen = await render(
    <MessengerList
      space={space}
      now={0}
      roomId={room.id}
      onOpenRoom={vi.fn()}
      onOpenThread={vi.fn()}
      onOpenSettings={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onDeleteRoom={vi.fn()}
    />,
    { router: false },
  );

  expect(screen.getByRole("searchbox", { name: "搜索" }).query()).toBeNull();

  await userEvent.click(screen.getByRole("button", { name: "搜索会话" }));
  const searchInput = screen.getByRole("searchbox", { name: "搜索" });
  await expect.element(searchInput).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "关闭搜索" }));
  expect(screen.getByRole("searchbox", { name: "搜索" }).query()).toBeNull();
});

it("renders topic rows with a neutral thread avatar, hover settle action, and 已收尾 category", async () => {
  setGroupRailOpen(false);
  using _resetRail = {
    [Symbol.dispose]: () => {
      setGroupRailOpen(false);
    },
  };

  const dev: MxAssistant = {
    id: "dev",
    name: "开发助手",
    tagline: "写代码",
    canDispatch: false,
    ink: "#f08324",
    shape: "capsule",
  };

  const topicSpace: MxSpace = {
    assistants: [assistant, dev],
    rooms: [room],
    messages: [
      {
        seq: 1,
        roomId: room.id,
        by: assistant.id,
        at: 100,
        text: "活跃的话题任务",
        kind: "dispatch",
        task: {
          id: "t-active",
          roomId: room.id,
          recordSeq: 1,
          title: "活跃的话题任务",
          brief: "活跃的话题任务",
          requesterId: assistant.id,
          doerId: dev.id,
          status: "done",
          archived: false,
          startedAt: 100,
        },
      },
      {
        seq: 2,
        roomId: room.id,
        by: ME,
        at: 110,
        text: "跟进一下",
        kind: "text",
        thread: 1,
      },
      {
        seq: 10,
        roomId: room.id,
        by: assistant.id,
        at: 200,
        text: "已收尾的话题任务",
        kind: "dispatch",
        task: {
          id: "t-settled",
          roomId: room.id,
          recordSeq: 10,
          title: "已收尾的话题任务",
          brief: "已收尾的话题任务",
          requesterId: ME,
          doerId: assistant.id,
          status: "done",
          archived: true,
          startedAt: 200,
        },
      },
      {
        seq: 11,
        roomId: room.id,
        by: ME,
        at: 210,
        text: "好的，收尾吧",
        kind: "text",
        thread: 10,
      },
    ],
    now: 300,
  };

  const onOpenThread = vi.fn();
  const onArchiveTask = vi.fn();

  await using screen = await render(
    <MessengerList
      space={topicSpace}
      now={300}
      roomId={room.id}
      onOpenRoom={vi.fn()}
      onOpenThread={onOpenThread}
      onOpenSettings={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onArchiveTask={onArchiveTask}
      onDeleteRoom={vi.fn()}
    />,
    { router: false },
  );

  // Active topic renders a neutral thread glyph without a topic pill.
  await expect.element(screen.getByText("活跃的话题任务")).toBeVisible();
  const activeRow = screen.getByText("活跃的话题任务").element().closest(".mx-v2-row");
  expect(activeRow).toBeInstanceOf(HTMLElement);
  expect(activeRow?.getAttribute("data-kind")).toBe("topic");
  expect(activeRow?.querySelector(".mx-topic-face-neutral")).not.toBeNull();
  expect(activeRow?.querySelector(".mx-v2-topic-pill")).toBeNull();

  // Hover settle button archives the topic task without opening the thread.
  const settleBtn = activeRow?.querySelector('button[aria-label="收尾话题"]');
  expect(settleBtn).toBeInstanceOf(HTMLButtonElement);
  settleBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(onArchiveTask).toHaveBeenCalledWith("t-active", true);
  expect(onOpenThread).not.toHaveBeenCalled();

  // Settled topic is hidden from 消息.
  expect(screen.getByText("已收尾的话题任务").query()).toBeNull();

  // Open the category rail and switch to 已收尾.
  await userEvent.click(screen.getByRole("button", { name: "展开分组" }));
  const settledTab = screen.getByRole("tab", { name: /已收尾/ });
  await expect.element(settledTab).toBeVisible();
  await userEvent.click(settledTab);

  // Settled topic appears in 已收尾, supports reopen button, and opens its thread on row click.
  await expect.element(screen.getByText("已收尾的话题任务")).toBeVisible();
  const settledRow = screen.getByText("已收尾的话题任务").element().closest(".mx-v2-row");
  expect(settledRow?.querySelector(".mx-topic-face[data-settled]")).not.toBeNull();
  const reopenBtn = settledRow?.querySelector('button[aria-label="重新打开话题"]');
  expect(reopenBtn).toBeInstanceOf(HTMLButtonElement);
  reopenBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(onArchiveTask).toHaveBeenCalledWith("t-settled", false);

  settledRow!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(onOpenThread).toHaveBeenCalledExactlyOnceWith(room.id, 10);
});

it("keeps topic working badges on the topic row without marking its parent group as working", async () => {
  const dev: MxAssistant = {
    id: "dev",
    name: "开发助手",
    tagline: "写代码",
    canDispatch: false,
    ink: "#f08324",
    shape: "capsule",
  };
  const groupWithTopic: MxRoom = {
    ...room,
    id: "c-policy",
    title: "经营管理新政策",
    members: [ME, assistant.id, dev.id],
  };
  const groupWithMainReply: MxRoom = {
    ...room,
    id: "c-direct",
    title: "直接回复群",
    members: [ME, assistant.id],
  };

  const topicSpace: MxSpace = {
    assistants: [assistant, dev],
    rooms: [groupWithTopic, groupWithMainReply],
    messages: [
      {
        seq: 1,
        roomId: groupWithTopic.id,
        by: assistant.id,
        at: 100,
        text: "按 PRD 字段结构起草统一定义",
        kind: "dispatch",
        state: "working",
        task: {
          id: "t-prd",
          roomId: groupWithTopic.id,
          recordSeq: 1,
          title: "按 PRD 字段结构起草统一定义",
          brief: "按 PRD 字段结构起草统一定义",
          requesterId: assistant.id,
          doerId: dev.id,
          status: "running",
          archived: false,
          startedAt: 100,
        },
      },
      {
        seq: 2,
        roomId: groupWithTopic.id,
        by: dev.id,
        at: 110,
        text: "正在处理",
        kind: "answer",
        thread: 1,
        state: "working",
      },
      {
        seq: 1,
        roomId: groupWithMainReply.id,
        by: assistant.id,
        at: 120,
        text: "",
        kind: "answer",
        state: "working",
      },
    ],
    now: 200,
  };

  await using screen = await render(
    <MessengerList
      space={topicSpace}
      now={200}
      roomId={groupWithTopic.id}
      onOpenRoom={vi.fn()}
      onOpenThread={vi.fn()}
      onOpenSettings={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onArchiveTask={vi.fn()}
      onDeleteRoom={vi.fn()}
    />,
    { router: false },
  );

  const topicRow = screen.getByText("按 PRD 字段结构起草统一定义").element().closest(".mx-v2-row");
  expect(topicRow?.getAttribute("data-kind")).toBe("topic");
  const topicAvatar = topicRow?.querySelector(".mx-v2-row-avatar");
  const topicChannelBadge = topicRow?.querySelector(".mx-topic-channel-badge");
  const topicWorkingDots = topicRow?.querySelector(".mx-v2-row-top .mx-v2-row-working");
  expect(topicAvatar).toBeInstanceOf(HTMLElement);
  expect(topicChannelBadge).toBeInstanceOf(HTMLElement);
  expect(topicChannelBadge?.textContent).toBe("经");
  expect(topicAvatar?.querySelector(".mx-felt-working")).toBeNull();
  expect(topicAvatar?.querySelector(".mx-v2-row-working")).toBeNull();
  expect(topicRow?.querySelector(".mx-v2-row-top .mx-v2-row-time")).toBeNull();
  expect(topicWorkingDots).toBeInstanceOf(HTMLElement);
  expect(topicWorkingDots?.querySelectorAll("i")).toHaveLength(3);
  expect(getComputedStyle(topicWorkingDots as HTMLElement).backgroundColor).toBe(
    "rgba(0, 0, 0, 0)",
  );
  const avatarRect = (topicAvatar as HTMLElement).getBoundingClientRect();
  const workingRect = (topicWorkingDots as HTMLElement).getBoundingClientRect();
  expect(getComputedStyle(topicChannelBadge as HTMLElement).borderRadius).toBe("50%");
  expect(workingRect.left).toBeGreaterThan(avatarRect.right);

  const parentGroupRow = screen.getByText("经营管理新政策").element().closest(".mx-v2-row");
  expect(parentGroupRow).toBeInstanceOf(HTMLElement);
  expect(parentGroupRow?.querySelector(".mx-v2-row-working")).toBeNull();

  const parentGlyph = parentGroupRow?.querySelector<HTMLElement>(".mx-channel-glyph");
  const topicBadgeGlyph = topicChannelBadge?.querySelector<HTMLElement>(".mx-channel-glyph");
  expect(parentGlyph).not.toBeNull();
  expect(topicBadgeGlyph).not.toBeNull();
  expect(getComputedStyle(topicBadgeGlyph!).backgroundImage).toContain("linear-gradient");
  expect(getComputedStyle(topicBadgeGlyph!).backgroundImage).toBe(
    getComputedStyle(parentGlyph!).backgroundImage,
  );
  expect(getComputedStyle(topicBadgeGlyph!).color).toBe(getComputedStyle(parentGlyph!).color);

  const directGroupRow = screen.getByText("直接回复群").element().closest(".mx-v2-row");
  expect(directGroupRow).toBeInstanceOf(HTMLElement);
  expect(directGroupRow?.querySelector(".mx-v2-row-avatar .mx-felt-working")).toBeNull();
  const directWorkingDots = directGroupRow?.querySelector<HTMLElement>(
    ".mx-v2-row-top .mx-v2-row-working",
  );
  expect(directWorkingDots).not.toBeNull();
  expect(directGroupRow?.querySelector(".mx-v2-row-top .mx-v2-row-time")).toBeNull();
  expect(getComputedStyle(directWorkingDots!).borderTopWidth).toBe("0px");
  const lightDotColors = Array.from(directWorkingDots!.querySelectorAll("i")).map(
    (dot) => getComputedStyle(dot).backgroundColor,
  );
  expect(lightDotColors).toEqual(["rgb(139, 92, 246)", "rgb(16, 185, 129)", "rgb(236, 72, 153)"]);

  const hadDark = document.documentElement.classList.contains("dark");
  document.documentElement.classList.add("dark");
  try {
    const darkDotColors = Array.from(directWorkingDots!.querySelectorAll("i")).map(
      (dot) => getComputedStyle(dot).backgroundColor,
    );
    expect(darkDotColors).toEqual([
      "rgb(197, 163, 255)",
      "rgb(110, 242, 178)",
      "rgb(255, 133, 192)",
    ]);
  } finally {
    if (!hadDark) {
      document.documentElement.classList.remove("dark");
    }
  }
});

it("lets non-running plain and waiting topics settle via onArchiveTopic while hiding settle on running topics", async () => {
  const onArchiveTopic = vi.fn();
  const topicSpace: MxSpace = {
    assistants: [assistant],
    rooms: [room],
    messages: [
      {
        seq: 1,
        roomId: room.id,
        by: ME,
        at: 100,
        text: "我自己发起的普通话题",
        kind: "text",
      },
      {
        seq: 2,
        roomId: room.id,
        by: assistant.id,
        at: 110,
        text: "已经帮你处理好了",
        kind: "answer",
        thread: 1,
      },
      {
        seq: 3,
        roomId: room.id,
        by: ME,
        at: 120,
        text: "等待确认的调研话题",
        kind: "text",
      },
      {
        seq: 4,
        roomId: room.id,
        by: assistant.id,
        at: 130,
        text: "请确认方案",
        kind: "dispatch",
        thread: 3,
        task: {
          id: "t-wait",
          roomId: room.id,
          recordSeq: 3,
          title: "等待确认的调研话题",
          brief: "调研",
          requesterId: ME,
          doerId: assistant.id,
          status: "waiting",
          archived: false,
          startedAt: 120,
        },
      },
      {
        seq: 5,
        roomId: room.id,
        by: ME,
        at: 140,
        text: "正在执行中的话题",
        kind: "text",
      },
      {
        seq: 6,
        roomId: room.id,
        by: assistant.id,
        at: 150,
        text: "",
        kind: "answer",
        thread: 5,
        state: "working",
      },
    ],
    now: 200,
  };

  await using screen = await render(
    <MessengerList
      space={topicSpace}
      now={200}
      roomId={room.id}
      onOpenRoom={vi.fn()}
      onOpenThread={vi.fn()}
      onOpenSettings={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onArchiveTopic={onArchiveTopic}
      onDeleteRoom={vi.fn()}
    />,
    { router: false },
  );

  const plainRow = screen.getByText("我自己发起的普通话题").element().closest(".mx-v2-row");
  const plainSettleBtn = plainRow?.querySelector('button[aria-label="收尾话题"]');
  expect(plainSettleBtn).toBeInstanceOf(HTMLButtonElement);
  plainSettleBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(onArchiveTopic).toHaveBeenCalledWith(room.id, 1, true);

  const waitingRow = screen.getByText("等待确认的调研话题").element().closest(".mx-v2-row");
  const waitingSettleBtn = waitingRow?.querySelector('button[aria-label="收尾话题"]');
  expect(waitingSettleBtn).toBeInstanceOf(HTMLButtonElement);
  waitingSettleBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(onArchiveTopic).toHaveBeenCalledWith(room.id, 3, true);

  const runningRow = screen.getByText("正在执行中的话题").element().closest(".mx-v2-row");
  expect(runningRow?.querySelector('button[aria-label="收尾话题"]')).toBeNull();
});

it("supports right-click context menu on topics for unread, flag, mute, and settle", async () => {
  const topicKey = `${room.id}:1`;
  const runningKey = `${room.id}:5`;
  setGroupRailOpen(false);
  using _cleanup = {
    [Symbol.dispose]: () => {
      setGroupRailOpen(false);
      clearMarkUnreadTopic(topicKey);
      clearMarkUnreadTopic(runningKey);
      if (getMessengerUiState().flaggedTopicKeys.includes(topicKey)) toggleFlagTopic(topicKey);
      if (getMessengerUiState().mutedTopicKeys.includes(topicKey)) toggleMuteTopic(topicKey);
    },
  };

  const onArchiveTopic = vi.fn();
  const topicSpace: MxSpace = {
    assistants: [assistant],
    rooms: [room],
    messages: [
      {
        seq: 1,
        roomId: room.id,
        by: ME,
        at: 100,
        text: "右键菜单测试话题",
        kind: "text",
      },
      {
        seq: 2,
        roomId: room.id,
        by: assistant.id,
        at: 110,
        text: "已整理完方案",
        kind: "answer",
        thread: 1,
      },
      {
        seq: 5,
        roomId: room.id,
        by: ME,
        at: 140,
        text: "执行中的右键话题",
        kind: "text",
      },
      {
        seq: 6,
        roomId: room.id,
        by: assistant.id,
        at: 150,
        text: "",
        kind: "answer",
        thread: 5,
        state: "working",
      },
      {
        seq: 10,
        roomId: room.id,
        by: ME,
        at: 200,
        text: "已收尾的右键话题",
        kind: "text",
      },
      {
        seq: 11,
        roomId: room.id,
        by: assistant.id,
        at: 210,
        text: "搞定了",
        kind: "answer",
        thread: 10,
      },
    ],
    archivedTopics: { [`${room.id}:10`]: true },
    now: 300,
  };

  await using screen = await render(
    <MessengerList
      space={topicSpace}
      now={300}
      roomId={room.id}
      onOpenRoom={vi.fn()}
      onOpenThread={vi.fn()}
      onOpenSettings={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onArchiveTopic={onArchiveTopic}
      onDeleteRoom={vi.fn()}
    />,
    { router: false },
  );

  const topicRow = screen.getByText("右键菜单测试话题").element().closest(".mx-v2-row");
  expect(topicRow).toBeInstanceOf(HTMLElement);

  // Right-click opens topic context menu with 4 actions.
  topicRow!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  const menu = page.getByRole("menu");
  await expect.element(menu.getByRole("button", { name: "标为未读" })).toBeVisible();
  await expect.element(menu.getByRole("button", { name: "标记" })).toBeVisible();
  await expect.element(menu.getByRole("button", { name: "消息免打扰" })).toBeVisible();
  await expect.element(menu.getByRole("button", { name: "标为已收尾" })).toBeVisible();

  // 1. Mark as unread -> shows unread badge and appears in 未读 tab.
  await userEvent.click(menu.getByRole("button", { name: "标为未读" }));
  expect(topicRow!.hasAttribute("data-unread")).toBe(true);
  expect(topicRow!.querySelector(".mx-felt-unread")?.textContent).toBe("1");

  // 2. Flag -> shows flag icon and appears in 标记 tab.
  topicRow!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  await expect.element(menu.getByRole("button", { name: "标为已读" })).toBeVisible();
  await userEvent.click(menu.getByRole("button", { name: "标记" }));
  expect(topicRow!.hasAttribute("data-flagged")).toBe(true);
  expect(topicRow!.querySelector(".mx-v2-flagged-ico")).not.toBeNull();

  // 3. Mute -> shows mute icon and switches unread badge to quiet dot.
  topicRow!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  await expect.element(menu.getByRole("button", { name: "取消标记" })).toBeVisible();
  await userEvent.click(menu.getByRole("button", { name: "消息免打扰" }));
  expect(topicRow!.hasAttribute("data-muted")).toBe(true);
  expect(topicRow!.querySelector(".mx-v2-muted-ico")).not.toBeNull();
  expect(topicRow!.querySelector(".mx-felt-unread")?.textContent).toBe("");

  // Verify topic shows up in 未读 and 标记 tabs.
  await userEvent.click(screen.getByRole("button", { name: "展开分组" }));
  await userEvent.click(screen.getByRole("tab", { name: /未读/ }));
  await expect.element(screen.getByText("右键菜单测试话题")).toBeVisible();
  await userEvent.click(screen.getByRole("tab", { name: /标记/ }));
  await expect.element(screen.getByText("右键菜单测试话题")).toBeVisible();

  // Flagging a settled topic keeps it visible in the 标记 tab.
  const settledKey = `${room.id}:10`;
  toggleFlagTopic(settledKey);
  try {
    await expect.element(screen.getByText("已收尾的右键话题")).toBeVisible();
  } finally {
    if (getMessengerUiState().flaggedTopicKeys.includes(settledKey)) toggleFlagTopic(settledKey);
  }

  // 话题 tab lists all un-settled topics and excludes settled topics.
  await userEvent.click(screen.getByRole("tab", { name: /话题/ }));
  await expect.element(screen.getByText("右键菜单测试话题")).toBeVisible();
  await expect.element(screen.getByText("执行中的右键话题")).toBeVisible();
  expect(screen.getByText("已收尾的右键话题").query()).toBeNull();

  // Switch back to 消息 and test 标为已收尾 (clears unread and calls onArchiveTopic).
  await userEvent.click(screen.getByRole("tab", { name: "消息" }));
  const rowAgain = screen.getByText("右键菜单测试话题").element().closest(".mx-v2-row");
  rowAgain!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  await expect.element(menu.getByRole("button", { name: "取消免打扰" })).toBeVisible();
  await userEvent.click(menu.getByRole("button", { name: "标为已收尾" }));
  expect(onArchiveTopic).toHaveBeenCalledWith(room.id, 1, true);
  expect(getMessengerUiState().markedUnreadTopicKeys).not.toContain(topicKey);

  // Running topic has 标为已收尾 disabled.
  const runningRow = screen.getByText("执行中的右键话题").element().closest(".mx-v2-row");
  runningRow!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  await expect.element(menu.getByRole("button", { name: "标为已收尾" })).toBeDisabled();
  await userEvent.keyboard("{Escape}");

  // Settled topic in 已收尾 tab offers 重新打开 in context menu.
  await userEvent.click(screen.getByRole("tab", { name: /已收尾/ }));
  const settledRow = screen.getByText("已收尾的右键话题").element().closest(".mx-v2-row");
  settledRow!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  await expect.element(menu.getByRole("button", { name: "重新打开" })).toBeVisible();
  await userEvent.click(menu.getByRole("button", { name: "重新打开" }));
  expect(onArchiveTopic).toHaveBeenCalledWith(room.id, 10, false);
});

it("groups all machines by default and switches environments via the header dropdown", async () => {
  const onSwitchMachine = vi.fn();
  const onOpenRoom = vi.fn();
  const localEnvId = "env-local" as EnvironmentId;
  const serverEnvId = "env-server" as EnvironmentId;
  const remoteRoom: MxRoom = {
    ...room,
    id: "remote-lobby",
    title: "远端大厅",
    unread: 3,
  };
  const remoteSpace: MxSpace = {
    assistants: [assistant],
    rooms: [remoteRoom],
    messages: [],
    now: 200,
  };

  await using screen = await render(
    <MessengerList
      space={space}
      now={200}
      roomId={room.id}
      machines={[
        { environmentId: localEnvId, label: "G6D0X2QYLJ", connected: true, space },
        { environmentId: serverEnvId, label: "服务器", connected: true, space: remoteSpace },
      ]}
      activeEnvironmentId={localEnvId}
      onSwitchMachine={onSwitchMachine}
      onOpenRoom={onOpenRoom}
      onOpenThread={vi.fn()}
      onOpenSettings={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onDeleteRoom={vi.fn()}
    />,
    { router: false },
  );

  // Scheme C: grouped list is shown by default without the redundant pill strip.
  expect(document.querySelector(".mx-v2-machine-groups")).not.toBeNull();
  expect(document.querySelector(".mx-v2-machine-pills")).toBeNull();
  await expect.element(screen.getByText("远端大厅")).toBeVisible();

  // Clicking a room inside a remote machine group forwards its environmentId.
  const remoteRow = screen.getByText("远端大厅").element().closest(".mx-v2-row");
  expect(remoteRow).toBeInstanceOf(HTMLElement);
  remoteRow!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(onOpenRoom).toHaveBeenCalledWith("remote-lobby", serverEnvId);

  // Opening dropdown lists 全部环境 + both machines with unread count.
  const switcher = screen.getByRole("button", { name: "切换机器空间" });
  await expect.element(switcher).toBeVisible();
  await expect.element(switcher).toHaveTextContent("全部环境");

  await userEvent.click(switcher);
  const menu = page.getByRole("menu", { name: "切换机器空间" });
  await expect.element(menu).toBeVisible();
  await expect
    .element(menu.getByRole("menuitemradio", { name: /全部环境/ }))
    .toHaveAttribute("aria-checked", "true");
  const serverItem = menu.getByRole("menuitemradio", { name: /服务器/ });
  await expect.element(serverItem).toBeVisible();
  expect(serverItem.element().querySelector(".mx-v2-machine-option-unread")?.textContent).toBe("3");
  await userEvent.click(serverItem);

  expect(onSwitchMachine).toHaveBeenLastCalledWith(serverEnvId);
  expect(document.querySelector(".mx-v2-machine-groups")).toBeNull();

  // Switching back to 全部环境 restores grouped view.
  await userEvent.click(switcher);
  await userEvent.click(
    page
      .getByRole("menu", { name: "切换机器空间" })
      .getByRole("menuitemradio", { name: /全部环境/ }),
  );
  expect(document.querySelector(".mx-v2-machine-groups")).not.toBeNull();
});

it("labels the local machine using isLocal instead of array index", async () => {
  const personalEnvId = "env-personal" as EnvironmentId;
  const devboxEnvId = "env-devbox" as EnvironmentId;
  const localEnvId = "env-local" as EnvironmentId;

  await using screen = await render(
    <MessengerList
      space={space}
      now={200}
      roomId={room.id}
      machines={[
        { environmentId: personalEnvId, label: "personal", connected: true, isLocal: false, space },
        { environmentId: devboxEnvId, label: "devbox", connected: true, isLocal: false, space },
        { environmentId: localEnvId, label: "G6D0X2QYLJ", connected: true, isLocal: true, space },
      ]}
      activeEnvironmentId={localEnvId}
      onSwitchMachine={vi.fn()}
      onOpenRoom={vi.fn()}
      onOpenThread={vi.fn()}
      onOpenSettings={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onDeleteRoom={vi.fn()}
    />,
    { router: false },
  );

  const roleOf = (envId: string) =>
    screen.container
      .querySelector(`.mx-v2-machine-group[data-env-id="${envId}"] .mx-v2-machine-group-role`)
      ?.textContent?.trim();

  expect(roleOf(personalEnvId)).toBe("远端");
  expect(roleOf(devboxEnvId)).toBe("远端");
  expect(roleOf(localEnvId)).toBe("本机");
});

it("truncates long machine names without overlapping the group toggle or header actions", async () => {
  const localEnvId = "env-local" as EnvironmentId;
  const serverEnvId = "env-server" as EnvironmentId;
  const longLabel = "dev-yenpdkhybk4c5qxtd1234567890-extra-long-host";

  await using screen = await render(
    <div style={{ width: 240 }}>
      <MessengerList
        space={space}
        now={200}
        roomId={room.id}
        machines={[
          { environmentId: localEnvId, label: longLabel, connected: true, space },
          { environmentId: serverEnvId, label: "服务器", connected: true, space },
        ]}
        activeEnvironmentId={localEnvId}
        onSwitchMachine={vi.fn()}
        onOpenRoom={vi.fn()}
        onOpenThread={vi.fn()}
        onOpenSettings={vi.fn()}
        onCreateChannel={vi.fn()}
        onCreateAssistant={vi.fn()}
        onDeleteRoom={vi.fn()}
      />
    </div>,
    { router: false },
  );

  // Switch to the long-named single machine so the header displays the full host name.
  const switcher = screen.container.querySelector(".mx-v2-head-left .mx-v2-machine-title-switch");
  expect(switcher).not.toBeNull();
  await userEvent.click(switcher!);
  await userEvent.click(
    page
      .getByRole("menu", { name: "切换机器空间" })
      .getByRole("menuitemradio", { name: new RegExp(longLabel) }),
  );

  const toggle = screen.container.querySelector(".mx-v2-head-left > .mx-v2-group-toggle");
  const labelEl = screen.container.querySelector(".mx-v2-machine-title-text");
  const actions = screen.container.querySelector(".mx-v2-head-actions");

  expect(toggle).not.toBeNull();
  expect(labelEl).not.toBeNull();
  expect(actions).not.toBeNull();

  const toggleRect = toggle!.getBoundingClientRect();
  const switcherRect = switcher!.getBoundingClientRect();
  const actionsRect = actions!.getBoundingClientRect();

  expect(toggleRect.width).toBeGreaterThanOrEqual(20);
  expect(toggleRect.right).toBeLessThanOrEqual(switcherRect.left + 0.5);
  expect(switcherRect.right).toBeLessThanOrEqual(actionsRect.left + 0.5);
  expect(labelEl!.scrollWidth).toBeGreaterThan(labelEl!.clientWidth);

  await userEvent.click(switcher!);
  const dropdown = screen.container.querySelector(".mx-v2-machine-dropdown");
  expect(dropdown).not.toBeNull();
  expect(dropdown!.getBoundingClientRect().width).toBeLessThanOrEqual(260);
});

it("immediately hides an archived standalone topic from Messages while keeping open unsubscribed ones visible", async () => {
  const openTopicSpace: MxSpace = {
    assistants: [assistant],
    rooms: [room],
    messages: [
      { seq: 1, roomId: room.id, by: assistant.id, at: 10, text: "独立话题待收尾", kind: "answer" },
      {
        seq: 2,
        roomId: room.id,
        by: assistant.id,
        at: 20,
        text: "已整理完",
        kind: "answer",
        thread: 1,
      },
    ],
    now: 100,
  };
  const archivedTopicSpace: MxSpace = {
    ...openTopicSpace,
    archivedTopics: { [`${room.id}:1`]: true },
  };

  await using screen = await render(
    <MessengerList
      space={openTopicSpace}
      now={100}
      roomId={undefined}
      activeThreadKey={`${room.id}:1`}
      standaloneTopic
      onOpenRoom={vi.fn()}
      onOpenThread={vi.fn()}
      onOpenSettings={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onDeleteRoom={vi.fn()}
    />,
    { router: false },
  );

  // Open unsubscribed standalone topic stays visible in the sidebar.
  await expect.element(screen.getByText("独立话题待收尾")).toBeVisible();

  await screen.rerender(
    <MessengerList
      space={archivedTopicSpace}
      now={100}
      roomId={undefined}
      activeThreadKey={`${room.id}:1`}
      standaloneTopic
      onOpenRoom={vi.fn()}
      onOpenThread={vi.fn()}
      onOpenSettings={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onDeleteRoom={vi.fn()}
    />,
  );

  // Once archived, it disappears immediately even though activeThreadKey still points to it.
  expect(screen.getByText("独立话题待收尾").query()).toBeNull();
});

it("keeps pinned tiles fixed across environments with env dots and scoped active highlight", async () => {
  const onOpenRoom = vi.fn();
  const envA = "env-devbox" as EnvironmentId;
  const envB = "env-g6d" as EnvironmentId;
  const leadA: MxRoom = { ...room, id: "dm-lead", title: "主管A", unread: 0 };
  const leadB: MxRoom = { ...room, id: "dm-lead", title: "主管B", unread: 0 };
  const opsB: MxRoom = { ...room, id: "ch-ops", title: "经营管理", unread: 0 };
  const spaceA: MxSpace = { assistants: [assistant], rooms: [leadA], messages: [], now: 200 };
  const spaceB: MxSpace = {
    assistants: [assistant],
    rooms: [leadB, opsB],
    messages: [],
    now: 200,
  };

  if (!getMessengerUiState().pinnedRoomKeys.includes(roomPinKey(envA, "dm-lead"))) {
    togglePinRoom("dm-lead", envA);
  }
  if (!getMessengerUiState().pinnedRoomKeys.includes(roomPinKey(envB, "ch-ops"))) {
    togglePinRoom("ch-ops", envB);
  }

  try {
    await using screen = await render(
      <MessengerList
        space={spaceB}
        now={200}
        roomId="dm-lead"
        machines={[
          { environmentId: envA, label: "devbox", connected: true, isLocal: false, space: spaceA },
          {
            environmentId: envB,
            label: "G6D0X2QYLJ",
            connected: true,
            isLocal: true,
            space: spaceB,
          },
        ]}
        activeEnvironmentId={envB}
        onSwitchMachine={vi.fn()}
        onOpenRoom={onOpenRoom}
        onOpenThread={vi.fn()}
        onOpenSettings={vi.fn()}
        onCreateChannel={vi.fn()}
        onCreateAssistant={vi.fn()}
        onDeleteRoom={vi.fn()}
      />,
      { router: false },
    );

    const pinnedTiles = () =>
      Array.from(screen.container.querySelectorAll<HTMLButtonElement>(".mx-v2-pinned-tile"));

    // Both machines' pins stay visible in 全部环境 even when activeEnvironmentId is envB.
    expect(pinnedTiles()).toHaveLength(2);
    const tileA = pinnedTiles().find((el) => el.dataset.envId === envA);
    const tileB = pinnedTiles().find((el) => el.dataset.envId === envB);
    expect(tileA).toBeInstanceOf(HTMLButtonElement);
    expect(tileB).toBeInstanceOf(HTMLButtonElement);

    // Same roomId ("dm-lead") on envA MUST NOT be highlighted when envB's dm-lead is active.
    expect(tileA?.getAttribute("data-on")).toBeNull();
    expect(tileB?.getAttribute("data-on")).toBeNull();

    // Environment badge dots and "title · machine" labels are shown in 全部环境.
    expect(tileA?.querySelector(".mx-v2-pinned-env-dot")).not.toBeNull();
    expect(tileA?.getAttribute("aria-label")).toBe("主管A · devbox");
    expect(tileB?.getAttribute("aria-label")).toBe("经营管理 · G6D0X2QYLJ");

    // Clicking a pinned tile forwards its exact environmentId.
    tileA!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(onOpenRoom).toHaveBeenCalledWith("dm-lead", envA);

    // Switching activeEnvironmentId to envA highlights tileA and keeps both tiles mounted.
    await screen.rerender(
      <MessengerList
        space={spaceA}
        now={200}
        roomId="dm-lead"
        machines={[
          { environmentId: envA, label: "devbox", connected: true, isLocal: false, space: spaceA },
          {
            environmentId: envB,
            label: "G6D0X2QYLJ",
            connected: true,
            isLocal: true,
            space: spaceB,
          },
        ]}
        activeEnvironmentId={envA}
        onSwitchMachine={vi.fn()}
        onOpenRoom={onOpenRoom}
        onOpenThread={vi.fn()}
        onOpenSettings={vi.fn()}
        onCreateChannel={vi.fn()}
        onCreateAssistant={vi.fn()}
        onDeleteRoom={vi.fn()}
      />,
    );

    expect(pinnedTiles()).toHaveLength(2);
    expect(
      pinnedTiles()
        .find((el) => el.dataset.envId === envA)
        ?.getAttribute("data-on"),
    ).toBe("true");

    // Switching the dropdown to a single machine shows only that machine's pins without env dots.
    await userEvent.click(screen.getByRole("button", { name: "切换机器空间" }));
    await userEvent.click(
      page
        .getByRole("menu", { name: "切换机器空间" })
        .getByRole("menuitemradio", { name: /devbox/ }),
    );
    expect(pinnedTiles()).toHaveLength(1);
    expect(pinnedTiles()[0]?.dataset.envId).toBe(envA);
    expect(pinnedTiles()[0]?.querySelector(".mx-v2-pinned-env-dot")).toBeNull();
    expect(pinnedTiles()[0]?.getAttribute("aria-label")).toBe("主管A");
  } finally {
    if (getMessengerUiState().pinnedRoomKeys.includes(roomPinKey(envA, "dm-lead"))) {
      togglePinRoom("dm-lead", envA);
    }
    if (getMessengerUiState().pinnedRoomKeys.includes(roomPinKey(envB, "ch-ops"))) {
      togglePinRoom("ch-ops", envB);
    }
  }
});

it("keeps a visible vertical gap between adjacent selected rows in both grouped and single-machine views", async () => {
  const envA = "env-devbox" as EnvironmentId;
  const envB = "env-g6d" as EnvironmentId;
  const policyRoom: MxRoom = {
    id: "ch-policy",
    kind: "channel",
    title: "经营管理新政策",
    members: [ME, assistant.id],
    lastAt: 100,
    unread: 0,
  };
  const spaceWithTopic: MxSpace = {
    assistants: [assistant],
    rooms: [policyRoom],
    messages: [
      {
        seq: 1,
        roomId: policyRoom.id,
        by: ME,
        at: 100,
        text: "汇总本次需求中 weapon 配置变更",
        kind: "text",
      },
      {
        seq: 2,
        roomId: policyRoom.id,
        by: assistant.id,
        at: 120,
        text: "我已看到转发内容",
        kind: "answer",
        thread: 1,
      },
    ],
    now: 200,
  };
  const emptySpace: MxSpace = { assistants: [assistant], rooms: [], messages: [], now: 200 };

  await using screen = await render(
    <MessengerList
      space={spaceWithTopic}
      now={200}
      roomId={policyRoom.id}
      activeThreadKey={`${policyRoom.id}:1`}
      machines={[
        {
          environmentId: envA,
          label: "devbox",
          connected: true,
          isLocal: false,
          space: emptySpace,
        },
        {
          environmentId: envB,
          label: "G6D0X2QYLJ",
          connected: true,
          isLocal: true,
          space: spaceWithTopic,
        },
      ]}
      activeEnvironmentId={envB}
      onSwitchMachine={vi.fn()}
      onOpenRoom={vi.fn()}
      onOpenThread={vi.fn()}
      onOpenSettings={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onDeleteRoom={vi.fn()}
    />,
    { router: false },
  );

  const measureAdjacentSelectedGap = () => {
    const selectedRows = Array.from(
      screen.container.querySelectorAll<HTMLElement>(".mx-v2-row[data-on='true']"),
    );
    expect(selectedRows).toHaveLength(2);
    const firstRect = selectedRows[0]!.getBoundingClientRect();
    const secondRect = selectedRows[1]!.getBoundingClientRect();
    return secondRect.top - firstRect.bottom;
  };

  // Multi-machine grouped list (.mx-v2-machine-group-body) keeps a clear gap between selected rows.
  const groupBody = screen.container.querySelector<HTMLElement>(
    `.mx-v2-machine-group[data-env-id="${envB}"] .mx-v2-machine-group-body`,
  );
  expect(groupBody).not.toBeNull();
  expect(Number.parseFloat(getComputedStyle(groupBody!).rowGap)).toBeGreaterThanOrEqual(4);
  expect(measureAdjacentSelectedGap()).toBeGreaterThanOrEqual(3.5);

  // Switching to single-machine view (.mx-v2-scroll) keeps the same consistent gap.
  await userEvent.click(screen.getByRole("button", { name: "切换机器空间" }));
  await userEvent.click(
    page
      .getByRole("menu", { name: "切换机器空间" })
      .getByRole("menuitemradio", { name: /G6D0X2QYLJ/ }),
  );
  const scrollContainer = screen.container.querySelector<HTMLElement>(".mx-v2-scroll");
  expect(scrollContainer).not.toBeNull();
  expect(Number.parseFloat(getComputedStyle(scrollContainer!).rowGap)).toBeGreaterThanOrEqual(4);
  expect(measureAdjacentSelectedGap()).toBeGreaterThanOrEqual(3.5);
});
