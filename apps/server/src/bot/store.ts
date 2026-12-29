import type {
  BotAssistant,
  BotBinding,
  BotChannel,
  BotChannelDoc,
  BotFormerAssistant,
  BotInboxItem,
  BotMessage,
  BotProactiveConfig,
  BotRoutine,
  BotTask,
} from "@t3tools/contracts";
import { IsoDateTime } from "@t3tools/contracts";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { attachmentNames } from "./attachments.ts";

const decodeUnknownJson = Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown));
const encodePrettyJson = (value: unknown): string => JSON.stringify(value, null, 2);
const encodeCompactJson = (value: unknown): string => JSON.stringify(value);

export interface BotMetaState {
  readonly assistants: ReadonlyArray<BotAssistant>;
  readonly formerAssistants?: ReadonlyArray<BotFormerAssistant>;
  readonly channels: ReadonlyArray<BotChannel>;
  readonly bindings: Readonly<Record<string, BotBinding>>;
  readonly tasks: ReadonlyArray<BotTask>;
  readonly inbox: ReadonlyArray<BotInboxItem>;
  readonly proactive?: BotProactiveConfig;
  readonly routines?: ReadonlyArray<BotRoutine>;
  readonly topicSubscriptions?: Readonly<Record<string, boolean>>;
  readonly archivedTopics?: Readonly<Record<string, boolean>>;
  readonly topicTitles?: Readonly<Record<string, string>>;
  readonly syncSessionMessages?: boolean;
}

export interface BotStoredState extends BotMetaState {
  readonly messages: ReadonlyArray<BotMessage>;
}

export type BotLogEntry =
  | { readonly v: 1; readonly kind: "message"; readonly message: BotMessage }
  | {
      readonly v: 1;
      readonly kind: "edit";
      readonly seq: number;
      readonly message: BotMessage;
      readonly ts: string;
    }
  | { readonly v: 1; readonly kind: "remove"; readonly seq: number; readonly ts: string };

const safeId = (raw: string) => raw.replace(/[^a-zA-Z0-9_-]/g, "_");

export function replayRoomLog(raw: string): ReadonlyArray<BotMessage> {
  const bySeq = new Map<number, BotMessage>();
  const order: Array<number> = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    let entry: BotLogEntry;
    try {
      entry = JSON.parse(trimmed) as BotLogEntry;
    } catch {
      continue;
    }
    if (entry.v !== 1) continue;
    if (entry.kind === "message") {
      if (!bySeq.has(entry.message.seq)) order.push(entry.message.seq);
      bySeq.set(entry.message.seq, entry.message);
    } else if (entry.kind === "edit") {
      if (!bySeq.has(entry.seq)) order.push(entry.seq);
      bySeq.set(entry.seq, entry.message);
    } else if (entry.kind === "remove") {
      bySeq.delete(entry.seq);
    }
  }
  const result: Array<BotMessage> = [];
  for (const seq of order) {
    const message = bySeq.get(seq);
    if (message !== undefined) result.push(message);
  }
  result.sort((left, right) => left.seq - right.seq);
  return result;
}

export function formatMarkdownMirrorLine(
  message: BotMessage,
  speakerName: string,
): { readonly day: string; readonly line: string } {
  const iso = message.createdAt;
  const day = iso.slice(0, 10) || "unknown";
  const hhmm = iso.slice(11, 16) || "00:00";
  const threadMark = message.thread !== undefined ? ` ⤷#${message.thread}` : "";
  const replyMark = message.replyTo !== undefined ? ` ↩#${message.replyTo}` : "";
  const cardMark =
    message.card?.kind === "task"
      ? ` [派活:${message.card.title ?? ""}]`
      : message.card?.kind === "task-mirror"
        ? ` [任务镜像:${message.card.title ?? ""}]`
        : message.card?.kind === "task-report"
          ? ` [汇报:${message.card.title ?? ""}]`
          : message.card?.kind === "task-result"
            ? ` [交付:${message.card.title ?? ""}]`
            : "";
  const attached = attachmentNames(message);
  const attachmentMark = attached === "" ? "" : ` [附件:${attached}]`;
  const bundleMark =
    message.forwardedBundle === undefined
      ? ""
      : ` [聊天记录:${message.forwardedBundle.title} (${message.forwardedBundle.items.length}条)]`;
  const body = message.text.replace(/\s+/g, " ").trim();
  const line = `- ${hhmm} **${speakerName}**${threadMark}${replyMark}${cardMark}${attachmentMark}${bundleMark}: ${body} <!-- #${message.seq} -->`;
  return { day, line };
}

export interface BotStoreDeps {
  readonly baseDir: string;
  readonly fs: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly platform: (typeof HostProcess.Platform)["Service"];
}

export function makeBotStore(deps: BotStoreDeps) {
  const { baseDir, fs, path, platform } = deps;
  const botDir = path.join(baseDir, "bot");
  const legacyFile = path.join(botDir, "state.json");
  const channelsFile = path.join(botDir, "channels.json");
  const assistantsFile = path.join(botDir, "assistants.json");
  const formerAssistantsFile = path.join(botDir, "former-assistants.json");
  const tasksFile = path.join(botDir, "tasks.json");
  const bindingsFile = path.join(botDir, "bindings.json");
  const inboxFile = path.join(botDir, "inbox.json");
  const proactiveFile = path.join(botDir, "proactive.json");
  const routinesFile = path.join(botDir, "routines.json");
  const topicSubscriptionsFile = path.join(botDir, "topic-subscriptions.json");
  const archivedTopicsFile = path.join(botDir, "archived-topics.json");
  const topicTitlesFile = path.join(botDir, "topic-titles.json");
  const settingsFile = path.join(botDir, "settings.json");
  const roomsDir = path.join(botDir, "rooms");
  const docsDir = path.join(botDir, "docs");

  const roomDir = (channelId: string) => path.join(roomsDir, safeId(channelId));
  const roomLogFile = (channelId: string) => path.join(roomDir(channelId), "log.jsonl");
  const roomMdDir = (channelId: string) => path.join(roomDir(channelId), "md");
  const channelDocsDir = (channelId: string) => path.join(docsDir, safeId(channelId));

  const isMarkdownDocName = (name: string) => /\.(?:md|mdx|markdown|mdown|mkd)$/i.test(name);

  const listChannelDocs = Effect.fn("BotStore.listChannelDocs")(function* (
    channels: ReadonlyArray<BotChannel>,
  ) {
    const docs: Array<BotChannelDoc> = [];
    const pendingDirectories = channels.map((channel) => ({
      channelId: channel.id,
      dir: channelDocsDir(channel.id),
      relPrefix: "",
      depth: 0,
    }));

    while (pendingDirectories.length > 0) {
      const { channelId, dir, relPrefix, depth } = pendingDirectories.pop()!;
      if (depth > 4) continue;
      const entries = yield* fs.readDirectory(dir).pipe(Effect.orElseSucceed(() => []));
      for (const entry of entries) {
        if (entry.startsWith(".")) continue;
        const fullPath = path.join(dir, entry);
        const stat = yield* fs.stat(fullPath).pipe(Effect.orElseSucceed(() => null));
        if (stat === null) continue;
        const relativePath = relPrefix === "" ? entry : `${relPrefix}/${entry}`;
        if (stat.type === "Directory") {
          pendingDirectories.push({
            channelId,
            dir: fullPath,
            relPrefix: relativePath,
            depth: depth + 1,
          });
          continue;
        }
        if (stat.type !== "File" || !isMarkdownDocName(entry)) continue;
        const updatedAtIso = Option.match(stat.mtime, {
          onNone: () => "1970-01-01T00:00:00.000Z",
          onSome: (date) => date.toISOString(),
        });
        docs.push({
          channelId,
          name: entry,
          relativePath,
          path: fullPath,
          sizeBytes: Number(stat.size),
          updatedAt: IsoDateTime.make(updatedAtIso),
        });
      }
    }

    docs.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    return docs;
  });

  const writeAtomic = (filePath: string, contents: string) =>
    writeFileStringAtomically({ filePath, contents }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.provideService(HostProcess.Platform, platform),
      Effect.catchCause((cause) => Effect.logError(`Could not save ${filePath}`, cause)),
    );

  const readJson = <T>(filePath: string, fallback: T) =>
    fs.readFileString(filePath).pipe(
      Effect.flatMap((raw) => decodeUnknownJson(raw)),
      Effect.map((parsed) => parsed as T),
      Effect.orElseSucceed(() => fallback),
    );

  const saveMeta = Effect.fn("BotStore.saveMeta")(function* (meta: BotMetaState) {
    yield* fs
      .makeDirectory(botDir, { recursive: true })
      .pipe(Effect.orElseSucceed(() => undefined));
    yield* writeAtomic(assistantsFile, encodePrettyJson(meta.assistants));
    if (meta.formerAssistants !== undefined) {
      yield* writeAtomic(formerAssistantsFile, encodePrettyJson(meta.formerAssistants));
    }
    yield* writeAtomic(channelsFile, encodePrettyJson(meta.channels));
    yield* writeAtomic(tasksFile, encodePrettyJson(meta.tasks));
    yield* writeAtomic(bindingsFile, encodePrettyJson(meta.bindings));
    yield* writeAtomic(inboxFile, encodePrettyJson(meta.inbox));
    if (meta.proactive !== undefined) {
      yield* writeAtomic(proactiveFile, encodePrettyJson(meta.proactive));
    }
    if (meta.routines !== undefined) {
      yield* writeAtomic(routinesFile, encodePrettyJson(meta.routines));
    }
    if (meta.topicSubscriptions !== undefined) {
      yield* writeAtomic(topicSubscriptionsFile, encodePrettyJson(meta.topicSubscriptions));
    }
    if (meta.archivedTopics !== undefined) {
      yield* writeAtomic(archivedTopicsFile, encodePrettyJson(meta.archivedTopics));
    }
    if (meta.topicTitles !== undefined) {
      yield* writeAtomic(topicTitlesFile, encodePrettyJson(meta.topicTitles));
    }
    if (meta.syncSessionMessages !== undefined) {
      yield* writeAtomic(
        settingsFile,
        encodePrettyJson({ syncSessionMessages: meta.syncSessionMessages }),
      );
    }
  });

  const appendEntry = Effect.fn("BotStore.appendEntry")(function* (
    channelId: string,
    entry: BotLogEntry,
    speakerName?: string,
  ) {
    const dir = roomDir(channelId);
    yield* fs.makeDirectory(dir, { recursive: true }).pipe(Effect.orElseSucceed(() => undefined));
    const logPath = roomLogFile(channelId);
    yield* fs
      .writeFileString(logPath, `${encodeCompactJson(entry)}\n`, { flag: "a" })
      .pipe(Effect.catchCause((cause) => Effect.logError(`Could not append ${logPath}`, cause)));
    if (entry.kind === "message" && speakerName !== undefined) {
      const mdDir = roomMdDir(channelId);
      yield* fs
        .makeDirectory(mdDir, { recursive: true })
        .pipe(Effect.orElseSucceed(() => undefined));
      const { day, line } = formatMarkdownMirrorLine(entry.message, speakerName);
      const mdPath = path.join(mdDir, `${day}.md`);
      yield* fs
        .writeFileString(mdPath, `${line}\n`, { flag: "a" })
        .pipe(Effect.catchCause((cause) => Effect.logError(`Could not mirror ${mdPath}`, cause)));
    }
  });

  const load = Effect.fn("BotStore.load")(function* (
    seed: (at: string) => BotStoredState,
    restartedAt: string,
    speakerOf: (assistants: ReadonlyArray<BotAssistant>, by: string) => string,
  ) {
    const hasNew = yield* fs.exists(channelsFile).pipe(Effect.orElseSucceed(() => false));
    if (!hasNew) {
      const hasLegacy = yield* fs.exists(legacyFile).pipe(Effect.orElseSucceed(() => false));
      if (!hasLegacy) {
        const initial = seed(restartedAt);
        yield* saveMeta(initial);
        return initial;
      }
      const rawLegacy = yield* fs.readFileString(legacyFile).pipe(Effect.orElseSucceed(() => ""));
      if (rawLegacy.trim() === "") {
        const initial = seed(restartedAt);
        yield* saveMeta(initial);
        return initial;
      }
      const decoded = yield* decodeUnknownJson(rawLegacy).pipe(
        Effect.orElseSucceed(() => undefined),
      );
      if (decoded === undefined || typeof decoded !== "object" || decoded === null) {
        const initial = seed(restartedAt);
        yield* saveMeta(initial);
        return initial;
      }
      const legacy = decoded as BotStoredState;
      const migrated: BotStoredState = {
        assistants: legacy.assistants.length > 0 ? legacy.assistants : seed(restartedAt).assistants,
        channels: legacy.channels.length > 0 ? legacy.channels : seed(restartedAt).channels,
        bindings: legacy.bindings ?? {},
        tasks: legacy.tasks ?? [],
        inbox: legacy.inbox ?? [],
        messages: legacy.messages ?? [],
      };
      yield* saveMeta(migrated);
      for (const message of migrated.messages) {
        yield* appendEntry(
          message.channelId,
          { v: 1, kind: "message", message },
          speakerOf(migrated.assistants, message.by),
        );
      }
      yield* fs
        .rename(legacyFile, `${legacyFile}.migrated`)
        .pipe(Effect.orElseSucceed(() => undefined));
      return migrated;
    }

    const assistants = yield* readJson<ReadonlyArray<BotAssistant>>(assistantsFile, []);
    const formerAssistants = yield* readJson<ReadonlyArray<BotFormerAssistant>>(
      formerAssistantsFile,
      [],
    );
    const channels = yield* readJson<ReadonlyArray<BotChannel>>(channelsFile, []);
    const tasks = yield* readJson<ReadonlyArray<BotTask>>(tasksFile, []);
    const bindings = yield* readJson<Readonly<Record<string, BotBinding>>>(bindingsFile, {});
    const inbox = yield* readJson<ReadonlyArray<BotInboxItem>>(inboxFile, []);
    const proactive = yield* readJson<BotProactiveConfig | undefined>(proactiveFile, undefined);
    const routines = yield* readJson<ReadonlyArray<BotRoutine>>(routinesFile, []);
    const topicSubscriptions = yield* readJson<Readonly<Record<string, boolean>> | undefined>(
      topicSubscriptionsFile,
      undefined,
    );
    const archivedTopics = yield* readJson<Readonly<Record<string, boolean>> | undefined>(
      archivedTopicsFile,
      undefined,
    );
    const topicTitles = yield* readJson<Readonly<Record<string, string>> | undefined>(
      topicTitlesFile,
      undefined,
    );
    const settings = yield* readJson<{ readonly syncSessionMessages?: boolean } | undefined>(
      settingsFile,
      undefined,
    );

    const effectiveAssistants = assistants.length > 0 ? assistants : seed(restartedAt).assistants;
    const effectiveChannels = channels.length > 0 ? channels : seed(restartedAt).channels;

    const messages: Array<BotMessage> = [];
    for (const channel of effectiveChannels) {
      const raw = yield* fs
        .readFileString(roomLogFile(channel.id))
        .pipe(Effect.orElseSucceed(() => ""));
      if (raw.trim() !== "") {
        messages.push(...replayRoomLog(raw));
      }
    }

    return {
      assistants: effectiveAssistants,
      ...(formerAssistants.length > 0 ? { formerAssistants } : {}),
      channels: effectiveChannels,
      bindings,
      tasks,
      inbox,
      ...(proactive !== undefined ? { proactive } : {}),
      routines,
      ...(topicSubscriptions !== undefined ? { topicSubscriptions } : {}),
      ...(archivedTopics !== undefined ? { archivedTopics } : {}),
      ...(topicTitles !== undefined ? { topicTitles } : {}),
      ...(typeof settings?.syncSessionMessages === "boolean"
        ? { syncSessionMessages: settings.syncSessionMessages }
        : {}),
      messages,
    } satisfies BotStoredState;
  });

  return {
    roomsDir,
    docsDir,
    channelDocsDir,
    listChannelDocs,
    saveMeta,
    appendEntry,
    load,
  };
}
