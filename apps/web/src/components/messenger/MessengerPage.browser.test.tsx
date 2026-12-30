import { type BotSnapshot, EnvironmentId } from "@t3tools/contracts";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { SidebarProvider } from "~/components/ui/sidebar";
import { render } from "../../../test/render";
import { MessengerPage, type MessengerSearch } from "./MessengerPage";
import "./messenger.css";

const ENV_ID = EnvironmentId.make("env-test");

const SNAPSHOT: BotSnapshot = {
  seq: 4,
  assistants: [
    {
      id: "lead",
      name: "主管",
      tagline: "接需求、派活",
      job: "主管职责",
      canDispatch: true,
      workspaceRoot: "/tmp/lead",
      modelSelection: null,
      runtimeMode: "full-access",
      builtin: true,
    },
    {
      id: "dev",
      name: "开发助手",
      tagline: "写代码",
      job: "开发职责",
      canDispatch: false,
      workspaceRoot: "/tmp/dev",
      modelSelection: null,
      runtimeMode: "full-access",
      builtin: true,
    },
  ],
  channels: [
    {
      id: "general",
      name: "大厅",
      kind: "channel",
      readSeq: 4,
      createdAt: "2026-12-05T03:00:00.000Z",
    },
  ],
  messages: [
    {
      seq: 1,
      channelId: "general",
      by: "user",
      text: "群里的一条普通消息",
      mentions: [],
      createdAt: "2026-12-05T03:00:10.000Z",
    },
    {
      seq: 2,
      channelId: "general",
      by: "lead",
      text: "请帮我制作新年快乐网页",
      mentions: ["dev"],
      card: {
        kind: "task",
        state: "done",
        notes: [],
        taskId: "task-1",
        title: "制作新年快乐网页",
      },
      createdAt: "2026-12-05T03:01:00.000Z",
    },
    {
      seq: 3,
      channelId: "general",
      by: "lead",
      text: "已在「大厅」回复：网页已完成。",
      thread: 2,
      replyTo: 2,
      mentions: [],
      card: {
        kind: "answer",
        state: "done",
        notes: [],
        tookMs: 9_000,
      },
      createdAt: "2026-12-05T03:02:00.000Z",
    },
  ],
  tasks: [
    {
      id: "task-1",
      title: "制作新年快乐网页",
      requesterId: "lead",
      doerId: "dev",
      channelId: "general",
      requestSeq: 2,
      recordSeq: 2,
      projectId: "proj-test",
      threadId: "bot:general:dev:t2",
      status: "done",
      mode: "handoff",
      brief: "制作一个新年快乐单页网页",
      createdAt: "2026-12-05T03:01:00.000Z",
      endedAt: "2026-12-05T03:02:00.000Z",
    },
  ],
  bindings: [
    {
      channelId: "general",
      assistantId: "lead",
      thread: 2,
      threadId: "bot:general:lead:t2",
      projectId: "proj-test",
    },
  ],
  inbox: [],
};

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    useNavigate: () => vi.fn(),
  };
});

vi.mock("~/components/ChatView", () => ({
  default: (props: { readonly threadId: string }) => (
    <div data-testid="mock-session-chat">{props.threadId}</div>
  ),
}));

vi.mock("~/state/environments", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/state/environments")>();
  return {
    ...actual,
    usePrimaryEnvironmentId: () => ENV_ID,
    useEnvironmentProviders: () => new Map(),
  };
});

vi.mock("./useBotSpace", () => ({
  useBotSpace: () => ({
    snapshot: SNAPSHOT,
    error: null,
    command: vi.fn(async () => null),
  }),
}));

vi.mock("./useMentionSessions", () => ({
  useMentionSessions: () => [],
}));

vi.mock("./useOpenThread", () => ({
  useOpenThread: () => vi.fn(),
}));

async function renderMessengerPage(search: MessengerSearch, width = 1280) {
  await page.viewport(1280, 800);
  const onSearch = vi.fn();
  const screen = await render(
    <SidebarProvider>
      <div style={{ width, height: 800, display: "flex", flex: "none" }}>
        <MessengerPage search={search} onSearch={onSearch} />
      </div>
    </SidebarProvider>,
    { router: false },
  );
  return { screen, onSearch };
}

async function clickOpenSessionInThread(threadDrawer: HTMLElement) {
  const replyBody = threadDrawer.querySelector<HTMLElement>('[data-chat-msg="3"]');
  expect(replyBody).not.toBeNull();
  await userEvent.hover(replyBody!);
  const openSessionButton = replyBody!.querySelector<HTMLButtonElement>(
    'button[aria-label="打开会话"]',
  );
  expect(openSessionButton).not.toBeNull();
  await userEvent.click(openSessionButton!);
}

it("opens a session in the right sidebar beside a standalone topic without returning to the group page", async () => {
  const { screen, onSearch } = await renderMessengerPage({
    channel: "general",
    thread: 2,
    solo: "1",
  });
  await using _screen = screen;

  const threadDrawer = document.querySelector<HTMLElement>('.mx-drawer[data-kind="thread"]');
  const convMain = document.querySelector<HTMLElement>(".mx-conv-main");
  expect(threadDrawer).not.toBeNull();
  expect(convMain).not.toBeNull();
  expect(window.getComputedStyle(convMain!).display).toBe("none");

  await clickOpenSessionInThread(threadDrawer!);

  await expect
    .element(screen.getByTestId("mock-session-chat"))
    .toHaveTextContent("bot:general:lead:t2");

  const sessionDrawer = document.querySelector<HTMLElement>('.mx-drawer[data-kind="session"]');
  expect(sessionDrawer).not.toBeNull();
  expect(window.getComputedStyle(convMain!).display).toBe("none");
  expect(window.getComputedStyle(threadDrawer!).display).not.toBe("none");

  const threadRect = threadDrawer!.getBoundingClientRect();
  const sessionRect = sessionDrawer!.getBoundingClientRect();
  expect(threadRect.width).toBeGreaterThan(300);
  expect(sessionRect.width).toBeGreaterThanOrEqual(300);
  expect(sessionRect.left).toBeGreaterThanOrEqual(threadRect.right - 2);
  expect(sessionDrawer!.querySelector('button[aria-label="返回话题"]')).toBeNull();

  const closeButton = sessionDrawer!.querySelector<HTMLButtonElement>('button[aria-label="关闭"]');
  expect(closeButton).not.toBeNull();
  await userEvent.click(closeButton!);

  await expect.element(screen.getByTestId("mock-session-chat")).not.toBeInTheDocument();
  expect(window.getComputedStyle(convMain!).display).toBe("none");
  expect(window.getComputedStyle(threadDrawer!).display).not.toBe("none");
  expect(onSearch).not.toHaveBeenCalled();
});

it("keeps a non-standalone topic open on the left when opening a session and stays in the topic on close", async () => {
  const { screen, onSearch } = await renderMessengerPage({
    channel: "general",
    thread: 2,
  });
  await using _screen = screen;

  const threadDrawer = document.querySelector<HTMLElement>('.mx-drawer[data-kind="thread"]');
  const convMain = document.querySelector<HTMLElement>(".mx-conv-main");
  expect(threadDrawer).not.toBeNull();
  expect(convMain).not.toBeNull();
  expect(window.getComputedStyle(convMain!).display).not.toBe("none");

  await clickOpenSessionInThread(threadDrawer!);

  await expect
    .element(screen.getByTestId("mock-session-chat"))
    .toHaveTextContent("bot:general:lead:t2");
  expect(window.getComputedStyle(convMain!).display).toBe("none");
  expect(window.getComputedStyle(threadDrawer!).display).not.toBe("none");

  const sessionDrawer = document.querySelector<HTMLElement>('.mx-drawer[data-kind="session"]');
  expect(sessionDrawer).not.toBeNull();
  const closeButton = sessionDrawer!.querySelector<HTMLButtonElement>('button[aria-label="关闭"]');
  expect(closeButton).not.toBeNull();
  await userEvent.click(closeButton!);

  await expect.element(screen.getByTestId("mock-session-chat")).not.toBeInTheDocument();
  expect(window.getComputedStyle(convMain!).display).not.toBe("none");
  expect(window.getComputedStyle(threadDrawer!).display).not.toBe("none");
  expect(onSearch).not.toHaveBeenCalled();
});

it("keeps the group hidden on narrow viewports and returns to the topic from the session header", async () => {
  const { screen, onSearch } = await renderMessengerPage(
    {
      channel: "general",
      thread: 2,
      solo: "1",
    },
    560,
  );
  await using _screen = screen;

  const threadDrawer = document.querySelector<HTMLElement>('.mx-drawer[data-kind="thread"]');
  const convMain = document.querySelector<HTMLElement>(".mx-conv-main");
  expect(threadDrawer).not.toBeNull();
  expect(convMain).not.toBeNull();

  await clickOpenSessionInThread(threadDrawer!);

  await expect
    .element(screen.getByTestId("mock-session-chat"))
    .toHaveTextContent("bot:general:lead:t2");
  expect(window.getComputedStyle(convMain!).display).toBe("none");

  const backButton = document.querySelector<HTMLButtonElement>(
    '.mx-drawer[data-kind="session"] button[aria-label="返回话题"]',
  );
  expect(backButton).not.toBeNull();
  await userEvent.click(backButton!);

  await expect.element(screen.getByTestId("mock-session-chat")).not.toBeInTheDocument();
  expect(document.querySelector('.mx-drawer[data-kind="thread"]')).not.toBeNull();
  expect(window.getComputedStyle(convMain!).display).toBe("none");
  expect(onSearch).not.toHaveBeenCalled();
});

async function renderStatefulMessengerPage(initialSearch: MessengerSearch, width = 1280) {
  await page.viewport(1280, 800);
  const onSearchSpy = vi.fn<(next: MessengerSearch) => void>();

  function Harness() {
    const [search, setSearch] = useState<MessengerSearch>(initialSearch);
    return (
      <SidebarProvider>
        <div style={{ width, height: 800, display: "flex", flex: "none" }}>
          <MessengerPage
            search={search}
            onSearch={(next) => {
              onSearchSpy(next);
              setSearch(next);
            }}
          />
        </div>
      </SidebarProvider>
    );
  }

  const screen = await render(<Harness />, { router: false });
  return { screen, onSearchSpy };
}

it("opens assistant settings when clicking an assistant avatar in a channel without channel search param or inside a thread", async () => {
  // 1. Entering /space without ?channel=... in URL, then clicking assistant avatar in message stream
  {
    const { screen } = await renderStatefulMessengerPage({});
    await using _screen = screen;

    const avatarButton = document.querySelector<HTMLButtonElement>(
      '[data-chat-msg="2"] button.mx-avatar-btn',
    );
    expect(avatarButton).not.toBeNull();
    await userEvent.click(avatarButton!);

    await expect.element(screen.getByRole("complementary", { name: "助手设置" })).toBeVisible();
    await expect
      .element(screen.getByRole("complementary", { name: "频道设置" }))
      .not.toBeInTheDocument();
  }

  // 2. Clicking an assistant avatar inside a topic thread drawer keeps the topic split on the left
  {
    const { screen, onSearchSpy } = await renderStatefulMessengerPage({
      channel: "general",
      thread: 2,
    });
    await using _screen = screen;

    const threadDrawer = document.querySelector<HTMLElement>('.mx-drawer[data-kind="thread"]');
    const convMain = document.querySelector<HTMLElement>(".mx-conv-main");
    expect(threadDrawer).not.toBeNull();
    expect(convMain).not.toBeNull();

    const avatarButton = threadDrawer!.querySelector<HTMLButtonElement>(
      '[data-chat-msg="3"] button.mx-avatar-btn',
    );
    expect(avatarButton).not.toBeNull();
    await userEvent.click(avatarButton!);

    const settingsDrawer = screen.getByRole("complementary", { name: "助手设置" });
    await expect.element(settingsDrawer).toBeVisible();
    await expect
      .element(screen.getByRole("complementary", { name: "频道设置" }))
      .not.toBeInTheDocument();
    expect(window.getComputedStyle(convMain!).display).toBe("none");
    expect(window.getComputedStyle(threadDrawer!).display).not.toBe("none");
    expect(onSearchSpy).toHaveBeenLastCalledWith({
      channel: "general",
      thread: 2,
      settings: "1",
      assistant: "lead",
    });

    await userEvent.click(settingsDrawer.getByRole("button", { name: "关闭面板" }));
    await expect.element(settingsDrawer).not.toBeInTheDocument();
    expect(onSearchSpy).toHaveBeenLastCalledWith({
      channel: "general",
      thread: 2,
    });
  }
});

it("opens assistant settings in the right sidebar beside a standalone topic and stays in the topic on close", async () => {
  const { screen, onSearchSpy } = await renderStatefulMessengerPage({
    channel: "general",
    thread: 2,
    solo: "1",
  });
  await using _screen = screen;

  const threadDrawer = document.querySelector<HTMLElement>('.mx-drawer[data-kind="thread"]');
  const convMain = document.querySelector<HTMLElement>(".mx-conv-main");
  expect(threadDrawer).not.toBeNull();
  expect(convMain).not.toBeNull();
  expect(window.getComputedStyle(convMain!).display).toBe("none");

  const avatarButton = threadDrawer!.querySelector<HTMLButtonElement>(
    '[data-chat-msg="3"] button.mx-avatar-btn',
  );
  expect(avatarButton).not.toBeNull();
  await userEvent.click(avatarButton!);

  const settingsDrawerLocator = screen.getByRole("complementary", { name: "助手设置" });
  await expect.element(settingsDrawerLocator).toBeVisible();
  expect(onSearchSpy).toHaveBeenLastCalledWith({
    channel: "general",
    thread: 2,
    solo: "1",
    settings: "1",
    assistant: "lead",
  });

  const settingsDrawer = document.querySelector<HTMLElement>('.mx-drawer[data-kind="tasks"]');
  expect(settingsDrawer).not.toBeNull();
  expect(window.getComputedStyle(convMain!).display).toBe("none");
  expect(window.getComputedStyle(threadDrawer!).display).not.toBe("none");

  const threadRect = threadDrawer!.getBoundingClientRect();
  const settingsRect = settingsDrawer!.getBoundingClientRect();
  expect(threadRect.width).toBeGreaterThan(300);
  expect(settingsRect.width).toBeGreaterThanOrEqual(300);
  expect(settingsRect.left).toBeGreaterThanOrEqual(threadRect.right - 2);

  await userEvent.click(settingsDrawerLocator.getByRole("button", { name: "关闭面板" }));

  await expect.element(settingsDrawerLocator).not.toBeInTheDocument();
  expect(window.getComputedStyle(convMain!).display).toBe("none");
  expect(window.getComputedStyle(threadDrawer!).display).not.toBe("none");
  expect(onSearchSpy).toHaveBeenLastCalledWith({
    channel: "general",
    thread: 2,
    solo: "1",
  });
});

it("opens assistant settings when clicking an assistant inside channel settings drawer", async () => {
  const { screen } = await renderStatefulMessengerPage({ channel: "general", settings: "1" });
  await using _screen = screen;

  const channelDrawer = screen.getByRole("complementary", { name: "频道设置" });
  await expect.element(channelDrawer).toBeVisible();

  await userEvent.click(channelDrawer.getByRole("button", { name: "开发助手" }));

  await expect.element(screen.getByRole("complementary", { name: "助手设置" })).toBeVisible();
  await expect
    .element(screen.getByRole("complementary", { name: "频道设置" }))
    .not.toBeInTheDocument();
});

it("preserves env param when opening and closing assistant settings on another machine", async () => {
  const { screen, onSearchSpy } = await renderStatefulMessengerPage({
    env: "remote-env-1",
    channel: "general",
    settings: "1",
  });
  await using _screen = screen;

  const channelDrawer = screen.getByRole("complementary", { name: "频道设置" });
  await expect.element(channelDrawer).toBeVisible();

  await userEvent.click(channelDrawer.getByRole("button", { name: "开发助手" }));

  const settingsDrawer = screen.getByRole("complementary", { name: "助手设置" });
  await expect.element(settingsDrawer).toBeVisible();
  expect(onSearchSpy).toHaveBeenLastCalledWith({
    env: "remote-env-1",
    channel: "general",
    settings: "1",
    assistant: "dev",
  });

  await userEvent.click(settingsDrawer.getByRole("button", { name: "关闭面板" }));
  await expect.element(settingsDrawer).not.toBeInTheDocument();
  expect(onSearchSpy).toHaveBeenLastCalledWith({
    env: "remote-env-1",
    channel: "general",
  });
});
