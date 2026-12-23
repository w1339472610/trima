import { describe, expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import { WorkspaceModeRoller } from "./SidebarChrome";

describe("WorkspaceModeRoller indicators", () => {
  it("shows the bot indicator dot only when in sessions mode", async () => {
    await using screen = await render(
      <WorkspaceModeRoller
        isBotMode={false}
        onBackdrop={false}
        botIndicator="unread"
        sessionsIndicator="attention"
        onSelectMode={() => {}}
      />,
    );

    const button = screen.getByRole("button", { name: "Switch to Assistants (new messages)" });
    expect(button.element()).toBeTruthy();
    expect(
      screen.container.querySelector('[data-mode-indicator="bot"][data-indicator-tone="unread"]'),
    ).not.toBeNull();
    expect(screen.container.querySelector('[data-mode-indicator="sessions"]')).toBeNull();

    await screen.rerender(
      <WorkspaceModeRoller
        isBotMode={false}
        onBackdrop={false}
        botIndicator="attention"
        sessionsIndicator="attention"
        onSelectMode={() => {}}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Switch to Assistants (needs attention)" }).element(),
    ).toBeTruthy();
    expect(
      screen.container.querySelector(
        '[data-mode-indicator="bot"][data-indicator-tone="attention"]',
      ),
    ).not.toBeNull();
  });

  it("shows the sessions indicator dot only when in bot mode", async () => {
    await using screen = await render(
      <WorkspaceModeRoller
        isBotMode
        onBackdrop={false}
        botIndicator="attention"
        sessionsIndicator="unread"
        onSelectMode={() => {}}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Switch to Sessions (new updates)" }).element(),
    ).toBeTruthy();
    expect(
      screen.container.querySelector(
        '[data-mode-indicator="sessions"][data-indicator-tone="unread"]',
      ),
    ).not.toBeNull();
    expect(screen.container.querySelector('[data-mode-indicator="bot"]')).toBeNull();

    await screen.rerender(
      <WorkspaceModeRoller
        isBotMode
        onBackdrop={false}
        botIndicator="attention"
        sessionsIndicator="failed"
        onSelectMode={() => {}}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Switch to Sessions (failed)" }).element(),
    ).toBeTruthy();
    expect(
      screen.container.querySelector(
        '[data-mode-indicator="sessions"][data-indicator-tone="failed"]',
      ),
    ).not.toBeNull();

    await screen.rerender(
      <WorkspaceModeRoller
        isBotMode
        onBackdrop={false}
        botIndicator="attention"
        sessionsIndicator="attention"
        onSelectMode={() => {}}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Switch to Sessions (needs attention)" }).element(),
    ).toBeTruthy();
    expect(
      screen.container.querySelector(
        '[data-mode-indicator="sessions"][data-indicator-tone="attention"]',
      ),
    ).not.toBeNull();
  });

  it("renders no indicator dots when both sides are clear", async () => {
    await using screen = await render(
      <WorkspaceModeRoller
        isBotMode={false}
        onBackdrop={false}
        botIndicator={null}
        sessionsIndicator={null}
        onSelectMode={() => {}}
      />,
    );

    expect(screen.getByRole("button", { name: "Switch to Assistants" }).element()).toBeTruthy();
    expect(screen.container.querySelector("[data-mode-indicator]")).toBeNull();
  });
});
