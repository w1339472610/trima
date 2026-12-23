import { describe, expect, it } from "vite-plus/test";

import { filterSidebarBotThreads, resolveThreadBotAssistantId } from "./sidebarViewOptions";

const userThread = { id: "thread-1", botOrigin: null };
const miraThread = { id: "bot:task:1", botOrigin: { assistantId: "mira" } };
const devThread = { id: "bot:task:2", botOrigin: { assistantId: "dev" } };

describe("sidebarViewOptions", () => {
  it("names the assistant behind a thread from its origin, or the id of an older one", () => {
    expect(
      resolveThreadBotAssistantId({ id: "bot:task:1", botOrigin: { assistantId: "mira" } }),
    ).toBe("mira");
    expect(resolveThreadBotAssistantId({ id: "bot:task:123" })).toBe("dev");
    expect(resolveThreadBotAssistantId({ id: "bot:lobby:researcher" })).toBe("researcher");
    expect(resolveThreadBotAssistantId({ id: "thread-normal" })).toBeNull();
  });

  it("keeps every thread when hideAssistantThreads is false and only plain ones when true", () => {
    const threads = [userThread, miraThread, devThread];
    expect(filterSidebarBotThreads(threads, false)).toBe(threads);
    expect(filterSidebarBotThreads(threads, true)).toEqual([userThread]);
  });
});
