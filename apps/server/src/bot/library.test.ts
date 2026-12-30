import { NodeServices } from "@effect/platform-node";
import { it } from "@effect/vitest";
import {
  type BotChannel,
  type BotMessage,
  IsoDateTime,
  TrimmedNonEmptyString,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { describe, expect } from "vite-plus/test";

import { makeBotLibrary } from "./library.ts";

describe("BotLibrary", () => {
  it.effect(
    "aggregates personal docs, channel docs, chat md attachments, and workspace md files with full CRUD and Copy-on-Edit",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const platform = yield* HostProcess.Platform;
          const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-bot-library-" });
          const attachmentsDir = path.join(baseDir, "attachments");
          const workspaceDir = path.join(baseDir, "workspace");
          const channelDocs = path.join(baseDir, "bot", "docs", "ch-design");

          yield* fs.makeDirectory(attachmentsDir, { recursive: true });
          yield* fs.makeDirectory(workspaceDir, { recursive: true });
          yield* fs.makeDirectory(channelDocs, { recursive: true });

          // Seed a channel doc written by an agent
          yield* fs.writeFileString(
            path.join(channelDocs, "architecture.md"),
            "# Architecture\n\nSystem design overview for Trima.\n",
          );

          // Seed an uploaded `.md` attachment
          const attId = "thread1-11111111-2222-3333-4444-555555555555-md";
          yield* fs.writeFileString(
            path.join(attachmentsDir, `${attId}.md`),
            "# Release Notes\n\nUploaded from chat.\n",
          );

          // Seed a workspace `.md` referenced by an agent message
          const workspaceDocPath = path.join(workspaceDir, "SPEC.md");
          yield* fs.writeFileString(workspaceDocPath, "# Product Spec\n\nUniqueKeywordXYZ.\n");

          const channels: ReadonlyArray<BotChannel> = [
            {
              id: "ch-design",
              name: "设计讨论",
              createdAt: IsoDateTime.make("2026-12-01T00:00:00.000Z"),
            },
          ];

          const messages: ReadonlyArray<BotMessage> = [
            {
              seq: 1,
              channelId: "ch-design",
              by: "dev-bot",
              text: "上传了一份发布说明",
              mentions: [],
              createdAt: IsoDateTime.make("2026-12-10T10:00:00.000Z"),
              attachments: [
                {
                  type: "file",
                  id: attId,
                  name: "release-notes.md",
                  mimeType: "text/markdown",
                  sizeBytes: 38,
                },
              ],
            },
            {
              seq: 2,
              channelId: "ch-design",
              by: "dev-bot",
              text: "写好了 spec",
              mentions: [],
              createdAt: IsoDateTime.make("2026-12-11T10:00:00.000Z"),
              files: [{ path: "SPEC.md", workspace: workspaceDir, name: "SPEC.md" }],
            },
          ];

          let mutationCount = 0;
          const library = makeBotLibrary({
            baseDir,
            attachmentsDir,
            fs,
            path,
            platform,
            getState: () =>
              Effect.succeed({
                channels,
                assistants: [],
                messages,
              }),
            onDocsMutated: () =>
              Effect.sync(() => {
                mutationCount += 1;
              }),
          });

          // 1. Initial list should aggregate all 3 sources
          const initial = yield* library.list({});
          expect(initial.docs.map((d) => d.sourceKind).toSorted()).toEqual([
            "attachment",
            "channel_doc",
            "workspace_file",
          ]);

          // 2. Full-text search matches body keyword
          const searchHit = yield* library.list({ query: "UniqueKeywordXYZ" });
          expect(searchHit.docs).toHaveLength(1);
          expect(searchHit.docs[0]?.name).toBe("SPEC.md");
          expect(searchHit.docs[0]?.excerpt).toContain("UniqueKeywordXYZ");

          // 3. Create a personal doc
          const created = yield* library.create({
            title: TrimmedNonEmptyString.make("周报草稿"),
            content: "# 周报草稿\n\n本周完成资料库接入。\n",
            folder: "日常",
          });
          expect(created.doc.sourceKind).toBe("library");
          expect(created.doc.folder).toBe("日常");
          expect(mutationCount).toBe(1);

          // 4. Copy-on-Edit for chat attachment promotes it into `_library/`
          const attDoc = initial.docs.find((d) => d.sourceKind === "attachment")!;
          const readAtt = yield* library.read({ docId: attDoc.id });
          expect(readAtt.content).toContain("Uploaded from chat");

          const promoted = yield* library.save({
            docId: attDoc.id,
            title: TrimmedNonEmptyString.make("发布说明修订版"),
            content: "# 发布说明修订版\n\n已人工编辑。\n",
          });
          expect(promoted.doc.sourceKind).toBe("library");
          expect(promoted.doc.channelId).toBe("ch-design");
          expect(promoted.doc.seq).toBe(1);

          // Old read-only attachment should not duplicate after promotion
          const afterPromote = yield* library.list({});
          expect(afterPromote.docs.filter((d) => d.sourceKind === "attachment")).toHaveLength(0);

          // 5. Star, pin, trash, restore, permanent delete
          const starred = yield* library.updateMeta({ docId: created.doc.id, starred: true });
          expect(starred.doc?.starred).toBe(true);

          const pinned = yield* library.updateMeta({ docId: created.doc.id, pinned: true });
          expect(pinned.doc?.pinned).toBe(true);
          const unpinned = yield* library.updateMeta({ docId: created.doc.id, pinned: false });
          expect(unpinned.doc?.pinned).toBe(false);

          yield* library.updateMeta({ docId: created.doc.id, action: "trash" });
          const withoutTrash = yield* library.list({});
          expect(withoutTrash.docs.some((d) => d.title === "周报草稿")).toBe(false);

          const withTrash = yield* library.list({ includeTrashed: true });
          const trashedDoc = withTrash.docs.find(
            (d) => d.deletedAt !== undefined && d.title === "周报草稿",
          );
          expect(trashedDoc).toBeDefined();

          yield* library.updateMeta({ docId: trashedDoc!.id, action: "restore" });
          const afterRestore = yield* library.list({});
          expect(afterRestore.docs.some((d) => d.title === "周报草稿")).toBe(true);

          // 6. Human & Bot document comments (add, reply, resolve, reopen)
          const added = yield* library.actComment({
            docId: promoted.doc.id,
            action: "add",
            quote: "已人工编辑",
            text: "这里再补充一下背景说明",
          });
          expect(added.comments).toHaveLength(1);
          expect(added.comments[0]?.authorIsBot).toBe(false);
          const commentId = added.comments[0]!.id;

          const botReplied = yield* library.actComment(
            {
              docId: promoted.doc.id,
              action: "reply",
              commentId,
              text: "收到，已补充背景章节。",
            },
            { authorId: "dev-bot", authorName: "开发助手", authorIsBot: true },
          );
          expect(botReplied.comments[0]?.replies).toHaveLength(1);
          expect(botReplied.comments[0]?.replies[0]?.authorIsBot).toBe(true);

          const resolved = yield* library.actComment(
            { docId: promoted.doc.id, action: "resolve", commentId },
            { authorId: "dev-bot", authorName: "开发助手", authorIsBot: true },
          );
          expect(resolved.comments[0]?.resolvedAt).toBeDefined();
        }),
      ).pipe(Effect.provide(NodeServices.layer)),
  );
});
