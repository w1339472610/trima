import { expect, it, onTestFinished, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../test/render";
import { ME, type MxActions, type MxAssistant, type MxSpace } from "../messenger/messengerModel";
import { getMessengerUiState, togglePinRoom, unsolveRoom } from "../messenger/messengerUiStore";
import { MobileSpaceList } from "./MobileSpaceList";
import { MobileTabDock } from "./MobileTabDock";
import { MobileTasksTab } from "./MobileTasksTab";

async function withViewport(width: number, height: number): Promise<AsyncDisposable> {
  const previous = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(width, height);
  return {
    [Symbol.asyncDispose]: () => page.viewport(previous.width, previous.height),
  };
}

const LEAD: MxAssistant = {
  id: "lead",
  name: "Trima Lead",
  tagline: "Coordinator",
  canDispatch: true,
  ink: "#9a74f7",
  shape: "orb",
};

const CODER: MxAssistant = {
  id: "coder",
  name: "Coder",
  tagline: "Writes code",
  canDispatch: false,
  ink: "#f08324",
  shape: "squircle",
};

function makeSpace(): MxSpace {
  return {
    now: 10_000,
    assistants: [LEAD, CODER],
    rooms: [
      {
        id: "ch-active",
        kind: "channel",
        title: "Build Room",
        members: [ME, "lead", "coder"],
        lastAt: 9_000,
        unread: 2,
      },
      {
        id: "dm-lead",
        kind: "dm",
        title: "Trima Lead",
        assistantId: "lead",
        members: [ME, "lead"],
        lastAt: 5_000,
        unread: 0,
      },
    ],
    messages: [
      {
        seq: 1,
        roomId: "ch-active",
        by: "coder",
        at: 9_000,
        text: "Compiling bundle",
        kind: "dispatch",
        state: "working",
        task: {
          id: "task-1",
          title: "Compile mobile bundle",
          requesterId: "lead",
          doerId: "coder",
          roomId: "ch-active",
          status: "waiting",
          brief: "Confirm release target",
          startedAt: 4_000,
          recordSeq: 1,
        },
      },
      {
        seq: 2,
        roomId: "dm-lead",
        by: "lead",
        at: 5_000,
        text: "All caught up",
        kind: "answer",
        state: "done",
      },
    ],
  };
}

function makeActions(overrides: Partial<MxActions> = {}): MxActions {
  return {
    openRoom: vi.fn(),
    openThread: vi.fn(),
    closePanel: vi.fn(),
    openTasks: vi.fn(),
    send: vi.fn(async () => null),
    replyTo: vi.fn(),
    toggleReaction: vi.fn(),
    answer: vi.fn(),
    archiveTask: vi.fn(),
    openSession: vi.fn(),
    ...overrides,
  };
}

it("partitions active and idle rooms, expands search, opens create sheet and left drawer, and opens a room on tap", async () => {
  await using _viewport = await withViewport(390, 844);
  const onOpenRoom = vi.fn();
  const onCreateAssistant = vi.fn();

  await using screen = await render(
    <MobileSpaceList
      space={makeSpace()}
      now={10_000}
      demo={false}
      onOpenRoom={onOpenRoom}
      onCreateChannel={vi.fn()}
      onCreateAssistant={onCreateAssistant}
      onOpenAssistantsSettings={vi.fn()}
    />,
  );

  await expect.element(screen.getByText("In progress")).toBeVisible();
  await expect.element(screen.getByText("Build Room").first()).toBeVisible();
  await expect.element(screen.getByText("Trima Lead").first()).toBeVisible();

  // Left slide-out drawer opens from the top-left menu button.
  await userEvent.click(screen.getByRole("button", { name: "Open navigation menu" }));
  await expect.element(page.getByRole("button", { name: "Settings" }).first()).toBeVisible();
  await userEvent.keyboard("{Escape}");

  // Create bottom sheet opens from the top-right + button.
  await userEvent.click(screen.getByRole("button", { name: "New channel or assistant" }));
  await expect.element(page.getByRole("button", { name: /New assistant/ })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: /New assistant/ }));
  expect(onCreateAssistant).toHaveBeenCalledTimes(1);

  // Search button reveals search input and filters rooms.
  await userEvent.click(screen.getByRole("button", { name: "Search space" }));
  const search = screen.getByPlaceholder("Search space");
  await userEvent.fill(search, "Build");
  await expect.element(screen.getByText("Build Room")).toBeVisible();
  await expect.element(screen.getByText("Trima Lead")).not.toBeInTheDocument();

  await userEvent.click(screen.getByText("Build Room"));
  expect(onOpenRoom).toHaveBeenCalledWith("ch-active");
});

it("keeps the 2-tab liquid glass dock centered and stable across Messages and Chats", async () => {
  await using _viewport = await withViewport(390, 844);

  await using screen = await render(
    <MobileTabDock activeTab="space" spaceBadge={3} tasksBadge={2} />,
  );

  const nav = screen.getByRole("navigation", { name: "Primary navigation" });
  const spaceRect = nav.element().getBoundingClientRect();

  await expect.element(screen.getByRole("button", { name: "Messages" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Chats" })).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Chats" }));
  await screen.rerender(<MobileTabDock activeTab="sessions" sessionsWorking />);
  const sessionsRect = nav.element().getBoundingClientRect();
  expect(sessionsRect.left).toBe(spaceRect.left);
  expect(sessionsRect.width).toBe(spaceRect.width);
  const indicator = nav.element().querySelector<HTMLElement>(".mobile-glass-active-pill");
  expect(indicator?.style.transform).toBe("translateX(100%)");
  expect(getComputedStyle(indicator!).transitionProperty).toContain("transform");
});

it("renders MobileTasksTab with waiting tasks, filters, and bottom sheet actions", async () => {
  await using _viewport = await withViewport(390, 844);
  const actions = makeActions();

  await using screen = await render(
    <MobileTasksTab
      space={makeSpace()}
      now={10_000}
      userName="You"
      actions={actions}
      onOpenRoom={vi.fn()}
      onOpenAssistantsSettings={vi.fn()}
      onCreateChannel={vi.fn()}
    />,
  );

  await expect.element(screen.getByRole("heading", { name: "Tasks" })).toBeVisible();
  await expect.element(screen.getByText("Compile mobile bundle")).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Task actions" }));
  await expect.element(page.getByRole("button", { name: "Archive task" })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Archive task" }));
  expect(actions.archiveTask).toHaveBeenCalledWith("task-1", true);
});

it("supports swiping left to collapse a room from the Messages list with Undo restore", async () => {
  await using _viewport = await withViewport(390, 844);
  unsolveRoom("dm-lead");
  onTestFinished(() => unsolveRoom("dm-lead"));

  await using screen = await render(
    <MobileSpaceList
      space={makeSpace()}
      now={10_000}
      demo={false}
      onOpenRoom={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onOpenAssistantsSettings={vi.fn()}
    />,
  );

  // Swipe left on the Trima Lead room row in Recent.
  const rowEl = screen.getByText("All caught up").element() as HTMLElement;
  const rect = rowEl.getBoundingClientRect();
  const startX = rect.left + Math.min(rect.width - 10, 280);
  const y = rect.top + rect.height / 2;
  rowEl.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      pointerId: 1,
      pointerType: "touch",
      button: 0,
      clientX: startX,
      clientY: y,
    }),
  );
  for (let step = 1; step <= 6; step++) {
    rowEl.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        pointerId: 1,
        pointerType: "touch",
        clientX: startX - (110 * step) / 6,
        clientY: y,
      }),
    );
  }
  rowEl.dispatchEvent(
    new PointerEvent("pointerup", {
      bubbles: true,
      pointerId: 1,
      pointerType: "touch",
      clientX: startX - 110,
      clientY: y,
    }),
  );

  const collapseButton = screen.getByRole("button", { name: "Collapse Trima Lead" });
  await expect.element(collapseButton).toBeVisible();
  await userEvent.click(collapseButton);

  await expect.element(screen.getByText("All caught up")).not.toBeInTheDocument();
  const pinnedSection = screen.getByRole("region", { name: "Pinned" });
  await expect.element(pinnedSection.getByRole("button", { name: "Trima Lead" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Undo" })).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Undo" }));
  await expect.element(screen.getByText("All caught up")).toBeVisible();
});

it("keeps an explicitly pinned room in the Pinned strip when collapsed from Recent", async () => {
  await using _viewport = await withViewport(390, 844);
  unsolveRoom("dm-lead");
  if (!getMessengerUiState().pinnedRoomIds.includes("dm-lead")) {
    togglePinRoom("dm-lead");
  }
  onTestFinished(() => {
    unsolveRoom("dm-lead");
    if (getMessengerUiState().pinnedRoomIds.includes("dm-lead")) {
      togglePinRoom("dm-lead");
    }
  });

  await using screen = await render(
    <MobileSpaceList
      space={makeSpace()}
      now={10_000}
      demo={false}
      onOpenRoom={vi.fn()}
      onCreateChannel={vi.fn()}
      onCreateAssistant={vi.fn()}
      onOpenAssistantsSettings={vi.fn()}
    />,
  );

  const pinnedSection = screen.getByRole("region", { name: "Pinned" });
  await expect.element(pinnedSection.getByRole("button", { name: "Trima Lead" })).toBeVisible();

  const rowEl = screen.getByText("All caught up").element() as HTMLElement;
  const rect = rowEl.getBoundingClientRect();
  const startX = rect.left + Math.min(rect.width - 10, 280);
  const y = rect.top + rect.height / 2;
  rowEl.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      pointerId: 1,
      pointerType: "touch",
      button: 0,
      clientX: startX,
      clientY: y,
    }),
  );
  for (let step = 1; step <= 6; step++) {
    rowEl.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        pointerId: 1,
        pointerType: "touch",
        clientX: startX - (110 * step) / 6,
        clientY: y,
      }),
    );
  }
  rowEl.dispatchEvent(
    new PointerEvent("pointerup", {
      bubbles: true,
      pointerId: 1,
      pointerType: "touch",
      clientX: startX - 110,
      clientY: y,
    }),
  );

  await userEvent.click(screen.getByRole("button", { name: "Collapse Trima Lead" }));

  await expect.element(screen.getByText("All caught up")).not.toBeInTheDocument();
  await expect.element(pinnedSection.getByRole("button", { name: "Trima Lead" })).toBeVisible();
});

it("keeps settled tasks collapsed by default in MobileTasksTab and allows restoring", async () => {
  await using _viewport = await withViewport(390, 844);
  const actions = makeActions();
  const baseSpace = makeSpace();
  const settledSpace: MxSpace = {
    ...baseSpace,
    messages: baseSpace.messages.map((message) =>
      message.task
        ? {
            ...message,
            state: "done",
            task: { ...message.task, status: "done", archived: true },
          }
        : message,
    ),
  };

  await using screen = await render(
    <MobileTasksTab
      space={settledSpace}
      now={10_000}
      userName="You"
      actions={actions}
      onOpenRoom={vi.fn()}
      onOpenAssistantsSettings={vi.fn()}
      onCreateChannel={vi.fn()}
    />,
  );

  await expect.element(screen.getByRole("button", { name: "Settled · 1" })).toBeVisible();
  await expect.element(screen.getByText("Compile mobile bundle")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Settled · 1" }));
  await expect.element(screen.getByText("Compile mobile bundle")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Task actions" }));
  await expect.element(page.getByRole("button", { name: "Restore task" })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Restore task" }));
  expect(actions.archiveTask).toHaveBeenCalledWith("task-1", false);
});
