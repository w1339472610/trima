import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type BotLibraryDoc, EnvironmentId, IsoDateTime, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  migratePersistedRightPanelState,
  selectActiveRightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "~/rightPanelStore";
import { filterRecentLibraryDocs, recentDocSourceLabel } from "./RightPanelRecentDocs";

function makeDoc(id: string, title: string, extra?: Partial<BotLibraryDoc>): BotLibraryDoc {
  return {
    id,
    title,
    name: `${title}.md`,
    sourceKind: "library",
    sizeBytes: 256,
    updatedAt: IsoDateTime.make("2026-12-29T10:00:00.000Z"),
    starred: false,
    editable: true,
    ...extra,
  };
}

describe("filterRecentLibraryDocs", () => {
  const docs: ReadonlyArray<BotLibraryDoc> = [
    makeDoc("doc-1", "调研高颜值开源 Markdown 编辑器库", {
      sourceKind: "channel_doc",
      channelName: "trima 开发",
    }),
    makeDoc("doc-2", "2026 Q4 路线图", {
      folder: "产品规划",
      excerpt: "右侧面板与资料库体验升级",
    }),
    makeDoc("doc-3", "已删除的草稿", {
      deletedAt: IsoDateTime.make("2026-12-29T09:00:00.000Z"),
    }),
  ];

  it("excludes trashed docs and preserves order when query is empty", () => {
    expect(filterRecentLibraryDocs(docs, "").map((d) => d.id)).toEqual(["doc-1", "doc-2"]);
  });

  it("matches by title, channel name, folder, and excerpt case-insensitively", () => {
    expect(filterRecentLibraryDocs(docs, "markdown").map((d) => d.id)).toEqual(["doc-1"]);
    expect(filterRecentLibraryDocs(docs, "trima").map((d) => d.id)).toEqual(["doc-1"]);
    expect(filterRecentLibraryDocs(docs, "产品规划").map((d) => d.id)).toEqual(["doc-2"]);
    expect(filterRecentLibraryDocs(docs, "右侧面板").map((d) => d.id)).toEqual(["doc-2"]);
  });
});

describe("recentDocSourceLabel", () => {
  it("formats badges for channel, attachment, workspace, folder, and personal docs", () => {
    expect(
      recentDocSourceLabel(
        makeDoc("1", "A", { sourceKind: "channel_doc", channelName: "设计评审" }),
      ),
    ).toBe("# 设计评审");
    expect(
      recentDocSourceLabel(makeDoc("2", "B", { sourceKind: "attachment", channelName: "主管" })),
    ).toBe("附件 · 主管");
    expect(
      recentDocSourceLabel(
        makeDoc("3", "C", { sourceKind: "workspace_file", channelName: "项目" }),
      ),
    ).toBe("引用 · 项目");
    expect(recentDocSourceLabel(makeDoc("4", "D", { folder: "调研" }))).toBe("分组 · 调研");
    expect(recentDocSourceLabel(makeDoc("5", "E"))).toBe("个人文档");
  });
});

describe("rightPanelStore library-doc surface", () => {
  const ref = scopeThreadRef(EnvironmentId.make("env-doc-test"), ThreadId.make("thread-doc-test"));

  it("opens, deduplicates, and renames library-doc tabs", () => {
    const store = useRightPanelStore.getState();
    store.removeThread(ref);

    store.openLibraryDoc(ref, { docId: "doc-a", title: "设计方案" });
    let active = selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, ref);
    expect(active).toEqual({
      id: "library-doc:doc-a",
      kind: "library-doc",
      docId: "doc-a",
      title: "设计方案",
    });

    store.openLibraryDoc(ref, { docId: "doc-b", title: "会议纪要" });
    store.openLibraryDoc(ref, { docId: "doc-a", title: "设计方案 v2" });
    const state = selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref);
    expect(state.surfaces.map((s) => s.id)).toEqual(["library-doc:doc-a", "library-doc:doc-b"]);
    expect(state.activeSurfaceId).toBe("library-doc:doc-a");
    expect(state.surfaces[0]).toMatchObject({ title: "设计方案 v2" });

    store.setLibraryDocTitle(ref, "library-doc:doc-a", "设计方案终稿");
    active = selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, ref);
    expect(active).toMatchObject({ id: "library-doc:doc-a", title: "设计方案终稿" });

    store.removeThread(ref);
  });

  it("preserves valid library-doc surfaces and drops malformed ones during migration", () => {
    const migrated = migratePersistedRightPanelState({
      byThreadKey: {
        "env-1:thread-1": {
          isOpen: true,
          activeSurfaceId: "library-doc:doc-1",
          surfaces: [
            { id: "library-doc:doc-1", kind: "library-doc", docId: "doc-1", title: "需求文档" },
            { id: "library-doc:mismatch", kind: "library-doc", docId: "doc-2" },
            { id: "library-doc:", kind: "library-doc", docId: "" },
          ],
        },
      },
      threadPanelVisibilityByThreadKey: {},
    });

    expect(migrated.byThreadKey["env-1:thread-1"]?.surfaces).toEqual([
      { id: "library-doc:doc-1", kind: "library-doc", docId: "doc-1", title: "需求文档" },
    ]);
  });
});
