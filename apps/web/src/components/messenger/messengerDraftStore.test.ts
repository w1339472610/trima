import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  clearMessengerComposerDraft,
  composerDraftKey,
  getMessengerComposerDraft,
  patchMessengerComposerDraft,
  resetMessengerComposerDrafts,
  saveMessengerComposerDraft,
} from "./messengerDraftStore";

describe("messengerDraftStore", () => {
  beforeEach(() => {
    resetMessengerComposerDrafts();
  });

  it("builds stable keys for channels and topics", () => {
    expect(composerDraftKey("g-trima")).toBe("bot:g-trima:main");
    expect(composerDraftKey("g-trima", 42)).toBe("bot:g-trima:42");
  });

  it("stores independent drafts per key and removes empty entries", () => {
    const channelKey = composerDraftKey("g-trima");
    const topicKey = composerDraftKey("g-trima", 7);

    patchMessengerComposerDraft(channelKey, { text: "频道草稿" });
    patchMessengerComposerDraft(topicKey, {
      text: "话题草稿",
      fileRefs: [{ path: "/tmp/a.ts", name: "a.ts" }],
    });

    expect(getMessengerComposerDraft(channelKey).text).toBe("频道草稿");
    expect(getMessengerComposerDraft(topicKey)).toMatchObject({
      text: "话题草稿",
      fileRefs: [{ path: "/tmp/a.ts", name: "a.ts" }],
    });

    clearMessengerComposerDraft(channelKey);
    expect(getMessengerComposerDraft(channelKey).text).toBe("");
    expect(getMessengerComposerDraft(topicKey).text).toBe("话题草稿");
  });

  it("persists text and fileRefs without crashing when images are present", () => {
    const key = composerDraftKey("dm-lead");
    saveMessengerComposerDraft(key, {
      text: "保留我",
      images: [],
      files: [],
      fileRefs: [{ path: "/repo/index.ts", name: "index.ts" }],
    });

    expect(getMessengerComposerDraft(key)).toEqual({
      text: "保留我",
      images: [],
      files: [],
      fileRefs: [{ path: "/repo/index.ts", name: "index.ts" }],
    });
  });
});
