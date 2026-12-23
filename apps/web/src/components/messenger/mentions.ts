import { BOT_REF_KEYWORDS, botRefKey, botRefTitle } from "@t3tools/shared/botMentions";

import { TASK_WORDS, spaceTasks, type MxAssistant, type MxSpace } from "./messengerModel";

/** What someone can `@` in the picker: an assistant or a recent topic of the current room. */
export type MentionKind = "assistant" | "topic";

export interface MentionItem {
  readonly kind: MentionKind;
  /** The assistant id or task id. */
  readonly id: string;
  readonly title: string;
  /** A muted line beside the title. */
  readonly note: string | undefined;
  /** What goes into the input in place of the `@` and what was typed after it. */
  readonly insert: string;
}

/** Max recent topics shown before typing a filter query. */
const DEFAULT_TOPIC_LIMIT = 8;

/** The `@` someone is typing, if any. */
export interface Mention {
  /** Where the `@` is in the text. */
  readonly from: number;
  readonly query: string;
}

/**
 * The `@` at the caret, if any. It opens after anything but the middle of a handle like
 * `someone@example.com`, and closes on a space, another `@`, or the bracket of a mention
 * already picked.
 */
export function mentionAt(text: string, caret: number): Mention | null {
  const match = /(^|[^\w@＠])[@＠]([^\s@＠[\]]*)$/.exec(text.slice(0, caret));
  if (match === null) return null;
  const query = match[2] ?? "";
  return { from: caret - query.length - 1, query };
}

export function assistantMentions(assistants: ReadonlyArray<MxAssistant>): MentionItem[] {
  return assistants.map((assistant) => ({
    kind: "assistant",
    id: assistant.id,
    title: assistant.name,
    note: assistant.tagline,
    insert: `@${assistant.name}`,
  }));
}

/**
 * Recent task topics in the current room, newest first, deduplicated by title (matching the
 * server's `taskOfReference` preference for the newest open topic).
 */
export function topicMentions(
  space: MxSpace,
  roomId: string,
  excludeRecordSeq?: number,
): MentionItem[] {
  const roomEntries = spaceTasks(space)
    .filter(
      ({ task, recordSeq }) =>
        task.roomId === roomId && recordSeq !== excludeRecordSeq && botRefTitle(task.title) !== "",
    )
    .toSorted((left, right) => {
      const rightAt = right.task.endedAt ?? right.task.startedAt;
      const leftAt = left.task.endedAt ?? left.task.startedAt;
      if (rightAt !== leftAt) return rightAt - leftAt;
      return right.recordSeq - left.recordSeq;
    });

  // Deduplicate by title: prefer the newest open topic, otherwise the newest archived one.
  const pickedByKey = new Map<string, (typeof roomEntries)[number]>();
  for (const entry of roomEntries) {
    const key = botRefKey(entry.task.title);
    const existing = pickedByKey.get(key);
    if (
      existing === undefined ||
      (existing.task.archived === true && entry.task.archived !== true)
    ) {
      pickedByKey.set(key, entry);
    }
  }

  return [...pickedByKey.values()]
    .toSorted((left, right) => {
      const rightAt = right.task.endedAt ?? right.task.startedAt;
      const leftAt = left.task.endedAt ?? left.task.startedAt;
      if (rightAt !== leftAt) return rightAt - leftAt;
      return right.recordSeq - left.recordSeq;
    })
    .map(({ task, recordSeq }) => {
      const title = botRefTitle(task.title);
      const state = task.archived === true ? "已收尾" : TASK_WORDS[task.status];
      return {
        kind: "topic" as const,
        id: task.id,
        title,
        note: `#${recordSeq} · ${state}`,
        insert: `@${BOT_REF_KEYWORDS.topic}[${title}]`,
      };
    });
}

/**
 * Filters mention items by query. Without a query, keeps all assistants and caps recent topics
 * to keep the popup compact; with a query, searches all items by title (and `#seq` for topics).
 */
export function matchMentions(
  items: ReadonlyArray<MentionItem>,
  query: string,
): ReadonlyArray<MentionItem> {
  const needle = query.trim().toLowerCase();
  if (needle === "") {
    let topicCount = 0;
    return items.filter((item) => {
      if (item.kind !== "topic") return true;
      topicCount += 1;
      return topicCount <= DEFAULT_TOPIC_LIMIT;
    });
  }
  return items
    .filter(
      (item) =>
        item.title.toLowerCase().includes(needle) ||
        (item.kind === "topic" && (item.note?.toLowerCase().includes(needle) ?? false)),
    )
    .toSorted((left, right) => {
      const kindOrder = Number(left.kind === "topic") - Number(right.kind === "topic");
      if (kindOrder !== 0) return kindOrder;
      return (
        Number(!left.title.toLowerCase().startsWith(needle)) -
        Number(!right.title.toLowerCase().startsWith(needle))
      );
    });
}

/** Puts a picked item in place of the `@` and what followed it up to the caret. */
export function insertMention(
  text: string,
  mention: Mention,
  item: MentionItem,
  caret: number,
): { readonly text: string; readonly caret: number } {
  const after = text.slice(caret);
  const inserted = /^\s/.test(after) ? item.insert : `${item.insert} `;
  return {
    text: `${text.slice(0, mention.from)}${inserted}${after}`,
    caret: mention.from + inserted.length,
  };
}
