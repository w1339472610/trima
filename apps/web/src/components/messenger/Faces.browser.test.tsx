import { expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import { RoomFace } from "./Faces";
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
