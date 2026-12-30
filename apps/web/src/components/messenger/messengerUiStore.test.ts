import { describe, expect, it } from "vite-plus/test";

import { getMessengerUiState, isSessionPath, setLastSessionPath } from "./messengerUiStore";

describe("isSessionPath", () => {
  it("excludes app modal and sidebar utility routes", () => {
    expect(isSessionPath("/library")).toBe(false);
    expect(isSessionPath("/library?doc=abc")).toBe(false);
    expect(isSessionPath("/issues")).toBe(false);
    expect(isSessionPath("/issues?state=open")).toBe(false);
    expect(isSessionPath("/pull-requests")).toBe(false);
    expect(isSessionPath("/workflows")).toBe(false);
    expect(isSessionPath("/settings")).toBe(false);
    expect(isSessionPath("/settings/general")).toBe(false);
    expect(isSessionPath("/usage")).toBe(false);
    expect(isSessionPath("/space")).toBe(false);
    expect(isSessionPath("/space?channel=g-trima")).toBe(false);
  });

  it("allows session routes", () => {
    expect(isSessionPath("/")).toBe(true);
    expect(isSessionPath("/env-1/thread-1")).toBe(true);
    expect(isSessionPath("/?mode=sessions")).toBe(true);
  });

  it("ignores non-session routes when updating lastSessionPath", () => {
    setLastSessionPath("/env-1/thread-1");
    expect(getMessengerUiState().lastSessionPath).toBe("/env-1/thread-1");

    setLastSessionPath("/library");
    expect(getMessengerUiState().lastSessionPath).toBe("/env-1/thread-1");

    setLastSessionPath("/library?doc=readme");
    expect(getMessengerUiState().lastSessionPath).toBe("/env-1/thread-1");

    setLastSessionPath("/issues");
    expect(getMessengerUiState().lastSessionPath).toBe("/env-1/thread-1");

    setLastSessionPath("/pull-requests");
    expect(getMessengerUiState().lastSessionPath).toBe("/env-1/thread-1");

    setLastSessionPath("/workflows");
    expect(getMessengerUiState().lastSessionPath).toBe("/env-1/thread-1");
  });
});
