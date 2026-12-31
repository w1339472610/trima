import type { BotAssistant } from "@t3tools/contracts";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { ProfileSubpage } from "./AssistantSubpages";
import { BLOUB_EYES, BloubSvg, RoomFace, TopicChannelBadge } from "./Faces";
import "./messenger.css";
import { ME, type MxAssistant, type MxRoom } from "./messengerModel";

const makeAssistants = (count: number): MxAssistant[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `bot-${index + 1}`,
    name: `助手${index + 1}`,
    tagline: "测试助手",
    canDispatch: false,
    ink: ["#9a74f7", "#f38424", "#58a6ff", "#3eb57a", "#e85d75"][index % 5]!,
    shape: "squircle",
    avatarShape: index === 0 ? "loop-01" : "squircle",
    avatarEyes: index === 0 ? "googly" : "dots",
  }));

const makeClusterRoom = (assistants: ReadonlyArray<MxAssistant>): MxRoom => ({
  id: "ch-cluster",
  kind: "channel",
  title: "测试群聊",
  avatar: { kind: "cluster" },
  members: [ME, ...assistants.map((assistant) => assistant.id)],
  lastAt: 0,
  unread: 0,
});

it("renders frameless overlapping medallions for 2, 3, 4, and 5+ member clusters", async () => {
  const cases = [
    { count: 2, expectedDiscs: 2, expectedMore: null },
    { count: 3, expectedDiscs: 3, expectedMore: null },
    { count: 4, expectedDiscs: 4, expectedMore: null },
    { count: 5, expectedDiscs: 4, expectedMore: "+2" },
    { count: 7, expectedDiscs: 4, expectedMore: "+4" },
  ];

  for (const testCase of cases) {
    const assistants = makeAssistants(testCase.count);
    const room = makeClusterRoom(assistants);
    await using screen = await render(
      <div className="mx-v2-row-avatar">
        <RoomFace size={36} room={room} assistants={assistants} />
      </div>,
      { router: false },
    );

    const cluster = screen.container.querySelector<HTMLElement>(".mx-avatar-cluster");
    expect(cluster, `count=${testCase.count}`).not.toBeNull();
    const clusterStyle = getComputedStyle(cluster!);
    expect(clusterStyle.overflow).toBe("visible");
    expect(clusterStyle.borderRadius).toBe("0px");
    expect(clusterStyle.backgroundColor).toBe("rgba(0, 0, 0, 0)");

    const discs = [...cluster!.querySelectorAll<HTMLElement>(".mx-avatar-disc")];
    expect(discs).toHaveLength(testCase.expectedDiscs);

    const more = cluster!.querySelector<HTMLElement>(".mx-avatar-disc-more");
    if (testCase.expectedMore === null) {
      expect(more).toBeNull();
    } else {
      expect(more?.textContent).toBe(testCase.expectedMore);
    }

    for (const disc of discs) {
      if (disc.classList.contains("mx-avatar-disc-more")) continue;
      const inner = disc.querySelector<HTMLElement>(".mx-avatar-disc-inner");
      expect(inner).not.toBeNull();
      const discRect = disc.getBoundingClientRect();
      const innerRect = inner!.getBoundingClientRect();
      expect(innerRect.width).toBeLessThan(discRect.width);
      expect(innerRect.height).toBeLessThan(discRect.height);
    }
  }
});

it("keeps a single cluster member as a full-size single avatar without medallion wrapper", async () => {
  const assistants = makeAssistants(1);
  const room = makeClusterRoom(assistants);
  await using screen = await render(
    <div className="mx-v2-row-avatar">
      <RoomFace size={36} room={room} assistants={assistants} />
    </div>,
    { router: false },
  );

  expect(screen.container.querySelector(".mx-avatar-cluster")).toBeNull();
  expect(screen.container.querySelector(".mx-avatar-disc")).toBeNull();
  expect(screen.container.querySelector(".mx-face")).not.toBeNull();
});

it("keeps channel glyph tone gradient consistent inside sidebar list rows", async () => {
  const room: MxRoom = {
    id: "ch-policy",
    kind: "channel",
    title: "经营管理新政策",
    members: [ME],
    lastAt: 0,
    unread: 0,
  };

  await using screen = await render(
    <div>
      <div className="mx-v2-row-avatar" data-testid="row">
        <RoomFace size={36} room={room} />
      </div>
      <div data-testid="standalone">
        <RoomFace size={22} room={room} />
      </div>
    </div>,
    { router: false },
  );

  const rowGlyph = screen.container.querySelector<HTMLElement>(
    '[data-testid="row"] .mx-channel-glyph',
  );
  const standaloneGlyph = screen.container.querySelector<HTMLElement>(
    '[data-testid="standalone"] .mx-channel-glyph',
  );
  expect(rowGlyph).not.toBeNull();
  expect(standaloneGlyph).not.toBeNull();
  const rowStyle = getComputedStyle(rowGlyph!);
  const standaloneStyle = getComputedStyle(standaloneGlyph!);
  expect(rowStyle.backgroundImage).toContain("linear-gradient");
  expect(rowStyle.backgroundImage).toBe(standaloneStyle.backgroundImage);
  expect(rowStyle.boxShadow).toBe(standaloneStyle.boxShadow);
});

it("renders TopicChannelBadge using the real miniature avatar for DM, image, emoji, cluster, and text rooms", async () => {
  const assistants = makeAssistants(3);
  const dmRoom: MxRoom = {
    id: "dm-bot-1",
    kind: "dm",
    title: "主管",
    assistantId: assistants[0]!.id,
    members: [ME, assistants[0]!.id],
    lastAt: 0,
    unread: 0,
  };
  const imageRoom: MxRoom = {
    id: "ch-image",
    kind: "channel",
    title: "设计评审",
    avatar: { kind: "image", image: "data:image/png;base64,AAAA" },
    members: [ME],
    lastAt: 0,
    unread: 0,
  };
  const emojiRoom: MxRoom = {
    id: "ch-emoji",
    kind: "channel",
    title: "灵感池",
    avatar: { kind: "emoji", emoji: "💡" },
    members: [ME],
    lastAt: 0,
    unread: 0,
  };
  const clusterRoom = makeClusterRoom(assistants);
  const textRoom: MxRoom = {
    id: "ch-text",
    kind: "channel",
    title: "经营管理新政策",
    avatar: { kind: "text", text: "经" },
    members: [ME],
    lastAt: 0,
    unread: 0,
  };

  await using screen = await render(
    <div className="mx-v2-row-avatar">
      <div data-testid="dm">
        <TopicChannelBadge room={dmRoom} assistants={assistants} />
      </div>
      <div data-testid="image">
        <TopicChannelBadge room={imageRoom} assistants={assistants} />
      </div>
      <div data-testid="emoji">
        <TopicChannelBadge room={emojiRoom} assistants={assistants} />
      </div>
      <div data-testid="cluster">
        <TopicChannelBadge room={clusterRoom} assistants={assistants} />
      </div>
      <div data-testid="text">
        <TopicChannelBadge room={textRoom} assistants={assistants} />
      </div>
    </div>,
    { router: false },
  );

  const dmBadge = screen.container.querySelector<HTMLElement>(
    '[data-testid="dm"] .mx-topic-channel-badge',
  );
  expect(dmBadge?.getAttribute("data-kind")).toBe("dm");
  expect(dmBadge?.getAttribute("aria-label")).toBe("来自对话：主管");
  expect(dmBadge?.querySelector("svg")).not.toBeNull();
  expect(dmBadge?.textContent?.trim()).toBe("");
  expect(dmBadge?.querySelector(".mx-channel-glyph")).toBeNull();

  const imageBadge = screen.container.querySelector<HTMLElement>(
    '[data-testid="image"] .mx-topic-channel-badge',
  );
  expect(imageBadge?.querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
  expect(imageBadge?.querySelector(".mx-channel-glyph")).toBeNull();

  const emojiBadge = screen.container.querySelector<HTMLElement>(
    '[data-testid="emoji"] .mx-topic-channel-badge',
  );
  expect(emojiBadge?.textContent).toBe("💡");

  const clusterBadge = screen.container.querySelector<HTMLElement>(
    '[data-testid="cluster"] .mx-topic-channel-badge',
  );
  expect(clusterBadge?.getAttribute("data-kind")).toBe("cluster");
  expect(clusterBadge?.querySelector(".mx-avatar-cluster")).not.toBeNull();
  expect(clusterBadge?.querySelectorAll(".mx-avatar-disc")).toHaveLength(3);

  const textBadge = screen.container.querySelector<HTMLElement>(
    '[data-testid="text"] .mx-topic-channel-badge',
  );
  expect(textBadge?.textContent).toBe("经");
  const textGlyph = textBadge?.querySelector<HTMLElement>(".mx-channel-glyph");
  expect(textGlyph).not.toBeNull();
  expect(getComputedStyle(textGlyph!).backgroundImage).toContain("linear-gradient");
  expect(getComputedStyle(textGlyph!).color).toBe("rgb(255, 255, 255)");
});

it("keeps text TopicChannelBadge background and ink color identical to RoomFace in light mode", async () => {
  const defaultRoom: MxRoom = {
    id: "ch-policy",
    kind: "channel",
    title: "经营管理新政策",
    members: [ME],
    lastAt: 0,
    unread: 0,
  };
  const customInkRoom: MxRoom = {
    id: "ch-light-ink",
    kind: "channel",
    title: "白底测试",
    avatar: { kind: "text", text: "白底", ink: "#f4f4f5" },
    members: [ME],
    lastAt: 0,
    unread: 0,
  };

  await using screen = await render(
    <div>
      <div className="mx-v2-row-avatar" data-testid="default-room">
        <RoomFace size={36} room={defaultRoom} />
      </div>
      <div className="mx-v2-row-avatar" data-testid="default-badge">
        <TopicChannelBadge room={defaultRoom} />
      </div>
      <div className="mx-v2-row-avatar" data-testid="light-room">
        <RoomFace size={36} room={customInkRoom} />
      </div>
      <div className="mx-v2-row-avatar" data-testid="light-badge">
        <TopicChannelBadge room={customInkRoom} />
      </div>
    </div>,
    { router: false },
  );

  const roomGlyph = screen.container.querySelector<HTMLElement>(
    '[data-testid="default-room"] .mx-channel-glyph',
  );
  const badgeGlyph = screen.container.querySelector<HTMLElement>(
    '[data-testid="default-badge"] .mx-channel-glyph',
  );
  expect(roomGlyph).not.toBeNull();
  expect(badgeGlyph).not.toBeNull();
  const roomStyle = getComputedStyle(roomGlyph!);
  const badgeStyle = getComputedStyle(badgeGlyph!);
  expect(badgeStyle.backgroundImage).toContain("linear-gradient");
  expect(badgeStyle.backgroundImage).toBe(roomStyle.backgroundImage);
  expect(badgeStyle.color).toBe(roomStyle.color);
  expect(badgeStyle.fontSize).toBe("8.5px");

  const lightRoomGlyph = screen.container.querySelector<HTMLElement>(
    '[data-testid="light-room"] .mx-channel-glyph',
  );
  const lightBadgeGlyph = screen.container.querySelector<HTMLElement>(
    '[data-testid="light-badge"] .mx-channel-glyph',
  );
  expect(lightRoomGlyph).not.toBeNull();
  expect(lightBadgeGlyph).not.toBeNull();
  expect(getComputedStyle(lightRoomGlyph!).color).toBe("rgb(24, 24, 27)");
  expect(getComputedStyle(lightBadgeGlyph!).color).toBe("rgb(24, 24, 27)");
  expect(getComputedStyle(lightBadgeGlyph!).backgroundImage).toBe(
    getComputedStyle(lightRoomGlyph!).backgroundImage,
  );
  expect(getComputedStyle(lightBadgeGlyph!).fontSize).toBe("6.5px");
});

it("defaults trima silhouette to Logo capsule eyes and adapts eye contrast for dark inks", async () => {
  await using screen = await render(
    <div>
      <div data-testid="trima-default">
        <BloubSvg variant="trima" ink="#9a74f7" size={64} />
      </div>
      <div data-testid="trima-dark">
        <BloubSvg variant="trima" eyes="trima" ink="#27272a" size={64} />
      </div>
    </div>,
    { router: false },
  );

  const defaultRects = [
    ...screen.container.querySelectorAll<SVGRectElement>(
      '[data-testid="trima-default"] rect.mx-bloub-eye',
    ),
  ];
  expect(defaultRects).toHaveLength(2);
  expect(Number(defaultRects[0]?.getAttribute("height"))).toBeGreaterThan(6);
  expect(getComputedStyle(defaultRects[0]!).fill).toBe("rgb(20, 18, 28)");

  const darkRects = [
    ...screen.container.querySelectorAll<SVGRectElement>(
      '[data-testid="trima-dark"] rect.mx-bloub-eye',
    ),
  ];
  expect(darkRects).toHaveLength(2);
  expect(getComputedStyle(darkRects[0]!).fill).toBe("rgb(244, 244, 245)");
});

it("renders redesigned ProfileSubpage with Logo eyes, 12 eye specimens, 5 style tabs, and live switching", async () => {
  function Harness() {
    const [draft, setDraft] = useState<BotAssistant>({
      id: "lead",
      name: "主管",
      tagline: "统筹任务与协作",
      job: "",
      avatarShape: "trima",
      avatarInk: "#9a74f7",
      canDispatch: true,
      workspaceRoot: "",
      modelSelection: null,
      runtimeMode: "full-access",
    });
    return (
      <div className="mx-root" style={{ width: 420, padding: 16 }}>
        <ProfileSubpage
          draft={draft}
          isNew={false}
          set={(key, value) => setDraft((prev) => ({ ...prev, [key]: value }))}
          onError={() => {}}
        />
      </div>
    );
  }

  await using screen = await render(<Harness />, { router: false });

  const modes = [...screen.container.querySelectorAll<HTMLButtonElement>(".mx-av-modes button")];
  expect(modes.map((button) => button.textContent)).toEqual(["图形", "自定义图片"]);
  const heroEyes = () =>
    screen.container.querySelector<SVGGElement>(".mx-av-hero .mx-avatar-eyes")!;
  const motion = matchMedia("(prefers-reduced-motion: no-preference)").matches;
  expect(getComputedStyle(heroEyes()).animationName).toBe(motion ? "mx-avatar-gaze" : "none");
  expect(
    getComputedStyle(screen.container.querySelector(".mx-av-live-pill .mx-avatar-eyes")!)
      .animationName,
  ).toBe("none");
  if (motion) {
    const animation = heroEyes().getAnimations()[0]!;
    animation.pause();
    animation.currentTime = 5600 * 0.31;
    const blink = new DOMMatrix(getComputedStyle(heroEyes()).transform);
    expect(blink.d).toBeLessThan(0.15);
    expect(blink.e).toBeGreaterThan(0);
    animation.play();
  }
  const eyeTiles = [...screen.container.querySelectorAll<HTMLButtonElement>(".mx-av-eye-tile")];
  expect(eyeTiles).toHaveLength(BLOUB_EYES.length);
  expect(eyeTiles[0]?.textContent).toContain("Logo");
  expect(eyeTiles[0]?.getAttribute("data-on")).toBe("true");

  const styleTabs = [...screen.container.querySelectorAll<HTMLButtonElement>(".mx-av-style-tab")];
  expect(styleTabs.map((tab) => tab.textContent?.trim())).toEqual([
    "经典",
    "软胶",
    "积木",
    "贴纸",
    "像素",
  ]);
  expect(screen.container.querySelectorAll(".mx-av-shape-tile")).toHaveLength(12);

  // Switch eye to glossy and verify active label updates
  const glossyBtn = eyeTiles.find((btn) => btn.textContent?.includes("亮眼"));
  expect(glossyBtn).toBeDefined();
  glossyBtn!.click();
  await vi.waitFor(() => {
    expect(glossyBtn!.getAttribute("data-on")).toBe("true");
    expect(screen.container.querySelector(".mx-av-meta")?.textContent).toBe("星光萌眼");
  });

  // Switch style collection to 软胶 and verify 6 shape tiles render
  styleTabs[1]!.click();
  await vi.waitFor(() => {
    expect(screen.container.querySelectorAll(".mx-av-shape-tile")).toHaveLength(6);
  });
  for (const tab of styleTabs.slice(1)) {
    tab.click();
    await vi.waitFor(() => expect(tab.getAttribute("data-on")).toBe("true"));
    screen.container.querySelector<HTMLButtonElement>(".mx-av-shape-tile")!.click();
    await vi.waitFor(() =>
      expect(screen.container.querySelector(".mx-av-shape-tile")?.getAttribute("data-on")).toBe(
        "true",
      ),
    );
    expect(getComputedStyle(heroEyes()).animationName).toBe(motion ? "mx-avatar-gaze" : "none");
  }
  modes[1]!.click();
  await vi.waitFor(() => expect(screen.container.querySelector('input[type="file"]')).toBeTruthy());
  const input = screen.container.querySelector<HTMLInputElement>('input[type="file"]')!;
  const transfer = new DataTransfer();
  transfer.items.add(
    new File(
      ['<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle r="12"/></svg>'],
      "avatar.svg",
      { type: "image/svg+xml" },
    ),
  );
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await vi.waitFor(() => expect(screen.container.querySelector(".mx-av-hero img")).toBeTruthy());
  expect(heroEyes()).toBeNull();
  modes[0]!.click();
  await vi.waitFor(() => expect(heroEyes()).toBeTruthy());
  expect(getComputedStyle(heroEyes()).animationName).toBe(motion ? "mx-avatar-gaze" : "none");
});
