import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ChatJumpPills, type JumpAlign, useChatJumpPills } from "./ChatJumpPills";
import { MessengerConversation } from "./MessengerConversation";
import { useAutoScroll } from "./messengerHooks";
import type { MxActions, MxAssistant, MxMessage, MxRoom, MxSpace } from "./messengerModel";
import { ThreadPanel } from "./ThreadPanel";
import type { BotSpaceConnection } from "./useBotSpace";
import "./messenger.css";

const ASSISTANTS: ReadonlyArray<MxAssistant> = [
  {
    id: "mira",
    name: "主管",
    tagline: "总调度",
    canDispatch: true,
    ink: "#8b6ff5",
    shape: "orb",
  },
  {
    id: "dev",
    name: "开发助手",
    tagline: "写代码",
    canDispatch: false,
    ink: "#10b981",
    shape: "squircle",
  },
];

function makeMessage(seq: number, partial?: Partial<MxMessage>): MxMessage {
  return {
    seq,
    roomId: "ch-test",
    by: seq % 2 === 0 ? "mira" : "me",
    at: 1_700_000_000_000 + seq * 1000,
    text: `第 ${seq} 条消息内容，用于撑开滚动高度验证上下悬浮提示机制。`,
    kind: "text",
    ...partial,
  };
}

function Harness(props: {
  readonly scopeKey?: string;
  readonly initialMessages: ReadonlyArray<MxMessage>;
  readonly initialRoomMessages?: ReadonlyArray<MxMessage>;
  readonly initialReadSeq?: number;
  readonly initialUnreadCount?: number;
  readonly activeThreadSeq?: number;
  readonly seenDelayMs?: number;
  readonly onJump?: (seq: number, align: JumpAlign) => void;
}) {
  const [messages, setMessages] = useState<ReadonlyArray<MxMessage>>(props.initialMessages);
  const [roomMessages, setRoomMessages] = useState<ReadonlyArray<MxMessage>>(
    props.initialRoomMessages ?? props.initialMessages,
  );
  const [activeThreadSeq, setActiveThreadSeq] = useState<number | undefined>(props.activeThreadSeq);
  const { attach, isAway, pauseFollowing, scrollToBottom, element } = useAutoScroll();

  const jumpToSeq = (seq: number, align: JumpAlign) => {
    props.onJump?.(seq, align);
    pauseFollowing();
    const target = element?.querySelector<HTMLElement>(`[data-chat-msg="${seq}"]`);
    if (target) {
      target.scrollIntoView({ block: align === "top" ? "start" : "center", behavior: "instant" });
      target.dataset.jumpFlash = "true";
    }
  };

  const controller = useChatJumpPills({
    scopeKey: props.scopeKey ?? "ch-test",
    scrollElement: element,
    isAway,
    messages,
    visibleMessages: messages,
    allRoomMessages: roomMessages,
    activeThreadSeq,
    initialReadSeq: props.initialReadSeq,
    initialUnreadCount: props.initialUnreadCount,
    assistants: ASSISTANTS,
    topInset: 48,
    bottomInset: 64,
    seenDelayMs: props.seenDelayMs ?? 120,
    onJumpToSeq: jumpToSeq,
    onScrollToBottom: scrollToBottom,
  });

  return (
    <div
      className="mx-root"
      style={{ width: 640, height: 420, display: "flex", flexDirection: "column" }}
    >
      <div className="mx-conv-main" style={{ flex: 1, minHeight: 0, position: "relative" }}>
        <div className="mx-scroll-wrap" style={{ height: 420 }}>
          <div
            className="mx-scroll"
            ref={attach}
            data-testid="scroller"
            style={{ height: 420, overflowY: "auto", paddingTop: 56, paddingBottom: 80 }}
          >
            <div className="mx-scroll-inner">
              {messages.map((msg) => (
                <div
                  key={msg.seq}
                  className="mx-msg"
                  data-chat-msg={msg.seq}
                  style={{ minHeight: 90, padding: "12px 16px" }}
                >
                  {msg.text}
                </div>
              ))}
            </div>
          </div>
          <ChatJumpPills controller={controller} />
        </div>
      </div>

      {/* Test action triggers */}
      <div style={{ display: "none" }}>
        <button
          type="button"
          data-testid="add-two-new"
          onClick={() => {
            const next1 = makeMessage(13, { by: "mira", text: "底部新到达的第 1 条消息" });
            const next2 = makeMessage(14, { by: "dev", text: "底部新到达的第 2 条消息" });
            setMessages((prev) => [...prev, next1, next2]);
            setRoomMessages((prev) => [...prev, next1, next2]);
          }}
        >
          add-two-new
        </button>
        <button
          type="button"
          data-testid="add-mention"
          onClick={() => {
            const next = makeMessage(15, {
              by: "dev",
              mentions: ["user"],
              text: "@你 请确认一下指标 ID",
            });
            setMessages((prev) => [...prev, next]);
            setRoomMessages((prev) => [...prev, next]);
          }}
        >
          add-mention
        </button>
        <button
          type="button"
          data-testid="stream-working-top"
          onClick={() => {
            setMessages((prev) =>
              prev.map((m) =>
                m.seq === 2 ? { ...m, state: "working", text: "流式输出中：正在读取 git log…" } : m,
              ),
            );
          }}
        >
          stream-working-top
        </button>
        <button
          type="button"
          data-testid="finish-task-top"
          onClick={() => {
            setMessages((prev) =>
              prev.map((m) =>
                m.seq === 2
                  ? {
                      ...m,
                      state: "done",
                      task: {
                        id: "t-2",
                        title: "核查代码落地",
                        requesterId: "mira",
                        doerId: "dev",
                        roomId: "ch-test",
                        status: "done",
                        brief: "",
                        startedAt: 1,
                      },
                    }
                  : m,
              ),
            );
          }}
        >
          finish-task-top
        </button>
        <button
          type="button"
          data-testid="add-thread-replies-top"
          onClick={() => {
            setRoomMessages((prev) => [
              ...prev,
              makeMessage(101, { by: "dev", thread: 2, text: "话题新回复 1" }),
              makeMessage(102, { by: "dev", thread: 2, text: "话题新回复 2" }),
            ]);
          }}
        >
          add-thread-replies-top
        </button>
        <button type="button" data-testid="open-thread-2" onClick={() => setActiveThreadSeq(2)}>
          open-thread-2
        </button>
      </div>
    </div>
  );
}

it("shows idle circular back-to-latest button when scrolled up without new messages, and switches to new-message count & @you when new messages arrive", async () => {
  await page.viewport(720, 560);
  const initial = Array.from({ length: 12 }, (_, idx) => makeMessage(idx + 1));
  const onJump = vi.fn();
  const screen = await render(<Harness initialMessages={initial} onJump={onJump} />);
  try {
    const scroller = screen.getByTestId("scroller").element() as HTMLDivElement;

    // Scroll up to the top manually
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true }));
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new Event("scroll"));

    await expect
      .poll(() => screen.container.querySelector('[data-chat-jump="latest"]'))
      .not.toBeNull();

    // Two new incoming messages land below viewport
    (screen.getByTestId("add-two-new").element() as HTMLButtonElement).click();

    await expect
      .poll(() => screen.container.querySelector('[data-chat-jump="new-below"]')?.textContent)
      .toBe("2 条新消息");
    expect(screen.container.querySelector('[data-chat-jump="latest"]')).toBeNull();

    // Clicking jumps to the FIRST unseen new message (seq 13, align "top")
    (screen.container.querySelector('[data-chat-jump="new-below"]') as HTMLButtonElement).click();
    expect(onJump).toHaveBeenCalledWith(13, "top");

    // Scroll back up and receive an @you message below -> brand accent @ 你 preempts ordinary count
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true }));
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new Event("scroll"));
    (screen.getByTestId("add-mention").element() as HTMLButtonElement).click();

    await expect
      .poll(() => screen.container.querySelector('[data-chat-jump="mention-below"]')?.textContent)
      .toBe("@ 你");
    expect(screen.container.querySelector('[data-chat-jump="new-below"]')).toBeNull();
  } finally {
    await screen.unmount();
  }
});

it("notifies above-viewport terminal task completion without triggering on streaming working updates, and notifies older thread replies", async () => {
  await page.viewport(720, 560);
  const initial = Array.from({ length: 12 }, (_, idx) =>
    idx + 1 === 2
      ? makeMessage(2, {
          by: "mira",
          state: "working",
          task: {
            id: "t-2",
            title: "核查代码落地",
            requesterId: "mira",
            doerId: "dev",
            roomId: "ch-test",
            status: "running",
            brief: "",
            startedAt: 1,
          },
        })
      : makeMessage(idx + 1),
  );
  const onJump = vi.fn();
  const screen = await render(<Harness initialMessages={initial} onJump={onJump} />);
  try {
    // Streaming update on off-screen working message #2 must NOT pop a top pill
    (screen.getByTestId("stream-working-top").element() as HTMLButtonElement).click();
    await expect
      .poll(() => screen.container.querySelector('[data-chat-msg="2"]')?.textContent)
      .toContain("流式输出中");
    expect(screen.container.querySelector('[data-chat-pills="above"]')).toBeNull();

    // Task #2 reaches terminal "done" state while off-screen above -> top pill appears
    (screen.getByTestId("finish-task-top").element() as HTMLButtonElement).click();
    await expect
      .poll(() => screen.container.querySelector('[data-chat-jump="change-above"]')?.textContent)
      .toBe("1 条任务已完成");

    // Click jumps up to seq 2 and immediately clears the one-shot change alert
    (
      screen.container.querySelector('[data-chat-jump="change-above"]') as HTMLButtonElement
    ).click();
    expect(onJump).toHaveBeenCalledWith(2, "center");
    await expect
      .poll(() => screen.container.querySelector('[data-chat-jump="change-above"]'))
      .toBeNull();

    // Scroll back to bottom, then add 2 replies inside older thread #2
    const scroller = screen.getByTestId("scroller").element() as HTMLDivElement;
    scroller.scrollTop = scroller.scrollHeight;
    scroller.dispatchEvent(new Event("scroll"));
    await expect.poll(() => scroller.scrollTop > 200).toBe(true);

    (screen.getByTestId("add-thread-replies-top").element() as HTMLButtonElement).click();
    await expect
      .poll(
        () => screen.container.querySelector('[data-chat-jump="thread-news-above"]')?.textContent,
      )
      .toBe("话题有 2 条新回复");

    // Opening thread #2 immediately clears the thread-news pill
    (screen.getByTestId("open-thread-2").element() as HTMLButtonElement).click();
    await expect
      .poll(() => screen.container.querySelector('[data-chat-jump="thread-news-above"]'))
      .toBeNull();
  } finally {
    await screen.unmount();
  }
});

it("tracks unanswered choice card direction (up vs down vs hidden in view) and prioritizes initial unread mentions above", async () => {
  await page.viewport(720, 560);
  const initial = Array.from({ length: 12 }, (_, idx) => {
    const seq = idx + 1;
    if (seq === 2) {
      return makeMessage(seq, {
        by: "dev",
        mentions: ["user"],
        text: "@你 请先看这条高优消息",
      });
    }
    if (seq === 4) {
      return makeMessage(seq, {
        by: "dev",
        choice: {
          title: "是否继续推送 MR？",
          options: [{ label: "确认推送" }, { label: "暂缓" }],
        },
      });
    }
    return makeMessage(seq, { by: "mira" });
  });

  const screen = await render(
    <Harness
      initialMessages={initial}
      initialReadSeq={1}
      initialUnreadCount={11}
      seenDelayMs={80}
    />,
  );
  try {
    // Initially at bottom: top shows @ 你 (preempting N 条未读), bottom shows ask card pointing up
    await expect
      .poll(() => screen.container.querySelector('[data-chat-jump="mention-above"]')?.textContent)
      .toBe("@ 你");
    await expect
      .poll(() =>
        screen.container.querySelector('[data-chat-jump="ask"]')?.getAttribute("data-ask-side"),
      )
      .toBe("up");
    expect(screen.container.querySelector('[data-chat-jump="ask"]')?.textContent).toContain(
      "开发助手 等你确认",
    );

    // Scroll to the very top so choice card #4 sits BELOW viewport -> ask arrow flips to "down"
    const scroller = screen.getByTestId("scroller").element() as HTMLDivElement;
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true }));
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new Event("scroll"));

    await expect
      .poll(() =>
        screen.container.querySelector('[data-chat-jump="ask"]')?.getAttribute("data-ask-side"),
      )
      .toBe("down");

    // Scroll directly to choice card #4 -> ask pill disappears while card is visible
    const cardRow = scroller.querySelector<HTMLElement>('[data-chat-msg="4"]')!;
    cardRow.scrollIntoView({ block: "center", behavior: "instant" });
    scroller.dispatchEvent(new Event("scroll"));

    await expect.poll(() => screen.container.querySelector('[data-chat-jump="ask"]')).toBeNull();
  } finally {
    await screen.unmount();
  }
});

const NOOP_ACTIONS: MxActions = {
  openRoom: () => {},
  openThread: () => {},
  closePanel: () => {},
  openTasks: () => {},
  replyTo: () => {},
  toggleReaction: () => {},
  answer: () => {},
  archiveTask: () => {},
  send: () => Promise.resolve(null),
  openSession: () => {},
};

const EMPTY_BOT_SPACE: BotSpaceConnection = {
  snapshot: null,
  error: null,
  command: () => Promise.resolve(null),
};

it("aligns jump pills to the right edge of the centered message column in MessengerConversation and tracks new replies in ThreadPanel", async () => {
  await page.viewport(1280, 720);

  const room: MxRoom = {
    id: "ch-align",
    kind: "channel",
    title: "经营管理新政策",
    members: ["me", "mira", "dev"],
    lastAt: 1_700_000_020_000,
    readSeq: 1,
    unread: 11,
  };
  const mainMessages: MxMessage[] = Array.from({ length: 12 }, (_, idx) =>
    makeMessage(idx + 1, {
      roomId: room.id,
      by: idx === 0 ? "me" : "mira",
      text: `第 ${idx + 1} 条长消息内容：核对 Arena 经营管理列表页 6 字段代码落地状态与 progress 取数口径说明。`.repeat(
        3,
      ),
    }),
  );
  const space: MxSpace = {
    now: 1_700_000_030_000,
    assistants: [...ASSISTANTS],
    rooms: [room],
    messages: mainMessages,
    bindings: [],
  };

  const convScreen = await render(
    <div className="mx-root" style={{ width: 1200, height: 640, display: "flex" }}>
      <MessengerConversation
        space={space}
        room={room}
        sessions={[]}
        now={space.now}
        userName="你"
        actions={NOOP_ACTIONS}
        replyTo={null}
        settingsOpen={false}
        mediaOpen={false}
        rightPanelOpen={false}
        showRightPanelToggle={false}
        rightPanelShortcutLabel={null}
        botSpace={EMPTY_BOT_SPACE}
        providers={[]}
        demo={false}
        onToggleSettings={() => {}}
        onToggleMedia={() => {}}
        onToggleRightPanel={() => {}}
      />
    </div>,
  );
  try {
    // At bottom of an unread room -> top-right unread pill appears aligned with .mx-scroll-inner right edge
    await expect
      .poll(() => convScreen.container.querySelector('[data-chat-jump="unread-above"]'))
      .not.toBeNull();

    const scroller = convScreen.container.querySelector<HTMLDivElement>(
      ".mx-conv-main .mx-scroll",
    )!;
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -200, bubbles: true }));
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new Event("scroll"));

    await expect
      .poll(() => convScreen.container.querySelector('[data-chat-jump="new-below"]'))
      .not.toBeNull();

    const innerRect = convScreen.container
      .querySelector<HTMLElement>(".mx-conv-main .mx-scroll-inner")!
      .getBoundingClientRect();
    const bottomPillRect = convScreen.container
      .querySelector<HTMLElement>('[data-chat-jump="new-below"]')!
      .getBoundingClientRect();

    expect(Math.abs(bottomPillRect.right - innerRect.right)).toBeLessThanOrEqual(4);
  } finally {
    await convScreen.unmount();
  }

  // ThreadPanel integration: scrolled up + new reply arrives -> shows "1 条新消息"
  const threadRoot = makeMessage(100, {
    roomId: room.id,
    by: "me",
    text: "话题主消息：请核查 6 字段写入代码",
  });
  const initialReplies: MxMessage[] = Array.from({ length: 10 }, (_, idx) =>
    makeMessage(101 + idx, {
      roomId: room.id,
      thread: 100,
      by: "dev",
      text: `话题第 ${idx + 1} 条回复：已完成检查与单测验证。`.repeat(3),
    }),
  );

  function ThreadHarness() {
    const [msgs, setMsgs] = useState<MxMessage[]>([threadRoot, ...initialReplies]);
    const threadSpace: MxSpace = {
      now: 1_700_000_050_000,
      assistants: [...ASSISTANTS],
      rooms: [room],
      messages: msgs,
      bindings: [],
    };
    return (
      <div className="mx-root" style={{ width: 640, height: 520, display: "flex" }}>
        <ThreadPanel
          space={threadSpace}
          room={room}
          root={threadRoot}
          sessions={[]}
          now={threadSpace.now}
          userName="你"
          actions={NOOP_ACTIONS}
          standalone
        />
        <button
          type="button"
          data-testid="add-thread-reply"
          style={{ display: "none" }}
          onClick={() =>
            setMsgs((prev) => [
              ...prev,
              makeMessage(200, {
                roomId: room.id,
                thread: 100,
                by: "dev",
                text: "最新一条话题回复",
              }),
            ])
          }
        >
          add
        </button>
      </div>
    );
  }

  const threadScreen = await render(<ThreadHarness />);
  try {
    const scroller = threadScreen.container.querySelector<HTMLDivElement>(".mx-scroll")!;
    scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -200, bubbles: true }));
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new Event("scroll"));

    await expect
      .poll(() => threadScreen.container.querySelector('[data-chat-jump="latest"]'))
      .not.toBeNull();

    (threadScreen.getByTestId("add-thread-reply").element() as HTMLButtonElement).click();

    await expect
      .poll(() => threadScreen.container.querySelector('[data-chat-jump="new-below"]')?.textContent)
      .toBe("1 条新消息");
  } finally {
    await threadScreen.unmount();
  }
});
