import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { QuoteChainPanel } from "./QuoteChainPanel";
import { ThreadPanel } from "./ThreadPanel";
import {
  ME,
  type MxActions,
  type MxAssistant,
  type MxMessage,
  type MxRoom,
  type MxSpace,
} from "./messengerModel";
import "./messenger.css";

const LEAD: MxAssistant = {
  id: "lead",
  name: "主管",
  tagline: "总调度",
  canDispatch: true,
  ink: "#8b5cf6",
  shape: "orb",
};

const CODER: MxAssistant = {
  id: "coder",
  name: "开发助手",
  tagline: "写代码",
  canDispatch: false,
  ink: "#f08a2c",
  shape: "squircle",
};

const ROOM: MxRoom = {
  id: "ch-dev",
  kind: "channel",
  title: "trima 开发",
  members: [ME, "lead", "coder"],
  lastAt: 2_000,
  unread: 0,
};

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
    renameTask: vi.fn(),
    send: vi.fn(async () => null),
    openSession: vi.fn(),
  };
}

it("attaches an inline avatar-relay pill below the dispatch message and supports expand & rename", async () => {
  const actions = makeActions();
  const root: MxMessage = {
    seq: 1,
    roomId: ROOM.id,
    by: "lead",
    at: 1_000,
    text: "请帮我做一个 demo",
    kind: "dispatch",
    task: {
      id: "task-1",
      title: "GLM-5.4 简单网页 demo",
      requesterId: "lead",
      doerId: "coder",
      roomId: ROOM.id,
      status: "running",
      mode: "handoff",
      brief: "使用 GLM-5.4 做一个简单的单页网页 demo。",
      startedAt: 1_000,
      modelSelection: {
        instanceId: "codex",
        model: "GLM-5.4",
      },
      workspaceRoot: "/Users/wcl/work/t3-mira-bot",
    },
  };
  const space: MxSpace = {
    now: 2_000,
    assistants: [LEAD, CODER],
    rooms: [ROOM],
    messages: [root],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 640, height: 600 }}>
      <ThreadPanel
        space={space}
        room={ROOM}
        sessions={[]}
        root={root}
        now={2_000}
        userName="你"
        actions={actions}
      />
    </div>,
    { router: false },
  );

  await expect
    .element(screen.getByRole("heading", { name: "GLM-5.4 简单网页 demo" }))
    .toBeVisible();
  await expect.element(screen.getByText("# trima 开发")).toBeVisible();
  expect(document.querySelector(".mx-brief")).toBeNull();
  await expect.element(screen.getByText("请帮我做一个 demo")).toBeVisible();

  const toggle = screen.getByRole("button", { name: /转交给开发助手.*GLM-5\.4 简单网页 demo/ });
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  await expect.element(screen.getByText("codex / GLM-5.4")).not.toBeInTheDocument();
  await expect.element(screen.getByText("t3-mira-bot")).not.toBeInTheDocument();

  const pairEl = document.querySelector(".mx-relay-pair");
  expect(pairEl).not.toBeNull();
  expect(pairEl!.querySelectorAll(".mx-face")).toHaveLength(2);

  await userEvent.click(toggle);
  await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  await expect.element(screen.getByText("Handoff 移交")).toBeVisible();
  await expect.element(screen.getByText("codex / GLM-5.4")).toBeVisible();
  await expect.element(screen.getByText("t3-mira-bot")).toBeVisible();
  await expect.element(screen.getByText("主管的说明：")).toBeVisible();
  await expect.element(screen.getByText(/使用 GLM-5\.4 做一个简单的单页网页 demo。/)).toBeVisible();

  await userEvent.click(
    screen.getByRole("button", { name: "修改话题标题：GLM-5.4 简单网页 demo" }),
  );
  const input = screen.getByRole("textbox", { name: "重命名话题" });
  await expect.element(input).toHaveValue("GLM-5.4 简单网页 demo");
  await userEvent.clear(input);
  await userEvent.type(input, "新版网页 demo{Enter}");
  expect(actions.renameTask).toHaveBeenCalledExactlyOnceWith("task-1", "新版网页 demo");
});

it("attaches separate relay pills for handoff and collaborate dispatches in the same topic", async () => {
  const actions: MxActions = {
    ...makeActions(),
    setTopicSubscription: vi.fn(),
  };
  const origin: MxMessage = {
    seq: 1,
    roomId: ROOM.id,
    by: ME,
    at: 1_000,
    text: "派活写个小游戏网页",
    kind: "text",
  };
  const root: MxMessage = {
    seq: 2,
    roomId: ROOM.id,
    replyTo: 1,
    by: "lead",
    at: 1_100,
    text: "开发助手：先做一版贪吃蛇网页。",
    kind: "dispatch",
    task: {
      id: "task-snake",
      title: "制作小游戏网页",
      requesterId: "lead",
      doerId: "coder",
      roomId: ROOM.id,
      status: "done",
      mode: "handoff",
      brief: "单文件贪吃蛇网页，支持键盘和触屏。",
      startedAt: 1_100,
      endedAt: 1_500,
    },
  };
  const followUpDispatch: MxMessage = {
    seq: 3,
    roomId: ROOM.id,
    thread: 2,
    by: "lead",
    at: 2_000,
    text: "开发助手：再一起把网页改成 2048，完成后回传我。",
    kind: "dispatch",
    task: {
      id: "task-2048",
      title: "小游戏网页改为 2048",
      requesterId: "lead",
      doerId: "coder",
      roomId: ROOM.id,
      status: "running",
      mode: "collaborate",
      brief: "改成单文件 2048 并保留最高分。",
      startedAt: 2_000,
    },
  };
  const space: MxSpace = {
    now: 2_500,
    assistants: [LEAD, CODER],
    rooms: [ROOM],
    messages: [origin, root, followUpDispatch],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 460, height: 640 }}>
      <ThreadPanel
        space={space}
        room={ROOM}
        sessions={[]}
        root={root}
        now={2_500}
        userName="你"
        actions={actions}
      />
    </div>,
    { router: false },
  );

  // The user's main-timeline message stays as an inline quote on root, not pulled in as a standalone topic message.
  expect(document.querySelector('[data-chat-msg="1"]')).toBeNull();
  expect(document.querySelectorAll('.mx-msg[data-own="true"]')).toHaveLength(0);
  await expect.element(screen.getByRole("button", { name: "分享到聊天" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "订阅话题" })).not.toBeInTheDocument();
  await expect.element(screen.getByText("派活写个小游戏网页").first()).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: /转交给开发助手.*制作小游戏网页/ }))
    .toBeVisible();
  const collabToggle = screen.getByRole("button", {
    name: /拉开发助手协作.*小游戏网页改为 2048/,
  });
  await expect.element(collabToggle).toBeVisible();

  await userEvent.click(collabToggle);
  await expect.element(screen.getByText("协作模式")).toBeVisible();
  await expect.element(screen.getByText("改成单文件 2048 并保留最高分。")).toBeVisible();
});

it("renders human-started topics directly without a brief card", async () => {
  const actions = makeActions();
  const root: MxMessage = {
    seq: 10,
    roomId: ROOM.id,
    by: ME,
    at: 1_000,
    text: "今天下午的发版要不要等 iOS 审核结果再一起发？",
    kind: "text",
  };
  const space: MxSpace = {
    now: 2_000,
    assistants: [LEAD, CODER],
    rooms: [ROOM],
    messages: [root],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 420, height: 600 }}>
      <ThreadPanel
        space={space}
        room={ROOM}
        sessions={[]}
        root={root}
        now={2_000}
        userName="你"
        actions={actions}
      />
    </div>,
    { router: false },
  );

  await expect
    .element(screen.getByRole("heading", { name: "今天下午的发版要不要等 iOS 审核结果再一起发？" }))
    .toBeVisible();
  await expect.element(screen.getByText("# trima 开发")).toBeVisible();
  await expect
    .element(screen.getByText("今天下午的发版要不要等 iOS 审核结果再一起发？").last())
    .toBeVisible();
  expect(document.querySelector(".mx-brief")).toBeNull();
});

it("follows the last replying or mentioned assistant in topics and hints how to switch back", async () => {
  const actions = makeActions();
  const dmRoom: MxRoom = {
    id: "dm-lead",
    kind: "dm",
    title: "主管",
    assistantId: "lead",
    members: [ME, "lead"],
    lastAt: 3_000,
    unread: 0,
  };
  const dmRoot: MxMessage = {
    seq: 1,
    roomId: dmRoom.id,
    by: ME,
    at: 1_000,
    text: "帮我查一下日志",
    kind: "text",
  };
  const dmGuestReply: MxMessage = {
    seq: 2,
    roomId: dmRoom.id,
    thread: 1,
    by: "coder",
    at: 2_000,
    text: "发现端口冲突",
    kind: "text",
  };
  const dmSpace: MxSpace = {
    now: 3_000,
    assistants: [LEAD, CODER],
    rooms: [dmRoom],
    messages: [dmRoot, dmGuestReply],
  };

  {
    await using screen = await render(
      <div className="mx-root" style={{ width: 420, height: 600 }}>
        <ThreadPanel
          space={dmSpace}
          room={dmRoom}
          sessions={[]}
          root={dmRoot}
          now={3_000}
          userName="你"
          actions={actions}
        />
      </div>,
      { router: false },
    );

    await expect
      .element(screen.getByText("Keep going, 开发助手 will receive it (@主管 to switch back)…"))
      .toBeVisible();
  }

  const autoChannel: MxRoom = {
    ...ROOM,
    autoReplyAssistantId: "lead",
  };
  const channelRoot: MxMessage = {
    seq: 10,
    roomId: autoChannel.id,
    by: ME,
    at: 1_000,
    text: "讨论发版节奏",
    kind: "text",
  };
  const channelDevReply: MxMessage = {
    seq: 11,
    roomId: autoChannel.id,
    thread: 10,
    by: "coder",
    at: 2_000,
    text: "构建要 5 分钟",
    kind: "text",
  };
  const channelSpace: MxSpace = {
    now: 3_000,
    assistants: [LEAD, CODER],
    rooms: [autoChannel],
    messages: [channelRoot, channelDevReply],
  };

  {
    await using screen = await render(
      <div className="mx-root" style={{ width: 420, height: 600 }}>
        <ThreadPanel
          space={channelSpace}
          room={autoChannel}
          sessions={[]}
          root={channelRoot}
          now={3_000}
          userName="你"
          actions={actions}
        />
      </div>,
      { router: false },
    );

    await expect
      .element(screen.getByText("Keep going, 开发助手 will receive it (@主管 to switch back)…"))
      .toBeVisible();
  }

  // Dispatched task topic defaults to the task's doer even after completion, and switches immediately on `@lead`.
  const taskRoot: MxMessage = {
    seq: 20,
    roomId: autoChannel.id,
    by: ME,
    at: 1_000,
    text: "封装邮箱发送工具",
    kind: "text",
  };
  const taskDispatch: MxMessage = {
    seq: 21,
    roomId: autoChannel.id,
    thread: 20,
    by: "coder",
    at: 2_000,
    text: "已完成封装",
    kind: "dispatch",
    task: {
      id: "t-mail",
      title: "简单封装邮箱发送 BAX Tool",
      requesterId: "lead",
      doerId: "coder",
      roomId: autoChannel.id,
      status: "done",
      brief: "封装邮箱发送工具",
      startedAt: 1_000,
      endedAt: 2_000,
      recordSeq: 20,
    },
  };
  {
    const taskSpace: MxSpace = {
      now: 3_000,
      assistants: [LEAD, CODER],
      rooms: [autoChannel],
      messages: [taskRoot, taskDispatch],
    };
    await using screen = await render(
      <div className="mx-root" style={{ width: 420, height: 600 }}>
        <ThreadPanel
          space={taskSpace}
          room={autoChannel}
          sessions={[]}
          root={taskRoot}
          now={3_000}
          userName="你"
          actions={actions}
        />
      </div>,
      { router: false },
    );

    await expect.element(screen.getByText("Keep going, 开发助手 will receive it…")).toBeVisible();
  }

  {
    const switchedUserMsg: MxMessage = {
      seq: 22,
      roomId: autoChannel.id,
      thread: 20,
      by: ME,
      at: 2_500,
      text: "@主管 帮我看下进度",
      kind: "text",
      mentions: ["lead"],
    };
    const switchedSpace: MxSpace = {
      now: 3_000,
      assistants: [LEAD, CODER],
      rooms: [autoChannel],
      messages: [taskRoot, taskDispatch, switchedUserMsg],
    };
    await using screen = await render(
      <div className="mx-root" style={{ width: 420, height: 600 }}>
        <ThreadPanel
          space={switchedSpace}
          room={autoChannel}
          sessions={[]}
          root={taskRoot}
          now={3_000}
          userName="你"
          actions={actions}
        />
      </div>,
      { router: false },
    );

    await expect
      .element(screen.getByText("Keep going, 主管 will receive it (@开发助手 to switch back)…"))
      .toBeVisible();
  }
});

it("stitches a multi-message quote chain in QuoteChainPanel and sends main-flow replies quoting the last message", async () => {
  const send = vi.fn(async () => null);
  const actions = { ...makeActions(), send };
  const root: MxMessage = {
    seq: 1,
    roomId: ROOM.id,
    by: ME,
    at: 1_000,
    text: "请先派开发助手创建文件",
    kind: "text",
  };
  const step1: MxMessage = {
    seq: 2,
    roomId: ROOM.id,
    by: "lead",
    at: 2_000,
    text: "已创建并读回核对",
    kind: "answer",
    replyTo: 1,
  };
  const step2: MxMessage = {
    seq: 3,
    roomId: ROOM.id,
    by: "lead",
    at: 3_000,
    text: "开发阶段已完成，测试助手接手",
    kind: "answer",
    replyTo: 2,
  };
  const space: MxSpace = {
    now: 4_000,
    assistants: [LEAD, CODER],
    rooms: [ROOM],
    messages: [root, step1, step2],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 420, height: 600 }}>
      <QuoteChainPanel
        space={space}
        room={ROOM}
        sessions={[]}
        root={root}
        now={4_000}
        userName="你"
        actions={actions}
      />
    </div>,
    { router: false },
  );

  await expect.element(screen.getByRole("heading", { name: "引用链" })).toBeVisible();
  await expect.element(screen.getByText("3 条")).toBeVisible();
  await expect.element(screen.getByText("请先派开发助手创建文件").first()).toBeVisible();
  await expect.element(screen.getByText("已创建并读回核对").first()).toBeVisible();
  await expect.element(screen.getByText("开发阶段已完成，测试助手接手").first()).toBeVisible();
  expect(document.querySelectorAll('button[aria-label="回复"]').length).toBe(0);
  expect(document.querySelectorAll(".mx-quote-btn").length).toBe(0);

  const textbox = screen.getByRole("combobox");
  await userEvent.click(textbox);
  await userEvent.keyboard("把测试结果也贴出来{Enter}");
  expect(send).toHaveBeenCalledWith(
    ROOM.id,
    "把测试结果也贴出来",
    undefined,
    undefined,
    undefined,
    step2.seq,
  );
});

it("hides the reopen/archive action while an assistant is actively replying in a finished/archived task topic", async () => {
  const actions = makeActions();
  const root: MxMessage = {
    seq: 10,
    roomId: ROOM.id,
    by: "lead",
    at: 1_000,
    text: "已派开发助手录制演示。",
    kind: "answer",
  };
  const taskMessage: MxMessage = {
    seq: 11,
    roomId: ROOM.id,
    by: "coder",
    at: 2_000,
    text: "环境就绪，请补登账号。",
    kind: "dispatch",
    thread: 10,
    task: {
      id: "t-archived-live",
      title: "录制 E2E 操作演示",
      requesterId: "lead",
      doerId: "coder",
      roomId: ROOM.id,
      status: "done",
      archived: true,
      brief: "录制操作演示",
      startedAt: 1_000,
      endedAt: 2_000,
      recordSeq: 10,
    },
  };
  const liveLeadReply: MxMessage = {
    seq: 12,
    roomId: ROOM.id,
    by: "lead",
    at: 3_000,
    text: "",
    kind: "answer",
    thread: 10,
    state: "working",
  };
  const space: MxSpace = {
    now: 4_000,
    assistants: [LEAD, CODER],
    rooms: [ROOM],
    messages: [root, taskMessage, liveLeadReply],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 420, height: 600 }}>
      <ThreadPanel
        space={space}
        room={ROOM}
        sessions={[]}
        root={root}
        now={4_000}
        userName="你"
        actions={actions}
      />
    </div>,
    { router: false },
  );

  const livePill = screen.getByRole("status");
  await expect.element(livePill).toBeVisible();
  await expect.element(livePill).toHaveTextContent("进行中");
  expect(screen.getByRole("button", { name: "重新打开" }).query()).toBeNull();
  expect(screen.getByRole("button", { name: "收尾" }).query()).toBeNull();
});

it("renders Feishu-aligned origin subtitle and subscribe toggle", async () => {
  const setTopicSubscription = vi.fn();
  const actions: MxActions = {
    ...makeActions(),
    setTopicSubscription,
  };
  const dmRoom: MxRoom = {
    id: "dm-lead",
    kind: "dm",
    title: "主管",
    assistantId: "lead",
    members: [ME, "lead"],
    lastAt: 2_000,
    unread: 0,
  };
  const root: MxMessage = {
    seq: 5,
    roomId: dmRoom.id,
    by: "lead",
    at: 1_000,
    text: "【每日简报】待拍板事项",
    kind: "answer",
  };
  const space: MxSpace = {
    now: 2_000,
    assistants: [LEAD],
    rooms: [dmRoom],
    messages: [root],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 640, height: 600 }}>
      <ThreadPanel
        space={space}
        room={dmRoom}
        sessions={[]}
        root={root}
        now={2_000}
        userName="吴春霖"
        actions={actions}
      />
    </div>,
    { router: false },
  );

  const originBtn = screen.getByRole("button", { name: "主管和吴春霖的会话" });
  await expect.element(originBtn).toBeVisible();
  await userEvent.click(originBtn);
  expect(actions.openRoom).toHaveBeenCalledWith(dmRoom.id);

  const shareBtn = screen.getByRole("button", { name: "分享到聊天" });
  await expect.element(shareBtn).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "订阅话题" })).not.toBeInTheDocument();
  expect(document.querySelector('.mx-drawer-head button[aria-label="更多"]')).toBeNull();
});

it("hides the close button in standalone mode while keeping the origin link", async () => {
  const actions = makeActions();
  const root: MxMessage = {
    seq: 10,
    roomId: ROOM.id,
    by: "lead",
    at: 1_000,
    text: "梳理通知方案",
    kind: "answer",
  };
  const space: MxSpace = {
    now: 2_000,
    assistants: [LEAD, CODER],
    rooms: [ROOM],
    messages: [root],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 640, height: 600 }}>
      <ThreadPanel
        space={space}
        room={ROOM}
        sessions={[]}
        root={root}
        now={2_000}
        userName="你"
        actions={actions}
        expanded
        standalone
      />
    </div>,
    { router: false },
  );

  await expect.element(screen.getByRole("button", { name: "关闭" })).not.toBeInTheDocument();
  const originBtn = screen.getByRole("button", { name: "# trima 开发" });
  await expect.element(originBtn).toBeVisible();
  await userEvent.click(originBtn);
  expect(actions.openRoom).toHaveBeenCalledWith(ROOM.id);
});

it("allows settling and reopening user-initiated plain topics and waiting topics", async () => {
  const archiveTopic = vi.fn();
  const actions: MxActions = {
    ...makeActions(),
    archiveTopic,
  };
  const plainRoot: MxMessage = {
    seq: 30,
    roomId: ROOM.id,
    by: ME,
    at: 1_000,
    text: "已创建「电脑管家」助手",
    kind: "text",
  };
  const plainReply: MxMessage = {
    seq: 31,
    roomId: ROOM.id,
    by: "lead",
    at: 2_000,
    text: "已经创建好了",
    kind: "answer",
    thread: 30,
  };
  const plainSpace: MxSpace = {
    now: 3_000,
    assistants: [LEAD],
    rooms: [ROOM],
    messages: [plainRoot, plainReply],
  };

  await using plainScreen = await render(
    <div className="mx-root" style={{ width: 640, height: 600 }}>
      <ThreadPanel
        space={plainSpace}
        room={ROOM}
        sessions={[]}
        root={plainRoot}
        now={3_000}
        userName="你"
        actions={actions}
      />
    </div>,
    { router: false },
  );

  const settlePlainBtn = plainScreen.getByRole("button", { name: "收尾" });
  await expect.element(settlePlainBtn).toBeVisible();
  await userEvent.click(settlePlainBtn);
  expect(archiveTopic).toHaveBeenCalledWith(ROOM.id, 30, true);

  const waitingRoot: MxMessage = {
    seq: 40,
    roomId: ROOM.id,
    by: ME,
    at: 1_000,
    text: "我当前的工作进度怎么样啦？",
    kind: "text",
  };
  const waitingTaskMsg: MxMessage = {
    seq: 41,
    roomId: ROOM.id,
    by: "coder",
    at: 2_000,
    text: "请确认一下方向",
    kind: "dispatch",
    thread: 40,
    task: {
      id: "t-waiting",
      title: "查找并调研 Rea 软件近期动态",
      requesterId: "lead",
      doerId: "coder",
      roomId: ROOM.id,
      status: "waiting",
      archived: false,
      brief: "调研近期动态",
      startedAt: 1_000,
      recordSeq: 40,
    },
  };
  const waitingSpace: MxSpace = {
    now: 3_000,
    assistants: [LEAD, CODER],
    rooms: [ROOM],
    messages: [waitingRoot, waitingTaskMsg],
  };

  await using waitingScreen = await render(
    <div className="mx-root" style={{ width: 640, height: 600 }}>
      <ThreadPanel
        space={waitingSpace}
        room={ROOM}
        sessions={[]}
        root={waitingRoot}
        now={3_000}
        userName="你"
        actions={actions}
      />
    </div>,
    { router: false },
  );

  await expect.element(waitingScreen.getByText("等你回答")).toBeVisible();
  const settleWaitingBtn = waitingScreen.getByRole("button", { name: "收尾" });
  await expect.element(settleWaitingBtn).toBeVisible();
  await userEvent.click(settleWaitingBtn);
  expect(archiveTopic).toHaveBeenCalledWith(ROOM.id, 40, true);
});

it("supports multi-select to open a new topic directly or merge-forward, and opens forwarded record cards", async () => {
  const forwardMessages = vi.fn(async () => null);
  const actions: MxActions = {
    ...makeActions(),
    forwardMessages,
  };
  const root: MxMessage = {
    seq: 50,
    roomId: ROOM.id,
    by: ME,
    at: 1_000,
    text: "现在切房间全量拉 snapshot 有点慢",
    kind: "text",
  };
  const reply1: MxMessage = {
    seq: 51,
    roomId: ROOM.id,
    by: CODER.id,
    at: 2_000,
    text: "有两个方向：增量游标或者按房间懒加载",
    kind: "answer",
    thread: 50,
  };
  const reply2: MxMessage = {
    seq: 52,
    roomId: ROOM.id,
    by: ME,
    at: 3_000,
    text: "那我们先评估下方案 2",
    kind: "text",
    thread: 50,
  };
  const space: MxSpace = {
    now: 4_000,
    assistants: [LEAD, CODER],
    rooms: [
      ROOM,
      {
        id: "dm-coder",
        kind: "dm",
        title: CODER.name,
        assistantId: CODER.id,
        members: [ME, CODER.id],
        lastAt: 1_000,
        unread: 0,
      },
    ],
    messages: [root, reply1, reply2],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 640, height: 600 }}>
      <ThreadPanel
        space={space}
        room={ROOM}
        sessions={[]}
        root={root}
        now={4_000}
        userName="你"
        actions={actions}
      />
    </div>,
    { router: false },
  );

  await expect.element(screen.getByRole("button", { name: "多选消息" })).not.toBeInTheDocument();
  // Enter multi-select via the first message's hover "更多" menu.
  await userEvent.hover(screen.getByText("现在切房间全量拉 snapshot 有点慢").last());
  await userEvent.click(screen.getByRole("button", { name: "更多" }).first());
  await userEvent.click(page.getByRole("menuitem", { name: "多选" }));
  await expect.element(screen.getByText("已选 1 条")).toBeVisible();

  // Select all messages in the topic at once, then toggle back off.
  await userEvent.click(screen.getByRole("button", { name: "全选话题" }));
  await expect.element(screen.getByText("已选 3 条")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "取消全选" })).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "取消全选" }));
  await expect.element(screen.getByText("已选 0 条")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "全选话题" })).toBeVisible();

  // Select two messages and click "开新话题" (one-click, no modal).
  await userEvent.click(screen.getByText("现在切房间全量拉 snapshot 有点慢").last());
  await userEvent.click(screen.getByText("有两个方向：增量游标或者按房间懒加载"));
  await expect.element(screen.getByText("已选 2 条")).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "开新话题" }));
  expect(forwardMessages).toHaveBeenCalledWith({
    mode: "new_topic",
    sourceChannelId: ROOM.id,
    sourceThread: 50,
    messageSeqs: [50, 51],
  });

  // Re-enter multi-select via message menu, select all messages in the topic, and forward them.
  await userEvent.hover(screen.getByText("现在切房间全量拉 snapshot 有点慢").last());
  await userEvent.click(screen.getByRole("button", { name: "更多" }).first());
  await userEvent.click(page.getByRole("menuitem", { name: "多选" }));
  await userEvent.click(screen.getByRole("button", { name: "全选话题" }));
  await userEvent.click(screen.getByRole("button", { name: "开新话题" }));
  expect(forwardMessages).toHaveBeenLastCalledWith({
    mode: "new_topic",
    sourceChannelId: ROOM.id,
    sourceThread: 50,
    messageSeqs: [50, 51, 52],
  });

  // Render a forwarded-bundle topic root and verify record card + viewer modal.
  const bundleRoot: MxMessage = {
    seq: 60,
    roomId: ROOM.id,
    by: ME,
    at: 5_000,
    text: "",
    kind: "text",
    forwardedBundle: {
      title: "来自「重构同步方案」的聊天记录",
      sourceChannelId: ROOM.id,
      sourceThread: 50,
      items: [
        { seq: 50, by: "user", text: root.text, createdAt: "2026-12-23T14:02:00.000Z" },
        { seq: 51, by: CODER.id, text: reply1.text, createdAt: "2026-12-23T14:03:00.000Z" },
      ],
      forked: true,
    },
  };
  await using bundleScreen = await render(
    <div className="mx-root" style={{ width: 640, height: 600 }}>
      <ThreadPanel
        space={{ ...space, messages: [...space.messages, bundleRoot] }}
        room={ROOM}
        sessions={[]}
        root={bundleRoot}
        now={5_000}
        userName="你"
        actions={actions}
      />
    </div>,
    { router: false },
  );

  await expect
    .element(bundleScreen.getByText("已带入聊天记录，直接 @ 任意助手即可接力"))
    .toBeVisible();
  await expect.element(bundleScreen.getByText("已复用原会话")).toBeVisible();
  await userEvent.click(bundleScreen.getByText("重构同步方案"));
  const dialog = page.getByRole("dialog", { name: "来自「重构同步方案」的聊天记录" });
  await expect.element(dialog).toBeVisible();
  await expect.element(dialog.getByText(CODER.name, { exact: true })).toBeVisible();
  await expect.element(dialog.getByText(`来自 #${ROOM.title} · 话题记录`)).toBeVisible();
});

it("supports one-click topic fork from header and message hover bar, and renders fork origin", async () => {
  const forkTopic = vi.fn(async () => null);
  const openThread = vi.fn();
  const actions: MxActions = {
    ...makeActions(),
    forkTopic,
    openThread,
  };
  const root: MxMessage = {
    seq: 70,
    roomId: ROOM.id,
    by: ME,
    at: 1_000,
    text: "排查磁盘空间占用",
    kind: "text",
  };
  const reply1: MxMessage = {
    seq: 71,
    roomId: ROOM.id,
    thread: 70,
    by: CODER.id,
    at: 2_000,
    text: "iOS 模拟器占用 11.07 GiB",
    kind: "text",
  };
  const space: MxSpace = {
    now: 5_000,
    assistants: [CODER],
    rooms: [ROOM],
    messages: [root, reply1],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 640, height: 600 }}>
      <ThreadPanel
        space={space}
        room={ROOM}
        sessions={[]}
        root={root}
        now={5_000}
        userName="你"
        actions={actions}
      />
    </div>,
    { router: false },
  );

  await userEvent.click(screen.getByRole("button", { name: "分叉话题" }));
  expect(forkTopic).toHaveBeenCalledWith({
    channelId: ROOM.id,
    threadSeq: 70,
  });

  await userEvent.hover(screen.getByText("iOS 模拟器占用 11.07 GiB"));
  await userEvent.click(screen.getByRole("button", { name: "从此处分叉" }).last());
  expect(forkTopic).toHaveBeenLastCalledWith({
    channelId: ROOM.id,
    threadSeq: 70,
    cutoffSeq: 71,
  });

  const forkedRoot: MxMessage = {
    seq: 80,
    roomId: ROOM.id,
    by: ME,
    at: 6_000,
    text: "",
    kind: "text",
    forwardedBundle: {
      title: "排查磁盘空间占用 (分支)",
      sourceChannelId: ROOM.id,
      sourceThread: 70,
      kind: "fork",
      cutoffSeq: 71,
      contiguousPrefix: true,
      sourceAssistantId: CODER.id,
      sourceThreadId: "bot:thread-coder",
      sourceRunId: "run-71",
      items: [
        { seq: 70, by: "user", text: root.text, createdAt: "2026-12-30T11:34:00.000Z" },
        { seq: 71, by: CODER.id, text: reply1.text, createdAt: "2026-12-30T11:38:00.000Z" },
      ],
    },
  };
  await using forkedScreen = await render(
    <div className="mx-root" style={{ width: 640, height: 600 }}>
      <ThreadPanel
        space={{ ...space, messages: [...space.messages, forkedRoot] }}
        room={ROOM}
        sessions={[]}
        root={forkedRoot}
        now={6_500}
        userName="你"
        actions={actions}
      />
    </div>,
    { router: false },
  );

  await expect.element(forkedScreen.getByText("分叉自：")).toBeVisible();
  await expect.element(forkedScreen.getByText("将复用原会话")).toBeVisible();
  await userEvent.click(forkedScreen.getByRole("button", { name: "排查磁盘空间占用" }));
  expect(openThread).toHaveBeenCalledWith(ROOM.id, 70);
});

it("displays the topic title inline, renames plain topics via header click, and opens standalone from the sidebar", async () => {
  const renameTopic = vi.fn();
  const onOpenStandalone = vi.fn();
  const actions: MxActions = {
    ...makeActions(),
    renameTopic,
  };
  const root: MxMessage = {
    seq: 77,
    roomId: ROOM.id,
    by: "lead",
    at: 1_000,
    text: "制作新年快乐网页",
    kind: "answer",
  };
  const space: MxSpace = {
    now: 2_000,
    assistants: [LEAD, CODER],
    rooms: [ROOM],
    messages: [root],
    topicTitles: {
      [`${ROOM.id}:${root.seq}`]: "新年快乐网页优化",
    },
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 640, height: 600 }}>
      <ThreadPanel
        space={space}
        room={ROOM}
        sessions={[]}
        root={root}
        now={2_000}
        userName="你"
        actions={actions}
        onOpenStandalone={onOpenStandalone}
      />
    </div>,
    { router: false },
  );

  const titleButton = screen.getByRole("button", { name: "修改话题标题：新年快乐网页优化" });
  await expect.element(titleButton).toBeVisible();

  await userEvent.click(titleButton);
  const input = screen.getByRole("textbox", { name: "重命名话题" });
  await expect.element(input).toHaveValue("新年快乐网页优化");
  await userEvent.clear(input);
  await userEvent.type(input, "新春专题页{Enter}");
  expect(renameTopic).toHaveBeenCalledExactlyOnceWith(ROOM.id, root.seq, "新春专题页");

  const standaloneButton = screen.getByRole("button", { name: "独立打开话题" });
  const shareButton = screen.getByRole("button", { name: "分享到聊天" });
  await expect.element(standaloneButton).toBeVisible();
  await expect.element(shareButton).toBeVisible();
  expect(
    Boolean(
      shareButton.element().compareDocumentPosition(standaloneButton.element()) &
      Node.DOCUMENT_POSITION_FOLLOWING,
    ),
  ).toBe(true);
  await userEvent.click(standaloneButton);
  expect(onOpenStandalone).toHaveBeenCalledOnce();
});

it("shows the right panel toggle when standalone or expanded", async () => {
  const actions = makeActions();
  const onToggleRightPanel = vi.fn();
  const root: MxMessage = {
    seq: 88,
    roomId: ROOM.id,
    by: "lead",
    at: 1_000,
    text: "独立打开的话题",
    kind: "answer",
  };
  const space: MxSpace = {
    now: 2_000,
    assistants: [LEAD, CODER],
    rooms: [ROOM],
    messages: [root],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 640, height: 600 }}>
      <ThreadPanel
        space={space}
        room={ROOM}
        sessions={[]}
        root={root}
        now={2_000}
        userName="你"
        actions={actions}
        standalone
        expanded
        rightPanelOpen={false}
        showRightPanelToggle
        rightPanelShortcutLabel="⌘\\"
        onToggleRightPanel={onToggleRightPanel}
      />
    </div>,
    { router: false },
  );

  const toggle = screen.getByRole("button", { name: "展开 / 收起右侧面板" });
  const shareButton = screen.getByRole("button", { name: "分享到聊天" });
  await expect.element(toggle).toBeVisible();
  await expect.element(shareButton).toBeVisible();
  expect(
    Boolean(
      shareButton.element().compareDocumentPosition(toggle.element()) &
      Node.DOCUMENT_POSITION_FOLLOWING,
    ),
  ).toBe(true);
  await userEvent.click(toggle);
  expect(onToggleRightPanel).toHaveBeenCalledOnce();
});

it("does not clip the status pill hover tooltip inside the thread header", async () => {
  const actions: MxActions = {
    ...makeActions(),
    archiveTopic: vi.fn(),
  };
  const root: MxMessage = {
    seq: 80,
    roomId: ROOM.id,
    by: ME,
    at: 1_000,
    text: "查找 agency_management 源码",
    kind: "text",
  };
  const reply: MxMessage = {
    seq: 81,
    roomId: ROOM.id,
    by: "lead",
    at: 1_500,
    text: "已找到源码路径",
    kind: "answer",
    thread: 80,
  };
  const space: MxSpace = {
    now: 2_000,
    assistants: [LEAD, CODER],
    rooms: [ROOM],
    messages: [root, reply],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 640, height: 600 }}>
      <ThreadPanel
        space={space}
        room={ROOM}
        sessions={[]}
        root={root}
        now={2_000}
        userName="你"
        actions={actions}
      />
    </div>,
    { router: false },
  );

  const settleBtn = screen.getByRole("button", { name: "收尾" }).element();
  expect(settleBtn.getAttribute("data-tip")).toBe("点击收尾");
  expect(settleBtn.getAttribute("data-tip-pos")).toBe("below");

  const headMain = settleBtn.closest(".mx-thread-head-main");
  expect(headMain).toBeInstanceOf(HTMLElement);
  const style = window.getComputedStyle(headMain!);
  expect(style.overflowY).toBe("visible");
  expect(style.overflowX).toBe("visible");
});

it("allows intra-thread quoting, sends replyTo, and jumps to the quoted message on click", async () => {
  const send = vi.fn(async () => null);
  const actions: MxActions = { ...makeActions(), send };
  const root: MxMessage = {
    seq: 90,
    roomId: ROOM.id,
    by: ME,
    at: 1_000,
    text: "帮我查一下这个报错",
    kind: "text",
  };
  const firstReply: MxMessage = {
    seq: 91,
    roomId: ROOM.id,
    by: "lead",
    at: 1_500,
    text: "第一步先看日志里的超时配置",
    kind: "answer",
    thread: 90,
  };
  const secondReply: MxMessage = {
    seq: 92,
    roomId: ROOM.id,
    by: ME,
    at: 2_000,
    text: "我确认过配置是 30 秒",
    kind: "text",
    thread: 90,
    replyTo: 91,
  };
  const space: MxSpace = {
    now: 3_000,
    assistants: [LEAD, CODER],
    rooms: [ROOM],
    messages: [root, firstReply, secondReply],
  };

  await using screen = await render(
    <div className="mx-root" style={{ width: 640, height: 600 }}>
      <ThreadPanel
        space={space}
        room={ROOM}
        sessions={[]}
        root={root}
        now={3_000}
        userName="你"
        actions={actions}
      />
    </div>,
    { router: false },
  );

  // Clicking quote block inside the topic jumps to and flashes the original message.
  const quoteJumpBtn = screen.getByRole("button", {
    name: /跳转到原消息：第一步先看日志里的超时配置/,
  });
  await userEvent.click(quoteJumpBtn);
  const targetMsg = document.querySelector<HTMLElement>('[data-chat-msg="91"]');
  expect(targetMsg?.dataset.jumpFlash).toBe("true");

  // Hovering/focusing a topic message exposes the reply button.
  const replyButton = document.querySelector<HTMLButtonElement>(
    '[data-chat-msg="91"] button[aria-label="回复"]',
  );
  expect(replyButton).not.toBeNull();
  replyButton!.click();

  await expect.element(screen.getByRole("button", { name: "取消回复" })).toBeVisible();

  const textbox = screen.getByRole("combobox");
  await userEvent.click(textbox);
  await userEvent.keyboard("好的按这个查{Enter}");
  expect(send).toHaveBeenCalledWith(
    ROOM.id,
    "好的按这个查",
    root.seq,
    undefined,
    undefined,
    firstReply.seq,
  );
  await expect.element(screen.getByRole("button", { name: "取消回复" })).not.toBeInTheDocument();
});
