import { FileTextIcon, ListChecksIcon, MessagesSquareIcon } from "lucide-react";

import { PierreEntryIcon } from "~/components/chat/PierreEntryIcon";

export type BotMentionChipKind = "session" | "topic" | "doc" | "assistant" | "file" | "user";

function fileRefBaseName(filePath: string): string {
  const normalized = filePath.replace(/[/\\]+$/, "");
  return normalized.split(/[/\\]/).at(-1) || filePath;
}

function mentionTooltip(kind: BotMentionChipKind, label: string): string | undefined {
  switch (kind) {
    case "session":
      return `会话：${label}`;
    case "topic":
      return `话题：${label}`;
    case "doc":
      return `文档：${label}`;
    case "file":
      return label;
    case "assistant":
    case "user":
      return undefined;
  }
}

export function BotMentionPill(props: {
  readonly kind: BotMentionChipKind;
  readonly label: string;
  readonly theme: "light" | "dark";
  readonly onClick?: (() => void) | undefined;
}) {
  const tooltip = mentionTooltip(props.kind, props.label);
  const text =
    props.kind === "assistant" || props.kind === "user"
      ? `@${props.label}`
      : props.kind === "file"
        ? fileRefBaseName(props.label)
        : props.label;

  const content = (
    <>
      {props.kind === "session" ? (
        <MessagesSquareIcon className="mx-mention-pill-icon" aria-hidden="true" />
      ) : props.kind === "topic" ? (
        <ListChecksIcon className="mx-mention-pill-icon" aria-hidden="true" />
      ) : props.kind === "doc" ? (
        <FileTextIcon className="mx-mention-pill-icon" aria-hidden="true" />
      ) : props.kind === "file" ? (
        <PierreEntryIcon
          pathValue={props.label}
          kind="file"
          theme={props.theme}
          className="size-3.5 shrink-0"
        />
      ) : null}
      <span className="mx-mention-pill-label">{text}</span>
    </>
  );

  if (props.onClick !== undefined) {
    return (
      <button
        type="button"
        className="mx-mention cursor-pointer"
        data-kind={props.kind}
        data-tip={tooltip}
        data-tip-pos={tooltip === undefined ? undefined : "above"}
        onClick={props.onClick}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      className="mx-mention"
      data-kind={props.kind}
      data-tip={tooltip}
      data-tip-pos={tooltip === undefined ? undefined : "above"}
    >
      {content}
    </span>
  );
}
