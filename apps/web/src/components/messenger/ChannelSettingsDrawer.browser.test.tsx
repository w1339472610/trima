import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ChannelSettingsDrawer } from "./ChannelSettingsDrawer";
import "./messenger.css";
import { ME, type MxAssistant, type MxRoom, type MxSpace } from "./messengerModel";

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

const room: MxRoom = {
  id: "c-growth",
  kind: "channel",
  title: "增长项目",
  members: [ME, lead.id, dev.id],
  lastAt: 0,
  unread: 0,
};

const space: MxSpace = {
  assistants: [lead, dev, ops],
  rooms: [room],
  messages: [],
  now: 0,
};

it("adds, inspects, and removes assistants via the avatar wall", async () => {
  const onUpdateMembers = vi.fn();

  await using screen = await render(
    <div className="mx-root" style={{ display: "flex", width: 1200 }}>
      <ChannelSettingsDrawer
        space={space}
        room={room}
        onUpdateMembers={onUpdateMembers}
        onClose={vi.fn()}
      />
    </div>,
    { router: false },
  );

  await expect.element(screen.getByText("2 个助手在频道中")).toBeVisible();
  await expect.element(screen.getByText("· 总助理")).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "产品研发" }));
  await expect.element(screen.getByText("· 写代码")).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "加入 问题排查" }));
  expect(onUpdateMembers).toHaveBeenCalledWith("c-growth", ["lead", "dev", "ops"]);

  await expect
    .element(screen.getByRole("button", { name: "移除 产品研发" }))
    .not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "管理" }));
  await userEvent.click(screen.getByRole("button", { name: "移除 产品研发" }));
  expect(onUpdateMembers).toHaveBeenCalledWith("c-growth", ["lead"]);
});

it("hides the available assistants section when all assistants are already in the channel", async () => {
  const fullRoom: MxRoom = {
    ...room,
    members: [ME, lead.id, dev.id, ops.id],
  };

  await using screen = await render(
    <ChannelSettingsDrawer
      space={{ ...space, rooms: [fullRoom] }}
      room={fullRoom}
      onUpdateMembers={vi.fn()}
      onClose={vi.fn()}
    />,
    { router: false },
  );

  await expect.element(screen.getByText("3 个助手在频道中")).toBeVisible();
  await expect.element(screen.getByText("可加入的助手")).not.toBeInTheDocument();
  await expect.element(screen.getByText("全部助手都已加入该频道")).not.toBeInTheDocument();
});

it("edits channel avatar modes and renames the channel", async () => {
  const onUpdateChannel = vi.fn();

  await using screen = await render(
    <ChannelSettingsDrawer
      space={space}
      room={room}
      onUpdateMembers={vi.fn()}
      onUpdateChannel={onUpdateChannel}
      onClose={vi.fn()}
    />,
    { router: false },
  );

  // Switch to assistant cluster avatar and rename
  await userEvent.click(screen.getByRole("button", { name: "更换头像与名称" }));
  await userEvent.click(screen.getByRole("button", { name: "助手" }));
  const nameInput = screen.getByRole("textbox", { name: "频道名称" });
  await userEvent.clear(nameInput);
  await userEvent.type(nameInput, "增长核心组");
  await userEvent.click(screen.getByRole("button", { name: "保存" }));

  expect(onUpdateChannel).toHaveBeenCalledWith("c-growth", {
    name: "增长核心组",
    avatar: { kind: "cluster" },
  });

  // Switch to custom text + color avatar
  await userEvent.click(screen.getByRole("button", { name: "更换头像与名称" }));
  await userEvent.click(screen.getByRole("button", { name: "文字" }));
  await userEvent.type(screen.getByRole("textbox", { name: "头像文字" }), "增长");
  await userEvent.click(screen.getByRole("button", { name: "头像颜色 #36c78c" }));
  await userEvent.click(screen.getByRole("button", { name: "保存" }));

  expect(onUpdateChannel).toHaveBeenCalledWith("c-growth", {
    avatar: { kind: "text", text: "增长", ink: "#36c78c" },
  });

  // Switch to emoji avatar
  await userEvent.click(screen.getByRole("button", { name: "更换头像与名称" }));
  await userEvent.click(screen.getByRole("button", { name: "Emoji" }));
  await userEvent.click(screen.getByRole("button", { name: "选择表情 🚀" }));
  await userEvent.click(screen.getByRole("button", { name: "保存" }));

  expect(onUpdateChannel).toHaveBeenCalledWith("c-growth", {
    avatar: { kind: "emoji", emoji: "🚀" },
  });
});

it("resets a custom channel avatar back to default", async () => {
  const onUpdateChannel = vi.fn();
  const customRoom: MxRoom = {
    ...room,
    avatar: { kind: "emoji", emoji: "🚀", ink: "#9a74f7" },
  };

  await using screen = await render(
    <ChannelSettingsDrawer
      space={{ ...space, rooms: [customRoom] }}
      room={customRoom}
      onUpdateMembers={vi.fn()}
      onUpdateChannel={onUpdateChannel}
      onClose={vi.fn()}
    />,
    { router: false },
  );

  await expect.element(screen.getByText("🚀")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "更换头像与名称" }));
  await userEvent.click(screen.getByRole("button", { name: "恢复默认头像" }));
  await userEvent.click(screen.getByRole("button", { name: "保存" }));

  expect(onUpdateChannel).toHaveBeenCalledWith("c-growth", { avatar: null });
});

it("does not render legacy channel auto-reply or auto-follow-up settings", async () => {
  await using screen = await render(
    <ChannelSettingsDrawer
      space={space}
      room={room}
      onUpdateMembers={vi.fn()}
      onUpdateChannel={vi.fn()}
      onClose={vi.fn()}
    />,
    { router: false },
  );

  await expect
    .element(screen.getByRole("switch", { name: "开启主动应答" }))
    .not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("switch", { name: "开启任务完成后自动推进" }))
    .not.toBeInTheDocument();
});

it("shows delete channel button for custom channels with confirmation, and hides it for lobby", async () => {
  const onDeleteChannel = vi.fn();

  await using customScreen = await render(
    <ChannelSettingsDrawer
      space={space}
      room={room}
      onUpdateMembers={vi.fn()}
      onDeleteChannel={onDeleteChannel}
      onClose={vi.fn()}
    />,
    { router: false },
  );

  await userEvent.click(customScreen.getByRole("button", { name: "删除频道" }));
  await expect
    .element(customScreen.getByRole("dialog", { name: "删除频道「增长项目」" }))
    .toBeVisible();
  await userEvent.click(
    customScreen
      .getByRole("dialog", { name: "删除频道「增长项目」" })
      .getByRole("button", { name: "删除频道" }),
  );
  expect(onDeleteChannel).toHaveBeenCalledExactlyOnceWith("c-growth");

  const lobbyRoom: MxRoom = { ...room, id: "general", title: "大厅" };
  await using lobbyScreen = await render(
    <ChannelSettingsDrawer
      space={{ ...space, rooms: [lobbyRoom] }}
      room={lobbyRoom}
      onUpdateMembers={vi.fn()}
      onDeleteChannel={vi.fn()}
      onClose={vi.fn()}
    />,
    { router: false },
  );

  await expect
    .element(lobbyScreen.getByRole("button", { name: "删除频道" }))
    .not.toBeInTheDocument();
});

it("shows clear chat history button with confirmation for both custom channels and lobby", async () => {
  const onClearHistory = vi.fn();

  {
    await using customScreen = await render(
      <ChannelSettingsDrawer
        space={space}
        room={room}
        onUpdateMembers={vi.fn()}
        onClearHistory={onClearHistory}
        onClose={vi.fn()}
      />,
      { router: false },
    );

    await userEvent.click(customScreen.getByRole("button", { name: "清空聊天记录" }));
    const dialog = customScreen.getByRole("dialog", { name: "清空「增长项目」的聊天记录" });
    await expect.element(dialog).toBeVisible();
    await userEvent.click(dialog.getByRole("button", { name: "清空聊天记录" }));
    expect(onClearHistory).toHaveBeenCalledExactlyOnceWith("c-growth");
  }

  const onClearLobby = vi.fn();
  const lobbyRoom: MxRoom = { ...room, id: "general", title: "大厅" };
  await using lobbyScreen = await render(
    <ChannelSettingsDrawer
      space={{ ...space, rooms: [lobbyRoom] }}
      room={lobbyRoom}
      onUpdateMembers={vi.fn()}
      onClearHistory={onClearLobby}
      onClose={vi.fn()}
    />,
    { router: false },
  );

  await userEvent.click(lobbyScreen.getByRole("button", { name: "清空聊天记录" }));
  const lobbyDialog = lobbyScreen.getByRole("dialog", { name: "清空「大厅」的聊天记录" });
  await expect.element(lobbyDialog).toBeVisible();
  await userEvent.click(lobbyDialog.getByRole("button", { name: "清空聊天记录" }));
  expect(onClearLobby).toHaveBeenCalledExactlyOnceWith("general");
});

it("opens assistant settings when clicking an assistant tile outside member management mode", async () => {
  const onOpenAssistantSettings = vi.fn();

  await using screen = await render(
    <ChannelSettingsDrawer
      space={space}
      room={room}
      onUpdateMembers={vi.fn()}
      onOpenAssistantSettings={onOpenAssistantSettings}
      onClose={vi.fn()}
    />,
    { router: false },
  );

  await userEvent.click(screen.getByRole("button", { name: "产品研发" }));
  expect(onOpenAssistantSettings).toHaveBeenCalledExactlyOnceWith("dev");

  await userEvent.click(screen.getByRole("button", { name: "管理" }));
  await userEvent.click(screen.getByRole("button", { name: "Mira Bot" }));
  expect(onOpenAssistantSettings).toHaveBeenCalledTimes(1);
});

it("anchors member remove badges on the avatar corner inside .mx-root", async () => {
  const fullRoom: MxRoom = {
    ...room,
    members: [ME, lead.id, dev.id, ops.id],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 420 }}>
      <ChannelSettingsDrawer
        space={{ ...space, rooms: [fullRoom] }}
        room={fullRoom}
        onUpdateMembers={vi.fn()}
        onClose={vi.fn()}
      />
    </div>,
    { router: false },
  );

  await userEvent.click(screen.getByRole("button", { name: "管理" }));

  const card = document.querySelector(".mx-chset-wall-card");
  expect(card).not.toBeNull();
  const cardRect = card!.getBoundingClientRect();
  const manageBtn = screen.getByRole("button", { name: "完成" }).element();
  const manageRect = manageBtn.getBoundingClientRect();
  expect(manageRect.right).toBeLessThanOrEqual(cardRect.right);

  const cells = Array.from(document.querySelectorAll(".mx-chset-wall-cell"));
  expect(cells).toHaveLength(3);

  for (const cell of cells) {
    const del = cell.querySelector<HTMLButtonElement>(".mx-chset-wall-del");
    const av = cell.querySelector<HTMLElement>(".mx-chset-wall-av");
    const tile = cell.querySelector<HTMLElement>(".mx-chset-wall-tile");
    expect(del).not.toBeNull();
    expect(av).not.toBeNull();
    expect(tile).not.toBeNull();

    expect(getComputedStyle(del!).position).toBe("absolute");
    const delRect = del!.getBoundingClientRect();
    const avRect = av!.getBoundingClientRect();
    const tileRect = tile!.getBoundingClientRect();

    expect(delRect.left).toBeGreaterThanOrEqual(cardRect.left);
    expect(delRect.right).toBeLessThanOrEqual(cardRect.right);
    expect(delRect.top).toBeGreaterThanOrEqual(tileRect.top);
    expect(delRect.top).toBeLessThan(avRect.top + avRect.height / 2);
    expect(delRect.right).toBeGreaterThan(avRect.left + avRect.width / 2);
  }
});
