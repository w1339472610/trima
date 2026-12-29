import type {
  BotMemoryHistoryEntry,
  BotMemoryTidyOutcome,
  BotMemoryTidySchedule,
  BotMemoryTidyStatus,
} from "@t3tools/contracts";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { brief } from "./prompt.ts";

const decodeUnknownJson = Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown));
const encodePrettyJson = (value: unknown): string => JSON.stringify(value, null, 2);

export type BotMemoryKind = "rule" | "prefers" | "decided" | "lesson" | "fact";

const BOT_MEMORY_KINDS = ["rule", "prefers", "decided", "lesson", "fact"] as const;

const KIND_WORDS: Record<BotMemoryKind, string> = {
  rule: "Rule",
  prefers: "Prefers",
  decided: "Decided",
  lesson: "Lesson",
  fact: "Fact",
};

const KIND_OF_WORD = new Map<string, BotMemoryKind>(
  BOT_MEMORY_KINDS.map((kind) => [KIND_WORDS[kind].toLowerCase(), kind]),
);

export interface BotMemoryFact {
  readonly line: number;
  readonly date: string | null;
  readonly kind: BotMemoryKind | null;
  readonly text: string;
  readonly source: string | null;
}

export interface BotMemoryFile {
  readonly assistantId: string;
  readonly path: string;
  readonly raw: string;
  readonly facts: ReadonlyArray<BotMemoryFact>;
}

/** Lines of the memory file a session loads; the rest stays on disk for `memory_read`. */
const MEMORY_INDEX_LINE_CAP = 200;
/** The fact count a tidy aims for; past it, one run may retire at most 25%. */
const DEFAULT_MEMORY_TIDY_THRESHOLD = 60;
const MIN_MEMORY_TIDY_THRESHOLD = 5;
const MAX_MEMORY_TIDY_THRESHOLD = 200;
const MEMORY_TIDY_SOFT_BYTES = 8_192;
const MEMORY_TIDY_MAX_LOSS_RATIO = 0.25;
const MEMORY_TIDY_ERROR_BACKOFF_MS = 6 * 60 * 60 * 1000;
const MEMORY_TIDY_DAILY_INTERVAL_MS = 24 * 60 * 60 * 1000;
const MEMORY_TIDY_WEEKLY_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

export function clampMemoryTidyThreshold(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_MEMORY_TIDY_THRESHOLD;
  return Math.max(
    MIN_MEMORY_TIDY_THRESHOLD,
    Math.min(MAX_MEMORY_TIDY_THRESHOLD, Math.round(value)),
  );
}
const MEMORY_HISTORY_MAX_ENTRIES = 30;
const SUPPORTED_MEMORY_HISTORY_KINDS = new Set([
  "add",
  "forget",
  "tidy",
  "edit",
  "undo",
] satisfies BotMemoryHistoryEntry["kind"][]);

const SOURCE_SEPARATOR = " · from: ";
const MEMORY_SEED_INTRO = "One line per fact, newest first.";
const MEMORY_SEED = `# Memory\n\n${MEMORY_SEED_INTRO}\n`;

const FACT_LINE = /^(\s*[-*]\s+)(.*)$/;
// Headings ("# x"), table rows, HTML comments and rules (---, ***, ===) are never facts.
const NOT_A_FACT = /^(?:#{1,6}(?:\s|$)|\||<!--|[\s*_=:-]+$)/;
const DONE_HEADING = /^#{1,6}\s+done(?:\s*[（(].*)?\s*$/i;
const FENCE = /^(?:```|~~~)/;
const DATED_TEXT = /^(\d{4}-\d{2}-\d{2})(?:\s*[:\u2013\u2014-]\s*|\s+)(.*)$/;
const KIND_PREFIX = /^(rule|prefers|decided|lesson|fact)(?:\s*\(([^()]{1,40})\))?\s*:\s*/i;
// Words that mark a line as the owner's standing instruction, even when untyped.
const STANDING_WORDS =
  /\b(always|never|from now on|don['\u2019]?t|do not|stop|must|only|instead of)\b/i;

const SECRET_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bBearer\s+[A-Za-z0-9._-]{20,}\b/g, "Bearer [REDACTED]"],
  [/\b(?:sk|rk|pk)-[A-Za-z0-9_-]{20,}\b/g, "[REDACTED]"],
  [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, "[REDACTED]"],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, "[REDACTED]"],
  [/\bxox[baprs]-[A-Za-z0-9-]{15,}\b/g, "[REDACTED]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED]"],
  [/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED]"],
];

export function redactSecretLike(text: string): string {
  let out = text;
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

const safeId = (raw: string) => raw.replace(/[^a-zA-Z0-9_-]/g, "_");

function factParts(raw: string): Omit<BotMemoryFact, "line"> | null {
  const plain = raw.trim();
  if (plain === "" || plain === MEMORY_SEED_INTRO || NOT_A_FACT.test(plain) || FENCE.test(plain)) {
    return null;
  }
  const listed = FACT_LINE.exec(raw);
  const body = (listed?.[2] ?? plain).trim();
  if (body === "") return null;
  const dated = DATED_TEXT.exec(body);
  const rest = (dated?.[2] ?? body).trim();
  const kinded = KIND_PREFIX.exec(rest);
  const kind = kinded ? (KIND_OF_WORD.get(kinded[1]!.toLowerCase()) ?? null) : null;
  const text = (kinded ? rest.slice(kinded[0].length) : rest).trim();
  if (text === "") return null;
  const at = text.lastIndexOf(SOURCE_SEPARATOR);
  return {
    date: dated?.[1] ?? null,
    kind,
    text: at > 0 ? text.slice(0, at).trim() : text,
    source: at > 0 ? text.slice(at + SOURCE_SEPARATOR.length).trim() || null : null,
  };
}

/** Every list line of the memory file is one fact; fenced lines and headings are not. */
export function parseBotMemoryFacts(text: string): ReadonlyArray<BotMemoryFact> {
  const facts: BotMemoryFact[] = [];
  const lines = text.split(/\r?\n/);
  let fenced = false;
  lines.forEach((raw, line) => {
    const plain = raw.trim();
    if (FENCE.test(plain)) {
      fenced = !fenced;
      return;
    }
    if (fenced) return;
    const fact = factParts(raw);
    if (fact) facts.push({ line, ...fact });
  });
  return facts;
}

function parseBotMemoryFile(assistantId: string, filePath: string, raw: string): BotMemoryFile {
  return { assistantId, path: filePath, raw, facts: parseBotMemoryFacts(raw) };
}

export function formatFactLine(input: {
  readonly date?: string | null;
  readonly kind?: BotMemoryKind | null;
  readonly text: string;
  readonly source?: string | null;
}): string {
  const parts = [
    input.date ? `${input.date} ` : "",
    input.kind ? `${KIND_WORDS[input.kind]}: ` : "",
    input.text,
    input.source ? `${SOURCE_SEPARATOR}${input.source}` : "",
  ];
  return `- ${parts.join("")}`;
}

/** One flat fact list, orca-style: every heading and `## Done` bookkeeping block is dropped. */
function normalizeBotMemoryRaw(raw: string): string {
  if (raw.trim() === "") return raw;
  const kept: string[] = [];
  let fenced = false;
  let inDoneSection = false;
  for (const line of raw.split(/\r?\n/)) {
    const plain = line.trim();
    if (FENCE.test(plain)) fenced = !fenced;
    if (fenced) {
      kept.push(line);
      continue;
    }
    if (/^#{1,6}(?:\s|$)/.test(plain)) {
      inDoneSection = DONE_HEADING.test(plain);
      continue;
    }
    if (inDoneSection) continue;
    if (plain === MEMORY_SEED_INTRO) continue;
    kept.push(line);
  }
  const lines: string[] = [];
  for (const line of kept) {
    if (line.trim() === "" && (lines.length === 0 || lines.at(-1)!.trim() === "")) continue;
    lines.push(line);
  }
  return `${[MEMORY_SEED.trimEnd(), "", ...lines].join("\n").trimEnd()}\n`;
}

const factTextKey = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

const isOwnerKind = (kind: BotMemoryKind | null): boolean =>
  kind === "rule" || kind === "prefers" || kind === "decided";

/** Owner's kinds, or an untyped line that reads like a standing instruction. */
const isProtectedFact = (fact: BotMemoryFact): boolean =>
  isOwnerKind(fact.kind) || (fact.kind === null && STANDING_WORDS.test(fact.text));

export function memoryContentHash(raw: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${raw.length}:${(hash >>> 0).toString(16)}`;
}

const factRefHash = (text: string): string => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0").slice(0, 4);
};

/** `L<n>#<hash>`: the fact's number in the file and a hash of its text, as a tidy run names it. */
export function memorySnapshotFacts(
  facts: ReadonlyArray<BotMemoryFact>,
): ReadonlyArray<{ ref: string; fact: BotMemoryFact }> {
  return facts.map((fact, index) => ({
    ref: `L${index + 1}#${factRefHash(fact.text)}`,
    fact,
  }));
}

export function formatMemoryForPrompt(raw: string): string {
  const lines = raw.split(/\r?\n/);
  const facts = parseBotMemoryFacts(raw);
  const loadedFacts = facts
    .slice(0, MEMORY_INDEX_LINE_CAP)
    .map((fact) => lines[fact.line]?.trim() ?? "");
  if (loadedFacts.length === 0) return "";
  const omitted = facts.length - Math.min(facts.length, MEMORY_INDEX_LINE_CAP);
  return omitted > 0
    ? `${loadedFacts.join("\n")}\n(${omitted} more entries not loaded; call \`memory_read\` for the full list when needed)`
    : loadedFacts.join("\n");
}

export interface BotMemoryTidyWatermark {
  readonly lastTidiedAt: number;
  readonly lastHash: string;
  readonly lastErrorAt?: number;
  readonly runCount?: number;
  readonly lastOutcome?: BotMemoryTidyOutcome;
  readonly lastArchivedCount?: number;
  readonly lastTrigger?: "schedule" | "manual";
  readonly lastModel?: string;
  readonly lastMessage?: string;
}

export function watermarkToTidyStatus(
  watermark: BotMemoryTidyWatermark | undefined,
): BotMemoryTidyStatus | null {
  if (watermark === undefined) return null;
  const runCount =
    typeof watermark.runCount === "number" && Number.isFinite(watermark.runCount)
      ? Math.max(0, Math.round(watermark.runCount))
      : watermark.lastTidiedAt > 0 || watermark.lastErrorAt !== undefined
        ? 1
        : 0;
  if (runCount === 0 && watermark.lastTidiedAt <= 0 && watermark.lastErrorAt === undefined) {
    return null;
  }
  return {
    runCount,
    ...(watermark.lastTidiedAt > 0 ? { lastTidiedAt: watermark.lastTidiedAt } : {}),
    ...(watermark.lastOutcome !== undefined ? { lastOutcome: watermark.lastOutcome } : {}),
    ...(watermark.lastArchivedCount !== undefined
      ? { lastArchivedCount: watermark.lastArchivedCount }
      : {}),
    ...(watermark.lastTrigger !== undefined ? { lastTrigger: watermark.lastTrigger } : {}),
    ...(watermark.lastModel !== undefined ? { lastModel: watermark.lastModel } : {}),
    ...(watermark.lastMessage !== undefined ? { lastMessage: watermark.lastMessage } : {}),
    ...(watermark.lastErrorAt !== undefined ? { lastErrorAt: watermark.lastErrorAt } : {}),
  };
}

export interface BotMemoryTidyState {
  readonly version: 1;
  readonly assistants: Readonly<Record<string, BotMemoryTidyWatermark>>;
}

export function evaluateMemoryTidyNeed(input: {
  readonly memoryEnabled: boolean;
  readonly raw: string;
  readonly facts: ReadonlyArray<BotMemoryFact>;
  readonly watermark: BotMemoryTidyWatermark | undefined;
  readonly nowMs: number;
  readonly force?: boolean;
  readonly schedule?: BotMemoryTidySchedule;
  readonly threshold?: number;
}): { readonly shouldTidy: boolean; readonly reason: string } {
  if (!input.memoryEnabled) return { shouldTidy: false, reason: "memory-disabled" };
  if (input.facts.length === 0) return { shouldTidy: false, reason: "empty" };
  if (input.force === true) return { shouldTidy: true, reason: "manual" };
  const schedule: BotMemoryTidySchedule = input.schedule ?? "threshold";
  if (schedule === "off") return { shouldTidy: false, reason: "schedule-off" };
  if (
    input.watermark?.lastErrorAt !== undefined &&
    input.nowMs - input.watermark.lastErrorAt < MEMORY_TIDY_ERROR_BACKOFF_MS
  ) {
    return { shouldTidy: false, reason: "error-backoff" };
  }
  if (input.watermark?.lastHash === memoryContentHash(input.raw)) {
    return { shouldTidy: false, reason: "unchanged" };
  }
  const targetFacts = clampMemoryTidyThreshold(input.threshold);
  const rawBytes = Buffer.byteLength(input.raw, "utf8");
  if (input.facts.length > targetFacts || rawBytes > MEMORY_TIDY_SOFT_BYTES) {
    return { shouldTidy: true, reason: "over-target" };
  }
  if (schedule === "daily" || schedule === "weekly") {
    const intervalMs =
      schedule === "daily" ? MEMORY_TIDY_DAILY_INTERVAL_MS : MEMORY_TIDY_WEEKLY_INTERVAL_MS;
    const lastTidiedAt = input.watermark?.lastTidiedAt ?? 0;
    if (lastTidiedAt <= 0 || input.nowMs - lastTidiedAt >= intervalMs) {
      return { shouldTidy: true, reason: schedule === "daily" ? "daily-due" : "weekly-due" };
    }
  }
  return { shouldTidy: false, reason: "below-threshold" };
}

export type TidyOp =
  | { readonly op: "merge"; readonly lines: readonly string[]; readonly keep: string }
  | { readonly op: "retire"; readonly line: string; readonly reason: string };

/** The tidy run's whole reply should be one JSON array of ops; fences and prose are tolerated. */
export function parseTidyOpsReply(answer: string): ReadonlyArray<TidyOp> | null {
  const unfenced = answer.replace(/```(?:json)?/g, "");
  const start = unfenced.indexOf("[");
  const end = unfenced.lastIndexOf("]");
  if (start < 0 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(unfenced.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const ops: TidyOp[] = [];
  for (const item of parsed) {
    if (item === null || typeof item !== "object") return null;
    const op = (item as { op?: unknown }).op;
    if (op === "merge") {
      const entry = item as { lines?: unknown; keep?: unknown };
      if (
        !Array.isArray(entry.lines) ||
        entry.lines.some((line) => typeof line !== "string") ||
        entry.lines.length < 2 ||
        typeof entry.keep !== "string" ||
        !entry.lines.includes(entry.keep)
      ) {
        return null;
      }
      ops.push({ op: "merge", lines: entry.lines as string[], keep: entry.keep });
    } else if (op === "retire") {
      const entry = item as { line?: unknown };
      if (typeof entry.line !== "string") return null;
      ops.push({ op: "retire", line: entry.line, reason: "stale" });
    } else {
      return null;
    }
  }
  return ops;
}

export interface BotMemoryDeps {
  readonly baseDir: string;
  readonly fs: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly platform: (typeof HostProcess.Platform)["Service"];
}

export const makeBotMemory = Effect.fn("BotMemory.make")(function* (deps: BotMemoryDeps) {
  const { baseDir, fs, path, platform } = deps;
  const writes = yield* KeyedLock.make<string>();
  const dir = path.join(baseDir, "bot", "assistant-memory");
  const tidyStateFile = path.join(baseDir, "bot", "memory-tidy.json");
  const fileOf = (assistantId: string) => path.join(dir, `${safeId(assistantId)}.md`);
  const archiveFileOf = (assistantId: string) =>
    path.join(dir, `${safeId(assistantId)}.archive.md`);
  const historyFileOf = (assistantId: string) =>
    path.join(dir, `${safeId(assistantId)}.history.json`);

  const writeAtomic = (filePath: string, contents: string) =>
    writeFileStringAtomically({ filePath, contents }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.provideService(HostProcess.Platform, platform),
      Effect.catchCause((cause) => Effect.logError(`Could not save memory ${filePath}`, cause)),
    );

  const read = Effect.fn("BotMemory.read")(function* (assistantId: string) {
    const filePath = fileOf(assistantId);
    const raw = yield* fs.readFileString(filePath).pipe(Effect.orElseSucceed(() => ""));
    const normalized = normalizeBotMemoryRaw(raw);
    if (normalized === raw) return parseBotMemoryFile(assistantId, filePath, raw);
    yield* writes.withLock(
      fileOf(assistantId),
      Effect.gen(function* () {
        yield* fs
          .makeDirectory(dir, { recursive: true })
          .pipe(Effect.orElseSucceed(() => undefined));
        yield* writeAtomic(filePath, normalized);
      }),
    );
    return parseBotMemoryFile(assistantId, filePath, normalized);
  });

  /** Unlocked read for callers that write the same file inside their own lock. */
  const readNormalized = Effect.fn("BotMemory.readNormalized")(function* (assistantId: string) {
    const filePath = fileOf(assistantId);
    const raw = yield* fs.readFileString(filePath).pipe(Effect.orElseSucceed(() => ""));
    return parseBotMemoryFile(assistantId, filePath, normalizeBotMemoryRaw(raw));
  });

  const append = Effect.fn("BotMemory.append")(
    function* (input: {
      readonly assistantId: string;
      readonly kind: BotMemoryKind;
      readonly text: string;
      readonly dateIso: string;
      readonly sourceRef?: string;
    }) {
      const current = yield* readNormalized(input.assistantId);
      const cleaned = brief(redactSecretLike(input.text.replace(/\s+/g, " ")), 240);
      if (cleaned === "") return { updated: false as const, notes: current };
      const line = formatFactLine({
        date: input.dateIso.slice(0, 10),
        kind: input.kind,
        text: cleaned,
        ...(input.sourceRef === undefined ? {} : { source: input.sourceRef }),
      });
      const textKey = factTextKey(cleaned);
      if (current.facts.some((fact) => factTextKey(fact.text) === textKey)) {
        return { updated: false as const, notes: current };
      }
      const lines = (current.raw === "" ? MEMORY_SEED : current.raw).split("\n");
      const firstFactLine = current.facts[0]?.line ?? lines.length;
      lines.splice(firstFactLine, 0, line);
      const serialized = `${lines.join("\n").trimEnd()}\n`;
      yield* fs.makeDirectory(dir, { recursive: true }).pipe(Effect.orElseSucceed(() => undefined));
      yield* writeAtomic(current.path, serialized);
      return {
        updated: serialized !== current.raw,
        notes: parseBotMemoryFile(input.assistantId, current.path, serialized),
      };
    },
    (effect, input) => writes.withLock(fileOf(input.assistantId), effect),
  );

  const appendArchive = Effect.fn("BotMemory.appendArchive")(function* (input: {
    readonly assistantId: string;
    readonly dateIso: string;
    readonly lines: ReadonlyArray<string>;
  }) {
    if (input.lines.length === 0) return;
    const archivePath = archiveFileOf(input.assistantId);
    const existing = yield* fs.readFileString(archivePath).pipe(Effect.orElseSucceed(() => ""));
    const stamp = input.dateIso.slice(0, 16).replace("T", " ");
    const block = [`## Archived ${stamp}`, ...input.lines.map((line) => `- ${line}`)].join("\n");
    const next = existing.trim() === "" ? `${block}\n` : `${existing.trimEnd()}\n\n${block}\n`;
    yield* fs.makeDirectory(dir, { recursive: true }).pipe(Effect.orElseSucceed(() => undefined));
    yield* writeAtomic(archivePath, next);
  });

  const forget = Effect.fn("BotMemory.forget")(
    function* (input: {
      readonly assistantId: string;
      readonly match: string;
      readonly dateIso: string;
    }) {
      const current = yield* readNormalized(input.assistantId);
      const needle = input.match.trim();
      if (needle === "") return { updated: false as const, notes: current };
      const target = current.facts.find((fact) => fact.text.includes(needle));
      if (target === undefined) return { updated: false as const, notes: current };
      const lines = current.raw.split("\n");
      const [removed] = lines.splice(target.line, 1);
      const serialized = `${lines.join("\n").trimEnd()}\n`;
      if (removed !== undefined) {
        yield* appendArchive({
          assistantId: input.assistantId,
          dateIso: input.dateIso,
          lines: [removed.trim().replace(/^[-*]\s+/, "")],
        });
      }
      yield* writeAtomic(current.path, serialized);
      return {
        updated: true as const,
        notes: parseBotMemoryFile(input.assistantId, current.path, serialized),
      };
    },
    (effect, input) => writes.withLock(fileOf(input.assistantId), effect),
  );

  const applyTidyOps = Effect.fn("BotMemory.applyTidyOps")(
    function* (input: {
      readonly assistantId: string;
      readonly ops: ReadonlyArray<TidyOp>;
      readonly dateIso: string;
      readonly enforceCap?: boolean;
    }) {
      const current = yield* readNormalized(input.assistantId);
      if (current.facts.length === 0) {
        return {
          updated: false as const,
          archivedCount: 0,
          rejectedReason: "记忆为空，没有可整理的条目。",
          notes: current,
        };
      }
      const snapshot = memorySnapshotFacts(current.facts);
      const byRef = new Map(snapshot.map((entry) => [entry.ref, entry.fact]));
      const leaving = new Set<number>();
      for (const op of input.ops) {
        if (op.op === "merge") {
          const facts = op.lines.map((ref) => byRef.get(ref));
          const keep = byRef.get(op.keep);
          if (facts.some((fact) => fact === undefined) || keep === undefined) continue;
          if (facts.some((fact) => isProtectedFact(fact!))) continue;
          if (isProtectedFact(keep)) continue;
          for (const [index, ref] of op.lines.entries()) {
            if (ref !== op.keep) leaving.add(facts[index]!.line);
          }
        } else {
          const fact = byRef.get(op.line);
          if (fact === undefined || isProtectedFact(fact)) continue;
          leaving.add(fact.line);
        }
      }
      if (leaving.size === 0) {
        return {
          updated: false as const,
          archivedCount: 0,
          rejectedReason: "没有可执行的操作（引用不存在或条目受保护）。",
          notes: current,
        };
      }
      if (
        input.enforceCap !== false &&
        leaving.size / current.facts.length > MEMORY_TIDY_MAX_LOSS_RATIO
      ) {
        return {
          updated: false as const,
          archivedCount: 0,
          rejectedReason: `一次整理要移除 ${leaving.size}/${current.facts.length} 条，超过 ${Math.round(MEMORY_TIDY_MAX_LOSS_RATIO * 100)}% 上限`,
          notes: current,
        };
      }
      const lines = current.raw.split("\n");
      const archived: string[] = [];
      for (const lineIndex of [...leaving].sort((a, b) => b - a)) {
        const [removed] = lines.splice(lineIndex, 1);
        if (removed !== undefined) {
          archived.push(removed.trim().replace(/^[-*]\s+/, ""));
        }
      }
      const serialized = `${lines.join("\n").trimEnd()}\n`;
      yield* appendArchive({
        assistantId: input.assistantId,
        dateIso: input.dateIso,
        lines: archived,
      });
      yield* writeAtomic(current.path, serialized);
      return {
        updated: true as const,
        archivedCount: archived.length,
        notes: parseBotMemoryFile(input.assistantId, current.path, serialized),
      };
    },
    (effect, input) => writes.withLock(fileOf(input.assistantId), effect),
  );

  const readHistory = Effect.fn("BotMemory.readHistory")(function* (assistantId: string) {
    const raw = yield* fs
      .readFileString(historyFileOf(assistantId))
      .pipe(Effect.orElseSucceed(() => ""));
    if (raw.trim() === "") return [] as ReadonlyArray<BotMemoryHistoryEntry>;
    const parsed = yield* decodeUnknownJson(raw).pipe(Effect.orElseSucceed(() => undefined));
    if (!Array.isArray(parsed)) return [] as ReadonlyArray<BotMemoryHistoryEntry>;
    return parsed.filter(
      (entry): entry is BotMemoryHistoryEntry =>
        typeof entry === "object" &&
        entry !== null &&
        SUPPORTED_MEMORY_HISTORY_KINDS.has((entry as BotMemoryHistoryEntry).kind),
    );
  });

  const recordHistory = Effect.fn("BotMemory.recordHistory")(
    function* (entry: BotMemoryHistoryEntry) {
      const current = yield* readHistory(entry.assistantId);
      const next = [entry, ...current].slice(0, MEMORY_HISTORY_MAX_ENTRIES);
      yield* fs.makeDirectory(dir, { recursive: true }).pipe(Effect.orElseSucceed(() => undefined));
      yield* writeAtomic(historyFileOf(entry.assistantId), `${encodePrettyJson(next)}\n`);
      return next;
    },
    (effect, entry) => writes.withLock(historyFileOf(entry.assistantId), effect),
  );

  const undoHistory = Effect.fn("BotMemory.undoHistory")(
    function* (input: {
      readonly assistantId: string;
      readonly historyId: string;
      readonly undoneAt: string;
    }) {
      const history = yield* readHistory(input.assistantId);
      const target = history.find((item) => item.id === input.historyId);
      if (target === undefined) {
        return { ok: false as const, reason: "找不到这条记忆变更记录。" };
      }
      if (target.undoneAt !== undefined) {
        return { ok: false as const, reason: "这条变更已经被撤销过了。" };
      }
      const filePath = fileOf(input.assistantId);
      const restored = normalizeBotMemoryRaw(target.previousRaw);
      yield* fs.makeDirectory(dir, { recursive: true }).pipe(Effect.orElseSucceed(() => undefined));
      yield* writeAtomic(filePath, restored);
      const nextHistory = history.map((item) =>
        item.id === input.historyId ? { ...item, undoneAt: input.undoneAt } : item,
      );
      yield* writeAtomic(historyFileOf(input.assistantId), `${encodePrettyJson(nextHistory)}\n`);
      return {
        ok: true as const,
        notes: parseBotMemoryFile(input.assistantId, filePath, restored),
        history: nextHistory,
      };
    },
    (effect, input) => writes.withLock(fileOf(input.assistantId), effect),
  );

  const readTidyState = Effect.fn("BotMemory.readTidyState")(function* () {
    const raw = yield* fs.readFileString(tidyStateFile).pipe(Effect.orElseSucceed(() => ""));
    if (raw.trim() === "") {
      return { version: 1 as const, assistants: {} } satisfies BotMemoryTidyState;
    }
    const parsedRaw = yield* decodeUnknownJson(raw).pipe(Effect.orElseSucceed(() => undefined));
    if (parsedRaw === undefined || typeof parsedRaw !== "object" || Array.isArray(parsedRaw)) {
      return { version: 1 as const, assistants: {} } satisfies BotMemoryTidyState;
    }
    const parsed = parsedRaw as Partial<BotMemoryTidyState>;
    const assistants =
      parsed.assistants !== undefined &&
      typeof parsed.assistants === "object" &&
      !Array.isArray(parsed.assistants)
        ? parsed.assistants
        : {};
    return { version: 1 as const, assistants } satisfies BotMemoryTidyState;
  });

  const updateTidyWatermark = Effect.fn("BotMemory.updateTidyWatermark")(
    function* (assistantId: string, watermark: BotMemoryTidyWatermark) {
      const current = yield* readTidyState();
      const next: BotMemoryTidyState = {
        version: 1,
        assistants: {
          ...current.assistants,
          [assistantId]: watermark,
        },
      };
      yield* fs
        .makeDirectory(path.dirname(tidyStateFile), { recursive: true })
        .pipe(Effect.orElseSucceed(() => undefined));
      yield* writeAtomic(tidyStateFile, `${encodePrettyJson(next)}\n`);
      return next;
    },
    (effect) => writes.withLock(tidyStateFile, effect),
  );

  const writeRaw = Effect.fn("BotMemory.writeRaw")(
    function* (assistantId: string, raw: string) {
      const filePath = fileOf(assistantId);
      const normalized = normalizeBotMemoryRaw(raw);
      yield* fs.makeDirectory(dir, { recursive: true }).pipe(Effect.orElseSucceed(() => undefined));
      yield* writeAtomic(filePath, normalized);
      return parseBotMemoryFile(assistantId, filePath, normalized);
    },
    (effect, assistantId) => writes.withLock(fileOf(assistantId), effect),
  );

  return {
    fileOf,
    archiveFileOf,
    historyFileOf,
    read,
    append,
    forget,
    applyTidyOps,
    readHistory,
    recordHistory,
    undoHistory,
    readTidyState,
    updateTidyWatermark,
    writeRaw,
  };
});
