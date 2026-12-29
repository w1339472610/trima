import { FileTextIcon, ListChecksIcon } from "lucide-react";
import { Fragment, useEffect, useRef } from "react";

import { AssistantFace } from "./Faces";
import type { MentionItem, MentionKind } from "./mentions";
import type { MxAssistant } from "./messengerModel";

const SECTION_LABEL: Record<MentionKind, string> = {
  assistant: "助手",
  topic: "最近话题",
  doc: "最近文档",
};

function joinLabels(parts: ReadonlyArray<string>, conjunction: string): string {
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0]!;
  return `${parts.slice(0, -1).join("、")}${conjunction}${parts.at(-1)}`;
}

/**
 * Assistants, recent room topics, and recent library documents someone can `@`, in a flat
 * pull-up list above the input. The input keeps focus throughout.
 */
export function MentionPicker(props: {
  readonly id: string;
  readonly items: ReadonlyArray<MentionItem>;
  /** The highlighted row index; -1 for none. */
  readonly picked: number;
  readonly assistantOf: (id: string) => MxAssistant | undefined;
  readonly onPick: (index: number) => void;
  readonly onHover: (index: number) => void;
}) {
  const list = useRef<HTMLDivElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the highlighted row in view as the arrow keys move
  useEffect(() => {
    if (props.picked < 0) return;
    list.current?.querySelector('[data-on="true"]')?.scrollIntoView({ block: "nearest" });
  }, [props.picked]);

  const hasAssistants = props.items.some((item) => item.kind === "assistant");
  const hasTopics = props.items.some((item) => item.kind === "topic");
  const hasDocs = props.items.some((item) => item.kind === "doc");
  const showSectionHeaders = hasTopics || hasDocs;

  const listboxParts: string[] = [];
  if (hasAssistants) listboxParts.push("助手");
  if (hasTopics) listboxParts.push("话题");
  if (hasDocs) listboxParts.push("文档");
  const listboxLabel =
    listboxParts.length > 0 ? `可 @ 的${joinLabels(listboxParts, "和")}` : "可 @ 的助手";

  const hintParts: string[] = ["名字"];
  if (hasTopics) hintParts.push("话题");
  if (hasDocs) hintParts.push("文档");
  const footHint = `输入${joinLabels(hintParts, "或")}筛选`;

  return (
    <div className="mx-mention-pop" id={props.id} onMouseDown={(event) => event.preventDefault()}>
      <div className="mx-mention-list" role="listbox" aria-label={listboxLabel} ref={list}>
        {props.items.length === 0 && <div className="mx-mention-empty">没有匹配项</div>}
        {props.items.map((item, index) => {
          const on = index === props.picked;
          const prev = index > 0 ? props.items[index - 1] : undefined;
          const showHeader = showSectionHeaders && (prev === undefined || prev.kind !== item.kind);
          return (
            <Fragment key={`${item.kind}:${item.id}`}>
              {showHeader && (
                <div className="mx-mention-section" aria-hidden="true">
                  {SECTION_LABEL[item.kind]}
                </div>
              )}
              <button
                type="button"
                role="option"
                id={`${props.id}-${index}`}
                aria-selected={on}
                aria-label={item.note === undefined ? item.title : `${item.title}（${item.note}）`}
                className="mx-mention-row"
                data-on={on || undefined}
                onMouseMove={() => props.onHover(index)}
                onClick={() => props.onPick(index)}
              >
                {item.kind === "assistant" ? (
                  <AssistantFace assistant={props.assistantOf(item.id)} size={22} />
                ) : item.kind === "doc" ? (
                  <span className="mx-mention-doc-icon" aria-hidden="true">
                    <FileTextIcon />
                  </span>
                ) : (
                  <span className="mx-mention-topic-icon" aria-hidden="true">
                    <ListChecksIcon />
                  </span>
                )}
                <b>{item.title}</b>
                {item.note !== undefined && <span className="mx-mention-tag">{item.note}</span>}
              </button>
            </Fragment>
          );
        })}
      </div>
      <div className="mx-mention-foot">
        <span>
          <kbd className="mx-mention-kbd">↑</kbd>
          <kbd className="mx-mention-kbd">↓</kbd>
          选择
        </span>
        <span>
          <kbd className="mx-mention-kbd">↵</kbd>
          插入
        </span>
        <span className="mx-mention-foot-hint">{footHint}</span>
      </div>
    </div>
  );
}
