import { EnvironmentId, MessageId, ThreadId, type AssistantCitation } from "@t3tools/contracts";
import type { AnyRouter } from "@tanstack/react-router";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import {
  assistantCitationFromLocation,
  assistantCitationNavigation,
} from "../../lib/assistantCitationNavigation";
import {
  getAppModalReturnSearchStr,
  startMainAppLocationTracking,
  useCloseAppModal,
  useIsBotMode,
  useNavigateToMainApp,
} from "./mainAppLocation";

const THREAD_PATH = "/environment-one/thread-one";

const citation: AssistantCitation = {
  version: 1,
  environmentId: EnvironmentId.make("environment-one"),
  threadId: ThreadId.make("thread-one"),
  messageId: MessageId.make("assistant-one"),
  text: "quoted reply",
  start: 0,
  end: 12,
  prefix: "",
  suffix: "",
};

function ReturnControls() {
  const closeAppModal = useCloseAppModal();
  const navigateToMainApp = useNavigateToMainApp();
  const isBotMode = useIsBotMode();
  return (
    <>
      <span data-testid="bot-mode">{isBotMode ? "bot" : "sessions"}</span>
      <button type="button" onClick={() => void closeAppModal()}>
        Close modal
      </button>
      <button type="button" onClick={() => void navigateToMainApp()}>
        Back to app
      </button>
    </>
  );
}

// The tracker records on onResolved, which the router emits only once React commits the page.
async function settled(router: AnyRouter, navigation: Promise<void>) {
  await navigation;
  await vi.waitFor(() =>
    expect(router.state.resolvedLocation?.href).toBe(router.state.location.href),
  );
}

describe("main app return location", () => {
  it("closes Usage without leaving the current document when the app started with history", async () => {
    await using screen = await render(<ReturnControls />, { router: "/" });
    const router = screen.router!;
    await settled(router, router.navigate({ href: THREAD_PATH }));
    using _tracking = { [Symbol.dispose]: startMainAppLocationTracking(router) };
    using go = vi.spyOn(router.history, "go");

    await settled(router, router.navigate({ href: "/usage" }));
    await userEvent.click(screen.getByRole("button", { name: "Close modal" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(THREAD_PATH));
    // Only the thread's own entry, never the entry before this document.
    expect(go.mock.calls).toEqual([[-1]]);
  });

  it("closes Settings on the document's first entry without adding a back stop", async () => {
    await using screen = await render(<ReturnControls />, { router: "/" });
    const router = screen.router!;
    await settled(router, router.navigate({ href: THREAD_PATH }));
    using _tracking = { [Symbol.dispose]: startMainAppLocationTracking(router) };

    await settled(router, router.navigate({ href: "/settings/general" }));
    await userEvent.click(screen.getByRole("button", { name: "Close modal" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(THREAD_PATH));

    router.history.forward();
    await vi.waitFor(() => expect(router.history.location.pathname).toBe(THREAD_PATH));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(THREAD_PATH));
    router.history.back();
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });

  it("returns to the thread without re-opening the quote source it was opened at", async () => {
    await using screen = await render(<ReturnControls />, { router: THREAD_PATH });
    const router = screen.router!;
    using _tracking = { [Symbol.dispose]: startMainAppLocationTracking(router) };

    const returnLocation = async (from: string, control: string) => {
      await settled(router, router.navigate(assistantCitationNavigation(citation, null)));
      expect(assistantCitationFromLocation(router.state.location.href)).toEqual(citation);
      await settled(router, router.navigate({ href: from }));
      await userEvent.click(screen.getByRole("button", { name: control }));
      await vi.waitFor(() => expect(router.state.location.pathname).toBe(THREAD_PATH));
      return router.state.location.href;
    };

    const closingUsage = await returnLocation("/usage", "Close modal");
    const sidebarBack = await returnLocation("/pull-requests", "Back to app");

    expect({ closingUsage, sidebarBack }).toEqual({
      closingUsage: THREAD_PATH,
      sidebarBack: THREAD_PATH,
    });
  });

  it("leaves no stop on Settings for history back after it closes", async () => {
    const otherThreadPath = "/environment-one/thread-two";
    await using screen = await render(<ReturnControls />, { router: THREAD_PATH });
    const router = screen.router!;
    using _tracking = { [Symbol.dispose]: startMainAppLocationTracking(router) };

    await settled(router, router.navigate({ href: otherThreadPath }));
    await settled(router, router.navigate({ href: "/settings/general" }));
    await userEvent.click(screen.getByRole("button", { name: "Close modal" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(otherThreadPath));

    router.history.forward();
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(otherThreadPath));
    router.history.back();
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(THREAD_PATH));
    router.history.forward();
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(otherThreadPath));
    router.history.forward();
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(otherThreadPath));
  });

  it("preserves bot mode and space search while Settings or Usage is open over /space", async () => {
    await using screen = await render(<ReturnControls />, { router: "/space?channel=dm-mira" });
    const router = screen.router!;
    using _tracking = { [Symbol.dispose]: startMainAppLocationTracking(router) };

    expect(screen.getByTestId("bot-mode").element().textContent).toBe("bot");

    await settled(router, router.navigate({ href: "/settings/general" }));
    expect(screen.getByTestId("bot-mode").element().textContent).toBe("bot");
    expect(getAppModalReturnSearchStr()).toBe("?channel=dm-mira");

    await userEvent.click(screen.getByRole("button", { name: "Close modal" }));
    await vi.waitFor(() => expect(router.state.location.href).toBe("/space?channel=dm-mira"));
    expect(screen.getByTestId("bot-mode").element().textContent).toBe("bot");

    await settled(router, router.navigate({ href: THREAD_PATH }));
    expect(screen.getByTestId("bot-mode").element().textContent).toBe("sessions");

    await settled(router, router.navigate({ href: "/settings/general" }));
    expect(screen.getByTestId("bot-mode").element().textContent).toBe("sessions");
  });

  it("preserves bot or sessions mode on sidebar utility pages (/issues, /pull-requests, /workflows)", async () => {
    await using screen = await render(<ReturnControls />, { router: "/space?channel=dm-mira" });
    const router = screen.router!;
    using _tracking = { [Symbol.dispose]: startMainAppLocationTracking(router) };

    expect(screen.getByTestId("bot-mode").element().textContent).toBe("bot");

    await settled(router, router.navigate({ href: "/issues" }));
    expect(screen.getByTestId("bot-mode").element().textContent).toBe("bot");

    await settled(router, router.navigate({ href: "/pull-requests" }));
    expect(screen.getByTestId("bot-mode").element().textContent).toBe("bot");

    await settled(router, router.navigate({ href: "/workflows" }));
    expect(screen.getByTestId("bot-mode").element().textContent).toBe("bot");

    await settled(router, router.navigate({ href: "/issues" }));
    await settled(router, router.navigate({ href: "/settings/general" }));
    expect(screen.getByTestId("bot-mode").element().textContent).toBe("bot");

    await userEvent.click(screen.getByRole("button", { name: "Close modal" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/issues"));
    expect(screen.getByTestId("bot-mode").element().textContent).toBe("bot");

    await userEvent.click(screen.getByRole("button", { name: "Back to app" }));
    await vi.waitFor(() => expect(router.state.location.href).toBe("/space?channel=dm-mira"));
    expect(screen.getByTestId("bot-mode").element().textContent).toBe("bot");

    await settled(router, router.navigate({ href: THREAD_PATH }));
    expect(screen.getByTestId("bot-mode").element().textContent).toBe("sessions");

    await settled(router, router.navigate({ href: "/issues" }));
    expect(screen.getByTestId("bot-mode").element().textContent).toBe("sessions");
  });
});
