import type { BotForwardedBundle } from "@t3tools/contracts";
import {
  CheckIcon,
  ForwardIcon,
  HashIcon,
  MessageSquarePlusIcon,
  UsersIcon,
  XIcon,
  ZapIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { AssistantFace } from "./Faces";
import {
  ME,
  assistantOf,
  hhmm,
  oneLine,
  speakerName,
  type MxActions,
  type MxSpace,
} from "./messengerModel";

const NEW_TEMP_CHANNEL_ID = "__new_temp_channel__";

function bundleSpeakerName(space: MxSpace, by: string, userName: string): string {
  return speakerName(space, by === "user" ? ME : by, userName);
}

/** Feishu-style bundled chat record card rendered inside a message, with click-to-view modal. */
export function ForwardedBundleCard(props: {
  readonly space: MxSpace;
  readonly bundle: BotForwardedBundle;
  readonly userName: string;
  readonly actions: MxActions;
}) {
  const { space, bundle, userName, actions } = props;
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
          <span className="mx-bundle-bar" aria-hidden="true" />
          <span className="mx-bundle-title">{bundle.title}</span>
        </div>
        <div className="mx-bundle-lines">
          {previewItems.map((item) => (
            <div key={item.seq} className="mx-bundle-line">
              <span className="mx-bundle-speaker">
                {bundleSpeakerName(space, item.by, userName)}：
              </span>
              <span>{oneLine(item.text) || "（空消息）"}</span>
            </div>
          ))}
          {bundle.items.length > 3 && (
            <div className="mx-bundle-more">… 共 {bundle.items.length} 条记录</div>
          )}
        </div>
        <div className="mx-bundle-foot">
          <span>聊天记录 · {bundle.items.length} 条</span>
          {bundle.forked === true ? (
            <span className="mx-bundle-fast">
              <ZapIcon className="size-3" />
              <span>已复用原会话</span>
            </span>
          ) : (
            <span>点击查看</span>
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
              <div className="mx-bundle-modal-head">
                <h2 className="mx-ch-modal-title">
                  {bundle.title}（{bundle.items.length} 条）
                </h2>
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
                  return (
                    <div key={item.seq} className="mx-bundle-viewer-item">
                      <div className="mx-bundle-viewer-meta">
                        <span className="mx-bundle-viewer-author">
                          {bundleSpeakerName(space, item.by, userName)}
                        </span>
                        {!Number.isNaN(parsedAt) && (
                          <span className="mx-bundle-viewer-time">{hhmm(parsedAt)}</span>
                        )}
                      </div>
                      <div className="mx-bundle-viewer-text">{item.text}</div>
                    </div>
                  );
                })}
              </div>
              <div className="mx-ch-modal-foot">
                <button type="button" className="mx-ch-btn mx-ch-btn-ghost" onClick={jumpToSource}>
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
  readonly onCancel: () => void;
  readonly onForward: () => void;
  readonly onNewTopic: () => void;
}) {
  const disabled = props.count === 0 || props.busy === true;
  return (
    <div className="mx-sel-bar" role="region" aria-label="多选操作栏">
      <div className="mx-sel-bar-left">
        <button type="button" className="mx-sel-cancel" onClick={props.onCancel}>
          取消
        </button>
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
