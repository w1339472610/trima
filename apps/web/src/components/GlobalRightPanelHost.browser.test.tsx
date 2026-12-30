import { createMemoryHistory } from "@tanstack/react-router";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  AssetWorkspaceContextNotFoundError,
  type AssetCreateUrlInput,
  type AssetResource,
  ThreadId,
  WS_METHODS,
} from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/index.css";
import "~/components/ChatView";
import { getMessengerUiState, updateMockSpace } from "~/components/messenger/messengerUiStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { readThreadShell } from "~/state/entities";
import { FILES_ROOT_STORAGE_KEY } from "~/components/files/filesRootPreference";
import { globalRightPanelRef, useRightPanelStore } from "~/rightPanelStore";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  PROJECT_ID,
  answerRpc,
  installFakeEnvironment,
  republishShellSnapshot,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { act, render } from "../../test/render";

/**
 * Signs a workspace file's URL for `threadId` only: the server finds the file's folder through
 * the thread the request names, and knows no thread for a panel of its own.
 */
function signWorkspaceFileUrls(threadId: string) {
  const minted: AssetResource[] = [];
  const answer = answerRpc(WS_METHODS.assetsCreateUrl, (input: AssetCreateUrlInput) => {
    minted.push(input.resource);
    return input.resource._tag === "workspace-file" && input.resource.threadId === threadId
      ? Effect.succeed({
          relativeUrl: `/api/assets/signed/${threadId}/page.html`,
          expiresAt: 4_102_444_800_000,
        })
      : Effect.fail(new AssetWorkspaceContextNotFoundError({ resource: input.resource }));
  });
  return {
    /** Each distinct resource the app asked for, oldest first. */
    requested: () => [...new Set(minted.map((resource) => JSON.stringify(resource)))],
    [Symbol.dispose]: () => answer[Symbol.dispose](),
  };
}

vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

it("isolates right panels between Mira Bot (/space) and each session view and hides the folder switcher on sessions", async () => {
  await page.viewport(1440, 900);
  const thread = threadWithHistory("thread-global-panel", 1);
  using _environment = installFakeEnvironment([thread]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const globalPanelRef = globalRightPanelRef(ENVIRONMENT_ID);
  const sessionRef = scopeThreadRef(ENVIRONMENT_ID, ThreadId.make(thread.id));
  useRightPanelStore.getState().removeThread(globalPanelRef);
  useRightPanelStore.getState().removeThread(sessionRef);

  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    router: false,
  });

  // Open a file, Diff, and Files on the session's own panel, and a different file on Mira Bot's global panel.
  await expect
    .poll(() => document.querySelector("[data-chat-column]"), { timeout: 10000 })
    .not.toBeNull();
  act(() => {
    const store = useRightPanelStore.getState();
    store.openFile(globalPanelRef, "notes.md");
    store.openFile(sessionRef, "README.md");
    store.open(sessionRef, "diff");
    store.open(sessionRef, "files");
  });
  await expect.element(page.getByRole("button", { name: "README.md", exact: true })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Diff", exact: true })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "notes.md", exact: true }))
    .not.toBeInTheDocument();
  expect(document.querySelector("[data-file-root-header]")).toBeNull();

  // Navigate to Mira Bot (/space) — shows its own global panel without the session's tabs.
  await act(async () => {
    await router.navigate({ to: "/space", search: { mock: "1" } });
  });
  await expect
    .poll(() => document.querySelector('[data-preview-panel-mode="inline"]'))
    .not.toBeNull();
  await expect.element(page.getByRole("button", { name: "notes.md", exact: true })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "README.md", exact: true }))
    .not.toBeInTheDocument();
  await expect
    .element(page.getByRole("button", { name: "Diff", exact: true }))
    .not.toBeInTheDocument();

  // Close the Bot right panel from its toggle, then reopen it from Mira Bot's header button.
  await userEvent.click(page.getByRole("button", { name: "Toggle right panel" }));
  await expect.poll(() => document.querySelector('[data-preview-panel-mode="inline"]')).toBeNull();
  const botToggle = page.getByRole("button", { name: "展开 / 收起右侧面板" });
  await expect.element(botToggle).toBeVisible();
  await userEvent.click(botToggle);
  await expect.element(page.getByRole("button", { name: "notes.md", exact: true })).toBeVisible();

  // Return to the session page — restores the session's own tabs without notes.md.
  await act(async () => {
    await router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENVIRONMENT_ID, threadId: thread.id },
    });
  });
  await expect.element(page.getByRole("button", { name: "README.md", exact: true })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Diff", exact: true })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "notes.md", exact: true }))
    .not.toBeInTheDocument();
});

it("drags the visible topic divider in a narrow window and retains the chosen width", async () => {
  await page.viewport(1024, 820);
  using _environment = installFakeEnvironment([]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  useRightPanelStore.getState().removeThread(globalRightPanelRef(ENVIRONMENT_ID));
  const storageKey = "mx-drawer-width";
  const previousWidth = localStorage.getItem(storageKey);
  using _restoreWidth = {
    [Symbol.dispose]: () => {
      if (previousWidth === null) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, previousWidth);
    },
  };
  localStorage.setItem(storageKey, "600");

  const router = getRouter(
    createMemoryHistory({ initialEntries: ["/space?mock=1&channel=dm-lead&thread=102"] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });

  const topic = page.getByRole("complementary", { name: "话题", exact: true });
  const divider = page.getByRole("separator", { name: "Resize side panel" });
  await expect.element(topic).toBeVisible();
  await expect.element(divider).toBeVisible();
  const drawer = topic.element();
  const handle = divider.element();
  await expect
    .poll(() =>
      Math.abs(
        drawer.getBoundingClientRect().left -
          handle.getBoundingClientRect().left -
          handle.getBoundingClientRect().width / 2,
      ),
    )
    .toBeLessThan(1);

  const initial = drawer.getBoundingClientRect();
  const resizedWidth = Math.round(initial.width) + 64;
  const frame = window.frameElement?.getBoundingClientRect();
  const x = initial.left + (frame?.left ?? 0);
  const y = initial.top + initial.height / 2 + (frame?.top ?? 0);
  const mouse = cdp();
  await mouse.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x,
    y,
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await mouse.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: x - 64,
    y,
    button: "left",
    buttons: 1,
  });
  await expect.poll(() => drawer.getBoundingClientRect().width).toBeCloseTo(resizedWidth);
  expect(localStorage.getItem(storageKey)).toBe("600");
  await mouse.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: x - 64,
    y,
    button: "left",
    clickCount: 1,
  });
  expect(Number(localStorage.getItem(storageKey))).toBe(resizedWidth);

  await userEvent.click(page.getByRole("button", { name: "展开面板" }));
  await expect.element(divider).not.toBeInTheDocument();
  await userEvent.click(page.getByRole("button", { name: "还原宽度" }));
  await expect.poll(() => drawer.getBoundingClientRect().width).toBeCloseTo(resizedWidth);

  await page.viewport(660, 820);
  await expect.element(divider).toHaveAttribute("aria-valuemin", "300");
  divider.element().focus();
  await userEvent.keyboard("{Home}");
  await expect.poll(() => drawer.getBoundingClientRect().width).toBe(300);

  const conversation = drawer.parentElement!;
  const mainConversation = conversation.querySelector(".mx-conv-main")!;
  await page.viewport(560, 820);
  await expect.poll(() => mainConversation.getClientRects().length).toBe(0);
  await expect.element(divider).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "还原宽度" })).not.toBeInTheDocument();
  expect(drawer.getBoundingClientRect().width).toBe(conversation.clientWidth);

  await page.viewport(660, 820);
  await expect.element(divider).toBeVisible();
  expect(mainConversation.getBoundingClientRect().width).toBeGreaterThanOrEqual(320);
  expect(drawer.getBoundingClientRect().width).toBe(300);
});

it("previews a page linked in a bot message in the global right panel", async () => {
  await page.viewport(1440, 900);
  const thread = threadWithHistory("thread-bot-link", 1);
  using _environment = installFakeEnvironment([thread]);
  await republishShellSnapshot();
  using assets = signWorkspaceFileUrls(thread.id);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  useRightPanelStore.getState().removeThread(globalRightPanelRef(ENVIRONMENT_ID));

  // The coordinator's answer names a file of the session its private chat is bound to.
  const originalSpace = getMessengerUiState().mockSpace;
  using _restoreSpace = {
    [Symbol.dispose]: () => updateMockSpace(() => originalSpace),
  };
  updateMockSpace((space) => ({
    ...space,
    bindings: [{ roomId: "dm-lead", assistantId: "lead", threadId: thread.id }],
    messages: [
      ...space.messages,
      {
        seq: 9999,
        roomId: "dm-lead",
        by: "lead",
        at: space.now - 1000,
        text: "页面改好了，看 [index.html](/workspace/render/index.html)。",
        kind: "answer",
      },
    ],
  }));

  const router = getRouter(
    createMemoryHistory({ initialEntries: ["/space?mock=1&channel=dm-lead"] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  // A reader clicks once the page has settled: the session's workspace arrives with its shell.
  const sessionRef = scopeThreadRef(ENVIRONMENT_ID, ThreadId.make(thread.id));
  await expect.poll(() => readThreadShell(sessionRef)).not.toBeNull();

  const link = page.getByRole("link", { name: /index\.html/ });
  await expect.element(link).toBeVisible();
  await userEvent.click(link);
  await expect.element(page.getByRole("button", { name: "index.html", exact: true })).toBeVisible();
  await expect
    .poll(() => document.querySelector('iframe[title="index.html"]')?.getAttribute("src") ?? "", {
      timeout: 10000,
    })
    .toContain(`/api/assets/signed/${thread.id}/page.html`);
  expect(assets.requested()).toEqual([
    JSON.stringify({
      _tag: "workspace-file",
      threadId: thread.id,
      path: "/workspace/render/index.html",
    }),
  ]);
});

it("previews a file tab saved without a thread with a thread of its project", async () => {
  await page.viewport(1440, 900);
  const thread = threadWithHistory("thread-stale-tab", 1);
  using _environment = installFakeEnvironment([thread]);
  await republishShellSnapshot();
  using assets = signWorkspaceFileUrls(thread.id);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const panelRef = globalRightPanelRef(ENVIRONMENT_ID);
  useRightPanelStore.getState().removeThread(panelRef);

  const router = getRouter(createMemoryHistory({ initialEntries: ["/space?mock=1"] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const sessionRef = scopeThreadRef(ENVIRONMENT_ID, ThreadId.make(thread.id));
  await expect.poll(() => readThreadShell(sessionRef)).not.toBeNull();

  // A tab saved before tabs carried a thread keeps its project and folder, and has no thread.
  act(() => {
    useRightPanelStore.getState().openFile(panelRef, "index.html", undefined, {
      workspaceRoot: "/workspace/render",
      projectName: "render",
      projectId: PROJECT_ID,
    });
  });

  await expect
    .poll(() => document.querySelector('iframe[title="index.html"]')?.getAttribute("src") ?? "", {
      timeout: 10000,
    })
    .toContain(`/api/assets/signed/${thread.id}/page.html`);
  expect(assets.requested()).toEqual([
    JSON.stringify({
      _tag: "workspace-file",
      threadId: thread.id,
      path: "/workspace/render/index.html",
    }),
  ]);
});

it("previews a file of the session page in that session's right panel with that session's thread", async () => {
  await page.viewport(1440, 900);
  const thread = threadWithHistory("thread-page-preview", 1);
  using _environment = installFakeEnvironment([thread]);
  using assets = signWorkspaceFileUrls(thread.id);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const sessionRef = scopeThreadRef(ENVIRONMENT_ID, ThreadId.make(thread.id));
  useRightPanelStore.getState().removeThread(globalRightPanelRef(ENVIRONMENT_ID));
  useRightPanelStore.getState().removeThread(sessionRef);

  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect
    .poll(() => document.querySelector("[data-chat-column]"), { timeout: 10000 })
    .not.toBeNull();
  act(() => {
    useRightPanelStore.getState().openFile(sessionRef, "index.html");
  });

  await expect
    .poll(() => document.querySelector('iframe[title="index.html"]')?.getAttribute("src") ?? "", {
      timeout: 10000,
    })
    .toContain(`/api/assets/signed/${thread.id}/page.html`);
  expect(assets.requested()).toEqual([
    JSON.stringify({
      _tag: "workspace-file",
      threadId: thread.id,
      path: "/workspace/render/index.html",
    }),
  ]);
});

it("opens a sidebar topic on its own without showing the parent room, and returns via the origin link", async () => {
  await page.viewport(1440, 900);
  using _environment = installFakeEnvironment([]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  useRightPanelStore.getState().removeThread(globalRightPanelRef(ENVIRONMENT_ID));

  const originalSpace = getMessengerUiState().mockSpace;
  using _restoreSpace = {
    [Symbol.dispose]: () => updateMockSpace(() => originalSpace),
  };
  updateMockSpace((space) => ({
    ...space,
    topicSubscriptions: {
      ...space.topicSubscriptions,
      "dm-lead:102": true,
    },
  }));

  const router = getRouter(
    createMemoryHistory({ initialEntries: ["/space?mock=1&channel=general"] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });

  await expect
    .poll(() => document.querySelector<HTMLElement>('.mx-v2-row[data-kind="topic"]'))
    .not.toBeNull();
  const topicRow = document.querySelector<HTMLElement>('.mx-v2-row[data-kind="topic"]')!;
  await userEvent.click(topicRow);

  const topic = page.getByRole("complementary", { name: "话题", exact: true });
  await expect.element(topic).toBeVisible();
  const drawer = topic.element();
  const conversation = drawer.parentElement!;
  const mainConversation = conversation.querySelector(".mx-conv-main")!;

  await expect.poll(() => mainConversation.getClientRects().length).toBe(0);
  expect(drawer.getBoundingClientRect().width).toBe(conversation.clientWidth);
  await expect
    .element(page.getByRole("separator", { name: "Resize side panel" }))
    .not.toBeInTheDocument();
  await expect.element(topic.getByRole("button", { name: "展开面板" })).not.toBeInTheDocument();
  await expect.element(topic.getByRole("button", { name: "还原宽度" })).not.toBeInTheDocument();
  await expect.element(topic.getByRole("button", { name: "关闭" })).not.toBeInTheDocument();

  // Only the topic row is highlighted in the sidebar; no room row or pinned tile is active.
  expect(document.querySelectorAll('.mx-v2-row[data-kind="topic"][data-on="true"]')).toHaveLength(
    1,
  );
  expect(
    document.querySelectorAll('.mx-v2-row:not([data-kind="topic"])[data-on="true"]'),
  ).toHaveLength(0);
  expect(document.querySelectorAll('.mx-v2-pinned-tile[data-on="true"]')).toHaveLength(0);

  // Clicking the origin link in the topic header returns to the parent room.
  const originBtn = drawer.querySelector<HTMLButtonElement>(".mx-thread-origin-link");
  expect(originBtn).not.toBeNull();
  await userEvent.click(originBtn!);

  await expect.element(topic).not.toBeInTheDocument();
  await expect.poll(() => mainConversation.getClientRects().length).toBeGreaterThan(0);
  expect(document.querySelectorAll('.mx-v2-row[data-kind="topic"][data-on="true"]')).toHaveLength(
    0,
  );
  expect(
    document.querySelectorAll('.mx-v2-row:not([data-kind="topic"])[data-on="true"]'),
  ).toHaveLength(1);
});

it("asks to choose a folder for Files in /space instead of binding to the first project, and remembers the selection", async () => {
  await page.viewport(1440, 900);
  const thread = threadWithHistory("thread-files-root", 1);
  using _environment = installFakeEnvironment([thread]);
  await republishShellSnapshot();
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const previousPreference = localStorage.getItem(FILES_ROOT_STORAGE_KEY);
  using _restorePreference = {
    [Symbol.dispose]: () => {
      if (previousPreference === null) localStorage.removeItem(FILES_ROOT_STORAGE_KEY);
      else localStorage.setItem(FILES_ROOT_STORAGE_KEY, previousPreference);
    },
  };
  localStorage.removeItem(FILES_ROOT_STORAGE_KEY);

  const panelRef = globalRightPanelRef(ENVIRONMENT_ID);
  useRightPanelStore.getState().removeThread(panelRef);

  const router = getRouter(createMemoryHistory({ initialEntries: ["/space?mock=1"] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });

  act(() => {
    useRightPanelStore.getState().open(panelRef, "files");
  });

  await expect.element(page.getByText("Choose a folder to browse")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "render", exact: true }));

  await expect
    .poll(() => document.querySelector("[data-file-root-header]")?.textContent ?? "")
    .toContain("/workspace/render");
  expect(JSON.parse(localStorage.getItem(FILES_ROOT_STORAGE_KEY) ?? "{}")).toMatchObject({
    [ENVIRONMENT_ID]: {
      workspaceRoot: "/workspace/render",
      projectName: "render",
      projectId: PROJECT_ID,
    },
  });
});
