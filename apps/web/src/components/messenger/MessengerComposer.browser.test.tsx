import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import "./messenger.css";
import { MessengerComposer } from "./MessengerComposer";
import { resetMessengerComposerDrafts } from "./messengerDraftStore";
import {
  ME,
  type MxActions,
  type MxAssistant,
  type MxRoom,
  type MxSpace,
  type MxTask,
} from "./messengerModel";

const lead: MxAssistant = {
  id: "lead",
  name: "主管",
  tagline: "空间的协调者",
  canDispatch: true,
  ink: "#3f4fd8",
  shape: "orb",
};
const dev: MxAssistant = {
  id: "dev",
  name: "开发助手",
  tagline: "写代码、修 bug",
  canDispatch: false,
  ink: "#12b76a",
  shape: "squircle",
};
const channel: MxRoom = {
  id: "general",
  kind: "channel",
  title: "大厅",
  members: [ME, lead.id, dev.id],
  lastAt: 0,
  unread: 0,
};
const dm: MxRoom = {
  id: "dm-lead",
  kind: "dm",
  title: "主管",
  assistantId: lead.id,
  members: [ME, lead.id],
  lastAt: 0,
  unread: 0,
};
const weather: MxTask = {
  id: "t-1",
  title: "查天气",
  requesterId: lead.id,
  doerId: dev.id,
  roomId: channel.id,
  status: "done",
  brief: "查一下明天的天气",
  startedAt: 0,
};
const space: MxSpace = {
  assistants: [lead, dev],
  rooms: [channel, dm],
  messages: [
    {
      seq: 1,
      roomId: channel.id,
      by: lead.id,
      at: 0,
      text: "",
      kind: "dispatch",
      task: weather,
    },
  ],
  now: 0,
};

const actions = (send: MxActions["send"]): MxActions => ({
  openRoom: vi.fn(),
  openThread: vi.fn(),
  closePanel: vi.fn(),
  openTasks: vi.fn(),
  replyTo: vi.fn(),
  toggleReaction: vi.fn(),
  answer: vi.fn(),
  archiveTask: vi.fn(),
  send,
  openSession: vi.fn(),
});

function useCleanDrafts() {
  resetMessengerComposerDrafts();
  return {
    [Symbol.dispose]() {
      resetMessengerComposerDrafts();
    },
  };
}

async function mount(
  room: MxRoom,
  send: MxActions["send"] = vi.fn(),
  onQuoteRef?: (quote: (text: string) => boolean) => void,
  onAssistantMentionRef?: (mention: (assistantId: string) => boolean) => void,
  onRestoreDraftRef?: (restore: (text: string) => boolean) => void,
) {
  resetMessengerComposerDrafts();
  const screen = await render(
    <div className="mx-root">
      <MessengerComposer
        space={space}
        room={room}
        actions={actions(send)}
        userName="你"
        {...(onQuoteRef === undefined ? {} : { onQuoteRef })}
        {...(onAssistantMentionRef === undefined ? {} : { onAssistantMentionRef })}
        {...(onRestoreDraftRef === undefined ? {} : { onRestoreDraftRef })}
      />
    </div>,
    { router: "/" },
  );
  const input = screen.getByRole("combobox");
  await userEvent.click(input);
  return { screen, input };
}

it("offers a flat list of assistants and recent topics after an @ in a channel and inserts on Enter", async () => {
  const { screen, input } = await mount(channel);

  await userEvent.keyboard("@");

  const picker = screen.getByRole("listbox", { name: "可 @ 的助手和话题" });
  await expect.element(picker).toBeVisible();
  await expect.element(screen.getByRole("tablist")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("option", { name: /主管/ })).toBeVisible();
  await expect.element(screen.getByRole("option", { name: /开发助手/ })).toBeVisible();
  await expect.element(screen.getByRole("option", { name: /查天气/ })).toBeVisible();

  await userEvent.keyboard("{Enter}");

  await expect
    .element(input.element().querySelector('[data-raw="@主管"]') as HTMLElement | null)
    .toHaveTextContent("@主管");
  await expect.element(picker).not.toBeInTheDocument();
  await expect.element(input).toHaveFocus();

  // Picking a recent topic inserts a topic mention pill.
  await userEvent.keyboard("@查天气");
  await expect
    .element(screen.getByRole("option", { name: /查天气/ }))
    .toHaveAttribute("aria-selected", "true");
  await userEvent.keyboard("{Enter}");
  await expect
    .element(input.element().querySelector('[data-raw="@话题[查天气]"]') as HTMLElement | null)
    .toHaveTextContent("查天气");
});

it("filters assistants while typing, moves with the arrows, and inserts the highlighted row", async () => {
  const send = vi.fn();
  const { screen, input } = await mount(channel, send);

  await userEvent.keyboard("@开发");

  await expect
    .element(screen.getByRole("option", { name: /开发助手/ }))
    .toHaveAttribute("aria-selected", "true");
  await expect.element(screen.getByRole("option", { name: /主管/ })).not.toBeInTheDocument();

  await userEvent.keyboard("{Enter}");

  const chip = input.element().querySelector('[data-raw="@开发助手"]');
  expect(chip).not.toBeNull();
  await expect.element(chip as HTMLElement).toHaveTextContent("@开发助手");

  // Backspace after the trailing space removes the whole mention chip in one step.
  await userEvent.keyboard("{Backspace}{Backspace}");
  expect(input.element().querySelector('[data-raw="@开发助手"]')).toBeNull();

  await userEvent.keyboard("@{ArrowDown}{Enter}看看{Enter}");
  expect(send).toHaveBeenCalledExactlyOnceWith(channel.id, "@开发助手 看看", undefined, undefined);
});

it("closes the picker on Escape and arrow left/right", async () => {
  const { screen, input } = await mount(channel);

  await userEvent.keyboard("@");
  await expect.element(screen.getByRole("listbox")).toBeVisible();

  await userEvent.keyboard("{ArrowRight}");
  await expect.element(screen.getByRole("listbox")).not.toBeInTheDocument();

  await userEvent.keyboard(" @");
  await expect.element(screen.getByRole("listbox")).toBeVisible();

  await userEvent.keyboard("{Escape}");
  await expect.element(screen.getByRole("listbox")).not.toBeInTheDocument();
  await expect.element(input).toHaveTextContent("@ @");
});

it("does not open the picker in a private chat", async () => {
  const send = vi.fn();
  const { screen } = await mount(dm, send);

  await userEvent.keyboard("@");
  await expect.element(screen.getByRole("listbox")).not.toBeInTheDocument();

  await userEvent.keyboard("{Enter}");
  expect(send).toHaveBeenCalledExactlyOnceWith(dm.id, "@", undefined, undefined);
});

it("sends what was typed when nothing matches", async () => {
  const send = vi.fn();
  const { screen, input } = await mount(channel, send);

  await userEvent.keyboard("@没有这个名字{Enter}");

  await expect.element(screen.getByRole("option")).not.toBeInTheDocument();
  expect(send).toHaveBeenCalledExactlyOnceWith(channel.id, "@没有这个名字", undefined, undefined);
  await expect.element(input).toHaveTextContent("");
});

it("keeps the next topic draft when the previous send is acknowledged", async () => {
  const first = Promise.withResolvers<string | null>();
  const send = vi
    .fn<MxActions["send"]>()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValue(null);
  await using screen = await render(
    <div className="mx-root">
      <MessengerComposer
        space={space}
        room={channel}
        actions={actions(send)}
        userName="你"
        thread={1}
        topicRecipient={dev.name}
      />
    </div>,
  );
  const input = screen.getByRole("combobox");
  await userEvent.click(input);
  await userEvent.keyboard("第一条{Enter}");
  await expect.element(input).toHaveTextContent("");
  await expect.element(screen.getByRole("button", { name: "发送", exact: true })).toBeDisabled();
  await input.fill("第二条");
  first.resolve(null);
  await expect.element(input).toHaveTextContent("第二条");
  await userEvent.keyboard("{Enter}");
  expect(send.mock.calls).toEqual([
    [channel.id, "第一条", 1, undefined],
    [channel.id, "第二条", 1, undefined],
  ]);
});

it("clears immediately on send and restores the draft if sending fails", async () => {
  const first = Promise.withResolvers<string | null>();
  const send = vi.fn<MxActions["send"]>().mockReturnValueOnce(first.promise);
  const { screen, input } = await mount(channel, send);

  await userEvent.keyboard("继续{Enter}");
  await expect.element(input).toHaveTextContent("");
  await expect.element(screen.getByRole("button", { name: "发送", exact: true })).toBeDisabled();

  first.resolve("发送失败");
  await expect.element(input).toHaveTextContent("继续");
});

it("inserts a quoted selection as an inline citation chip, edits it via popover, and sends it", async () => {
  const send = vi.fn();
  let quote: ((text: string) => boolean) | undefined;
  const { screen, input } = await mount(channel, send, (registered) => {
    quote = registered;
  });

  quote!("引用第一段话");
  await expect.element(screen.getByText("引用第一段话")).toBeVisible();
  expect(input.element().querySelector('[data-bot-quote-chip="true"]')).not.toBeNull();

  await userEvent.click(screen.getByRole("button", { name: "编辑引用" }));
  const editor = page.getByRole("textbox", { name: "编辑引用内容" });
  await userEvent.clear(editor);
  await userEvent.type(editor, "改成引用第二段话");
  await userEvent.click(page.getByRole("button", { name: "保存" }));

  await expect.element(screen.getByText("改成引用第二段话")).toBeVisible();
  await userEvent.keyboard("帮我看看");
  await userEvent.keyboard("{Enter}");

  expect(send).toHaveBeenCalledExactlyOnceWith(
    channel.id,
    "改成引用第二段话 帮我看看",
    undefined,
    undefined,
  );
  await expect.element(input).toHaveTextContent("");
  await expect.element(screen.getByText("改成引用第二段话")).not.toBeInTheDocument();
});

it("adds an assistant mention once from a message action in a channel", async () => {
  const send = vi.fn();
  let mention: ((assistantId: string) => boolean) | undefined;
  const { input } = await mount(channel, send, undefined, (registered) => {
    mention = registered;
  });

  expect(mention!("dev")).toBe(true);
  expect(mention!("dev")).toBe(false);

  await vi.waitFor(() =>
    expect(
      input.element().querySelector('[data-kind="assistant"][data-raw="@开发助手"]'),
    ).not.toBeNull(),
  );
  const chip = input
    .element()
    .querySelector('[data-kind="assistant"][data-raw="@开发助手"]') as HTMLElement;
  await expect.element(chip).toHaveTextContent("@开发助手");

  await userEvent.keyboard("请接一下{Enter}");
  expect(send).toHaveBeenCalledExactlyOnceWith(
    channel.id,
    "@开发助手 请接一下",
    undefined,
    undefined,
  );
});

it("does not add assistant mentions in a private chat", async () => {
  let mention: ((assistantId: string) => boolean) | undefined;
  const { input } = await mount(dm, undefined, undefined, (registered) => {
    mention = registered;
  });

  expect(mention!("lead")).toBe(false);
  expect(input.element().textContent).toBe("");
});

it("shows a single attachment entry point", async () => {
  const { screen } = await mount(channel);

  await expect.element(screen.getByRole("button", { name: "附件" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "表情" })).not.toBeInTheDocument();
});

it("hides the assistant selector in channels, defaults placeholder to chief, and follows the last replying assistant with a switch-back hint", async () => {
  const send = vi.fn();
  const { screen } = await mount(channel, send);

  await expect
    .element(screen.getByRole("button", { name: "选择应答助手" }))
    .not.toBeInTheDocument();
  await expect.element(screen.getByText("Keep going, 主管 will receive it…")).toBeVisible();

  await userEvent.keyboard("帮忙写一个网页{Enter}");
  expect(send).toHaveBeenLastCalledWith(channel.id, "帮忙写一个网页", undefined, undefined);

  // After another assistant replies in the main channel, placeholder follows it and hints how to switch back.
  const switchedSpace: MxSpace = {
    ...space,
    messages: [
      ...space.messages,
      {
        seq: 99,
        roomId: channel.id,
        by: dev.id,
        at: 2_000,
        text: "网页初版写好了",
        kind: "answer",
      },
    ],
  };
  await using switchedScreen = await render(
    <div className="mx-root">
      <MessengerComposer
        space={switchedSpace}
        room={channel}
        actions={actions(send)}
        userName="你"
      />
    </div>,
  );
  await expect
    .element(
      switchedScreen.getByText("Keep going, 开发助手 will receive it (@主管 to switch back)…"),
    )
    .toBeVisible();

  // Single-bot DM does not show the assistant selector and sends plain text without @mention.
  const dmSend = vi.fn();
  const { screen: dmScreen } = await mount(dm, dmSend);
  await expect
    .element(dmScreen.getByRole("button", { name: "选择应答助手" }))
    .not.toBeInTheDocument();
  await userEvent.keyboard("直接私信{Enter}");
  expect(dmSend).toHaveBeenCalledExactlyOnceWith(dm.id, "直接私信", undefined, undefined);
});

it("overlays the conversation bottom without clipping the scroll area or covering the jump-to-bottom button", async () => {
  await using screen = await render(
    <div className="mx-root" style={{ height: 480, width: 720 }}>
      <div className="mx-conv-main" data-testid="conv-main">
        <div className="mx-scroll-wrap">
          <div className="mx-scroll" data-testid="scroll">
            <div className="mx-scroll-inner" style={{ height: 1200 }} />
          </div>
          <button type="button" className="mx-to-bottom">
            回到最新
          </button>
        </div>
        <MessengerComposer space={space} room={dm} actions={actions(vi.fn())} userName="你" />
      </div>
    </div>,
    { router: "/" },
  );

  const convMain = screen.getByTestId("conv-main").element() as HTMLElement;
  const scroll = screen.getByTestId("scroll").element() as HTMLElement;
  const tray = convMain.querySelector(".mx-composer-tray") as HTMLElement;
  const shell = tray.querySelector('[data-slot="composer-shell"]') as HTMLElement;
  const toBottom = screen.getByRole("button", { name: "回到最新" }).element() as HTMLElement;

  await vi.waitFor(() => {
    expect(convMain.style.getPropertyValue("--mx-composer-height")).not.toBe("");
  });

  const convRect = convMain.getBoundingClientRect();
  const scrollRect = scroll.getBoundingClientRect();
  const trayRect = tray.getBoundingClientRect();
  const toBottomRect = toBottom.getBoundingClientRect();

  // Scroll viewport reaches all the way to the bottom of the conversation container.
  expect(Math.abs(scrollRect.bottom - convRect.bottom)).toBeLessThanOrEqual(1);
  // Tray itself passes pointer events through so messages beside/below the card stay interactive.
  expect(getComputedStyle(tray).pointerEvents).toBe("none");
  expect(getComputedStyle(shell).pointerEvents).toBe("auto");
  // Jump-to-bottom pill sits cleanly above the floating composer tray.
  expect(toBottomRect.bottom).toBeLessThanOrEqual(trayRect.top);
});

it("restores recalled message text into the composer for editing and preserves existing drafts", async () => {
  const send = vi.fn();
  let restore: ((text: string) => boolean) | undefined;
  const { input } = await mount(channel, send, undefined, undefined, (registered) => {
    restore = registered;
  });

  expect(restore!("   ")).toBe(false);
  expect(restore!("@开发助手 先看下这个")).toBe(true);
  await expect.element(input).toHaveTextContent("@开发助手 先看下这个");

  await userEvent.keyboard(" 再补一句");
  await userEvent.keyboard("{Enter}");
  expect(send).toHaveBeenCalledWith(
    channel.id,
    "@开发助手 先看下这个 再补一句",
    undefined,
    undefined,
  );
  await expect.element(input).toHaveTextContent("");

  await userEvent.keyboard("草稿");
  expect(restore!("撤回的内容")).toBe(true);
  await expect.element(input).toHaveTextContent("草稿撤回的内容");
  await userEvent.keyboard("{Enter}");
  expect(send).toHaveBeenLastCalledWith(channel.id, "草稿\n\n撤回的内容", undefined, undefined);
});

it("steers by default on Enter and queues on Mod+Enter when sessionBusy is true", async () => {
  const send = vi.fn().mockResolvedValue(null);
  await using screen = await render(
    <div className="mx-root">
      <MessengerComposer
        space={space}
        room={channel}
        actions={actions(send)}
        userName="你"
        thread={8}
        sessionBusy
      />
    </div>,
    { router: "/" },
  );

  const input = screen.getByRole("combobox").first();
  await userEvent.click(input);
  await userEvent.keyboard("默认引导发一条{Enter}");
  expect(send).toHaveBeenCalledWith(channel.id, "默认引导发一条", 8, undefined);

  await userEvent.keyboard("排队发一条");
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  if (send.mock.calls.length < 2) {
    await userEvent.keyboard("{Meta>}{Enter}{/Meta}");
  }
  expect(send).toHaveBeenLastCalledWith(channel.id, "排队发一条", 8, undefined, "queue");
});

it("preserves separate drafts when switching rooms on the same mounted composer", async () => {
  using _drafts = useCleanDrafts();
  const send = vi.fn().mockResolvedValue(null);
  const view = (room: MxRoom) => (
    <div className="mx-root">
      <MessengerComposer space={space} room={room} actions={actions(send)} userName="你" />
    </div>
  );
  await using screen = await render(view(channel), { router: "/" });

  const input = screen.getByRole("combobox");
  await userEvent.click(input);
  await userEvent.keyboard("频道里的草稿");
  await expect.element(input).toHaveTextContent("频道里的草稿");

  await screen.rerender(view(dm));
  await expect.element(input).toHaveTextContent("");
  await userEvent.click(input);
  await userEvent.keyboard("私聊里的草稿");
  await expect.element(input).toHaveTextContent("私聊里的草稿");

  await screen.rerender(view(channel));
  await expect.element(input).toHaveTextContent("频道里的草稿");

  await screen.rerender(view(dm));
  await expect.element(input).toHaveTextContent("私聊里的草稿");

  await userEvent.click(input);
  await userEvent.keyboard("{Enter}");
  expect(send).toHaveBeenCalledWith(dm.id, "私聊里的草稿", undefined, undefined);
  await expect.element(input).toHaveTextContent("");

  await screen.rerender(view(channel));
  await expect.element(input).toHaveTextContent("频道里的草稿");
});

it("preserves separate drafts when switching topics and remounting composers", async () => {
  using _drafts = useCleanDrafts();
  const send = vi.fn().mockResolvedValue(null);
  await using topicOne = await render(
    <div className="mx-root">
      <MessengerComposer
        key={`composer-${channel.id}-1`}
        space={space}
        room={channel}
        thread={1}
        actions={actions(send)}
        userName="你"
      />
    </div>,
    { router: "/" },
  );
  await userEvent.click(topicOne.getByRole("combobox"));
  await userEvent.keyboard("话题1草稿");
  await expect.element(topicOne.getByRole("combobox")).toHaveTextContent("话题1草稿");
  await topicOne.unmount();

  await using topicTwo = await render(
    <div className="mx-root">
      <MessengerComposer
        key={`composer-${channel.id}-2`}
        space={space}
        room={channel}
        thread={2}
        actions={actions(send)}
        userName="你"
      />
    </div>,
    { router: "/" },
  );
  await expect.element(topicTwo.getByRole("combobox")).toHaveTextContent("");
  await userEvent.click(topicTwo.getByRole("combobox"));
  await userEvent.keyboard("话题2草稿");
  await topicTwo.unmount();

  await using topicOneAgain = await render(
    <div className="mx-root">
      <MessengerComposer
        key={`composer-${channel.id}-1`}
        space={space}
        room={channel}
        thread={1}
        actions={actions(send)}
        userName="你"
      />
    </div>,
    { router: "/" },
  );
  await expect.element(topicOneAgain.getByRole("combobox")).toHaveTextContent("话题1草稿");
});
