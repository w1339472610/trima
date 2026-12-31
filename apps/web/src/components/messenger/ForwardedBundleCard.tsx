import type { BotForwardedBundle, EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import {
  CheckIcon,
  ChevronRightIcon,
  ForwardIcon,
  GitForkIcon,
  HashIcon,
  MessageSquarePlusIcon,
  UsersIcon,
  XIcon,
  ZapIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import ChatMarkdown from "~/components/ChatMarkdown";
import { AssistantFace, IdentityFace } from "./Faces";
import {
  ME,
  anyAssistantOf,
  assistantOf,
  dayLabel,
  fullDateTime,
  hhmm,
  messageTime,
  oneLine,
  speakerName,
  type MxActions,
  type MxSpace,
} from "./messengerModel";

const NEW_TEMP_CHANNEL_ID = "__new_temp_channel__";
const AUTO_BUNDLE_TITLE_RE = /^来自「(.+)」的聊天记录$/;

function normalizeParticipantId(by: string): string {
  return by === "user" ? ME : by;
}

function bundleSpeakerName(space: MxSpace, by: string, userName: string): string {
  return speakerName(space, normalizeParticipantId(by), userName);
}

function bundleSpeakerColor(space: MxSpace, by: string): string | undefined {
  const id = normalizeParticipantId(by);
  if (id === ME) return "var(--mx-ok)";
  return anyAssistantOf(space, id)?.ink;
}

function bundleParticipantIds(bundle: BotForwardedBundle): ReadonlyArray<string> {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const item of bundle.items) {
    const id = normalizeParticipantId(item.by);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

function splitBundleTitle(
  space: MxSpace,
  bundle: BotForwardedBundle,
): { readonly heading: string; readonly origin: string } {
  const sourceRoom = space.rooms.find((room) => room.id === bundle.sourceChannelId);
  const channelLabel =
    sourceRoom === undefined
      ? undefined
      : sourceRoom.kind === "channel"
        ? `#${sourceRoom.title}`
        : sourceRoom.title;
  const originParts: string[] = [];
  if (bundle.kind === "fork") {
    originParts.push(channelLabel !== undefined ? `分叉自 ${channelLabel}` : "话题分叉");
  } else {
    if (channelLabel !== undefined) originParts.push(`来自 ${channelLabel}`);
    if (bundle.sourceThread !== undefined) originParts.push("话题记录");
    else if (originParts.length === 0) originParts.push("聊天记录");
  }
  const matched = AUTO_BUNDLE_TITLE_RE.exec(bundle.title);
  return {
    heading: matched?.[1]?.trim() || bundle.title,
    origin: originParts.join(" · "),
  };
}

function plainPreviewText(text: string): string {
  const cleaned = text
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|$|[.,!?;:，。！？；：])/g, "$1$2")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}\s+|[-*+]\s+|>\s+)/gm, "");
  return oneLine(cleaned);
}

/** Feishu-style clean transcript card rendered standalone in chat, with rich Markdown viewer modal. */
export function ForwardedBundleCard(props: {
  readonly space: MxSpace;
  readonly bundle: BotForwardedBundle;
  readonly userName: string;
  readonly actions: MxActions;
  readonly now?: number | undefined;
  readonly markdownContext?:
    | {
        readonly environmentId: EnvironmentId | undefined;
        readonly threadRef: ScopedThreadRef | undefined;
        readonly cwd: string | undefined;
      }
    | undefined;
}) {
  const { space, bundle, userName, actions, markdownContext } = props;
  const [viewerOpen, setViewerOpen] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes modal on Escape while open
  useEffect(() => {
    if (!viewerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setViewerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [viewerOpen]);

  const previewItems = bundle.items.slice(0, 3);
  const participantIds = bundleParticipantIds(bundle);
  const { heading, origin } = splitBundleTitle(space, bundle);
  const firstParsedAt =
    bundle.items[0] === undefined ? Number.NaN : Date.parse(bundle.items[0].createdAt);
  const dateTag =
    !Number.isNaN(firstParsedAt) && props.now !== undefined
      ? `${dayLabel(firstParsedAt, props.now)} ${hhmm(firstParsedAt)}`
      : !Number.isNaN(firstParsedAt)
        ? hhmm(firstParsedAt)
        : undefined;
  const participantNames = participantIds.slice(0, 3).map((id) => speakerName(space, id, userName));
  const participantSummary =
    participantIds.length > 3
      ? `${participantNames.join("、")} 等 ${participantIds.length} 人`
      : participantNames.join("、");

  const jumpToSource = () => {
    setViewerOpen(false);
    if (bundle.sourceThread !== undefined) {
      actions.openThread(bundle.sourceChannelId, bundle.sourceThread);
    } else {
      actions.openRoom(bundle.sourceChannelId);
    }
  };

  return (
    <>
      <button
        type="button"
        className="mx-bundle-card"
        onClick={(event) => {
          event.stopPropagation();
          setViewerOpen(true);
        }}
      >
        <div className="mx-bundle-head">
          <div className="mx-bundle-head-text">
            <span className="mx-bundle-title">{heading}</span>
            <span className="mx-bundle-origin">{origin}</span>
          </div>
          {participantIds.length > 0 && (
            <div className="mx-bundle-av-stack" aria-label={`参与者：${participantSummary}`}>
              {participantIds.slice(0, 4).map((id) => (
                <IdentityFace
                  key={id}
                  id={id}
                  size={18}
                  assistants={space.assistants}
                  userName={userName}
                />
              ))}
            </div>
          )}
        </div>
        <div className="mx-bundle-lines">
          {previewItems.map((item) => {
            const color = bundleSpeakerColor(space, item.by);
            const name = bundleSpeakerName(space, item.by, userName);
            return (
              <div key={item.seq} className="mx-bundle-line">
                <IdentityFace
                  id={normalizeParticipantId(item.by)}
                  size={16}
                  assistants={space.assistants}
                  userName={userName}
                />
                <span className="mx-bundle-line-body">
                  <span
                    className="mx-bundle-speaker"
                    style={color === undefined ? undefined : { color }}
                  >
                    {name}
                  </span>
                  <span className="mx-bundle-colon">：</span>
                  <span>{plainPreviewText(item.text) || "（空消息）"}</span>
                </span>
              </div>
            );
          })}
        </div>
        <div className="mx-bundle-foot">
          <span>
            {bundle.kind === "fork"
              ? `已截取前 ${bundle.items.length} 条上下文`
              : `共 ${bundle.items.length} 条记录`}
          </span>
          {bundle.forked === true ? (
            <span className="mx-bundle-fast">
              <ZapIcon className="size-3" />
              <span>已复用原会话</span>
            </span>
          ) : bundle.kind === "fork" &&
            ((bundle.forkSources !== undefined &&
              Object.keys(bundle.forkSources).some((id) => assistantOf(space, id) !== undefined)) ||
              (bundle.sourceAssistantId !== undefined &&
                assistantOf(space, bundle.sourceAssistantId) !== undefined &&
                bundle.sourceRunId !== undefined)) ? (
            <span className="mx-bundle-fast">
              <GitForkIcon className="size-3" />
              <span>将复用原会话</span>
            </span>
          ) : (
            <span className="mx-bundle-open-hint">
              <span>{bundle.kind === "fork" ? "查看快照" : "查看详情"}</span>
              <ChevronRightIcon className="size-3" />
            </span>
          )}
        </div>
      </button>

      {viewerOpen &&
        createPortal(
          <div
            className="mx-popover-portal mx-ch-modal-backdrop"
            data-mx-popover=""
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setViewerOpen(false);
            }}
          >
            <div
              className="mx-ch-modal mx-bundle-modal"
              role="dialog"
              aria-modal="true"
              aria-label={bundle.title}
              onMouseDown={(event) => event.stopPropagation()}
            >
              <div className="mx-bundle-viewer-head">
                <div className="mx-bundle-viewer-title-wrap">
                  <h2 className="mx-bundle-viewer-title">{heading}</h2>
                  <div className="mx-bundle-viewer-sub">
                    <span>{origin}</span>
                    <span aria-hidden="true">·</span>
                    <span>{bundle.items.length} 条记录</span>
                    {dateTag !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{dateTag}</span>
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="mx-icon-btn"
                  aria-label="关闭"
                  onClick={() => setViewerOpen(false)}
                >
                  <XIcon className="size-4" />
                </button>
              </div>
              <div className="mx-bundle-viewer-list">
                {bundle.items.map((item) => {
                  const parsedAt = Date.parse(item.createdAt);
                  const participantId = normalizeParticipantId(item.by);
                  const color = bundleSpeakerColor(space, item.by);
                  return (
                    <div key={item.seq} className="mx-bundle-viewer-item">
                      <IdentityFace
                        id={participantId}
                        size={28}
                        assistants={space.assistants}
                        userName={userName}
                      />
                      <div className="mx-bundle-viewer-col">
                        <div className="mx-bundle-viewer-meta">
                          <span
                            className="mx-bundle-viewer-author"
                            style={color === undefined ? undefined : { color }}
                          >
                            {bundleSpeakerName(space, item.by, userName)}
                          </span>
                          {!Number.isNaN(parsedAt) && (
                            <span
                              className="mx-bundle-viewer-time"
                              data-tip={fullDateTime(parsedAt)}
                              data-tip-pos="above"
                            >
                              {props.now !== undefined
                                ? messageTime(parsedAt, props.now)
                                : fullDateTime(parsedAt)}
                            </span>
                          )}
                        </div>
                        <div className="mx-bundle-viewer-text mx-md">
                          {item.text.trim() === "" ? (
                            <span className="mx-bundle-empty">（空消息）</span>
                          ) : (
                            <ChatMarkdown
                              text={item.text}
                              cwd={markdownContext?.cwd}
                              threadRef={markdownContext?.threadRef}
                              environmentId={markdownContext?.environmentId}
                              lineBreaks
                              className="wrap-anywhere"
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="mx-bundle-viewer-foot">
                <div className="mx-bundle-viewer-people">
                  {participantIds.length > 0 && (
                    <div className="mx-bundle-av-stack">
                      {participantIds.slice(0, 3).map((id) => (
                        <IdentityFace
                          key={id}
                          id={id}
                          size={18}
                          assistants={space.assistants}
                          userName={userName}
                        />
                      ))}
                    </div>
                  )}
                  {participantSummary !== "" && <span>{participantSummary}</span>}
                </div>
                <div className="mx-bundle-viewer-btns">
                  <button
                    type="button"
                    className="mx-ch-btn mx-ch-btn-ghost"
                    onClick={jumpToSource}
                  >
                    {bundle.sourceThread !== undefined ? "回到原话题" : "回到原频道"}
                  </button>
                  <button
                    type="button"
                    className="mx-ch-btn mx-ch-btn-primary"
                    onClick={() => setViewerOpen(false)}
                  >
                    关闭
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** Bottom bar replacing the composer while multi-select mode is active. */
export function MultiSelectActionBar(props: {
  readonly count: number;
  readonly busy?: boolean;
  readonly allSelected?: boolean;
  readonly selectAllLabel?: string;
  readonly onToggleSelectAll?: () => void;
  readonly onCancel: () => void;
  readonly onForward: () => void;
  readonly onNewTopic: () => void;
}) {
  const disabled = props.count === 0 || props.busy === true;
  const selectAllLabel = props.selectAllLabel ?? "全选";
  return (
    <div className="mx-sel-bar" role="region" aria-label="多选操作栏">
      <div className="mx-sel-bar-left">
        <button type="button" className="mx-sel-cancel" onClick={props.onCancel}>
          取消
        </button>
        {props.onToggleSelectAll !== undefined && (
          <button
            type="button"
            className="mx-sel-all"
            aria-pressed={props.allSelected === true}
            disabled={props.busy === true}
            onClick={props.onToggleSelectAll}
          >
            {props.allSelected === true ? "取消全选" : selectAllLabel}
          </button>
        )}
        <span className="mx-sel-count">已选 {props.count} 条</span>
      </div>
      <div className="mx-sel-bar-acts">
        <button
          type="button"
          className="mx-ch-btn mx-ch-btn-ghost mx-sel-act-btn"
          disabled={disabled}
          onClick={props.onForward}
        >
          <ForwardIcon className="size-3.5" />
          <span>合并转发</span>
        </button>
        <button
          type="button"
          className="mx-ch-btn mx-ch-btn-primary mx-sel-act-btn"
          disabled={disabled}
          onClick={props.onNewTopic}
        >
          <MessageSquarePlusIcon className="size-3.5" />
          <span>开新话题</span>
        </button>
      </div>
    </div>
  );
}

/** Minimal Feishu-style merge-forward dialog: pick an existing room or create a temporary channel. */
export function ForwardMessagesDialog(props: {
  readonly open: boolean;
  readonly space: MxSpace;
  readonly count: number;
  readonly sourceChannelId: string;
  readonly onClose: () => void;
  readonly onSubmit: (input: {
    readonly mode: "channel" | "temp_channel";
    readonly targetChannelId?: string;
    readonly title?: string;
    readonly memberIds?: ReadonlyArray<string>;
    readonly note?: string;
  }) => Promise<void> | void;
}) {
  const { open, onClose, space } = props;
  const defaultTarget =
    space.rooms.find((room) => room.id !== props.sourceChannelId)?.id ??
    space.rooms[0]?.id ??
    NEW_TEMP_CHANNEL_ID;
  const [targetId, setTargetId] = useState<string>(defaultTarget);
  const [tempTitle, setTempTitle] = useState("");
  const [memberIds, setMemberIds] = useState<ReadonlyArray<string>>([]);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes modal on Escape while open
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isTemp = targetId === NEW_TEMP_CHANNEL_ID;
  const toggleMember = (id: string) => {
    setMemberIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const handleSubmit = () => {
    if (submitting) return;
    setSubmitting(true);
    const run = isTemp
      ? Promise.resolve(
          props.onSubmit({
            mode: "temp_channel",
            ...(tempTitle.trim() === "" ? {} : { title: tempTitle.trim() }),
            ...(memberIds.length > 0 ? { memberIds } : {}),
            ...(note.trim() === "" ? {} : { note: note.trim() }),
          }),
        )
      : Promise.resolve(
          props.onSubmit({
            mode: "channel",
            targetChannelId: targetId,
            ...(note.trim() === "" ? {} : { note: note.trim() }),
          }),
        );
    void run.then(
      () => {
        setNote("");
        setTempTitle("");
        setMemberIds([]);
        setSubmitting(false);
        onClose();
      },
      () => {
        setSubmitting(false);
      },
    );
  };

  return createPortal(
    <div
      className="mx-popover-portal mx-ch-modal-backdrop"
      data-mx-popover=""
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="mx-ch-modal mx-fwd-modal"
        role="dialog"
        aria-modal="true"
        aria-label="合并转发"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="mx-bundle-modal-head">
          <h2 className="mx-ch-modal-title">合并转发（{props.count} 条）</h2>
          <button type="button" className="mx-icon-btn" aria-label="关闭" onClick={onClose}>
            <XIcon className="size-4" />
          </button>
        </div>

        <div className="mx-ch-pick-list mx-fwd-targets" role="radiogroup" aria-label="选择转发目标">
          {space.rooms.map((room) => {
            const active = targetId === room.id;
            const dmAssistant =
              room.kind === "dm" ? assistantOf(space, room.assistantId) : undefined;
            return (
              <button
                key={room.id}
                type="button"
                role="radio"
                aria-checked={active}
                className="mx-ch-pick-row"
                data-checked={active || undefined}
                onClick={() => setTargetId(room.id)}
              >
                {dmAssistant !== undefined ? (
                  <AssistantFace assistant={dmAssistant} size={22} />
                ) : (
                  <span className="mx-fwd-room-icon" aria-hidden="true">
                    <HashIcon className="size-3.5" />
                  </span>
                )}
                <span className="mx-ch-pick-name">{room.title}</span>
                <span className="mx-fwd-room-tag">{room.kind === "dm" ? "私聊" : "频道"}</span>
              </button>
            );
          })}
          <button
            type="button"
            role="radio"
            aria-checked={isTemp}
            className="mx-ch-pick-row"
            data-checked={isTemp || undefined}
            onClick={() => setTargetId(NEW_TEMP_CHANNEL_ID)}
          >
            <span className="mx-fwd-room-icon" aria-hidden="true">
              <UsersIcon className="size-3.5" />
            </span>
            <span className="mx-ch-pick-name">新建临时群聊</span>
            <span className="mx-fwd-room-tag">临时</span>
          </button>
        </div>

        {isTemp && (
          <div className="mx-fwd-temp-fields">
            <input
              className="mx-ch-modal-input"
              value={tempTitle}
              placeholder="临时群名称（可选，默认按来源命名）"
              aria-label="临时群名称"
              onChange={(event) => setTempTitle(event.target.value)}
            />
            <div className="mx-ch-modal-sub">选择拉进来的助手（不选则默认全员）</div>
            <div
              className="mx-ch-pick-list mx-fwd-members"
              role="group"
              aria-label="选择临时群助手"
            >
              {space.assistants.map((assistant) => {
                const checked = memberIds.includes(assistant.id);
                return (
                  <button
                    key={assistant.id}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    className="mx-ch-pick-row"
                    data-checked={checked || undefined}
                    onClick={() => toggleMember(assistant.id)}
                  >
                    <AssistantFace assistant={assistant} size={22} />
                    <span className="mx-ch-pick-name">{assistant.name}</span>
                    <span
                      className="mx-ch-pick-box"
                      data-checked={checked || undefined}
                      aria-hidden="true"
                    >
                      {checked && <CheckIcon className="size-3.5" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <input
          className="mx-ch-modal-input"
          value={note}
          placeholder="附言（可选，支持 @助手名）"
          aria-label="附言"
          onChange={(event) => setNote(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void handleSubmit();
            }
          }}
        />

        <div className="mx-ch-modal-foot">
          <button type="button" className="mx-ch-btn mx-ch-btn-ghost" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="mx-ch-btn mx-ch-btn-primary"
            disabled={submitting}
            onClick={() => void handleSubmit()}
          >
            {isTemp ? "创建并转发" : "转发"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
