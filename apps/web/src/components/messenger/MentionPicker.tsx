import { ListChecksIcon } from "lucide-react";
import { Fragment, useEffect, useRef } from "react";

import { AssistantFace } from "./Faces";
import type { MentionItem } from "./mentions";
import type { MxAssistant } from "./messengerModel";

/**
 * Assistants and recent room topics someone can `@`, in a flat pull-up list above the input.
 * The input keeps focus throughout.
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
  const showSectionHeaders = hasTopics && (hasAssistants || props.items.length > 0);

  return (
    <div className="mx-mention-pop" id={props.id} onMouseDown={(event) => event.preventDefault()}>
      <div
        className="mx-mention-list"
        role="listbox"
        aria-label={
          hasAssistants && hasTopics
            ? "可 @ 的助手和话题"
            : hasTopics
              ? "可 @ 的话题"
              : "可 @ 的助手"
        }
        ref={list}
      >
        {props.items.length === 0 && <div className="mx-mention-empty">没有匹配项</div>}
        {props.items.map((item, index) => {
          const on = index === props.picked;
          const prev = index > 0 ? props.items[index - 1] : undefined;
          const showHeader =
            showSectionHeaders &&
            (prev === undefined || prev.kind !== item.kind) &&
            (item.kind === "topic" || hasTopics);
          return (
            <Fragment key={`${item.kind}:${item.id}`}>
              {showHeader && (
                <div className="mx-mention-section" aria-hidden="true">
                  {item.kind === "assistant" ? "助手" : "最近话题"}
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
        <span className="mx-mention-foot-hint">
          {hasTopics ? "输入名字或话题筛选" : "输入名字筛选"}
        </span>
      </div>
    </div>
  );
}
