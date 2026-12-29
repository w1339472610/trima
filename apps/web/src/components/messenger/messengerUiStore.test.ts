import { describe, expect, it } from "vite-plus/test";

import { getMessengerUiState, isSessionPath, setLastSessionPath } from "./messengerUiStore";

describe("isSessionPath", () => {
  it("excludes app modal routes including /library", () => {
    expect(isSessionPath("/library")).toBe(false);
    expect(isSessionPath("/library?doc=abc")).toBe(false);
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

  it("ignores /library when updating lastSessionPath", () => {
    setLastSessionPath("/env-1/thread-1");
    expect(getMessengerUiState().lastSessionPath).toBe("/env-1/thread-1");

    setLastSessionPath("/library");
    expect(getMessengerUiState().lastSessionPath).toBe("/env-1/thread-1");

    setLastSessionPath("/library?doc=readme");
    expect(getMessengerUiState().lastSessionPath).toBe("/env-1/thread-1");
  });
});
