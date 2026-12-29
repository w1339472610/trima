/**
 * What a person can `@` in a Mira Bot space besides an assistant, by the word that names it in
 * the message. The brackets keep a title with spaces in it one mention: `@话题[按文档重构 bot 界面]`.
 */
export const BOT_REF_KEYWORDS = {
  session: "会话",
  topic: "话题",
  file: "文件",
  doc: "文档",
} as const;
export type BotRefKind = keyof typeof BOT_REF_KEYWORDS;

const KIND_BY_KEYWORD: Record<string, BotRefKind> = {
  [BOT_REF_KEYWORDS.session]: "session",
  [BOT_REF_KEYWORDS.topic]: "topic",
  [BOT_REF_KEYWORDS.file]: "file",
  [BOT_REF_KEYWORDS.doc]: "doc",
};

const REF_PATTERN = /@(会话|话题|文件|文档)\[([^\]\n]*)\]/g;

export interface BotRef {
  readonly kind: BotRefKind;
  readonly title: string;
  /** Where the whole `@word[title]` starts and ends in the text. */
  readonly start: number;
  readonly end: number;
}

/** A title as a mention carries it: one line, no brackets, single spaces. */
export function botRefTitle(title: string): string {
  return title
    .replace(/\s+/g, " ")
    .replace(/[[\]\n]/g, "")
    .trim();
}

/** What two titles share when they name the same thing, whatever their spacing or case. */
export function botRefKey(title: string): string {
  return botRefTitle(title).toLowerCase();
}

export function findBotRefs(text: string): ReadonlyArray<BotRef> {
  const refs: BotRef[] = [];
  for (const match of text.matchAll(REF_PATTERN)) {
    const kind = KIND_BY_KEYWORD[match[1] ?? ""];
    const title = match[2] ?? "";
    if (kind === undefined || title.trim() === "" || match.index === undefined) continue;
    refs.push({
      kind,
      title,
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return refs;
}

export type BotMentionPart =
  | { readonly type: "text"; readonly text: string }
  /** `@名字`, an assistant someone named. */
  | { readonly type: "name"; readonly name: string }
  | { readonly type: "ref"; readonly kind: BotRefKind; readonly title: string };

const MENTION_PATTERN = /@(?:(会话|话题|文件|文档)\[([^\]\n]*)\]|([^\s@[\]，。！？、,.!?：:]+))/g;

/** A message's text cut into what is plain and what is a mention, for drawing the mentions. */
export function splitBotMentions(text: string): ReadonlyArray<BotMentionPart> {
  const parts: BotMentionPart[] = [];
  let cursor = 0;
  for (const match of text.matchAll(MENTION_PATTERN)) {
    const start = match.index;
    if (start === undefined) continue;
    if (start > cursor) parts.push({ type: "text", text: text.slice(cursor, start) });
    const whole = match[0];
    const kind = KIND_BY_KEYWORD[match[1] ?? ""];
    parts.push(
      kind === undefined
        ? { type: "name", name: match[3] ?? "" }
        : { type: "ref", kind, title: match[2] ?? "" },
    );
    cursor = start + whole.length;
  }
  if (cursor < text.length) parts.push({ type: "text", text: text.slice(cursor) });
  return parts;
}
