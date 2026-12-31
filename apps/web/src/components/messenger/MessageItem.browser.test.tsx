import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, fakeTimers, render } from "../../../test/render";
import { makeThreadFixture } from "../../test-fixtures";
import {
  globalRightPanelRef,
  selectActiveRightPanelSurface,
  useRightPanelStore,
} from "../../rightPanelStore";
import { useAssetUrls } from "../../assets/assetUrls";
import { readThreadShell, useProjects, useQuietThreadShell } from "../../state/entities";
import type { Project, Thread } from "../../types";
import appStyles from "~/index.css?inline";
import { MessageItem } from "./MessageItem";
import { useAutoScroll } from "./messengerHooks";
import {
  ME,
  type MxActions,
  type MxAssistant,
  type MxMessage,
  type MxRoom,
  type MxSpace,
} from "./messengerModel";
import "./messenger.css";

vi.mock("../../assets/assetUrls", { spy: true });
vi.mock("../../state/entities", { spy: true });

const assistant: MxAssistant = {
  id: "lead",
  name: "主管",
  tagline: "总助理",
  canDispatch: true,
  ink: "#8b5cf6",
  shape: "orb",
};

const room: MxRoom = {
  id: "dm-lead",
  kind: "dm",
  title: "主管",
  assistantId: "lead",
  members: [ME, "lead"],
  lastAt: 1_000,
  unread: 0,
};

const message: MxMessage = {
  seq: 12,
  roomId: "dm-lead",
  by: "lead",
  at: 1_000,
  text: "你好，有什么可以帮你？",
  kind: "answer",
};

const space: MxSpace = {
  assistants: [assistant],
  rooms: [room],
  messages: [message],
  bindings: [{ roomId: "dm-lead", assistantId: "lead", threadId: "bot:dm-lead:lead" }],
  now: 1_000,
};

const channel: MxRoom = {
  id: "general",
  kind: "channel",
  title: "大厅",
  members: [ME, assistant.id],
  lastAt: 1_000,
  unread: 0,
};

it("quotes the queued topic message and opens the topic's session", async () => {
  const request: MxMessage = {
    seq: 13,
    thread: 8,
    roomId: room.id,
    by: ME,
    at: 1_000,
    text: "再核对一遍",
    kind: "text",
  };
  const reply: MxMessage = {
    ...message,
    seq: 14,
    thread: 8,
    replyTo: request.seq,
    state: "working",
    queued: true,
    text: "",
  };
  const actions = makeActions();
  await using screen = await render(
    <div className="mx-root" style={{ width: 680 }}>
      <style>{appStyles}</style>
      <div className="mx-scroll-inner">
        <MessageItem
          space={{
            ...space,
            messages: [request, reply],
            bindings: [
              ...(space.bindings ?? []),
              { roomId: room.id, assistantId: assistant.id, thread: 8, threadId: "topic-8" },
            ],
          }}
          message={reply}
          now={1_000}
          userName="你"
          actions={actions}
          inThread
          onOpenThread={vi.fn()}
        />
      </div>
    </div>,
  );
  await expect.element(screen.getByRole("status").filter({ hasText: "Queued" })).toBeVisible();
  await expect.element(screen.getByText("再核对一遍")).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Open session" }))
    .not.toBeInTheDocument();
});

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
    send: vi.fn(),
    openSession: vi.fn(),
    openThreadSession: vi.fn(),
    openAssistantSettings: vi.fn(),
    sendToSession: vi.fn(),
    recallMessage: vi.fn(),
    deleteMessage: vi.fn(),
  };
}

function MessageScrollFixture({ longMessage }: { readonly longMessage: MxMessage }) {
  const { attach, pauseFollowing } = useAutoScroll();
  const actions = makeActions();
  return (
    <div className="mx-root" style={{ width: 680 }}>
      <style>{appStyles}</style>
      <div ref={attach} style={{ width: "100%", height: 420, overflowY: "auto" }}>
        <div className="mx-scroll-inner">
          {[message, longMessage].map((item) => (
            <MessageItem
              key={item.seq}
              space={space}
              message={item}
              now={2_000}
              userName="你"
              actions={actions}
              onOpenThread={vi.fn()}
              onExpandBody={pauseFollowing}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

it("fades a long Markdown message and expands in place while keeping its choice visible below", async () => {
  const longMessage: MxMessage = {
    ...message,
    seq: 13,
    text: [
      "## 今日进展",
      ...Array.from({ length: 18 }, (_, index) => `> 第 ${index + 1} 项，已经处理完毕。`),
      "**正文最后一段**",
    ].join("\n\n"),
    choice: { title: "下一步", options: [{ label: "继续" }] },
  };
  await using screen = await render(<MessageScrollFixture longMessage={longMessage} />, {
    locale: "zh",
  });
  const expand = screen.getByRole("button", { name: "展开全文" });
  await expect.element(expand).toHaveAttribute("aria-expanded", "false");
  const control = expand.element();
  const body = document.getElementById(control.getAttribute("aria-controls")!)!;
  const scroll = screen.container.querySelector<HTMLElement>(".mx-root > div")!;
  const choice = screen.getByRole("button", { name: "继续" });
  await expect.element(choice).toBeVisible();
  expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  expect(getComputedStyle(body).maskImage).toContain("linear-gradient");
  const position = scroll.scrollTop;

  await userEvent.click(expand);
  const collapse = screen.getByRole("button", { name: "收起" });
  await expect.element(collapse).toHaveAttribute("aria-expanded", "true");
  expect(body.scrollHeight).toBe(body.clientHeight);
  expect(scroll.scrollTop).toBeCloseTo(position, 0);

  await userEvent.click(collapse);
  await expect.element(expand).toHaveAttribute("aria-expanded", "false");
  expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
});

it("shows new topic button and Mira-aligned vertical more menu", async () => {
  const actions = makeActions();
  const onOpenThread = vi.fn();
  await using screen = await render(
    <MessageItem
      space={space}
      sessions={[{ threadId: "thread-1", title: "测试会话" }]}
      message={message}
      now={1_000}
      userName="你"
      actions={actions}
      onOpenThread={onOpenThread}
    />,
    { router: false },
  );

  await userEvent.hover(screen.getByText("你好，有什么可以帮你？"));
  const newTopicBtn = screen.getByRole("button", { name: "新建话题" });
  await userEvent.click(newTopicBtn);
  expect(onOpenThread).toHaveBeenCalledExactlyOnceWith(message.seq);

  await userEvent.hover(screen.getByText("你好，有什么可以帮你？"));
  await userEvent.click(screen.getByRole("button", { name: "更多" }));

  const copyItem = page.getByRole("menuitem", { name: "复制文字" });
  await expect.element(copyItem).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: "转发" })).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: "打开会话" })).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: "发给会话" })).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: "更多" })).not.toBeInTheDocument();
  await expect.element(page.getByRole("menuitem", { name: "撤回" })).toBeVisible();
  await expect.element(page.getByRole("menuitem", { name: "彻底删除" })).toBeVisible();

  const rect = copyItem.element().getBoundingClientRect();
  expect(rect.width).toBeGreaterThan(100);

  await userEvent.click(page.getByRole("menuitem", { name: "打开会话" }));
  expect(actions.openThreadSession).toHaveBeenCalledExactlyOnceWith("bot:dm-lead:lead", "主管");

  await userEvent.hover(screen.getByText("你好，有什么可以帮你？"));
  await userEvent.click(screen.getByRole("button", { name: "更多" }));
  await userEvent.click(page.getByRole("menuitem", { name: "撤回" }));
  expect(actions.recallMessage).toHaveBeenCalledExactlyOnceWith("dm-lead", 12);

  await userEvent.hover(screen.getByText("你好，有什么可以帮你？"));
  await userEvent.click(screen.getByRole("button", { name: "更多" }));
  await userEvent.click(page.getByRole("menuitem", { name: "彻底删除" }));
  expect(actions.deleteMessage).toHaveBeenCalledExactlyOnceWith("dm-lead", 12);

  await userEvent.hover(screen.getByText("你好，有什么可以帮你？"));
  await userEvent.click(screen.getByRole("button", { name: "更多" }));
  await expect.element(page.getByRole("menuitem", { name: "置顶消息" })).not.toBeInTheDocument();
  await expect.element(page.getByRole("menuitem", { name: "复制链接" })).not.toBeInTheDocument();
  await expect.element(page.getByRole("menuitem", { name: "记为事项" })).not.toBeInTheDocument();
});

it("opens assistant settings on left-click and mentions on right-click in channels only", async () => {
  const actions = makeActions();
  const onMentionAssistant = vi.fn(() => true);
  const channelSpace: MxSpace = { ...space, rooms: [...space.rooms, channel] };
  const channelMessage: MxMessage = { ...message, roomId: channel.id };
  const channelContainer = document.createElement("div");
  channelContainer.className = "mx-root";
  await using channelScreen = await render(
    <MessageItem
      space={channelSpace}
      sessions={[]}
      message={channelMessage}
      now={1_000}
      userName="你"
      actions={actions}
      onOpenThread={vi.fn()}
      onMentionAssistant={onMentionAssistant}
    />,
    { router: false, container: channelContainer },
  );

  const channelAvatar = channelScreen.container.querySelector(".mx-avatar-btn")!;
  expect(channelAvatar.getAttribute("data-tip")).toBe("左键设置 · 右键 @主管");

  await userEvent.click(channelAvatar);
  expect(actions.openAssistantSettings).toHaveBeenCalledExactlyOnceWith(assistant.id);
  expect(onMentionAssistant).not.toHaveBeenCalled();

  channelAvatar.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  expect(onMentionAssistant).toHaveBeenCalledExactlyOnceWith(assistant.id);

  await userEvent.click(channelScreen.getByRole("button", { name: "回复" }));
  expect(actions.replyTo).toHaveBeenCalledExactlyOnceWith(channel.id, channelMessage.seq);
  expect(onMentionAssistant).toHaveBeenCalledTimes(2);
  expect(onMentionAssistant).toHaveBeenLastCalledWith(assistant.id);

  // In DM rooms, left-click opens settings and neither right-click nor reply inserts @mention.
  const dmActions = makeActions();
  const dmMention = vi.fn(() => true);
  const dmContainer = document.createElement("div");
  dmContainer.className = "mx-root";
  await using dmScreen = await render(
    <MessageItem
      space={space}
      sessions={[]}
      message={message}
      now={1_000}
      userName="你"
      actions={dmActions}
      onOpenThread={vi.fn()}
      onMentionAssistant={dmMention}
    />,
    { router: false, container: dmContainer },
  );

  const dmAvatar = dmScreen.container.querySelector(".mx-avatar-btn")!;
  expect(dmAvatar.getAttribute("data-tip")).toBe("点击打开 主管 设置");

  await userEvent.click(dmAvatar);
  expect(dmActions.openAssistantSettings).toHaveBeenCalledExactlyOnceWith(assistant.id);

  dmAvatar.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  await userEvent.click(dmScreen.getByRole("button", { name: "回复" }));
  expect(dmActions.replyTo).toHaveBeenCalledExactlyOnceWith("dm-lead", message.seq);
  expect(dmMention).not.toHaveBeenCalled();
});

const ENVIRONMENT_ID = EnvironmentId.make("env-bot");
const SESSION_THREAD_ID = ThreadId.make("session-1");

function project(): Project {
  return {
    id: ProjectId.make("project-1"),
    environmentId: ENVIRONMENT_ID,
    title: "站点",
    workspaceRoot: "/repo",
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    scripts: [],
  };
}

/** An empty right panel for one test, emptied again when it ends. */
function emptyRightPanel(): Disposable {
  const empty = () => useRightPanelStore.setState({ byThreadKey: {} });
  empty();
  return { [Symbol.dispose]: empty };
}

/** The session a message is bound to, and the project its files are read from. */
function stubSession(session: Thread, project: Project): Disposable {
  vi.mocked(useQuietThreadShell).mockImplementation((ref) =>
    ref?.threadId === SESSION_THREAD_ID ? session : null,
  );
  vi.mocked(readThreadShell).mockImplementation((ref) =>
    ref.threadId === SESSION_THREAD_ID ? session : null,
  );
  vi.mocked(useProjects).mockReturnValue([project]);
  return {
    [Symbol.dispose]() {
      vi.mocked(useQuietThreadShell).mockReset();
      vi.mocked(readThreadShell).mockReset();
      vi.mocked(useProjects).mockReset();
    },
  };
}

it("opens a file linked in an assistant's message in the global right panel, under its session's project", async () => {
  using _panel = emptyRightPanel();
  using _session = stubSession(
    makeThreadFixture({
      environmentId: ENVIRONMENT_ID,
      id: SESSION_THREAD_ID,
      projectId: ProjectId.make("project-1"),
    }),
    project(),
  );
  const linked: MxMessage = {
    ...message,
    seq: 13,
    text: "改好了，看 [notes.md](/repo/docs/notes.md:3)。",
  };
  await using screen = await render(
    <MessageItem
      space={{
        assistants: [assistant],
        rooms: [room],
        messages: [linked],
        bindings: [{ roomId: "dm-lead", assistantId: "lead", threadId: SESSION_THREAD_ID }],
        now: 1_000,
      }}
      environmentId={ENVIRONMENT_ID}
      message={linked}
      now={1_000}
      userName="你"
      actions={makeActions()}
      onOpenThread={vi.fn()}
    />,
  );

  await userEvent.click(screen.getByRole("link", { name: /notes\.md/ }));

  const { byThreadKey } = useRightPanelStore.getState();
  expect(
    selectActiveRightPanelSurface(byThreadKey, globalRightPanelRef(ENVIRONMENT_ID)),
  ).toMatchObject({
    kind: "file",
    relativePath: "docs/notes.md",
    revealLine: 3,
    workspaceRoot: "/repo",
    projectName: "站点",
    projectId: "project-1",
  });
  expect(
    selectActiveRightPanelSurface(byThreadKey, scopeThreadRef(ENVIRONMENT_ID, SESSION_THREAD_ID)),
  ).toBeNull();
});

it("opens an absolute link in the global right panel when the message has no session", async () => {
  using _panel = emptyRightPanel();
  const hall: MxRoom = {
    id: "hall",
    kind: "channel",
    title: "大厅",
    members: [ME, "lead"],
    lastAt: 1_000,
    unread: 0,
  };
  const shout: MxMessage = {
    seq: 21,
    roomId: "hall",
    by: "lead",
    at: 1_000,
    text: "首页在 [index.html](/site/public/index.html)。",
    kind: "answer",
  };
  await using screen = await render(
    <MessageItem
      space={{
        assistants: [assistant],
        rooms: [hall],
        messages: [shout],
        bindings: [],
        now: 1_000,
      }}
      environmentId={ENVIRONMENT_ID}
      message={shout}
      now={1_000}
      userName="你"
      actions={makeActions()}
      onOpenThread={vi.fn()}
    />,
  );

  await userEvent.click(screen.getByRole("link", { name: /index\.html/ }));

  expect(
    selectActiveRightPanelSurface(
      useRightPanelStore.getState().byThreadKey,
      globalRightPanelRef(ENVIRONMENT_ID),
    ),
  ).toMatchObject({ kind: "file", relativePath: "/site/public/index.html" });
});

it("keeps own-message avatar to the right of the bubble without overlapping when focus rail is inline", async () => {
  const ownMessage: MxMessage = {
    seq: 14,
    roomId: "dm-lead",
    by: ME,
    at: 2_000,
    text: "你好",
    kind: "text",
  };
  const actions = makeActions();

  await using screen = await render(
    <div className="mx-root" style={{ width: 1200, height: 600 }}>
      <div className="mx-conv-main" data-focus-inline="true" style={{ width: 1200, height: 600 }}>
        <div className="mx-scroll-wrap">
          <div className="mx-scroll">
            <div className="mx-scroll-inner">
              <MessageItem
                space={space}
                message={message}
                now={2_000}
                userName="你"
                actions={actions}
                onOpenThread={vi.fn()}
              />
              <MessageItem
                space={space}
                message={ownMessage}
                now={2_000}
                userName="你"
                actions={actions}
                onOpenThread={vi.fn()}
              />
            </div>
          </div>
        </div>
        <div className="mx-composer-tray">
          <div data-slot="composer-shell" />
        </div>
      </div>
    </div>,
    { router: false },
  );

  const convMain = screen.container.querySelector(".mx-conv-main")!;
  const otherMsg = screen.container.querySelector('[data-chat-msg="12"]')!;
  const ownMsg = screen.container.querySelector('[data-chat-msg="14"]')!;

  const convRect = convMain.getBoundingClientRect();
  const otherGutter = otherMsg.querySelector(".mx-gutter")!.getBoundingClientRect();
  const otherBody = otherMsg.querySelector(".mx-body")!.getBoundingClientRect();
  const ownGutter = ownMsg.querySelector(".mx-gutter")!.getBoundingClientRect();
  const ownBody = ownMsg.querySelector(".mx-body")!.getBoundingClientRect();
  const ownBubble = ownMsg.querySelector(".mx-bubble")!.getBoundingClientRect();
  const composerShell = screen.container
    .querySelector(".mx-composer-tray > div")!
    .getBoundingClientRect();

  expect(otherGutter.left).toBeGreaterThanOrEqual(convRect.left);
  expect(otherGutter.right).toBeLessThan(otherBody.left);

  expect(ownBody.right).toBeLessThan(ownGutter.left);
  expect(ownBubble.right).toBeLessThan(ownGutter.left);
  expect(ownGutter.right).toBeLessThan(convRect.right - 292);
  expect(Math.abs(ownBody.left - otherBody.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(ownBody.right - otherBody.right)).toBeLessThanOrEqual(1);
  expect(Math.abs(composerShell.left - otherGutter.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(composerShell.right - ownGutter.right)).toBeLessThanOrEqual(1);
  expect(composerShell.right).toBeLessThan(convRect.right - 292);
});

it("aligns own and assistant bubble edges without extending past the opposite avatar track", async () => {
  const longOwnMessage: MxMessage = {
    seq: 140,
    roomId: "dm-lead",
    by: ME,
    at: 2_000,
    text: "你好！新年快乐网页已经做好了，在 happy-new-year/ 目录，打开 index.html 即可预览。有想调整的地方随时说。",
    kind: "text",
  };
  const longAssistantMessage: MxMessage = {
    seq: 141,
    roomId: "dm-lead",
    by: "lead",
    at: 2_050,
    text: "收到，我来帮你检查一下页面布局、文案和交互细节，确保在不同宽度下展示都自然对齐。",
    kind: "answer",
  };
  const liveAssistantMessage: MxMessage = {
    seq: 142,
    roomId: "dm-lead",
    by: "lead",
    at: 2_100,
    text: "",
    kind: "answer",
    state: "working",
    startedAt: 2_080,
    replyTo: 140,
    trail: [{ k: "think" }],
  };
  const alignedSpace: MxSpace = {
    ...space,
    messages: [...space.messages, longOwnMessage, longAssistantMessage, liveAssistantMessage],
  };
  const actions = makeActions();

  await using screen = await render(
    <div className="mx-root" style={{ width: 420, height: 600 }}>
      <div className="mx-conv-main" style={{ width: "100%", height: "100%" }}>
        <div className="mx-scroll-wrap">
          <div className="mx-scroll">
            <div className="mx-scroll-inner">
              <MessageItem
                space={alignedSpace}
                message={longOwnMessage}
                now={2_200}
                userName="你"
                actions={actions}
                onOpenThread={vi.fn()}
              />
              <MessageItem
                space={alignedSpace}
                message={longAssistantMessage}
                now={2_200}
                userName="你"
                actions={actions}
                onOpenThread={vi.fn()}
              />
              <MessageItem
                space={alignedSpace}
                message={liveAssistantMessage}
                now={2_200}
                userName="你"
                actions={actions}
                onOpenThread={vi.fn()}
              />
            </div>
          </div>
        </div>
        <div className="mx-composer-tray">
          <div data-slot="composer-shell" style={{ margin: 0 }} />
        </div>
      </div>
    </div>,
    { router: false },
  );

  const ownMsg = screen.container.querySelector('[data-chat-msg="140"]')!;
  const otherMsg = screen.container.querySelector('[data-chat-msg="141"]')!;
  const liveMsg = screen.container.querySelector('[data-chat-msg="142"]')!;

  const ownGutter = ownMsg.querySelector(".mx-gutter")!.getBoundingClientRect();
  const otherGutter = otherMsg.querySelector(".mx-gutter")!.getBoundingClientRect();
  const ownBody = ownMsg.querySelector(".mx-body")!.getBoundingClientRect();
  const otherBody = otherMsg.querySelector(".mx-body")!.getBoundingClientRect();
  const liveBody = liveMsg.querySelector(".mx-body")!.getBoundingClientRect();
  const ownBubble = ownMsg.querySelector(".mx-bubble")!.getBoundingClientRect();
  const otherBubble = otherMsg.querySelector(".mx-bubble")!.getBoundingClientRect();
  const liveBubble = liveMsg.querySelector(".mx-bubble")!.getBoundingClientRect();
  const composerShell = screen.container
    .querySelector(".mx-composer-tray > div")!
    .getBoundingClientRect();

  expect(Math.abs(ownBody.left - otherBody.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(ownBody.right - otherBody.right)).toBeLessThanOrEqual(1);
  expect(Math.abs(liveBody.left - otherBody.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(liveBody.right - ownBody.right)).toBeLessThanOrEqual(1);

  expect(ownBubble.left).toBeGreaterThanOrEqual(otherBubble.left - 1);
  expect(otherBubble.right).toBeLessThanOrEqual(ownBubble.right + 1);
  expect(liveBubble.right).toBeLessThanOrEqual(ownBubble.right + 1);
  expect(Math.abs(composerShell.left - otherGutter.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(composerShell.right - ownGutter.right)).toBeLessThanOrEqual(1);
});

it("aligns composer outer edges with left and right avatars across desktop, narrow drawer, and mobile layouts", async () => {
  const ownMessage: MxMessage = {
    seq: 145,
    roomId: "dm-lead",
    by: ME,
    at: 2_000,
    text: "测试输入框与左右头像对齐",
    kind: "text",
  };
  const actions = makeActions();
  const previousViewport = { width: window.innerWidth, height: window.innerHeight };

  try {
    // 1. Wide desktop conversation pane (> 600px container, > 767px viewport)
    await page.viewport(1280, 800);
    {
      await using screen = await render(
        <div className="mx-root" style={{ width: 960, height: 600 }}>
          <div className="mx-conv-main" style={{ width: "100%", height: "100%" }}>
            <div className="mx-scroll-wrap">
              <div className="mx-scroll">
                <div className="mx-scroll-inner">
                  <MessageItem
                    space={space}
                    message={message}
                    now={2_000}
                    userName="你"
                    actions={actions}
                    onOpenThread={vi.fn()}
                  />
                  <MessageItem
                    space={space}
                    message={ownMessage}
                    now={2_000}
                    userName="你"
                    actions={actions}
                    onOpenThread={vi.fn()}
                  />
                </div>
              </div>
            </div>
            <div className="mx-composer-tray">
              <div data-slot="composer-shell" />
            </div>
          </div>
        </div>,
        { router: false },
      );

      const scrollInner = screen.container
        .querySelector(".mx-scroll-inner")!
        .getBoundingClientRect();
      const convMain = screen.container.querySelector(".mx-conv-main")!.getBoundingClientRect();
      const otherGutter = screen.container
        .querySelector('[data-chat-msg="12"] .mx-gutter')!
        .getBoundingClientRect();
      const ownGutter = screen.container
        .querySelector('[data-chat-msg="145"] .mx-gutter')!
        .getBoundingClientRect();
      const composerShell = screen.container
        .querySelector(".mx-composer-tray > div")!
        .getBoundingClientRect();

      // Wide desktop caps both message lane and composer to --chat-content-max-width (736px) and centers them.
      expect(scrollInner.width).toBeLessThanOrEqual(737);
      expect(Math.abs(composerShell.width - scrollInner.width)).toBeLessThanOrEqual(1);
      expect(
        Math.abs(composerShell.left - convMain.left - (convMain.right - composerShell.right)),
      ).toBeLessThanOrEqual(1);
      expect(Math.abs(composerShell.left - otherGutter.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(composerShell.right - ownGutter.right)).toBeLessThanOrEqual(1);
    }

    // 1b. Standalone wide topic drawer also caps and centers both message lane and composer
    {
      await using screen = await render(
        <div className="mx-root" style={{ width: 1200, height: 600 }}>
          <div className="mx-conv" data-topic-session="true" style={{ width: "100%" }}>
            <aside className="mx-drawer" data-kind="thread">
              <div className="mx-scroll-wrap">
                <div className="mx-scroll">
                  <div className="mx-scroll-inner">
                    <MessageItem
                      space={space}
                      message={message}
                      now={2_000}
                      userName="你"
                      actions={actions}
                      inThread
                      onOpenThread={vi.fn()}
                    />
                    <MessageItem
                      space={space}
                      message={ownMessage}
                      now={2_000}
                      userName="你"
                      actions={actions}
                      inThread
                      onOpenThread={vi.fn()}
                    />
                  </div>
                </div>
              </div>
              <div className="mx-composer-tray">
                <div data-slot="composer-shell" />
              </div>
            </aside>
          </div>
        </div>,
        { router: false },
      );

      const drawerRect = screen.container.querySelector(".mx-drawer")!.getBoundingClientRect();
      const scrollInner = screen.container
        .querySelector(".mx-scroll-inner")!
        .getBoundingClientRect();
      const otherGutter = screen.container
        .querySelector('[data-chat-msg="12"] .mx-gutter')!
        .getBoundingClientRect();
      const ownGutter = screen.container
        .querySelector('[data-chat-msg="145"] .mx-gutter')!
        .getBoundingClientRect();
      const composerShell = screen.container
        .querySelector(".mx-composer-tray > div")!
        .getBoundingClientRect();

      expect(scrollInner.width).toBeLessThanOrEqual(737);
      expect(Math.abs(composerShell.width - scrollInner.width)).toBeLessThanOrEqual(1);
      expect(
        Math.abs(composerShell.left - drawerRect.left - (drawerRect.right - composerShell.right)),
      ).toBeLessThanOrEqual(1);
      expect(Math.abs(composerShell.left - otherGutter.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(composerShell.right - ownGutter.right)).toBeLessThanOrEqual(1);
    }

    // 1c. Ultra-wide pane with inline focus card stays capped at --chat-content-max-width and respects data-chat-width
    {
      const previousChatWidth = document.documentElement.dataset.chatWidth;
      const styleEl = document.createElement("style");
      styleEl.textContent = appStyles;
      document.head.append(styleEl);
      try {
        await using screen = await render(
          <div className="mx-root" style={{ width: 1600, height: 600 }}>
            <div
              className="mx-conv-main"
              data-focus-inline="true"
              style={{ width: 1600, height: 600 }}
            >
              <div className="mx-scroll-wrap">
                <div className="mx-scroll">
                  <div className="mx-scroll-inner">
                    <MessageItem
                      space={space}
                      message={message}
                      now={2_000}
                      userName="你"
                      actions={actions}
                      onOpenThread={vi.fn()}
                    />
                    <MessageItem
                      space={space}
                      message={ownMessage}
                      now={2_000}
                      userName="你"
                      actions={actions}
                      onOpenThread={vi.fn()}
                    />
                  </div>
                </div>
              </div>
              <div className="mx-composer-tray">
                <div data-slot="composer-shell" />
              </div>
            </div>
          </div>,
          { router: false },
        );

        const scrollInner = screen.container
          .querySelector(".mx-scroll-inner")!
          .getBoundingClientRect();
        const otherGutter = screen.container
          .querySelector('[data-chat-msg="12"] .mx-gutter')!
          .getBoundingClientRect();
        const ownGutter = screen.container
          .querySelector('[data-chat-msg="145"] .mx-gutter')!
          .getBoundingClientRect();
        const composerShell = screen.container
          .querySelector(".mx-composer-tray > div")!
          .getBoundingClientRect();

        expect(scrollInner.width).toBeLessThanOrEqual(737);
        expect(Math.abs(composerShell.left - otherGutter.left)).toBeLessThanOrEqual(1);
        expect(Math.abs(composerShell.right - ownGutter.right)).toBeLessThanOrEqual(1);

        // Switching to wide chat width expands both lane and composer together while keeping avatar alignment
        document.documentElement.dataset.chatWidth = "wide";
        const wideShell = screen.container
          .querySelector(".mx-composer-tray > div")!
          .getBoundingClientRect();
        const wideOtherGutter = screen.container
          .querySelector('[data-chat-msg="12"] .mx-gutter')!
          .getBoundingClientRect();
        const wideOwnGutter = screen.container
          .querySelector('[data-chat-msg="145"] .mx-gutter')!
          .getBoundingClientRect();

        expect(wideShell.width).toBeGreaterThan(1000);
        expect(wideShell.width).toBeLessThanOrEqual(1153);
        expect(Math.abs(wideShell.left - wideOtherGutter.left)).toBeLessThanOrEqual(1);
        expect(Math.abs(wideShell.right - wideOwnGutter.right)).toBeLessThanOrEqual(1);

        // Switching to full chat width fills the available space left of the inline focus card
        document.documentElement.dataset.chatWidth = "full";
        const fullShell = screen.container
          .querySelector(".mx-composer-tray > div")!
          .getBoundingClientRect();
        const fullOtherGutter = screen.container
          .querySelector('[data-chat-msg="12"] .mx-gutter')!
          .getBoundingClientRect();
        const fullOwnGutter = screen.container
          .querySelector('[data-chat-msg="145"] .mx-gutter')!
          .getBoundingClientRect();

        expect(fullShell.width).toBeGreaterThan(1153);
        expect(Math.abs(fullShell.left - fullOtherGutter.left)).toBeLessThanOrEqual(1);
        expect(Math.abs(fullShell.right - fullOwnGutter.right)).toBeLessThanOrEqual(1);
      } finally {
        styleEl.remove();
        if (previousChatWidth === undefined) {
          delete document.documentElement.dataset.chatWidth;
        } else {
          document.documentElement.dataset.chatWidth = previousChatWidth;
        }
      }
    }

    // 2. Narrow desktop thread drawer (<= 600px container, > 767px viewport)
    {
      await using screen = await render(
        <div className="mx-root" style={{ width: 1280, height: 600 }}>
          <aside className="mx-drawer" data-kind="thread" style={{ width: 440, maxWidth: "none" }}>
            <div className="mx-scroll-wrap">
              <div className="mx-scroll">
                <div className="mx-scroll-inner">
                  <MessageItem
                    space={space}
                    message={message}
                    now={2_000}
                    userName="你"
                    actions={actions}
                    onOpenThread={vi.fn()}
                  />
                  <MessageItem
                    space={space}
                    message={ownMessage}
                    now={2_000}
                    userName="你"
                    actions={actions}
                    onOpenThread={vi.fn()}
                  />
                </div>
              </div>
            </div>
            <div className="mx-composer-tray">
              <div data-slot="composer-shell" />
            </div>
          </aside>
        </div>,
        { router: false },
      );

      const otherGutter = screen.container
        .querySelector('[data-chat-msg="12"] .mx-gutter')!
        .getBoundingClientRect();
      const ownGutter = screen.container
        .querySelector('[data-chat-msg="145"] .mx-gutter')!
        .getBoundingClientRect();
      const composerShell = screen.container
        .querySelector(".mx-composer-tray > div")!
        .getBoundingClientRect();

      expect(Math.abs(composerShell.left - otherGutter.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(composerShell.right - ownGutter.right)).toBeLessThanOrEqual(1);
    }

    // 3. Mobile viewport (<= 767px)
    await page.viewport(390, 844);
    {
      await using screen = await render(
        <div className="mx-root" style={{ width: "100%", height: 600 }}>
          <div className="mx-conv-main" style={{ width: "100%", height: "100%" }}>
            <div className="mx-scroll-wrap">
              <div className="mx-scroll">
                <div className="mx-scroll-inner">
                  <MessageItem
                    space={space}
                    message={message}
                    now={2_000}
                    userName="你"
                    actions={actions}
                    onOpenThread={vi.fn()}
                  />
                  <MessageItem
                    space={space}
                    message={ownMessage}
                    now={2_000}
                    userName="你"
                    actions={actions}
                    onOpenThread={vi.fn()}
                  />
                </div>
              </div>
            </div>
            <div className="mx-composer-tray">
              <div data-slot="composer-shell" />
            </div>
          </div>
        </div>,
        { router: false },
      );

      const otherGutter = screen.container
        .querySelector('[data-chat-msg="12"] .mx-gutter')!
        .getBoundingClientRect();
      const ownGutter = screen.container
        .querySelector('[data-chat-msg="145"] .mx-gutter')!
        .getBoundingClientRect();
      const composerShell = screen.container
        .querySelector(".mx-composer-tray > div")!
        .getBoundingClientRect();

      expect(Math.abs(composerShell.left - otherGutter.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(composerShell.right - ownGutter.right)).toBeLessThanOrEqual(1);
    }
  } finally {
    await page.viewport(previousViewport.width, previousViewport.height);
  }
});

it("lets bubbles fill narrow streams and floats hover actions over the top-right corner", async () => {
  const longMessage: MxMessage = {
    seq: 15,
    roomId: "dm-lead",
    by: "lead",
    at: 2_000,
    text: "这是一段足够长的回复内容，在窄面板里不应该为了右侧悬浮操作栏而把气泡挤压得很窄，而是应该占满可用宽度。",
    kind: "answer",
  };
  const actions = makeActions();

  await using screen = await render(
    <div className="mx-root" style={{ width: 420, height: 600 }}>
      <aside className="mx-drawer" data-kind="thread" style={{ width: "100%", maxWidth: "100%" }}>
        <div className="mx-scroll-wrap">
          <div className="mx-scroll">
            <div className="mx-scroll-inner">
              <MessageItem
                space={space}
                message={longMessage}
                now={2_000}
                userName="你"
                actions={actions}
                inThread
                onOpenThread={vi.fn()}
              />
            </div>
          </div>
        </div>
      </aside>
    </div>,
    { router: false },
  );

  const scrollRect = screen.container.querySelector(".mx-scroll")!.getBoundingClientRect();
  const msg = screen.container.querySelector('[data-chat-msg="15"]')!;
  const bodyRect = msg.querySelector(".mx-body")!.getBoundingClientRect();
  const bubbleRect = msg.querySelector(".mx-bubble")!.getBoundingClientRect();
  const actsRect = msg.querySelector(".mx-acts")!.getBoundingClientRect();

  // Bubble uses nearly the full body width instead of reserving 132px for the hover bar.
  expect(bubbleRect.width).toBeGreaterThan(bodyRect.width - 4);
  // Hover bar floats over the top-right corner of the message instead of sitting beside the bubble.
  expect(actsRect.right).toBeLessThanOrEqual(scrollRect.right);
  expect(Math.abs(actsRect.right - bodyRect.right)).toBeLessThanOrEqual(2);
  expect(actsRect.top).toBeLessThan(bubbleRect.top);
});

it("places hover actions beside the outer edge of bubbles in wide streams", async () => {
  const shortMessage: MxMessage = {
    seq: 160,
    roomId: "dm-lead",
    by: "lead",
    at: 1_900,
    text: "好的，有需要随时告诉我。",
    kind: "answer",
  };
  const shortOwnMessage: MxMessage = {
    seq: 161,
    roomId: "dm-lead",
    by: ME,
    at: 1_950,
    text: "你好",
    kind: "text",
  };
  const longMessage: MxMessage = {
    seq: 16,
    roomId: "dm-lead",
    by: "lead",
    at: 2_000,
    text: "这是一段足够长的回复内容，在宽屏主会话里操作栏紧贴气泡右侧外边，不会遮挡气泡正文，也不会溢出滚动容器。这里再补充一些文字，确保在 900px 宽的容器里也会自动换行。",
    kind: "answer",
  };
  const longOwnMessage: MxMessage = {
    seq: 17,
    roomId: "dm-lead",
    by: ME,
    at: 2_100,
    text: "这是自己发送的一段足够长的消息，在宽屏主会话里操作栏紧贴气泡左侧外边，不会遮挡气泡正文或时间戳。这里再补充一些文字，确保在 900px 宽的容器里也会自动换行。",
    kind: "text",
  };
  const actions = makeActions();

  await using screen = await render(
    <div className="mx-root" style={{ width: 900, height: 600 }}>
      <div className="mx-conv-main" style={{ width: "100%", height: "100%" }}>
        <div className="mx-scroll-wrap">
          <div className="mx-scroll">
            <div className="mx-scroll-inner">
              <MessageItem
                space={space}
                message={shortMessage}
                now={2_000}
                userName="你"
                actions={actions}
                onOpenThread={vi.fn()}
              />
              <MessageItem
                space={space}
                message={shortOwnMessage}
                now={2_000}
                userName="你"
                actions={actions}
                onOpenThread={vi.fn()}
              />
              <MessageItem
                space={space}
                message={longMessage}
                now={2_000}
                userName="你"
                actions={actions}
                onOpenThread={vi.fn()}
              />
              <MessageItem
                space={space}
                message={longOwnMessage}
                now={2_100}
                userName="你"
                actions={actions}
                onOpenThread={vi.fn()}
              />
            </div>
          </div>
        </div>
      </div>
    </div>,
    { router: false },
  );

  const scrollRect = screen.container.querySelector(".mx-scroll")!.getBoundingClientRect();
  for (const seq of [160, 16]) {
    const msg = screen.container.querySelector(`[data-chat-msg="${seq}"]`)!;
    const bubbleRect = msg.querySelector(".mx-bubble")!.getBoundingClientRect();
    const actsRect = msg.querySelector(".mx-acts")!.getBoundingClientRect();

    expect(actsRect.left - bubbleRect.right).toBeGreaterThanOrEqual(4);
    expect(actsRect.left - bubbleRect.right).toBeLessThanOrEqual(16);
    expect(actsRect.right).toBeLessThanOrEqual(scrollRect.right);
  }
  for (const seq of [161, 17]) {
    const msg = screen.container.querySelector(`[data-chat-msg="${seq}"]`)!;
    const bubbleRect = msg.querySelector(".mx-bubble")!.getBoundingClientRect();
    const actsRect = msg.querySelector(".mx-acts")!.getBoundingClientRect();

    expect(bubbleRect.left - actsRect.right).toBeGreaterThanOrEqual(4);
    expect(bubbleRect.left - actsRect.right).toBeLessThanOrEqual(16);
    expect(actsRect.left).toBeGreaterThanOrEqual(scrollRect.left);
  }
});

it("keeps narrow thread header clean and puts open-session action in the hover bar", async () => {
  const actions = makeActions();
  const devAssistant: MxAssistant = {
    id: "dev",
    name: "开发助手",
    tagline: "开发",
    canDispatch: false,
    ink: "#f97316",
    shape: "orb",
  };
  const threadSpace: MxSpace = {
    ...space,
    assistants: [assistant, devAssistant],
  };
  const threadMessage: MxMessage = {
    seq: 18,
    roomId: "dm-lead",
    thread: 10,
    by: "dev",
    at: 2_000,
    text: "在极窄抽屉里，头部名称与时间保持简洁，打开会话收进右上角悬浮操作栏。",
    kind: "answer",
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 320, height: 480 }}>
      <aside className="mx-drawer" data-kind="thread" style={{ width: "100%", maxWidth: "100%" }}>
        <div className="mx-scroll-wrap">
          <div className="mx-scroll">
            <div className="mx-scroll-inner">
              <MessageItem
                space={threadSpace}
                message={threadMessage}
                now={2_000}
                userName="你"
                actions={actions}
                inThread
                rootTask={{
                  id: "task-1",
                  roomId: "dm-lead",
                  title: "开发助手",
                  requesterId: "lead",
                  doerId: "dev",
                  brief: "检查 workdir",
                  startedAt: 1_500,
                  status: "done",
                  sessionTitle: "workdir 检查",
                }}
                onOpenThread={vi.fn()}
              />
            </div>
          </div>
        </div>
      </aside>
    </div>,
    { router: false },
  );

  const msg = screen.container.querySelector('[data-chat-msg="18"]')!;
  const nameRect = msg.querySelector(".mx-name")!.getBoundingClientRect();
  const openBtn = screen.getByRole("button", { name: "打开会话" }).element() as HTMLElement;

  expect(nameRect.width).toBeGreaterThanOrEqual(30);
  expect(msg.querySelector(".mx-tag")).toBeNull();
  expect(msg.querySelector(".mx-meta-for")).toBeNull();
  expect(msg.querySelector(".mx-meta .mx-open-session-pill")).toBeNull();
  expect(openBtn.closest(".mx-acts")).not.toBeNull();

  await userEvent.hover(
    screen.getByText("在极窄抽屉里，头部名称与时间保持简洁，打开会话收进右上角悬浮操作栏。"),
  );
  await userEvent.click(openBtn);
  expect(actions.openSession).toHaveBeenCalledWith("task-1");
});

it("opens each bot's own topic session inside a task thread instead of always opening the root task session", async () => {
  const actions = makeActions();
  const devAssistant: MxAssistant = {
    id: "dev",
    name: "开发助手",
    tagline: "开发",
    canDispatch: false,
    ink: "#f97316",
    shape: "orb",
  };
  const qaAssistant: MxAssistant = {
    id: "qa",
    name: "测试助手",
    tagline: "测试",
    canDispatch: false,
    ink: "#10b981",
    shape: "orb",
  };
  const rootTask = {
    id: "task-1",
    roomId: "dm-lead",
    title: "制作新年快乐网页",
    requesterId: "lead",
    doerId: "dev",
    brief: "制作新年快乐网页",
    startedAt: 1_500,
    status: "done" as const,
    sessionTitle: "制作新年快乐网页",
  };
  const devReply: MxMessage = {
    seq: 20,
    roomId: "dm-lead",
    thread: 10,
    by: "dev",
    at: 2_000,
    text: "网页已完成。",
    kind: "answer",
  };
  const leadReply: MxMessage = {
    seq: 21,
    roomId: "dm-lead",
    thread: 10,
    by: "lead",
    at: 2_100,
    text: "主管在这里补充一下。",
    kind: "answer",
  };
  const qaReplyNoTopicBinding: MxMessage = {
    seq: 22,
    roomId: "dm-lead",
    thread: 10,
    by: "qa",
    at: 2_200,
    text: "测试助手尚未建立话题绑定。",
    kind: "answer",
  };
  const threadSpace: MxSpace = {
    ...space,
    assistants: [assistant, devAssistant, qaAssistant],
    messages: [devReply, leadReply, qaReplyNoTopicBinding],
    bindings: [
      { roomId: "dm-lead", assistantId: "lead", threadId: "bot:dm-lead:lead" },
      { roomId: "dm-lead", assistantId: "lead", thread: 10, threadId: "bot:dm-lead:lead:t10" },
      { roomId: "dm-lead", assistantId: "qa", threadId: "bot:dm-lead:qa" },
    ],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 680 }}>
      <div
        className="mx-scroll-inner"
        style={{ display: "flex", flexDirection: "column", gap: 36 }}
      >
        <MessageItem
          space={threadSpace}
          message={devReply}
          now={2_500}
          userName="你"
          actions={actions}
          inThread
          rootTask={rootTask}
          onOpenThread={vi.fn()}
        />
        <MessageItem
          space={threadSpace}
          message={leadReply}
          now={2_500}
          userName="你"
          actions={actions}
          inThread
          rootTask={rootTask}
          onOpenThread={vi.fn()}
        />
        <MessageItem
          space={threadSpace}
          message={qaReplyNoTopicBinding}
          now={2_500}
          userName="你"
          actions={actions}
          inThread
          rootTask={rootTask}
          onOpenThread={vi.fn()}
        />
      </div>
    </div>,
    { router: false },
  );

  // Task doer opens the root task session.
  const devMsg = screen.container.querySelector('[data-chat-msg="20"]')!;
  const devOpenBtn = devMsg.querySelector('button[aria-label="打开会话"]') as HTMLElement;
  await userEvent.hover(screen.getByText("网页已完成。"));
  await userEvent.click(devOpenBtn);
  expect(actions.openSession).toHaveBeenCalledExactlyOnceWith("task-1");
  expect(actions.openThreadSession).not.toHaveBeenCalled();

  // Guest bot (lead) opens its own topic binding session, not the root task session or DM main session.
  const leadMsg = screen.container.querySelector('[data-chat-msg="21"]')!;
  const leadOpenBtn = leadMsg.querySelector('button[aria-label="打开会话"]') as HTMLElement;
  await userEvent.hover(screen.getByText("主管在这里补充一下。"));
  await userEvent.click(leadOpenBtn);
  expect(actions.openSession).toHaveBeenCalledTimes(1);
  expect(actions.openThreadSession).toHaveBeenCalledExactlyOnceWith("bot:dm-lead:lead:t10", "主管");

  // Guest bot without a topic binding does not fall back to the main-channel binding or root task session.
  const qaMsg = screen.container.querySelector('[data-chat-msg="22"]')!;
  expect(qaMsg.querySelector('button[aria-label="打开会话"]')).toBeNull();
});

it("renders aggregated stall digest messages as a single interactive card", async () => {
  const actions = makeActions();
  const digestMessage: MxMessage = {
    seq: 30,
    roomId: "dm-lead",
    by: "lead",
    at: 2_000,
    text: "【停顿提醒】以下 2 项事项需要留意",
    kind: "text",
    digest: {
      kind: "stall",
      title: "停顿提醒",
      summary: "有 2 项事项等待处理",
      items: [
        {
          title: "命令确认：df -h",
          detail: "小主 等待确认",
          meta: "已等 2 小时",
          tone: "warn",
          assistantId: "lead",
          channelId: "dm-lead",
          seq: 12,
        },
        {
          title: "发布评审",
          detail: "任务等你拍板",
          meta: "已等 3 小时",
          tone: "warn",
          channelId: "dm-lead",
        },
      ],
    },
  };

  await using screen = await render(
    <MessageItem
      space={space}
      message={digestMessage}
      now={2_000}
      userName="你"
      actions={actions}
      onOpenThread={vi.fn()}
    />,
    { router: false },
  );

  expect(screen.container.querySelector(".mx-digest")).not.toBeNull();
  expect(screen.container.querySelector(".mx-bubble")).toBeNull();
  expect(screen.getByText("停顿提醒")).toBeTruthy();
  expect(screen.getByText("2 项")).toBeTruthy();
  expect(screen.getByText("命令确认：df -h")).toBeTruthy();

  await userEvent.click(screen.getByRole("button", { name: /命令确认：df -h/ }));
  expect(actions.openRoom).toHaveBeenCalledWith("dm-lead");
});

it("renders left-rail daily briefing with inline prose, folded auto-closed/low groups, and hover actions", async () => {
  const actDigestItem = vi.fn();
  const actions = { ...makeActions(), actDigestItem };
  const briefingMessage: MxMessage = {
    seq: 31,
    roomId: "dm-lead",
    by: "lead",
    at: 2_000,
    text: "【每日简报】",
    kind: "text",
    digest: {
      kind: "briefing",
      title: "每日简报",
      summary: "1 项需接手 · 1 项已自动收尾 · 1 项低优",
      items: [
        {
          id: "choice:1",
          title: "生产库迁移授权",
          meta: "已等 28 分钟",
          detail: "等待确认是否执行迁移脚本",
          reason: "涉及生产库变更，需你授权",
          tier: "needs_you",
          approval: true,
          status: "open",
          tone: "warn",
          channelId: "dm-lead",
        },
        {
          id: "inbox:2",
          title: "创建简单的 Hello 网页",
          meta: "已交付",
          reason: "任务已完整交付且无待决问题，自动归档收尾",
          tier: "auto_closed",
          status: "auto_closed",
          tone: "info",
          channelId: "dm-lead",
        },
        {
          id: "note:3",
          title: "夜间定时备份已完成",
          meta: "免打扰",
          reason: "免打扰期间记录的知会信息，默认折叠",
          tier: "low",
          status: "open",
          tone: "info",
        },
      ],
    },
  };

  await using screen = await render(
    <MessageItem
      space={space}
      message={briefingMessage}
      now={2_000}
      userName="你"
      actions={actions}
      onOpenThread={vi.fn()}
    />,
    { router: false },
  );

  // Urgent band renders inline prose directly without needing click-to-expand;
  // auto-closed & low items are folded in footer by default.
  expect(screen.getByText("阻断")).toBeTruthy();
  expect(screen.getByText("生产库迁移授权")).toBeTruthy();
  expect(screen.getByText(/等待确认是否执行迁移脚本/)).toBeTruthy();
  expect(screen.getByText(/涉及生产库变更，需你授权/)).toBeTruthy();
  expect(screen.getByText(/1 项 Agent 已自动收尾/)).toBeTruthy();
  expect(screen.getByText("1 项低优与知会")).toBeTruthy();
  expect(screen.getByText("创建简单的 Hello 网页").query()).toBeNull();
  expect(screen.getByText("夜间定时备份已完成").query()).toBeNull();

  // Trigger inline done action
  const doneBtn = screen.getByRole("button", { name: "收尾" }).first();
  await userEvent.click(doneBtn);
  expect(actDigestItem).toHaveBeenCalledWith("dm-lead", 31, "choice:1", "done", undefined);

  // Expand auto-closed group and trigger reopen_auto
  await userEvent.click(screen.getByText(/1 项 Agent 已自动收尾/));
  expect(screen.getByText("创建简单的 Hello 网页")).toBeTruthy();
  expect(screen.getByText(/任务已完整交付且无待决问题，自动归档收尾/)).toBeTruthy();
  const reopenBtn = screen.getByRole("button", { name: "撤回收尾" }).first();
  await userEvent.click(reopenBtn);
  expect(actDigestItem).toHaveBeenCalledWith("dm-lead", 31, "inbox:2", "reopen_auto", undefined);
});

it("stacks daily briefing section labels above their items on desktop", async () => {
  const actions = { ...makeActions(), actDigestItem: vi.fn() };
  const briefingMessage: MxMessage = {
    seq: 34,
    roomId: "dm-lead",
    by: "lead",
    at: 2_000,
    text: "【每日简报】",
    kind: "text",
    digest: {
      kind: "briefing",
      title: "每日简报",
      summary: "1 项需接手",
      items: [
        {
          id: "inbox:1",
          title: "制作情人节网页",
          meta: "停留 3 天 10 小时",
          detail: "情人节网页已完成",
          tier: "needs_you",
          status: "open",
          tone: "warn",
          channelId: "dm-lead",
        },
      ],
    },
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 960 }}>
      <style>{appStyles}</style>
      <div className="mx-scroll-inner">
        <MessageItem
          space={space}
          message={briefingMessage}
          now={2_000}
          userName="你"
          actions={actions}
          onOpenThread={vi.fn()}
        />
      </div>
    </div>,
    { router: false },
  );

  const railEl = screen.container.querySelector<HTMLElement>(".mx-brief-rail")!;
  const itemsEl = screen.container.querySelector<HTMLElement>(".mx-brief-band-items")!;
  const railRect = railEl.getBoundingClientRect();
  const itemsRect = itemsEl.getBoundingClientRect();

  expect(getComputedStyle(railEl).flexDirection).toBe("row");
  expect(itemsRect.top).toBeGreaterThanOrEqual(railRect.bottom);
  expect(Math.abs(itemsRect.left - railRect.left)).toBeLessThanOrEqual(2);
});

it("collapses a fully handled daily briefing into a single expandable line", async () => {
  const actions = { ...makeActions(), actDigestItem: vi.fn() };
  const settledBriefing: MxMessage = {
    seq: 32,
    roomId: "dm-lead",
    by: "lead",
    at: 2_000,
    text: "【每日简报】",
    kind: "text",
    digest: {
      kind: "briefing",
      title: "每日简报",
      summary: "1 项需接手 · 1 项已自动收尾",
      items: [
        {
          id: "choice:1",
          title: "审阅岛屿书房网页代码",
          meta: "待拍板",
          tier: "needs_you",
          status: "done",
          tone: "warn",
          channelId: "dm-lead",
        },
        {
          id: "inbox:2",
          title: "创建简单的 Hello 网页",
          meta: "已交付",
          tier: "auto_closed",
          status: "auto_closed",
          tone: "info",
          channelId: "dm-lead",
        },
      ],
    },
  };

  await using screen = await render(
    <MessageItem
      space={space}
      message={settledBriefing}
      now={2_000}
      userName="你"
      actions={actions}
      onOpenThread={vi.fn()}
    />,
    { router: false },
  );

  const section = screen.container.querySelector(".mx-digest");
  expect(section?.hasAttribute("data-settled")).toBe(true);
  expect(section?.hasAttribute("data-open")).toBe(false);
  expect(screen.container.querySelector(".mx-brief-body")).toBeNull();
  expect(screen.getByText("已全部处理 · 1 项自动收尾")).toBeTruthy();
  expect(screen.getByText(/1 项 Agent 已自动收尾/).query()).toBeNull();

  // Click header to expand details
  await userEvent.click(screen.getByRole("button", { name: /每日简报/ }));
  expect(section?.hasAttribute("data-open")).toBe(true);
  expect(screen.container.querySelector(".mx-brief-body")).not.toBeNull();
  expect(screen.getByText(/1 项 Agent 已自动收尾/)).toBeTruthy();
  expect(screen.getByText("1 项已处理")).toBeTruthy();
  expect(screen.getByText("暂无需要你立即接手的事项").query()).toBeNull();

  // Click header again to collapse back to one line
  await userEvent.click(screen.getByRole("button", { name: /每日简报/ }));
  expect(section?.hasAttribute("data-open")).toBe(false);
  expect(screen.container.querySelector(".mx-brief-body")).toBeNull();
});

it("renders fileRefs on task-report and answer bubbles", async () => {
  const actions = makeActions();
  const reportMessage: MxMessage = {
    seq: 40,
    roomId: "dm-lead",
    by: "lead",
    at: 2_000,
    text: "网页已制作完成。",
    kind: "report",
    fileRefs: [{ path: "/tmp/lead/happy-birthday-page/index.html", name: "index.html" }],
  };

  await using screen = await render(
    <MessageItem
      space={space}
      message={reportMessage}
      now={2_000}
      userName="你"
      actions={actions}
      onOpenThread={vi.fn()}
    />,
    { router: false },
  );

  expect(screen.container.querySelector(".mx-msg-files")).not.toBeNull();
  expect(screen.getByText("index.html")).toBeTruthy();
});

it("offers steering a queued topic reply into the active session and renders steered indicator", async () => {
  const steerTurn = vi.fn();
  const request: MxMessage = {
    seq: 13,
    thread: 8,
    roomId: room.id,
    by: ME,
    at: 1_000,
    text: "再核对一遍",
    kind: "text",
  };
  const reply: MxMessage = {
    ...message,
    seq: 14,
    thread: 8,
    replyTo: request.seq,
    state: "working",
    queued: true,
    text: "",
  };
  const steeredRequest: MxMessage = {
    seq: 15,
    thread: 8,
    roomId: room.id,
    by: ME,
    at: 1_100,
    text: "直接插进会话",
    kind: "text",
    joinedInto: 9,
  };
  const actions = { ...makeActions(), steerTurn };
  await using screen = await render(
    <div className="mx-root" style={{ width: 680 }}>
      <style>{appStyles}</style>
      <div className="mx-scroll-inner">
        <MessageItem
          space={{ ...space, messages: [request, reply, steeredRequest] }}
          message={reply}
          now={1_000}
          userName="你"
          actions={actions}
          inThread
          onOpenThread={vi.fn()}
        />
        <MessageItem
          space={{ ...space, messages: [request, reply, steeredRequest] }}
          message={steeredRequest}
          now={1_100}
          userName="你"
          actions={actions}
          inThread
          onOpenThread={vi.fn()}
        />
      </div>
    </div>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Steer into session", exact: true }));
  expect(steerTurn).toHaveBeenCalledWith(room.id, reply.seq);
  await expect.element(screen.getByText("Steered into session")).toBeVisible();
});

it("opens the quote-chain root topic when clicking a quote bar, and hides reply button on topic messages", async () => {
  const root: MxMessage = {
    seq: 1,
    roomId: room.id,
    by: ME,
    at: 1_000,
    text: "请先创建文件",
    kind: "text",
  };
  const mid: MxMessage = {
    seq: 2,
    roomId: room.id,
    by: "lead",
    at: 1_100,
    text: "已创建完成",
    kind: "answer",
    replyTo: 1,
  };
  const leaf: MxMessage = {
    seq: 3,
    roomId: room.id,
    by: "lead",
    at: 1_200,
    text: "测试已接手",
    kind: "answer",
    replyTo: 2,
  };
  const topicReply: MxMessage = {
    seq: 4,
    roomId: room.id,
    by: ME,
    at: 1_300,
    text: "话题内追问",
    kind: "text",
    thread: 1,
  };
  const openQuoteChain = vi.fn();
  const actions = { ...makeActions(), openQuoteChain };
  const fullSpace: MxSpace = { ...space, messages: [root, mid, leaf, topicReply] };

  await using screen = await render(
    <div className="mx-root" style={{ width: 680 }}>
      <MessageItem
        space={fullSpace}
        message={leaf}
        now={2_000}
        userName="你"
        actions={actions}
        onOpenThread={vi.fn()}
      />
      <MessageItem
        space={fullSpace}
        message={root}
        now={2_000}
        userName="你"
        actions={actions}
        onOpenThread={vi.fn()}
      />
    </div>,
    { router: false },
  );

  const quoteBtn = screen.container.querySelector(".mx-quote-btn");
  expect(quoteBtn).not.toBeNull();
  await userEvent.click(quoteBtn!);
  expect(openQuoteChain).toHaveBeenCalledExactlyOnceWith(room.id, root.seq);

  // `root` already has a topic reply (`seq: 4`), so it should not show a quote/reply button,
  // whereas `leaf` (no topic replies yet) still shows its quote/reply button.
  const replyButtons = screen.container.querySelectorAll('button[aria-label="回复"]');
  expect(replyButtons.length).toBe(1);
});

it("places the task report topic link below the bubble instead of inside it", async () => {
  const onOpenThread = vi.fn();
  const reportMessage: MxMessage = {
    seq: 20,
    roomId: room.id,
    by: assistant.id,
    at: 2_000,
    text: "收到，可以尝试派活；开发助手通常能读代码、修改实现、补充测试并验证结果。",
    kind: "report",
    task: {
      id: "task-20",
      title: "核对派活流程",
      brief: "核对派活流程",
      requesterId: assistant.id,
      doerId: assistant.id,
      roomId: room.id,
      recordSeq: 12,
      status: "done",
      startedAt: 1_500,
    },
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 680 }}>
      <MessageItem
        space={{ ...space, messages: [reportMessage] }}
        message={reportMessage}
        now={3_000}
        userName="你"
        actions={makeActions()}
        threadActive
        onOpenThread={onOpenThread}
      />
    </div>,
    { router: false },
  );

  const bubble = screen.container.querySelector(".mx-bubble");
  const topicChip = screen.container.querySelector<HTMLButtonElement>(".mx-topic-chip");
  expect(bubble).not.toBeNull();
  expect(topicChip).not.toBeNull();
  expect(bubble!.contains(topicChip)).toBe(false);
  expect(topicChip!.getAttribute("data-active")).toBe("true");

  await userEvent.click(topicChip!);
  expect(onOpenThread).toHaveBeenCalledExactlyOnceWith(12);
});

it("vertically aligns mention pills with surrounding message text", async () => {
  const mentionMessage: MxMessage = {
    seq: 21,
    roomId: room.id,
    by: ME,
    at: 2_000,
    text: "@主管 你能 @其他助手干活吗 ？ @会话[调试] @话题[对齐] @文件[/tmp/demo.ts]",
    kind: "text",
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 960 }}>
      <style>{appStyles}</style>
      <div className="mx-scroll-inner">
        <MessageItem
          space={{ ...space, messages: [mentionMessage] }}
          environmentId={EnvironmentId.make("env-local")}
          message={mentionMessage}
          now={3_000}
          userName="你"
          actions={makeActions()}
          onOpenThread={vi.fn()}
        />
      </div>
    </div>,
    { router: false },
  );

  const textContainer = screen.container.querySelector<HTMLElement>(".mx-text");
  expect(textContainer).not.toBeNull();

  const textNodes = Array.from(textContainer!.childNodes).filter(
    (node): node is Text =>
      node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "",
  );
  expect(textNodes.length).toBeGreaterThan(0);

  const textRange = document.createRange();
  textRange.selectNodeContents(textNodes[0]!);
  const textRect = textRange.getBoundingClientRect();
  const textCenterY = (textRect.top + textRect.bottom) / 2;

  const pills = Array.from(textContainer!.querySelectorAll<HTMLElement>(".mx-mention"));
  expect(pills.length).toBe(5);
  expect(pills.at(-1)?.tagName).toBe("BUTTON");

  for (const pill of pills) {
    const pillRect = pill.getBoundingClientRect();
    const pillCenterY = (pillRect.top + pillRect.bottom) / 2;
    const label = pill.querySelector<HTMLElement>(".mx-mention-pill-label")!;
    const labelRange = document.createRange();
    labelRange.selectNodeContents(label);
    const labelRect = labelRange.getBoundingClientRect();
    const labelCenterY = (labelRect.top + labelRect.bottom) / 2;

    expect(
      Math.abs(pillCenterY - textCenterY),
      `pill ${pill.dataset.kind} (${label.textContent}) centerY=${pillCenterY} vs textCenterY=${textCenterY}`,
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(labelCenterY - textCenterY),
      `label ${pill.dataset.kind} (${label.textContent}) centerY=${labelCenterY} vs textCenterY=${textCenterY}`,
    ).toBeLessThanOrEqual(1);
  }
});

it("highlights @我 inline inside assistant markdown replies without tinting the bubble", async () => {
  const normalMessage: MxMessage = {
    seq: 21,
    roomId: room.id,
    by: assistant.id,
    at: 2_000,
    text: "普通回复消息。",
    kind: "text",
  };
  const alertMessage: MxMessage = {
    seq: 22,
    roomId: room.id,
    by: assistant.id,
    at: 2_500,
    text: "@我 请审批发布到生产环境，示例 `@我` 保持代码样式。",
    kind: "text",
    mentions: ["user"],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 680 }}>
      <style>{appStyles}</style>
      <MessageItem
        space={{ ...space, messages: [normalMessage, alertMessage] }}
        message={normalMessage}
        now={3_000}
        userName="你"
        actions={makeActions()}
        onOpenThread={vi.fn()}
      />
      <MessageItem
        space={{ ...space, messages: [normalMessage, alertMessage] }}
        message={alertMessage}
        now={3_000}
        userName="你"
        actions={makeActions()}
        onOpenThread={vi.fn()}
      />
    </div>,
    { router: false },
  );

  const normalBubble = screen.container.querySelector<HTMLElement>(
    '[data-chat-msg="21"] .mx-bubble',
  );
  const msgEl = screen.container.querySelector<HTMLElement>('[data-chat-msg="22"]');
  const bubbleEl = screen.container.querySelector<HTMLElement>('[data-chat-msg="22"] .mx-bubble');
  expect(msgEl?.hasAttribute("data-mention-me")).toBe(true);
  expect(bubbleEl?.hasAttribute("data-mention-me")).toBe(true);

  const normalStyle = getComputedStyle(normalBubble!);
  const mentionStyle = getComputedStyle(bubbleEl!);
  expect(mentionStyle.backgroundColor).toBe(normalStyle.backgroundColor);
  expect(mentionStyle.borderLeftWidth).toBe("0px");

  const userPills = screen.container.querySelectorAll('.mx-mention[data-kind="user"]');
  expect(userPills).toHaveLength(1);
  expect(userPills[0]?.textContent).toBe("@我");
  expect(screen.container.querySelector("code")?.textContent).toBe("@我");
});

it("shows the mobile bottom action bar instead of long-press and opens the sheet from more", async () => {
  const previousViewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(390, 844);
  try {
    using _timers = fakeTimers();
    const actions = makeActions();
    await using screen = await render(
      <div className="mx-root" data-mobile-layout="true" style={{ width: 390 }}>
        <style>{appStyles}</style>
        <div className="mx-scroll-inner">
          <MessageItem
            space={space}
            message={message}
            now={2_000}
            userName="你"
            actions={actions}
            onOpenThread={vi.fn()}
          />
        </div>
      </div>,
      { router: false },
    );

    const msgEl = screen.container.querySelector<HTMLElement>(".mx-msg")!;
    const hoverBar = screen.container.querySelector<HTMLElement>(".mx-acts")!;
    const mobileBar = screen.container.querySelector<HTMLElement>(".mx-mobile-acts")!;
    expect(getComputedStyle(hoverBar).display).toBe("none");
    expect(getComputedStyle(mobileBar).display).toBe("flex");

    // Touch long-press stays free for native text selection instead of opening the sheet.
    msgEl.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        pointerId: 1,
        pointerType: "touch",
        clientX: 120,
        clientY: 120,
      }),
    );
    await act(() => vi.advanceTimersByTime(560));
    await expect.element(page.getByRole("button", { name: "复制文字" })).not.toBeInTheDocument();

    const replyBtn = screen.getByRole("button", { name: "回复消息" });
    await expect.element(replyBtn).toBeVisible();
    await userEvent.click(replyBtn);
    expect(actions.replyTo).toHaveBeenCalledWith(room.id, message.seq);

    const moreBtn = screen.getByRole("button", { name: "更多操作" });
    await userEvent.click(moreBtn);

    const likeButton = page.getByRole("button", { name: "赞" });
    await expect.element(likeButton).not.toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: "复制文字" })).toBeVisible();
  } finally {
    await page.viewport(previousViewport.width, previousViewport.height);
  }
});

it("aligns the topic chip and mobile bottom action bar on the same row without overlap", async () => {
  const previousViewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(390, 844);
  try {
    const reportMessage: MxMessage = {
      seq: 12,
      roomId: room.id,
      by: "dev",
      at: 2_000,
      text: "已经拆成独立任务去跑移动端改动了。",
      kind: "report",
      task: {
        id: "task-1",
        roomId: room.id,
        recordSeq: 12,
        title: "优化移动端消息操作入口与话题链接对齐",
        brief: "优化移动端消息操作入口与话题链接对齐",
        requesterId: assistant.id,
        doerId: assistant.id,
        status: "done",
        startedAt: 1_000,
      },
    };
    const onOpenThread = vi.fn();
    await using screen = await render(
      <div className="mx-root" data-mobile-layout="true" style={{ width: 390 }}>
        <style>{appStyles}</style>
        <div className="mx-scroll-inner">
          <MessageItem
            space={{ ...space, messages: [reportMessage] }}
            message={reportMessage}
            now={2_000}
            userName="你"
            actions={makeActions()}
            onOpenThread={onOpenThread}
          />
        </div>
      </div>,
      { router: false },
    );

    const bubble = screen.container.querySelector<HTMLElement>(".mx-bubble")!;
    const topicChip = screen.container.querySelector<HTMLButtonElement>(".mx-topic-chip")!;
    const mobileBar = screen.container.querySelector<HTMLElement>(".mx-mobile-acts")!;
    expect(bubble.contains(topicChip)).toBe(false);

    const chipRect = topicChip.getBoundingClientRect();
    const barRect = mobileBar.getBoundingClientRect();
    expect(Math.abs(chipRect.top - barRect.top)).toBeLessThan(10);
    expect(chipRect.right).toBeLessThanOrEqual(barRect.left + 1);

    await userEvent.click(topicChip);
    expect(onOpenThread).toHaveBeenCalledExactlyOnceWith(12);
  } finally {
    await page.viewport(previousViewport.width, previousViewport.height);
  }
});

it("adapts digest cards to mobile viewports with full width, stacked header, and touch-friendly rows", async () => {
  const previousViewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(390, 844);
  try {
    const actDigestItem = vi.fn();
    const actions = { ...makeActions(), actDigestItem };
    const briefingMessage: MxMessage = {
      seq: 33,
      roomId: "dm-lead",
      by: "lead",
      at: 2_000,
      text: "【每日简报】",
      kind: "text",
      digest: {
        kind: "briefing",
        title: "每日简报",
        summary: "1 项需接手 · 1 项自动收尾",
        items: [
          {
            id: "choice:1",
            title: "生产库迁移授权：升级主库索引并切换线上只读流量",
            meta: "已等 28 分钟",
            detail: "等待确认是否执行迁移脚本",
            reason: "涉及生产库变更，需你授权",
            tier: "needs_you",
            approval: true,
            status: "open",
            tone: "warn",
            channelId: "dm-lead",
          },
          {
            id: "inbox:2",
            title: "制作新年快乐网页",
            meta: "已交付",
            tier: "needs_you",
            status: "done",
            tone: "info",
            channelId: "dm-lead",
          },
        ],
      },
    };

    await using screen = await render(
      <div className="mx-root" data-mobile-layout="true" style={{ width: 390 }}>
        <style>{appStyles}</style>
        <div className="mx-scroll-inner">
          <MessageItem
            space={space}
            message={briefingMessage}
            now={2_000}
            userName="你"
            actions={actions}
            onOpenThread={vi.fn()}
          />
        </div>
      </div>,
      { router: false },
    );

    const bodyEl = screen.container.querySelector<HTMLElement>(".mx-body")!;
    const cardEl = screen.container.querySelector<HTMLElement>(".mx-digest")!;
    const headEl = screen.container.querySelector<HTMLElement>(".mx-brief-head")!;
    const railEl = screen.container.querySelector<HTMLElement>(".mx-brief-rail")!;
    const actionsEl = screen.container.querySelector<HTMLElement>(".mx-brief-actions")!;
    const doneBtn = screen.container.querySelector<HTMLElement>(
      '.mx-brief-act[data-primary="true"]',
    )!;

    expect(
      Math.abs(cardEl.getBoundingClientRect().width - bodyEl.getBoundingClientRect().width),
    ).toBeLessThanOrEqual(2);
    expect(getComputedStyle(headEl).flexDirection).toBe("column");
    expect(getComputedStyle(railEl).flexDirection).toBe("row");
    expect(getComputedStyle(actionsEl).opacity).toBe("1");
    expect(doneBtn.getBoundingClientRect().height).toBeGreaterThanOrEqual(32);
  } finally {
    await page.viewport(previousViewport.width, previousViewport.height);
  }
});

it("docks dispatched assistant thread entry inside a working live bubble and supports expanding and stopping", async () => {
  const stopTurn = vi.fn();
  const onOpenThread = vi.fn();
  const devAssistant = {
    ...assistant,
    id: "dev",
    name: "开发助手",
    color: "#f97316",
  };
  const userRequest: MxMessage = {
    seq: 20,
    roomId: room.id,
    by: ME,
    at: 1_000,
    text: "请你帮我让开发助手写一个新年快乐的网页。",
    kind: "text",
  };
  const liveLead: MxMessage = {
    seq: 21,
    roomId: room.id,
    by: assistant.id,
    at: 1_100,
    replyTo: userRequest.seq,
    text: "",
    kind: "answer",
    state: "working",
    trail: [{ k: "tool", target: "chat_start_task" }],
  };
  const dispatchedPrompt: MxMessage = {
    seq: 22,
    thread: liveLead.seq,
    roomId: room.id,
    by: assistant.id,
    at: 1_200,
    text: "开发助手：请创建新年快乐主题网页。",
    kind: "text",
    task: {
      id: "task-dev-1",
      title: "制作新年快乐网页",
      brief: "请创建新年快乐主题网页。",
      roomId: room.id,
      requesterId: assistant.id,
      doerId: devAssistant.id,
      status: "running",
      startedAt: 1_200,
    },
  };
  const devWorking: MxMessage = {
    seq: 23,
    thread: liveLead.seq,
    roomId: room.id,
    by: devAssistant.id,
    at: 1_300,
    text: "",
    kind: "answer",
    state: "working",
  };
  const liveSpace: MxSpace = {
    ...space,
    assistants: [...space.assistants, devAssistant],
    messages: [userRequest, liveLead, dispatchedPrompt, devWorking],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 680 }}>
      <style>{appStyles}</style>
      <div className="mx-scroll-inner">
        <MessageItem
          space={liveSpace}
          message={liveLead}
          now={5_000}
          userName="你"
          actions={{ ...makeActions(), stopTurn }}
          onOpenThread={onOpenThread}
        />
      </div>
    </div>,
    { router: false },
  );

  const liveBubble = screen.container.querySelector<HTMLElement>('.mx-bubble[data-kind="live"]')!;
  expect(liveBubble).not.toBeNull();
  expect(liveBubble.dataset.hasThread).toBe("true");
  expect(liveBubble.querySelector<HTMLElement>(".mx-live-icon")?.dataset.action).toBe("dispatch");
  expect(liveBubble.querySelector(".mx-live-text")?.textContent).toBe(
    "已派发给 开发助手，等待结果",
  );

  const dockedEntry = liveBubble.querySelector<HTMLElement>(".mx-thread[data-docked]");
  expect(dockedEntry).not.toBeNull();
  expect(screen.container.querySelectorAll(".mx-thread")).toHaveLength(1);
  expect(dockedEntry!.textContent).toContain("开发助手 工作中");

  await userEvent.click(dockedEntry!);
  expect(onOpenThread).toHaveBeenCalledWith(liveLead.seq);

  const liveHead = liveBubble.querySelector<HTMLElement>(".mx-live-head")!;
  await userEvent.click(liveHead);
  expect(liveBubble.dataset.open).toBe("true");
  expect(liveBubble.querySelector(".mx-work-body")).not.toBeNull();

  const stopButton = liveBubble.querySelector<HTMLElement>(".mx-live-stop")!;
  await userEvent.click(stopButton);
  expect(stopTurn).toHaveBeenCalledWith(room.id, liveLead.seq);
});

it("shows active reply status instead of done on the docked topic card when another assistant is replying", async () => {
  const lead = { ...assistant, id: "lead", name: "主管" };
  const dev = { ...assistant, id: "dev", name: "开发助手" };
  const room = {
    id: "c-topic-sync",
    kind: "channel" as const,
    title: "全栈开发实践",
    members: [ME, lead.id, dev.id],
    autoReplyAssistantId: lead.id,
    lastAt: 5_000,
    unread: 0,
  };
  const root: MxMessage = {
    seq: 1,
    roomId: room.id,
    by: lead.id,
    at: 1_000,
    text: "已派开发助手录制演示。",
    kind: "answer",
  };
  const doneTaskMsg: MxMessage = {
    seq: 2,
    roomId: room.id,
    by: dev.id,
    at: 2_000,
    text: "环境就绪，请补登账号。",
    kind: "dispatch",
    thread: 1,
    task: {
      id: "t-done-topic",
      title: "录制 E2E 演示",
      requesterId: lead.id,
      doerId: dev.id,
      roomId: room.id,
      status: "done",
      archived: true,
      brief: "录制操作演示",
      startedAt: 1_000,
      endedAt: 2_000,
      recordSeq: 1,
    },
  };
  const workingReply: MxMessage = {
    seq: 3,
    roomId: room.id,
    by: lead.id,
    at: 3_000,
    text: "",
    kind: "answer",
    thread: 1,
    state: "working",
  };
  const topicSpace: MxSpace = {
    assistants: [lead, dev],
    rooms: [room],
    messages: [root, doneTaskMsg, workingReply],
    now: 4_000,
  };

  await using screen = await render(
    <div className="mx-root">
      <div className="mx-scroll-inner">
        <MessageItem
          space={topicSpace}
          message={root}
          now={4_000}
          userName="你"
          actions={makeActions()}
          onOpenThread={vi.fn()}
        />
      </div>
    </div>,
    { router: false },
  );

  const entry = screen.container.querySelector<HTMLElement>(".mx-thread");
  expect(entry).not.toBeNull();
  expect(entry!.dataset.working).toBe("true");
  expect(entry!.textContent).toContain("主管 工作中");
  expect(entry!.textContent).not.toContain("已完成");
});

it("renders semantic live action icons matching each assistant behavior", async () => {
  const cases: ReadonlyArray<{
    readonly seq: number;
    readonly msg: Partial<MxMessage>;
    readonly expectedAction: string;
    readonly expectedText: string;
  }> = [
    {
      seq: 30,
      msg: { state: "working" },
      expectedAction: "think",
      expectedText: "正在思考…",
    },
    {
      seq: 31,
      msg: { state: "working", trail: [{ k: "read", target: "MessageItem.tsx" }] },
      expectedAction: "read",
      expectedText: "在读 MessageItem.tsx",
    },
    {
      seq: 32,
      msg: { state: "working", trail: [{ k: "edit", target: "messenger.css" }] },
      expectedAction: "edit",
      expectedText: "在改 messenger.css",
    },
    {
      seq: 33,
      msg: { state: "working", trail: [{ k: "test" }] },
      expectedAction: "shell",
      expectedText: "在运行测试",
    },
    {
      seq: 34,
      msg: { state: "working", waiting: true },
      expectedAction: "wait",
      expectedText: "等你回答",
    },
  ];
  const messages: MxMessage[] = cases.map((item) => ({
    seq: item.seq,
    roomId: room.id,
    by: assistant.id,
    at: 1_000,
    text: "",
    kind: "answer",
    ...item.msg,
  }));

  await using screen = await render(
    <div className="mx-root" style={{ width: 680 }}>
      <style>{appStyles}</style>
      <div className="mx-scroll-inner">
        {messages.map((item) => (
          <MessageItem
            key={item.seq}
            space={{ ...space, messages }}
            message={item}
            now={5_000}
            userName="你"
            actions={makeActions()}
            onOpenThread={vi.fn()}
          />
        ))}
      </div>
    </div>,
    { router: false },
  );

  const bubbles = Array.from(
    screen.container.querySelectorAll<HTMLElement>('.mx-bubble[data-kind="live"]'),
  );
  expect(bubbles).toHaveLength(cases.length);
  cases.forEach((item, index) => {
    const bubble = bubbles[index]!;
    expect(bubble.querySelector<HTMLElement>(".mx-live-icon")?.dataset.action).toBe(
      item.expectedAction,
    );
    expect(bubble.querySelector(".mx-live-text")?.textContent).toBe(item.expectedText);
  });
});

it("syncs live process text into the working bubble and folds earlier history behind a toggle", async () => {
  const liveMsg: MxMessage = {
    seq: 901,
    roomId: space.rooms[0]!.id,
    by: assistant.id,
    at: 1_000,
    startedAt: 1_000,
    text: "",
    kind: "answer",
    state: "working",
    trail: [
      { k: "read", target: "docs/practice.md" },
      { k: "edit", target: "docs/practice.md" },
      { k: "shell", target: "pnpm test" },
    ],
    process: [
      { kind: "step", step: { k: "read", target: "docs/practice.md" } },
      { kind: "message", text: "第一段：已梳理完仓库结构。" },
      { kind: "step", step: { k: "edit", target: "docs/practice.md" } },
      { kind: "message", text: "第二段：正在校验 E2E 命令。", streaming: true },
      { kind: "thought", text: "检查脚本退出码", active: true },
      { kind: "step", step: { k: "shell", target: "pnpm test" }, active: true },
    ],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 680 }}>
      <style>{appStyles}</style>
      <div className="mx-scroll-inner">
        <MessageItem
          space={{ ...space, messages: [liveMsg] }}
          message={liveMsg}
          now={5_000}
          userName="你"
          actions={makeActions()}
          onOpenThread={vi.fn()}
        />
      </div>
    </div>,
    { router: false },
  );

  const bubble = screen.container.querySelector<HTMLElement>('.mx-bubble[data-kind="live"]')!;
  expect(bubble.dataset.filled).toBe("true");
  expect(bubble.querySelector(".mx-proc-live-msg")?.textContent).toContain(
    "第二段：正在校验 E2E 命令。",
  );
  expect(bubble.querySelector(".mx-proc-thought-live")?.textContent).toContain("检查脚本退出码");

  const foldHead = bubble.querySelector<HTMLButtonElement>(".mx-proc-fold-head")!;
  expect(foldHead.textContent).toContain("已执行 2 步 · 1 条过程记录");
  expect(bubble.querySelector(".mx-proc-fold-body")).toBeNull();

  await userEvent.click(foldHead);
  expect(bubble.querySelector(".mx-proc-fold-body")?.textContent).toContain(
    "第一段：已梳理完仓库结构。",
  );
});

it("keeps only the final conclusion visible on settled answers and reveals historical process on click", async () => {
  const doneMsg: MxMessage = {
    seq: 902,
    roomId: space.rooms[0]!.id,
    by: assistant.id,
    at: 1_000,
    text: "最终结论：已完成教学版实践文档重写。",
    kind: "answer",
    state: "done",
    tookMs: 65_000,
    trail: [
      { k: "read", target: "docs/practice.md" },
      { k: "edit", target: "docs/practice.md" },
    ],
    process: [
      { kind: "thought", text: "先检查目录结构" },
      { kind: "step", step: { k: "read", target: "docs/practice.md" } },
      { kind: "step", step: { k: "read", target: "package.json" } },
      { kind: "message", text: "中间说明：已完成前两章重写。" },
    ],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 680 }}>
      <style>{appStyles}</style>
      <div className="mx-scroll-inner">
        <MessageItem
          space={{ ...space, messages: [doneMsg] }}
          message={doneMsg}
          now={70_000}
          userName="你"
          actions={makeActions()}
          onOpenThread={vi.fn()}
        />
      </div>
    </div>,
    { router: false },
  );

  const bubble = screen.container.querySelector<HTMLElement>(".mx-bubble")!;
  expect(bubble.textContent).toContain("最终结论：已完成教学版实践文档重写。");
  expect(bubble.textContent).not.toContain("中间说明：已完成前两章重写。");

  const workHead = bubble.querySelector<HTMLButtonElement>(".mx-work-head")!;
  await userEvent.click(workHead);
  expect(bubble.querySelector(".mx-work-body")?.textContent).toContain("先检查目录结构");
  expect(bubble.querySelector(".mx-work-body")?.textContent).toContain("读了 2 个文件");
  expect(bubble.querySelector(".mx-work-body")?.textContent).toContain(
    "中间说明：已完成前两章重写。",
  );
});

it("renders topic jump chips below assistant answers that reference or reuse earlier topics", async () => {
  const actions = makeActions();
  const spaceWithRooms: MxSpace = {
    ...space,
    rooms: [
      ...space.rooms,
      {
        id: "ch-dev",
        kind: "channel",
        title: "开发群",
        members: ["me", "lead"],
        lastAt: 1_000,
        unread: 0,
      },
    ],
  };
  const answerMessage: MxMessage = {
    seq: 40,
    roomId: "dm-lead",
    by: "lead",
    at: 2_000,
    text: "排序逻辑已补充给原任务继续梳理。",
    kind: "answer",
    state: "done",
    topicRefs: [
      {
        channelId: "dm-lead",
        recordSeq: 12,
        title: "主播列表默认排序逻辑",
        taskId: "t-sort1234",
      },
      {
        channelId: "ch-dev",
        recordSeq: 7,
        title: "构建脚本优化",
      },
      {
        channelId: "dm-lead",
        recordSeq: 40,
        title: "不应该显示自己",
      },
    ],
  };

  await using screen = await render(
    <div className="mx-root">
      <style>{appStyles}</style>
      <div className="mx-scroll-inner">
        <MessageItem
          space={{ ...spaceWithRooms, messages: [answerMessage] }}
          message={answerMessage}
          now={2_000}
          userName="你"
          actions={actions}
          activeThreadSeq={12}
          onOpenThread={vi.fn()}
        />
      </div>
    </div>,
    { router: false },
  );

  const chips = [...screen.container.querySelectorAll<HTMLButtonElement>(".mx-topic-chip")];
  expect(chips).toHaveLength(2);
  expect(chips[0]?.textContent).toContain("主播列表默认排序逻辑");
  expect(chips[0]?.hasAttribute("data-active")).toBe(true);
  expect(chips[1]?.textContent).toContain("#开发群 · 构建脚本优化");
  expect(chips[1]?.hasAttribute("data-active")).toBe(false);

  await userEvent.click(chips[0]!);
  expect(actions.openThread).toHaveBeenCalledWith("dm-lead", 12);

  await userEvent.click(chips[1]!);
  expect(actions.openThread).toHaveBeenCalledWith("ch-dev", 7);
});

it("omits the redundant user name in meta header for own messages while keeping timestamp and assistant names", async () => {
  const actions = makeActions();
  const ownMessage: MxMessage = {
    seq: 41,
    roomId: "dm-lead",
    by: ME,
    at: 2_000,
    text: "你好",
    kind: "text",
  };
  const assistantMessage: MxMessage = {
    seq: 42,
    roomId: "dm-lead",
    by: "lead",
    at: 2_500,
    text: "你好！有什么我可以帮你的？",
    kind: "answer",
    state: "done",
  };

  await using screen = await render(
    <div className="mx-root">
      <style>{appStyles}</style>
      <div className="mx-scroll-inner">
        <MessageItem
          space={{ ...space, messages: [ownMessage, assistantMessage] }}
          message={ownMessage}
          now={3_000}
          userName="你"
          actions={actions}
          onOpenThread={vi.fn()}
        />
        <MessageItem
          space={{ ...space, messages: [ownMessage, assistantMessage] }}
          message={assistantMessage}
          now={3_000}
          userName="你"
          actions={actions}
          onOpenThread={vi.fn()}
        />
      </div>
    </div>,
    { router: false },
  );

  const ownEl = screen.container.querySelector('[data-chat-msg="41"]')!;
  expect(ownEl.querySelector(".mx-meta .mx-name")).toBeNull();
  expect(ownEl.querySelector(".mx-meta .mx-time")).not.toBeNull();

  const assistantEl = screen.container.querySelector('[data-chat-msg="42"]')!;
  expect(assistantEl.querySelector(".mx-meta .mx-name")?.textContent).toBe("主管");
  expect(assistantEl.querySelector(".mx-meta .mx-time")).not.toBeNull();
});

it("shows HH:MM for today messages and date + HH:MM with full tooltip for earlier days", async () => {
  const actions = makeActions();
  const now = new Date(2026, 11, 24, 22, 15).getTime();
  const todayMsg: MxMessage = {
    seq: 43,
    roomId: "dm-lead",
    by: ME,
    at: new Date(2026, 11, 24, 19, 1).getTime(),
    text: "今天的消息",
    kind: "text",
  };
  const earlierMsg: MxMessage = {
    seq: 44,
    roomId: "dm-lead",
    by: "lead",
    at: new Date(2026, 11, 23, 19, 1).getTime(),
    text: "昨天的消息",
    kind: "answer",
  };
  const lastYearMsg: MxMessage = {
    seq: 45,
    roomId: "dm-lead",
    by: "lead",
    at: new Date(2025, 11, 23, 8, 30).getTime(),
    text: "去年的消息",
    kind: "answer",
  };

  await using screen = await render(
    <div className="mx-root">
      <style>{appStyles}</style>
      <div className="mx-scroll-inner">
        {[todayMsg, earlierMsg, lastYearMsg].map((msg) => (
          <MessageItem
            key={msg.seq}
            space={{ ...space, now, messages: [todayMsg, earlierMsg, lastYearMsg] }}
            message={msg}
            now={now}
            userName="你"
            actions={actions}
            onOpenThread={vi.fn()}
          />
        ))}
      </div>
    </div>,
    { router: false },
  );

  const todayTime = screen.container.querySelector('[data-chat-msg="43"] .mx-time');
  expect(todayTime?.textContent).toBe("19:01");
  expect(todayTime?.getAttribute("data-tip")).toBe("2026年12月24日 19:01");

  const earlierTime = screen.container.querySelector('[data-chat-msg="44"] .mx-time');
  expect(earlierTime?.textContent).toBe("12/23 19:01");
  expect(earlierTime?.getAttribute("data-tip")).toBe("2026年12月23日 19:01");

  const lastYearTime = screen.container.querySelector('[data-chat-msg="45"] .mx-time');
  expect(lastYearTime?.textContent).toBe("2025/12/23 08:30");
  expect(lastYearTime?.getAttribute("data-tip")).toBe("2025年12月23日 08:30");
});

it("renders active subagent live status and folded subagent process in assistant bubbles", async () => {
  const liveMsg: MxMessage = {
    seq: 50,
    roomId: "dm-lead",
    by: "lead",
    at: 10_000,
    startedAt: 10_000,
    text: "",
    kind: "answer",
    state: "working",
    statusText: "子代理「代码审查」：正在检查 liveProgress.ts",
    trail: [{ k: "subagent", target: "代码审查", driver: "codex", providerInstanceId: "codex" }],
    process: [
      {
        kind: "step",
        step: { k: "subagent", target: "代码审查", driver: "codex", providerInstanceId: "codex" },
        active: true,
      },
    ],
  };
  const doneMsg: MxMessage = {
    seq: 51,
    roomId: "dm-lead",
    by: "lead",
    at: 20_000,
    text: "子代理已完成审查，未发现问题。",
    kind: "answer",
    state: "done",
    tookMs: 12_000,
    trail: [
      { k: "subagent", target: "代码审查", driver: "claudeAgent", providerInstanceId: "claude" },
    ],
    process: [
      {
        kind: "step",
        step: {
          k: "subagent",
          target: "代码审查",
          driver: "claudeAgent",
          providerInstanceId: "claude",
        },
      },
      { kind: "message", text: "已启动代码审查子代理，请稍候。" },
    ],
  };

  await using screen = await render(
    <div className="mx-root">
      <style>{appStyles}</style>
      <div className="mx-scroll-inner">
        <MessageItem
          space={{ ...space, messages: [liveMsg, doneMsg] }}
          message={liveMsg}
          now={15_000}
          userName="你"
          actions={makeActions()}
          onOpenThread={vi.fn()}
        />
        <MessageItem
          space={{ ...space, messages: [liveMsg, doneMsg] }}
          message={doneMsg}
          now={32_000}
          userName="你"
          actions={makeActions()}
          onOpenThread={vi.fn()}
        />
      </div>
    </div>,
    { router: false },
  );

  const liveEl = screen.container.querySelector<HTMLElement>('[data-chat-msg="50"]')!;
  expect(liveEl.querySelector(".mx-live-text")?.textContent).toBe(
    "子代理「代码审查」：正在检查 liveProgress.ts",
  );
  const liveIcon = liveEl.querySelector(".mx-live-icon");
  expect(liveIcon?.getAttribute("data-action")).toBe("subagent");
  expect(liveIcon?.getAttribute("data-provider-driver")).toBe("codex");
  expect(liveIcon?.querySelector("svg")).not.toBeNull();
  await userEvent.click(liveEl.querySelector<HTMLButtonElement>(".mx-live-head")!);
  expect(liveEl.querySelector(".mx-work-body")?.textContent).toContain("调用了子代理 代码审查");
  expect(
    liveEl.querySelector(".mx-work-body .mx-subagent-icon")?.getAttribute("data-provider-driver"),
  ).toBe("codex");

  const doneEl = screen.container.querySelector<HTMLElement>('[data-chat-msg="51"]')!;
  expect(doneEl.textContent).toContain("子代理已完成审查，未发现问题。");
  await userEvent.click(doneEl.querySelector<HTMLButtonElement>(".mx-work-head")!);
  expect(doneEl.querySelector(".mx-work-body")?.textContent).toContain("调用了子代理 代码审查");
  expect(
    doneEl
      .querySelector(".mx-work-body .mx-proc-subagent-icon")
      ?.getAttribute("data-provider-driver"),
  ).toBe("claudeAgent");
  expect(doneEl.querySelector(".mx-work-body")?.textContent).toContain(
    "已启动代码审查子代理，请稍候。",
  );
});

it("opens expanded image preview when clicking user-sent pictures and navigates between them", async () => {
  const firstImage =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='90'%3E%3Crect width='120' height='90' fill='%233b82f6'/%3E%3C/svg%3E";
  const secondImage =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='90'%3E%3Crect width='120' height='90' fill='%2310b981'/%3E%3C/svg%3E";
  const userMessage: MxMessage = {
    seq: 60,
    roomId: room.id,
    by: ME,
    at: 2_000,
    text: "新增了一下 task tag 和 reward type",
    kind: "text",
    pictures: [
      { name: "reward-type.png", previewUrl: firstImage },
      { name: "task-tag.png", previewUrl: secondImage },
    ],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 680 }}>
      <style>{appStyles}</style>
      <div className="mx-scroll-inner">
        <MessageItem
          space={{ ...space, messages: [userMessage] }}
          message={userMessage}
          now={2_000}
          userName="你"
          actions={makeActions()}
          onOpenThread={vi.fn()}
        />
      </div>
    </div>,
    { router: false },
  );

  await userEvent.click(screen.getByRole("button", { name: "Preview reward-type.png" }));

  const dialog = page.getByRole("dialog");
  await expect.element(dialog).toBeVisible();
  await expect.element(dialog.getByAltText("reward-type.png")).toBeVisible();

  await userEvent.click(dialog.getByRole("button", { name: "Next media" }));
  await expect.element(dialog.getByAltText("task-tag.png")).toBeVisible();

  await userEvent.click(dialog.getByRole("button", { name: "Close image preview" }));
  await expect.element(dialog).not.toBeInTheDocument();
});

it("resolves server-stored user pictures and opens them in the expanded image preview", async () => {
  const resolvedUrl =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='90'%3E%3Crect width='120' height='90' fill='%23f59e0b'/%3E%3C/svg%3E";
  vi.mocked(useAssetUrls).mockReturnValue([resolvedUrl]);
  const envId = EnvironmentId.make("env-pictures");
  const userMessage: MxMessage = {
    seq: 61,
    roomId: room.id,
    by: ME,
    at: 3_000,
    text: "看看这张截图",
    kind: "text",
    pictures: [
      {
        name: "server-shot.png",
        attachment: {
          type: "image",
          id: "att-1",
          name: "server-shot.png",
          mimeType: "image/png",
          sizeBytes: 1024,
        },
      },
    ],
  };

  try {
    await using screen = await render(
      <div className="mx-root" style={{ width: 680 }}>
        <style>{appStyles}</style>
        <div className="mx-scroll-inner">
          <MessageItem
            space={{ ...space, messages: [userMessage] }}
            message={userMessage}
            now={3_000}
            userName="你"
            actions={makeActions()}
            environmentId={envId}
            onOpenThread={vi.fn()}
          />
        </div>
      </div>,
      { router: false },
    );

    await userEvent.click(screen.getByRole("button", { name: "Preview server-shot.png" }));

    const dialog = page.getByRole("dialog");
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByAltText("server-shot.png")).toBeVisible();
  } finally {
    vi.mocked(useAssetUrls).mockReset();
  }
});

it("docks the topic entry seamlessly inside the same card shell as a forwarded bundle", async () => {
  const forwardedRoot: MxMessage = {
    seq: 70,
    roomId: room.id,
    by: ME,
    at: 4_000,
    text: "",
    kind: "text",
    forwardedBundle: {
      title: "来自「解读 management_strategy_config TCC 全量」的聊天记录",
      sourceChannelId: "general",
      sourceThread: 12,
      items: [
        { seq: 12, by: "lead", text: "第一条转发内容", createdAt: "2026-01-01T00:00:00.000Z" },
        { seq: 13, by: "dev", text: "第二条转发内容", createdAt: "2026-01-01T00:01:00.000Z" },
      ],
    },
  };
  const replyInTopic: MxMessage = {
    seq: 71,
    roomId: room.id,
    thread: 70,
    by: ME,
    at: 4_100,
    text: "@开发助手 总结一下进度",
    kind: "text",
  };
  const bundleSpace: MxSpace = {
    ...space,
    messages: [forwardedRoot, replyInTopic],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 680 }}>
      <style>{appStyles}</style>
      <div className="mx-scroll-inner">
        <MessageItem
          space={bundleSpace}
          message={forwardedRoot}
          now={4_200}
          userName="你"
          actions={makeActions()}
          threadActive
          onOpenThread={vi.fn()}
        />
      </div>
    </div>,
    { router: false },
  );

  const shell = screen.container.querySelector(".mx-bundle-shell[data-has-thread]") as HTMLElement;
  const card = shell.querySelector(".mx-bundle-card") as HTMLElement;
  const docked = shell.querySelector(".mx-thread[data-docked]") as HTMLElement;
  expect(shell).not.toBeNull();
  expect(card).not.toBeNull();
  expect(docked).not.toBeNull();

  const cardRect = card.getBoundingClientRect();
  const dockedRect = docked.getBoundingClientRect();
  // Docked thread must share exact horizontal alignment and touch the bottom of the card with zero gap.
  expect(Math.abs(cardRect.left - dockedRect.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(cardRect.width - dockedRect.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(dockedRect.top - cardRect.bottom)).toBeLessThanOrEqual(1);
});

it("shows transient startup notes before progress arrives and hides them once steps or process items exist", async () => {
  const startingReply: MxMessage = {
    ...message,
    seq: 80,
    state: "working",
    text: "",
    notes: ["重新开始执行"],
    trail: [],
    process: [],
  };
  await using startingScreen = await render(
    <div className="mx-root" style={{ width: 680 }}>
      <style>{appStyles}</style>
      <div className="mx-scroll-inner">
        <MessageItem
          space={{ ...space, messages: [startingReply] }}
          message={startingReply}
          now={2_000}
          userName="你"
          actions={makeActions()}
          onOpenThread={() => {}}
        />
      </div>
    </div>,
    { router: false },
  );
  await expect.element(startingScreen.getByText("重新开始执行")).toBeVisible();

  const runningReply: MxMessage = {
    ...message,
    seq: 81,
    state: "working",
    text: "",
    notes: ["重新开始执行", "前置任务已完成，排队启动中", "检测到中断，后台已自动续跑一次"],
    trail: [{ k: "shell", target: "python3 run.py", at: 2_000 }],
    process: [],
  };
  await using runningScreen = await render(
    <div className="mx-root" style={{ width: 680 }}>
      <style>{appStyles}</style>
      <div className="mx-scroll-inner">
        <MessageItem
          space={{ ...space, messages: [runningReply] }}
          message={runningReply}
          now={3_000}
          userName="你"
          actions={makeActions()}
          onOpenThread={() => {}}
        />
      </div>
    </div>,
    { router: false },
  );
  await expect.element(runningScreen.getByText("重新开始执行")).not.toBeInTheDocument();
  await expect
    .element(runningScreen.getByText("前置任务已完成，排队启动中"))
    .not.toBeInTheDocument();
  await expect.element(runningScreen.getByText("检测到中断，后台已自动续跑一次")).toBeVisible();

  const doneReply: MxMessage = {
    ...message,
    seq: 82,
    state: "done",
    text: "完成",
    tookMs: 5_000,
    notes: ["重新开始执行", "检测到中断，后台已自动续跑一次"],
    trail: [{ k: "shell", target: "python3 run.py", at: 2_000 }],
    process: [],
  };
  await using doneScreen = await render(
    <div className="mx-root" style={{ width: 680 }}>
      <style>{appStyles}</style>
      <div className="mx-scroll-inner">
        <MessageItem
          space={{ ...space, messages: [doneReply] }}
          message={doneReply}
          now={8_000}
          userName="你"
          actions={makeActions()}
          onOpenThread={() => {}}
        />
      </div>
    </div>,
    { router: false },
  );
  await userEvent.click(doneScreen.container.querySelector(".mx-work-head") as HTMLElement);
  await expect.element(doneScreen.getByText("重新开始执行")).not.toBeInTheDocument();
  await expect.element(doneScreen.getByText("检测到中断，后台已自动续跑一次")).toBeVisible();
});
