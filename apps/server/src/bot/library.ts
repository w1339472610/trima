import {
  type BotAssistant,
  type BotChannel,
  BotError,
  type BotFormerAssistant,
  type BotLibraryComment,
  type BotLibraryCommentActionInput,
  type BotLibraryCommentReply,
  type BotLibraryCommentsInput,
  type BotLibraryCommentsResult,
  type BotLibraryCreateInput,
  type BotLibraryDoc,
  type BotLibraryListInput,
  type BotLibraryListResult,
  type BotLibraryReadInput,
  type BotLibraryReadResult,
  type BotLibrarySaveInput,
  type BotLibraryUpdateMetaInput,
  type BotLibraryUpdateMetaResult,
  type BotMessage,
  IsoDateTime,
} from "@t3tools/contracts";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Random from "effect/Random";
import * as Schema from "effect/Schema";

import { resolveAttachmentPathById } from "../attachmentStore.ts";

const decodeUnknownJson = Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown));
const encodePrettyJson = (value: unknown): string => JSON.stringify(value, null, 2);

const LIBRARY_SUBDIR = "_library";
const TRASH_SUBDIR = ".trash";
const MAX_SEARCH_FILE_BYTES = 256 * 1024;
const MAX_EXCERPT_CHARS = 140;

const safeId = (raw: string) => raw.replace(/[^a-zA-Z0-9_-]/g, "_");
const isMarkdownDocName = (name: string) => /\.(?:md|mdx|markdown|mdown|mkd)$/i.test(name);

function stripMarkdownExt(name: string): string {
  return name.replace(/\.(?:md|mdx|markdown|mdown|mkd)$/i, "");
}

function sanitizeFileBaseName(raw: string): string {
  const cleaned = stripMarkdownExt(raw)
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 80)
    .trim();
  return cleaned || "未命名文档";
}

function extractExcerpt(content: string, queryLower?: string): string {
  const clean = content
    .replace(/^---[\s\S]*?---\s*/m, "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#+\s+/gm, "")
    .replace(/[*_~`>|-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  if (queryLower) {
    const idx = clean.toLowerCase().indexOf(queryLower);
    if (idx >= 0) {
      const start = Math.max(0, idx - 32);
      const end = Math.min(clean.length, idx + queryLower.length + 88);
      const prefix = start > 0 ? "…" : "";
      const suffix = end < clean.length ? "…" : "";
      return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
    }
  }
  return clean.length > MAX_EXCERPT_CHARS ? `${clean.slice(0, MAX_EXCERPT_CHARS - 1)}…` : clean;
}

interface LibraryDocMetaRecord {
  readonly starred?: boolean;
  readonly pinned?: boolean;
  readonly folder?: string;
  readonly lastOpenedAt?: string;
  readonly createdBy?: string;
  readonly createdAt?: string;
  readonly sourceChannelId?: string;
  readonly sourceSeq?: number;
  readonly sourceThread?: number;
  readonly promotedFromAttachmentId?: string;
  readonly deletedAt?: string;
  readonly hidden?: boolean;
  readonly originalPath?: string;
  readonly originalDocId?: string;
  readonly originalChannelId?: string;
  readonly originalName?: string;
}

interface LibraryMetaFile {
  readonly version: 1;
  readonly docs: Record<string, LibraryDocMetaRecord>;
  readonly customFolders?: ReadonlyArray<string>;
}

const EMPTY_META: LibraryMetaFile = { version: 1, docs: {}, customFolders: [] };

export interface BotLibraryStateSnapshot {
  readonly channels: ReadonlyArray<BotChannel>;
  readonly assistants: ReadonlyArray<BotAssistant>;
  readonly formerAssistants?: ReadonlyArray<BotFormerAssistant>;
  readonly messages: ReadonlyArray<BotMessage>;
}

export interface BotLibraryDeps {
  readonly baseDir: string;
  readonly attachmentsDir: string;
  readonly fs: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly platform: (typeof HostProcess.Platform)["Service"];
  readonly getState: () => Effect.Effect<BotLibraryStateSnapshot>;
  readonly onDocsMutated?: () => Effect.Effect<void>;
}

export function makeBotLibrary(deps: BotLibraryDeps) {
  const { baseDir, attachmentsDir, fs, path, platform, getState, onDocsMutated } = deps;
  const botDir = path.join(baseDir, "bot");
  const docsDir = path.join(botDir, "docs");
  const libraryDir = path.join(docsDir, LIBRARY_SUBDIR);
  const trashDir = path.join(docsDir, TRASH_SUBDIR);
  const metaFile = path.join(botDir, "library-meta.json");
  const commentsFile = path.join(botDir, "library-comments.json");

  const channelDocsDir = (channelId: string) => path.join(docsDir, safeId(channelId));
  const nowIso = () =>
    DateTime.now.pipe(Effect.map((dt) => IsoDateTime.make(DateTime.formatIso(dt))));

  const writeAtomic = (filePath: string, contents: string) =>
    writeFileStringAtomically({ filePath, contents }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.provideService(HostProcess.Platform, platform),
    );

  const loadMeta = (): Effect.Effect<LibraryMetaFile> =>
    fs.readFileString(metaFile).pipe(
      Effect.flatMap((raw) => decodeUnknownJson(raw)),
      Effect.map((parsed): LibraryMetaFile => {
        if (typeof parsed !== "object" || parsed === null) return EMPTY_META;
        const record = parsed as Record<string, unknown>;
        const docs =
          typeof record.docs === "object" && record.docs !== null
            ? (record.docs as Record<string, LibraryDocMetaRecord>)
            : {};
        const customFolders = Array.isArray(record.customFolders)
          ? record.customFolders.filter((item): item is string => typeof item === "string")
          : [];
        return { version: 1, docs: { ...docs }, customFolders };
      }),
      Effect.orElseSucceed(() => ({ version: 1 as const, docs: {}, customFolders: [] })),
    );

  const saveMeta = Effect.fn("BotLibrary.saveMeta")(function* (meta: LibraryMetaFile) {
    yield* fs
      .makeDirectory(botDir, { recursive: true })
      .pipe(Effect.orElseSucceed(() => undefined));
    yield* writeAtomic(metaFile, encodePrettyJson(meta)).pipe(
      Effect.catchCause((cause) => Effect.logError(`Could not save ${metaFile}`, cause)),
    );
  });

  const loadCommentsMap = Effect.fn("BotLibrary.loadCommentsMap")(function* () {
    const raw = yield* fs.readFileString(commentsFile).pipe(Effect.orElseSucceed(() => ""));
    if (!raw.trim()) return {} as Record<string, Array<BotLibraryComment>>;
    const parsed = yield* decodeUnknownJson(raw).pipe(Effect.orElseSucceed(() => null));
    if (typeof parsed !== "object" || parsed === null) {
      return {} as Record<string, Array<BotLibraryComment>>;
    }
    const record = parsed as Record<string, unknown>;
    const docsMap =
      typeof record.byDoc === "object" && record.byDoc !== null
        ? (record.byDoc as Record<string, Array<BotLibraryComment>>)
        : {};
    return { ...docsMap };
  });

  const saveCommentsMap = Effect.fn("BotLibrary.saveCommentsMap")(function* (
    byDoc: Record<string, Array<BotLibraryComment>>,
  ) {
    yield* fs
      .makeDirectory(botDir, { recursive: true })
      .pipe(Effect.orElseSucceed(() => undefined));
    yield* writeAtomic(commentsFile, encodePrettyJson({ version: 1, byDoc })).pipe(
      Effect.catchCause((cause) => Effect.logError(`Could not save ${commentsFile}`, cause)),
    );
  });

  const migrateCommentsKey = Effect.fn("BotLibrary.migrateCommentsKey")(function* (
    oldDocId: string,
    newDocId: string,
  ) {
    if (oldDocId === newDocId) return;
    const map = yield* loadCommentsMap();
    const existing = map[oldDocId];
    if (!existing || existing.length === 0) return;
    const target = map[newDocId] ?? [];
    map[newDocId] = [...target, ...existing.map((c) => ({ ...c, docId: newDocId }))];
    delete map[oldDocId];
    yield* saveCommentsMap(map);
  });

  const speakerNameOf = (state: BotLibraryStateSnapshot, by: string | undefined): string => {
    if (!by || by === "user") return "我";
    const assistant = state.assistants.find((a) => a.id === by);
    if (assistant) return assistant.name;
    const former = state.formerAssistants?.find((a) => a.id === by);
    if (former) return former.name;
    return by;
  };

  const scanDirMarkdownFiles = Effect.fn("BotLibrary.scanDirMarkdownFiles")(function* (
    rootDir: string,
  ) {
    const results: Array<{
      readonly name: string;
      readonly relativePath: string;
      readonly fullPath: string;
      readonly sizeBytes: number;
      readonly updatedAt: IsoDateTime;
    }> = [];
    const pending = [{ dir: rootDir, relPrefix: "", depth: 0 }];
    while (pending.length > 0) {
      const current = pending.pop()!;
      if (current.depth > 4) continue;
      const entries = yield* fs.readDirectory(current.dir).pipe(Effect.orElseSucceed(() => []));
      for (const entry of entries) {
        if (entry.startsWith(".")) continue;
        const fullPath = path.join(current.dir, entry);
        const stat = yield* fs.stat(fullPath).pipe(Effect.orElseSucceed(() => null));
        if (stat === null) continue;
        const relativePath = current.relPrefix === "" ? entry : `${current.relPrefix}/${entry}`;
        if (stat.type === "Directory") {
          pending.push({ dir: fullPath, relPrefix: relativePath, depth: current.depth + 1 });
          continue;
        }
        if (stat.type !== "File" || !isMarkdownDocName(entry)) continue;
        const updatedAtIso = Option.match(stat.mtime, {
          onNone: () => "1970-01-01T00:00:00.000Z",
          onSome: (date) => date.toISOString(),
        });
        results.push({
          name: entry,
          relativePath,
          fullPath,
          sizeBytes: Number(stat.size),
          updatedAt: IsoDateTime.make(updatedAtIso),
        });
      }
    }
    return results;
  });

  const collectAllDocs = Effect.fn("BotLibrary.collectAllDocs")(function* (
    includeTrashed: boolean,
  ) {
    const state = yield* getState();
    const meta = yield* loadMeta();
    const channelById = new Map(state.channels.map((ch) => [ch.id, ch]));
    const docs: Array<BotLibraryDoc> = [];
    const seenPaths = new Set<string>();
    const promotedAttachmentIds = new Set<string>();

    for (const rec of Object.values(meta.docs)) {
      if (rec.promotedFromAttachmentId && !rec.deletedAt) {
        promotedAttachmentIds.add(rec.promotedFromAttachmentId);
      }
    }

    // 1. Personal library docs (`bot/docs/_library/`)
    const personalFiles = yield* scanDirMarkdownFiles(libraryDir);
    for (const file of personalFiles) {
      const docId = `lib:${file.relativePath}`;
      seenPaths.add(path.resolve(file.fullPath));
      const rec = meta.docs[docId];
      const sourceChannel = rec?.sourceChannelId ? channelById.get(rec.sourceChannelId) : undefined;
      const authorId = rec?.createdBy ?? "user";
      docs.push({
        id: docId,
        title: stripMarkdownExt(file.name),
        name: file.name,
        sourceKind: "library",
        path: file.fullPath,
        relativePath: file.relativePath,
        ...(rec?.sourceChannelId ? { channelId: rec.sourceChannelId } : {}),
        ...(sourceChannel ? { channelName: sourceChannel.name } : {}),
        ...(rec?.sourceSeq !== undefined ? { seq: rec.sourceSeq } : {}),
        ...(rec?.sourceThread !== undefined ? { thread: rec.sourceThread } : {}),
        authorId,
        authorName: speakerNameOf(state, authorId),
        sizeBytes: file.sizeBytes,
        updatedAt: file.updatedAt,
        ...(rec?.lastOpenedAt ? { lastOpenedAt: IsoDateTime.make(rec.lastOpenedAt) } : {}),
        starred: rec?.starred === true,
        pinned: rec?.pinned === true,
        ...(rec?.folder ? { folder: rec.folder } : {}),
        editable: true,
      });
    }

    // 2. Per-channel curated docs (`bot/docs/<channelId>/`)
    for (const channel of state.channels) {
      const channelFiles = yield* scanDirMarkdownFiles(channelDocsDir(channel.id));
      for (const file of channelFiles) {
        const docId = `doc:${channel.id}:${file.relativePath}`;
        seenPaths.add(path.resolve(file.fullPath));
        const rec = meta.docs[docId];
        const authorId = rec?.createdBy;
        docs.push({
          id: docId,
          title: stripMarkdownExt(file.name),
          name: file.name,
          sourceKind: "channel_doc",
          path: file.fullPath,
          relativePath: file.relativePath,
          channelId: channel.id,
          channelName: channel.name,
          ...(rec?.sourceSeq !== undefined ? { seq: rec.sourceSeq } : {}),
          ...(rec?.sourceThread !== undefined ? { thread: rec.sourceThread } : {}),
          ...(authorId ? { authorId } : {}),
          authorName: authorId ? speakerNameOf(state, authorId) : "频道文档",
          sizeBytes: file.sizeBytes,
          updatedAt: file.updatedAt,
          ...(rec?.lastOpenedAt ? { lastOpenedAt: IsoDateTime.make(rec.lastOpenedAt) } : {}),
          starred: rec?.starred === true,
          pinned: rec?.pinned === true,
          ...(rec?.folder ? { folder: rec.folder } : {}),
          editable: true,
        });
      }
    }

    // 3. Markdown attachments & referenced workspace `.md` files from chat messages (newest first)
    const seenAttachments = new Set<string>();
    for (let i = state.messages.length - 1; i >= 0; i -= 1) {
      const message = state.messages[i];
      if (!message) continue;
      const channel = channelById.get(message.channelId);

      for (const attachment of message.attachments ?? []) {
        if (attachment.type !== "file" || !isMarkdownDocName(attachment.name)) continue;
        if (seenAttachments.has(attachment.id) || promotedAttachmentIds.has(attachment.id)) {
          continue;
        }
        seenAttachments.add(attachment.id);
        const docId = `att:${attachment.id}`;
        const rec = meta.docs[docId];
        if (rec?.hidden && !includeTrashed) continue;
        if (rec?.hidden && includeTrashed) {
          docs.push({
            id: docId,
            title: stripMarkdownExt(attachment.name),
            name: attachment.name,
            sourceKind: "attachment",
            attachmentId: attachment.id,
            channelId: message.channelId,
            ...(channel ? { channelName: channel.name } : {}),
            seq: message.seq,
            ...(message.thread !== undefined ? { thread: message.thread } : {}),
            authorId: message.by,
            authorName: speakerNameOf(state, message.by),
            sizeBytes: attachment.sizeBytes,
            updatedAt: message.createdAt,
            ...(rec.lastOpenedAt ? { lastOpenedAt: IsoDateTime.make(rec.lastOpenedAt) } : {}),
            starred: rec.starred === true,
            pinned: rec.pinned === true,
            ...(rec.folder ? { folder: rec.folder } : {}),
            deletedAt: IsoDateTime.make(rec.deletedAt ?? message.createdAt),
            editable: true,
          });
          continue;
        }
        docs.push({
          id: docId,
          title: stripMarkdownExt(attachment.name),
          name: attachment.name,
          sourceKind: "attachment",
          attachmentId: attachment.id,
          channelId: message.channelId,
          ...(channel ? { channelName: channel.name } : {}),
          seq: message.seq,
          ...(message.thread !== undefined ? { thread: message.thread } : {}),
          authorId: message.by,
          authorName: speakerNameOf(state, message.by),
          sizeBytes: attachment.sizeBytes,
          updatedAt: message.createdAt,
          ...(rec?.lastOpenedAt ? { lastOpenedAt: IsoDateTime.make(rec.lastOpenedAt) } : {}),
          starred: rec?.starred === true,
          pinned: rec?.pinned === true,
          ...(rec?.folder ? { folder: rec.folder } : {}),
          editable: true,
        });
      }

      for (const fileRef of message.files ?? []) {
        const fullPath =
          fileRef.workspace &&
          !fileRef.path.startsWith("/") &&
          !fileRef.path.startsWith("~/") &&
          !/^[a-zA-Z]:[\\/]/.test(fileRef.path)
            ? path.join(fileRef.workspace, fileRef.path)
            : fileRef.path;
        const fileName = fileRef.name ?? path.basename(fullPath);
        if (!isMarkdownDocName(fileName) && !isMarkdownDocName(fullPath)) continue;
        const resolved = path.resolve(fullPath);
        if (seenPaths.has(resolved)) continue;
        const stat = yield* fs.stat(resolved).pipe(Effect.orElseSucceed(() => null));
        if (stat === null || stat.type !== "File") continue;
        seenPaths.add(resolved);
        const docId = `file:${resolved}`;
        const rec = meta.docs[docId];
        if (rec?.hidden && !includeTrashed) continue;
        const updatedAtIso = Option.match(stat.mtime, {
          onNone: () => message.createdAt,
          onSome: (date) => IsoDateTime.make(date.toISOString()),
        });
        docs.push({
          id: docId,
          title: stripMarkdownExt(fileName),
          name: fileName,
          sourceKind: "workspace_file",
          path: resolved,
          channelId: message.channelId,
          ...(channel ? { channelName: channel.name } : {}),
          seq: message.seq,
          ...(message.thread !== undefined ? { thread: message.thread } : {}),
          authorId: message.by,
          authorName: speakerNameOf(state, message.by),
          sizeBytes: Number(stat.size),
          updatedAt: updatedAtIso,
          ...(rec?.lastOpenedAt ? { lastOpenedAt: IsoDateTime.make(rec.lastOpenedAt) } : {}),
          starred: rec?.starred === true,
          pinned: rec?.pinned === true,
          ...(rec?.folder ? { folder: rec.folder } : {}),
          ...(rec?.hidden ? { deletedAt: IsoDateTime.make(rec.deletedAt ?? updatedAtIso) } : {}),
          editable: true,
        });
      }
    }

    // 4. Trashed docs (`bot/docs/.trash/`)
    if (includeTrashed) {
      const trashEntries = yield* fs.readDirectory(trashDir).pipe(Effect.orElseSucceed(() => []));
      for (const entry of trashEntries) {
        if (entry.startsWith(".") || !isMarkdownDocName(entry)) continue;
        const fullPath = path.join(trashDir, entry);
        const stat = yield* fs.stat(fullPath).pipe(Effect.orElseSucceed(() => null));
        if (stat === null || stat.type !== "File") continue;
        const docId = `trash:${entry}`;
        const rec = meta.docs[docId];
        const displayName = rec?.originalName ?? entry.replace(/^\d+__/, "");
        const updatedAtIso = Option.match(stat.mtime, {
          onNone: () => "1970-01-01T00:00:00.000Z",
          onSome: (date) => date.toISOString(),
        });
        const originalChannel = rec?.originalChannelId
          ? channelById.get(rec.originalChannelId)
          : undefined;
        docs.push({
          id: docId,
          title: stripMarkdownExt(displayName),
          name: displayName,
          sourceKind: rec?.originalChannelId ? "channel_doc" : "library",
          path: fullPath,
          ...(rec?.originalChannelId ? { channelId: rec.originalChannelId } : {}),
          ...(originalChannel ? { channelName: originalChannel.name } : {}),
          authorId: rec?.createdBy ?? "user",
          authorName: speakerNameOf(state, rec?.createdBy ?? "user"),
          sizeBytes: Number(stat.size),
          updatedAt: IsoDateTime.make(updatedAtIso),
          starred: false,
          pinned: false,
          ...(rec?.folder ? { folder: rec.folder } : {}),
          deletedAt: IsoDateTime.make(rec?.deletedAt ?? updatedAtIso),
          editable: false,
        });
      }
    }

    const folderSet = new Set<string>(meta.customFolders ?? []);
    for (const doc of docs) {
      if (doc.folder && !doc.deletedAt) folderSet.add(doc.folder);
    }

    return { docs, folders: [...folderSet].toSorted((a, b) => a.localeCompare(b)), meta };
  });

  const readContentForDoc = Effect.fn("BotLibrary.readContentForDoc")(function* (
    doc: BotLibraryDoc,
  ): Effect.fn.Return<string, BotError> {
    if (doc.sourceKind === "attachment" && doc.attachmentId) {
      const attachmentPath = resolveAttachmentPathById({
        attachmentsDir,
        attachmentId: doc.attachmentId,
      });
      if (!attachmentPath) {
        return yield* new BotError({ message: "找不到附件文件内容，可能已被清理。" });
      }
      return yield* fs
        .readFileString(attachmentPath)
        .pipe(Effect.mapError(() => new BotError({ message: "读取附件文档失败。" })));
    }
    if (!doc.path) {
      return yield* new BotError({ message: "文档路径无效。" });
    }
    return yield* fs
      .readFileString(doc.path)
      .pipe(Effect.mapError(() => new BotError({ message: `无法读取文档：${doc.name}` })));
  });

  const pickUniqueFilePath = Effect.fn("BotLibrary.pickUniqueFilePath")(function* (
    dir: string,
    baseName: string,
  ) {
    yield* fs.makeDirectory(dir, { recursive: true }).pipe(Effect.orElseSucceed(() => undefined));
    for (let index = 0; index < 200; index += 1) {
      const suffix = index === 0 ? "" : ` (${index + 1})`;
      const fileName = `${baseName}${suffix}.md`;
      const fullPath = path.join(dir, fileName);
      const exists = yield* fs.exists(fullPath).pipe(Effect.orElseSucceed(() => false));
      if (!exists) return { fileName, fullPath };
    }
    const nowMs = yield* Clock.currentTimeMillis;
    const fallback = `${baseName}-${nowMs.toString(36)}.md`;
    return { fileName: fallback, fullPath: path.join(dir, fallback) };
  });

  const list = Effect.fn("BotLibrary.list")(function* (
    input: BotLibraryListInput,
  ): Effect.fn.Return<BotLibraryListResult, BotError> {
    const query = input.query?.trim().toLowerCase() ?? "";
    const { docs, folders } = yield* collectAllDocs(input.includeTrashed === true);

    const enriched: Array<BotLibraryDoc> = [];
    for (const doc of docs) {
      if (!query) {
        enriched.push(doc);
        continue;
      }
      const metaMatch =
        doc.title.toLowerCase().includes(query) ||
        doc.name.toLowerCase().includes(query) ||
        (doc.channelName?.toLowerCase().includes(query) ?? false) ||
        (doc.authorName?.toLowerCase().includes(query) ?? false) ||
        (doc.folder?.toLowerCase().includes(query) ?? false);
      if (metaMatch) {
        enriched.push(doc);
        continue;
      }
      if (doc.sizeBytes <= MAX_SEARCH_FILE_BYTES) {
        const content = yield* readContentForDoc(doc).pipe(Effect.orElseSucceed(() => ""));
        if (content.toLowerCase().includes(query)) {
          enriched.push({
            ...doc,
            excerpt: extractExcerpt(content, query),
          });
        }
      }
    }

    enriched.sort((left, right) => {
      const lTime = left.lastOpenedAt ?? left.updatedAt;
      const rTime = right.lastOpenedAt ?? right.updatedAt;
      return rTime.localeCompare(lTime);
    });

    return { docs: enriched, folders };
  });

  const read = Effect.fn("BotLibrary.read")(function* (
    input: BotLibraryReadInput,
  ): Effect.fn.Return<BotLibraryReadResult, BotError> {
    const { docs, meta } = yield* collectAllDocs(true);
    const doc = docs.find((candidate) => candidate.id === input.docId);
    if (!doc) {
      return yield* new BotError({ message: "文档不存在或已被删除。" });
    }
    const content = yield* readContentForDoc(doc);
    const now = yield* nowIso();
    if (!doc.deletedAt) {
      const prev = meta.docs[doc.id] ?? {};
      meta.docs[doc.id] = { ...prev, lastOpenedAt: now };
      yield* saveMeta(meta);
    }
    return {
      doc: { ...doc, lastOpenedAt: now, excerpt: extractExcerpt(content) },
      content,
    };
  });

  const create = Effect.fn("BotLibrary.create")(function* (
    input: BotLibraryCreateInput,
  ): Effect.fn.Return<BotLibraryReadResult, BotError> {
    const baseName = sanitizeFileBaseName(input.title);
    const targetDir = input.channelId ? channelDocsDir(input.channelId) : libraryDir;
    const { fileName, fullPath } = yield* pickUniqueFilePath(targetDir, baseName);
    const content = input.content ?? `# ${stripMarkdownExt(input.title).trim() || baseName}\n\n`;
    yield* writeAtomic(fullPath, content).pipe(
      Effect.mapError(() => new BotError({ message: "创建文档失败，无法写入磁盘。" })),
    );
    const now = yield* nowIso();
    const docId = input.channelId ? `doc:${input.channelId}:${fileName}` : `lib:${fileName}`;
    const meta = yield* loadMeta();
    meta.docs[docId] = {
      createdBy: "user",
      createdAt: now,
      lastOpenedAt: now,
      ...(input.folder?.trim() ? { folder: input.folder.trim() } : {}),
    };
    yield* saveMeta(meta);
    if (onDocsMutated) yield* onDocsMutated();

    const { docs } = yield* collectAllDocs(false);
    const created = docs.find((item) => item.id === docId);
    if (!created) {
      return yield* new BotError({ message: "文档已创建但未能重新读取。" });
    }
    return { doc: { ...created, excerpt: extractExcerpt(content) }, content };
  });

  const save = Effect.fn("BotLibrary.save")(function* (
    input: BotLibrarySaveInput,
  ): Effect.fn.Return<BotLibraryReadResult, BotError> {
    const { docs, meta } = yield* collectAllDocs(false);
    const doc = docs.find((candidate) => candidate.id === input.docId);
    if (!doc) {
      return yield* new BotError({ message: "文档不存在，无法保存。" });
    }
    const now = yield* nowIso();

    // Copy-on-Edit for read-only chat attachments: promote into `bot/docs/_library/`
    if (doc.sourceKind === "attachment") {
      const baseName = sanitizeFileBaseName(input.title ?? doc.title);
      const { fileName, fullPath } = yield* pickUniqueFilePath(libraryDir, baseName);
      yield* writeAtomic(fullPath, input.content).pipe(
        Effect.mapError(() => new BotError({ message: "保存文档副本失败。" })),
      );
      const newDocId = `lib:${fileName}`;
      const prevMeta = meta.docs[doc.id] ?? {};
      meta.docs[newDocId] = {
        ...prevMeta,
        createdBy: doc.authorId ?? "user",
        createdAt: doc.updatedAt,
        lastOpenedAt: now,
        ...(doc.channelId ? { sourceChannelId: doc.channelId } : {}),
        ...(doc.seq !== undefined ? { sourceSeq: doc.seq } : {}),
        ...(doc.thread !== undefined ? { sourceThread: doc.thread } : {}),
        ...(doc.attachmentId ? { promotedFromAttachmentId: doc.attachmentId } : {}),
      };
      delete meta.docs[doc.id];
      yield* saveMeta(meta);
      yield* migrateCommentsKey(doc.id, newDocId);
      if (onDocsMutated) yield* onDocsMutated();

      const refreshed = yield* collectAllDocs(false);
      const promoted = refreshed.docs.find((item) => item.id === newDocId);
      if (!promoted) {
        return yield* new BotError({ message: "保存成功但未能刷新文档信息。" });
      }
      return {
        doc: { ...promoted, excerpt: extractExcerpt(input.content) },
        content: input.content,
      };
    }

    if (!doc.path) {
      return yield* new BotError({ message: "文档缺少磁盘路径，无法保存。" });
    }

    let nextDocId = doc.id;
    let targetPath = doc.path;

    // Optional rename for library / channel_doc files
    if (
      input.title !== undefined &&
      (doc.sourceKind === "library" || doc.sourceKind === "channel_doc") &&
      sanitizeFileBaseName(input.title) !== sanitizeFileBaseName(doc.title)
    ) {
      const dir = path.dirname(doc.path);
      const { fileName, fullPath } = yield* pickUniqueFilePath(
        dir,
        sanitizeFileBaseName(input.title),
      );
      yield* fs
        .rename(doc.path, fullPath)
        .pipe(Effect.mapError(() => new BotError({ message: "重命名文档失败。" })));
      targetPath = fullPath;
      const oldRelDir = doc.relativePath ? path.dirname(doc.relativePath) : ".";
      const nextRelPath = oldRelDir === "." ? fileName : `${oldRelDir}/${fileName}`;
      nextDocId =
        doc.sourceKind === "channel_doc" && doc.channelId
          ? `doc:${doc.channelId}:${nextRelPath}`
          : `lib:${nextRelPath}`;
      const existingMeta = meta.docs[doc.id];
      if (existingMeta) {
        meta.docs[nextDocId] = { ...existingMeta, lastOpenedAt: now };
        delete meta.docs[doc.id];
      }
      yield* migrateCommentsKey(doc.id, nextDocId);
    }

    yield* writeAtomic(targetPath, input.content).pipe(
      Effect.mapError(() => new BotError({ message: "写入文档失败。" })),
    );

    const prev = meta.docs[nextDocId] ?? {};
    meta.docs[nextDocId] = { ...prev, lastOpenedAt: now };
    yield* saveMeta(meta);
    if (onDocsMutated) yield* onDocsMutated();

    const refreshed = yield* collectAllDocs(false);
    const updated = refreshed.docs.find((item) => item.id === nextDocId);
    if (!updated) {
      return yield* new BotError({ message: "保存成功但未能读取最新状态。" });
    }
    return { doc: { ...updated, excerpt: extractExcerpt(input.content) }, content: input.content };
  });

  const updateMeta = Effect.fn("BotLibrary.updateMeta")(function* (
    input: BotLibraryUpdateMetaInput,
  ): Effect.fn.Return<BotLibraryUpdateMetaResult, BotError> {
    const { docs, meta } = yield* collectAllDocs(true);
    const doc = docs.find((candidate) => candidate.id === input.docId);
    if (!doc) {
      return yield* new BotError({ message: "文档不存在。" });
    }

    if (input.action === "trash") {
      const now = yield* nowIso();
      if ((doc.sourceKind === "library" || doc.sourceKind === "channel_doc") && doc.path) {
        yield* fs
          .makeDirectory(trashDir, { recursive: true })
          .pipe(Effect.orElseSucceed(() => undefined));
        const nowMs = yield* Clock.currentTimeMillis;
        const trashName = `${nowMs}__${doc.name}`;
        const trashPath = path.join(trashDir, trashName);
        yield* fs
          .rename(doc.path, trashPath)
          .pipe(Effect.mapError(() => new BotError({ message: "移入回收站失败。" })));
        const prev = meta.docs[doc.id] ?? {};
        delete meta.docs[doc.id];
        meta.docs[`trash:${trashName}`] = {
          ...prev,
          deletedAt: now,
          originalPath: doc.path,
          originalDocId: doc.id,
          ...(doc.channelId ? { originalChannelId: doc.channelId } : {}),
          originalName: doc.name,
        };
        yield* saveMeta(meta);
        if (onDocsMutated) yield* onDocsMutated();
        return { ok: true };
      }
      // Attachments & external workspace files: hide from library without deleting external files
      const prev = meta.docs[doc.id] ?? {};
      meta.docs[doc.id] = { ...prev, hidden: true, deletedAt: now };
      yield* saveMeta(meta);
      return { ok: true };
    }

    if (input.action === "restore") {
      if (doc.id.startsWith("trash:") && doc.path) {
        const rec = meta.docs[doc.id];
        const targetDir = rec?.originalPath ? path.dirname(rec.originalPath) : libraryDir;
        const baseName = sanitizeFileBaseName(rec?.originalName ?? doc.name);
        const { fileName, fullPath } = yield* pickUniqueFilePath(targetDir, baseName);
        yield* fs
          .rename(doc.path, fullPath)
          .pipe(Effect.mapError(() => new BotError({ message: "恢复文档失败。" })));
        const restoredId = rec?.originalChannelId
          ? `doc:${rec.originalChannelId}:${fileName}`
          : `lib:${fileName}`;
        delete meta.docs[doc.id];
        meta.docs[restoredId] = {
          ...(rec?.createdBy ? { createdBy: rec.createdBy } : {}),
          ...(rec?.folder ? { folder: rec.folder } : {}),
          lastOpenedAt: yield* nowIso(),
        };
        yield* saveMeta(meta);
        if (onDocsMutated) yield* onDocsMutated();
        return { ok: true };
      }
      const prev = meta.docs[doc.id];
      if (prev) {
        const { hidden: _hidden, deletedAt: _deletedAt, ...rest } = prev;
        meta.docs[doc.id] = rest;
        yield* saveMeta(meta);
      }
      return { ok: true };
    }

    if (input.action === "delete_permanently") {
      if (doc.id.startsWith("trash:") && doc.path) {
        yield* fs.remove(doc.path).pipe(Effect.orElseSucceed(() => undefined));
        delete meta.docs[doc.id];
        yield* saveMeta(meta);
        return { ok: true };
      }
      return yield* new BotError({ message: "仅回收站中的本地文档支持永久删除。" });
    }

    const prev = meta.docs[doc.id] ?? {};
    const nextRecord: LibraryDocMetaRecord = {
      ...prev,
      ...(input.starred !== undefined ? { starred: input.starred } : {}),
      ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
      ...(input.folder !== undefined
        ? input.folder === null || input.folder.trim() === ""
          ? {}
          : { folder: input.folder.trim() }
        : {}),
    };
    if (input.folder === null || input.folder?.trim() === "") {
      delete (nextRecord as { folder?: string }).folder;
    }
    meta.docs[doc.id] = nextRecord;
    yield* saveMeta(meta);

    const refreshed = yield* collectAllDocs(true);
    const updated = refreshed.docs.find((candidate) => candidate.id === doc.id);
    return { ok: true, ...(updated ? { doc: updated } : {}) };
  });

  const listComments = Effect.fn("BotLibrary.listComments")(function* (
    input: BotLibraryCommentsInput,
  ): Effect.fn.Return<BotLibraryCommentsResult, BotError> {
    const map = yield* loadCommentsMap();
    const comments = [...(map[input.docId] ?? [])].toSorted((left, right) =>
      left.createdAt.localeCompare(right.createdAt),
    );
    return { comments };
  });

  const actComment = Effect.fn("BotLibrary.actComment")(function* (
    input: BotLibraryCommentActionInput,
    actor: {
      readonly authorId: string;
      readonly authorName: string;
      readonly authorIsBot: boolean;
    } = { authorId: "user", authorName: "我", authorIsBot: false },
  ): Effect.fn.Return<BotLibraryCommentsResult, BotError> {
    const map = yield* loadCommentsMap();
    const list = [...(map[input.docId] ?? [])];
    const now = yield* nowIso();
    const nowMs = yield* Clock.currentTimeMillis;

    if (input.action === "add") {
      const text = input.text?.trim() ?? "";
      if (!text) {
        return yield* new BotError({ message: "评论内容不能为空。" });
      }
      const quote = input.quote?.trim();
      const rand = yield* Random.nextIntBetween(1000, 9999);
      const comment: BotLibraryComment = {
        id: `cmt-${nowMs.toString(36)}-${rand}`,
        docId: input.docId,
        ...(quote ? { quote: quote.slice(0, 400) } : {}),
        authorId: actor.authorId,
        authorName: actor.authorName,
        authorIsBot: actor.authorIsBot,
        text,
        createdAt: now,
        replies: [],
      };
      list.push(comment);
    } else if (input.action === "reply") {
      const text = input.text?.trim() ?? "";
      if (!text) {
        return yield* new BotError({ message: "回复内容不能为空。" });
      }
      const idx = list.findIndex((c) => c.id === input.commentId);
      if (idx < 0) {
        return yield* new BotError({ message: "找不到要回复的评论。" });
      }
      const target = list[idx]!;
      const rand = yield* Random.nextIntBetween(1000, 9999);
      const reply: BotLibraryCommentReply = {
        id: `rep-${nowMs.toString(36)}-${rand}`,
        authorId: actor.authorId,
        authorName: actor.authorName,
        authorIsBot: actor.authorIsBot,
        text,
        createdAt: now,
      };
      list[idx] = { ...target, replies: [...target.replies, reply] };
    } else if (input.action === "resolve") {
      const idx = list.findIndex((c) => c.id === input.commentId);
      if (idx < 0) {
        return yield* new BotError({ message: "找不到对应评论。" });
      }
      const target = list[idx]!;
      list[idx] = { ...target, resolvedAt: now, resolvedBy: actor.authorName };
    } else if (input.action === "reopen") {
      const idx = list.findIndex((c) => c.id === input.commentId);
      if (idx < 0) {
        return yield* new BotError({ message: "找不到对应评论。" });
      }
      const { resolvedAt: _ra, resolvedBy: _rb, ...rest } = list[idx]!;
      list[idx] = rest;
    } else if (input.action === "delete") {
      const idx = list.findIndex((c) => c.id === input.commentId);
      if (idx >= 0) {
        list.splice(idx, 1);
      }
    }

    map[input.docId] = list;
    yield* saveCommentsMap(map);
    return { comments: list };
  });

  const resolveDocByRef = Effect.fn("BotLibrary.resolveDocByRef")(function* (
    docRef: string,
    preferredChannelId?: string,
  ) {
    const needle = docRef.trim().toLowerCase();
    if (!needle) return undefined;
    const { docs } = yield* collectAllDocs(false);
    const exactId = docs.find((d) => d.id.toLowerCase() === needle);
    if (exactId) return exactId;
    const matches = (d: BotLibraryDoc) =>
      d.name.toLowerCase() === needle ||
      d.title.toLowerCase() === needle ||
      d.relativePath?.toLowerCase() === needle ||
      d.path?.toLowerCase() === needle;
    if (preferredChannelId) {
      const inChannel = docs.find((d) => d.channelId === preferredChannelId && matches(d));
      if (inChannel) return inChannel;
    }
    const exactName = docs.find(matches);
    if (exactName) return exactName;
    return docs.find(
      (d) => d.name.toLowerCase().includes(needle) || d.title.toLowerCase().includes(needle),
    );
  });

  return {
    list,
    read,
    create,
    save,
    updateMeta,
    listComments,
    actComment,
    resolveDocByRef,
  };
}
