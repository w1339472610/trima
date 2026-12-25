import type { BotChannelAvatar, ServerProvider } from "@t3tools/contracts";
import {
  ChevronLeftIcon,
  MinusIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  SaveIcon,
  Trash2Icon,
  UploadIcon,
  XIcon,
} from "lucide-react";
import { useRef, useState } from "react";

import { ClearHistoryDialog } from "./ClearHistoryDialog";
import { DeleteChannelDialog } from "./DeleteChannelDialog";

import {
  AssistantFace,
  BLOUB_PALETTE,
  defaultChannelInk,
  isLobbyRoom,
  resizeAvatarFile,
  RoomFace,
} from "./Faces";
import { ME, type MxRoom, type MxSpace } from "./messengerModel";

type ChannelAvatarMode = BotChannelAvatar["kind"];

const CHANNEL_PRESET_EMOJIS = [
  "💬",
  "🚀",
  "📌",
  "💡",
  "🛠️",
  "📢",
  "🎯",
  "🔥",
  "✨",
  "📁",
  "🎨",
  "📊",
  "🧪",
  "🌱",
  "🏠",
  "🎉",
] as const;

export interface ChannelUpdatePatch {
  readonly name?: string;
  readonly avatar?: BotChannelAvatar | null;
  readonly autoReplyAssistantId?: string | null;
}

function ChannelProfileEditor(props: {
  readonly space: MxSpace;
  readonly room: MxRoom;
  readonly memberCount: number;
  readonly onSave: (patch: ChannelUpdatePatch) => void;
}) {
  const { space, room, memberCount } = props;
  const initialMode: ChannelAvatarMode =
    room.avatar?.kind ?? (isLobbyRoom(room) ? "cluster" : "text");
  const fallbackInk = defaultChannelInk(room);

  const [draftName, setDraftName] = useState(room.title);
  const [mode, setMode] = useState<ChannelAvatarMode>(initialMode);
  const [textValue, setTextValue] = useState(
    room.avatar?.kind === "text" ? (room.avatar.text ?? "") : "",
  );
  const [emojiValue, setEmojiValue] = useState(
    room.avatar?.kind === "emoji" ? room.avatar.emoji : "",
  );
  const [inkValue, setInkValue] = useState(
    room.avatar?.kind === "text" || room.avatar?.kind === "emoji" ? (room.avatar.ink ?? "") : "",
  );
  const [imageValue, setImageValue] = useState(
    room.avatar?.kind === "image" ? room.avatar.image : "",
  );
  const [avatarTouched, setAvatarTouched] = useState(false);
  const [resetToDefault, setResetToDefault] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const switchMode = (next: ChannelAvatarMode) => {
    setMode(next);
    setResetToDefault(false);
    setAvatarTouched(true);
    setUploadError(null);
    if (next === "emoji" && emojiValue.trim() === "") {
      setEmojiValue(CHANNEL_PRESET_EMOJIS[0]);
    }
  };

  const handleUpload = async (file: File | undefined) => {
    if (file === undefined) return;
    setUploadError(null);
    try {
      const resized = await resizeAvatarFile(file);
      setMode("image");
      setImageValue(resized);
      setResetToDefault(false);
      setAvatarTouched(true);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "上传头像失败");
    }
  };

  const draftAvatar: BotChannelAvatar | null | undefined = (() => {
    if (resetToDefault) return null;
    if (mode === "cluster") return { kind: "cluster" };
    if (mode === "text") {
      const trimmedText = textValue.trim();
      const trimmedInk = inkValue.trim();
      return {
        kind: "text",
        ...(trimmedText !== "" ? { text: [...trimmedText].slice(0, 2).join("") } : {}),
        ...(trimmedInk !== "" ? { ink: trimmedInk } : {}),
      };
    }
    if (mode === "emoji") {
      const trimmedEmoji = emojiValue.trim();
      if (trimmedEmoji === "") return undefined;
      const trimmedInk = inkValue.trim();
      return {
        kind: "emoji",
        emoji: trimmedEmoji,
        ...(trimmedInk !== "" ? { ink: trimmedInk } : {}),
      };
    }
    const trimmedImage = imageValue.trim();
    return trimmedImage !== "" ? { kind: "image", image: trimmedImage } : undefined;
  })();

  const trimmedName = draftName.trim();
  const nameChanged = trimmedName !== room.title;
  const avatarValid =
    resetToDefault ||
    (mode === "emoji"
      ? emojiValue.trim() !== ""
      : mode === "image"
        ? imageValue.trim() !== ""
        : true);
  const hasChanges = nameChanged || avatarTouched;
  const canSave = trimmedName !== "" && avatarValid && hasChanges;

  const previewRoom: MxRoom = {
    ...room,
    title: trimmedName || room.title,
    avatar: avatarTouched ? (draftAvatar === null ? undefined : draftAvatar) : room.avatar,
  };

  const activeInk = inkValue.trim() || fallbackInk;
  const hasImage = imageValue.trim() !== "";

  const submit = () => {
    if (!canSave) return;
    const patch: ChannelUpdatePatch = {
      ...(nameChanged ? { name: trimmedName } : {}),
      ...(avatarTouched ? { avatar: draftAvatar ?? null } : {}),
    };
    props.onSave(patch);
  };

  return (
    <>
      <div className="mx-botset-scroll">
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="mx-botset-subtitle">频道外观与名称</div>
          <div className="mx-botset-card" style={{ alignItems: "center" }}>
            <RoomFace size={64} room={previewRoom} assistants={space.assistants} />

            <div className="mx-botset-pills" style={{ marginBottom: 2 }}>
              <button
                type="button"
                className="mx-botset-pill"
                data-on={!resetToDefault && mode === "cluster"}
                onClick={() => switchMode("cluster")}
              >
                助手
              </button>
              <button
                type="button"
                className="mx-botset-pill"
                data-on={!resetToDefault && mode === "text"}
                onClick={() => switchMode("text")}
              >
                文字
              </button>
              <button
                type="button"
                className="mx-botset-pill"
                data-on={!resetToDefault && mode === "emoji"}
                onClick={() => switchMode("emoji")}
              >
                Emoji
              </button>
              <button
                type="button"
                className="mx-botset-pill"
                data-on={!resetToDefault && mode === "image"}
                onClick={() => switchMode("image")}
              >
                图片
              </button>
            </div>

            {mode === "cluster" && (
              <div className="mx-chset-empty" style={{ width: "100%" }}>
                {memberCount > 0
                  ? "显示频道内助手的头像组合（最多 4 位），随成员变化自动更新"
                  : "当前频道还没有助手，加入助手后将自动显示头像组合"}
              </div>
            )}

            {mode === "text" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, width: "100%" }}>
                <input
                  className="h-8 rounded-md border border-border bg-card px-2.5 text-center text-xs max-md:h-10 max-md:text-base"
                  aria-label="头像文字"
                  value={textValue}
                  placeholder="留空默认取频道名首字（最多 2 字）"
                  maxLength={4}
                  onChange={(event) => {
                    setTextValue(event.target.value);
                    setResetToDefault(false);
                    setAvatarTouched(true);
                  }}
                />
              </div>
            )}

            {mode === "emoji" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, width: "100%" }}>
                <div className="mx-botset-emojis">
                  {CHANNEL_PRESET_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      className="mx-botset-emoji"
                      data-on={emojiValue === emoji}
                      onClick={() => {
                        setEmojiValue(emoji);
                        setResetToDefault(false);
                        setAvatarTouched(true);
                      }}
                      aria-label={`选择表情 ${emoji}`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
                <input
                  className="h-8 rounded-md border border-border bg-card px-2.5 text-center text-xs max-md:h-10 max-md:text-base"
                  aria-label="自定义表情"
                  value={emojiValue}
                  placeholder="或输入任意 Emoji"
                  maxLength={8}
                  onChange={(event) => {
                    setEmojiValue(event.target.value);
                    setResetToDefault(false);
                    setAvatarTouched(true);
                  }}
                />
              </div>
            )}

            {(mode === "text" || mode === "emoji") && (
              <div className="mx-botset-colors">
                {BLOUB_PALETTE.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className="mx-botset-color"
                    style={{ background: color }}
                    data-on={activeInk.toLowerCase() === color.toLowerCase()}
                    onClick={() => {
                      setInkValue(color);
                      setResetToDefault(false);
                      setAvatarTouched(true);
                    }}
                    aria-label={`头像颜色 ${color}`}
                  />
                ))}
                <label className="mx-botset-color mx-botset-color-custom" aria-label="自定义颜色">
                  <input
                    type="color"
                    value={activeInk.startsWith("#") ? activeInk : "#9a74f7"}
                    style={{ opacity: 0, width: "100%", height: "100%", cursor: "pointer" }}
                    onChange={(event) => {
                      setInkValue(event.target.value);
                      setResetToDefault(false);
                      setAvatarTouched(true);
                    }}
                  />
                </label>
              </div>
            )}

            {mode === "image" && (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 8,
                  width: "100%",
                  padding: "4px 0",
                }}
              >
                <div style={{ display: "flex", gap: 8 }}>
                  <label className="mx-head-btn" data-on style={{ cursor: "pointer" }}>
                    <UploadIcon style={{ width: 12, height: 12 }} />
                    {hasImage ? "更换图片" : "选择本地图片"}
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: "none" }}
                      onChange={(event) => {
                        void handleUpload(event.target.files?.[0]);
                        event.target.value = "";
                      }}
                    />
                  </label>
                  {hasImage && (
                    <button
                      type="button"
                      className="mx-head-btn"
                      onClick={() => {
                        setImageValue("");
                        setAvatarTouched(true);
                      }}
                    >
                      <XIcon style={{ width: 12, height: 12 }} />
                      清除图片
                    </button>
                  )}
                </div>
                <div style={{ fontSize: 11, color: "var(--mx-fg-5)", textAlign: "center" }}>
                  自动居中裁剪为正方形并压缩（支持 PNG / JPG / WebP）
                </div>
                {uploadError !== null && (
                  <div style={{ fontSize: 11.5, color: "#e5484d", textAlign: "center" }}>
                    {uploadError}
                  </div>
                )}
              </div>
            )}

            {(room.avatar !== undefined || avatarTouched) && !resetToDefault && (
              <button
                type="button"
                className="mx-botset-mini-btn"
                onClick={() => {
                  setResetToDefault(true);
                  setAvatarTouched(true);
                  setMode(isLobbyRoom(room) ? "cluster" : "text");
                  setTextValue("");
                  setInkValue("");
                  setImageValue("");
                  setUploadError(null);
                }}
              >
                <RotateCcwIcon style={{ width: 11, height: 11 }} />
                <span>恢复默认头像</span>
              </button>
            )}
          </div>

          <div className="mx-botset-card">
            <label
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                width: "100%",
                fontSize: 12,
                color: "var(--mx-fg-4)",
              }}
            >
              <span>频道名称</span>
              <input
                className="h-8 rounded-md border border-border bg-card px-2.5 text-sm text-foreground"
                aria-label="频道名称"
                value={draftName}
                placeholder="输入频道名称"
                onChange={(event) => setDraftName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    submit();
                  }
                }}
              />
            </label>
          </div>
        </div>
      </div>

      <div className="mx-botset-foot">
        <span style={{ fontSize: 11.5, color: "var(--mx-fg-5)" }}>
          {resetToDefault ? "保存后将恢复默认头像" : "保存后立即同步到频道列表"}
        </span>
        <button
          type="button"
          className="mx-ch-btn mx-ch-btn-primary"
          disabled={!canSave}
          onClick={submit}
          style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
        >
          <SaveIcon style={{ width: 12, height: 12 }} />
          <span>保存</span>
        </button>
      </div>
    </>
  );
}

export function ChannelSettingsDrawer(props: {
  readonly space: MxSpace;
  readonly room: MxRoom;
  readonly providers?: ReadonlyArray<ServerProvider> | undefined;
  readonly onUpdateMembers: (roomId: string, memberIds: ReadonlyArray<string>) => void;
  readonly onUpdateChannel?: (roomId: string, patch: ChannelUpdatePatch) => void;
  readonly onClearHistory?: (roomId: string) => void;
  readonly onDeleteChannel?: (roomId: string) => void;
  readonly onOpenAssistantSettings?: (assistantId: string) => void;
  readonly onClose: () => void;
}) {
  const { space, room } = props;
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [managingRoomId, setManagingRoomId] = useState<string | null>(null);
  const [selectedAssistantId, setSelectedAssistantId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const availableSectionRef = useRef<HTMLDivElement | null>(null);
  const editingProfile = editingRoomId === room.id;
  const canClear = props.onClearHistory !== undefined;
  const isLobby = isLobbyRoom(room);
  const canDelete = room.kind === "channel" && !isLobby && props.onDeleteChannel !== undefined;

  const memberIdSet = new Set(room.members.filter((id) => id !== ME));
  const inChannel = space.assistants.filter((assistant) => memberIdSet.has(assistant.id));
  const notInChannel = space.assistants.filter((assistant) => !memberIdSet.has(assistant.id));
  const managingMembers = managingRoomId === room.id && inChannel.length > 0;
  const selectedAssistant =
    inChannel.find((assistant) => assistant.id === selectedAssistantId) ?? inChannel[0];

  const addAssistant = (assistantId: string) => {
    const next = [...inChannel.map((assistant) => assistant.id), assistantId];
    setSelectedAssistantId(assistantId);
    props.onUpdateMembers(room.id, next);
  };

  const removeAssistant = (assistantId: string) => {
    const next = inChannel.map((assistant) => assistant.id).filter((id) => id !== assistantId);
    props.onUpdateMembers(room.id, next);
  };

  const scrollToAvailable = () => {
    availableSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  return (
    <aside className="mx-drawer" data-kind="tasks" aria-label="频道设置">
      <div className="mx-botset-top">
        {editingProfile ? (
          <button type="button" className="mx-botset-back" onClick={() => setEditingRoomId(null)}>
            <ChevronLeftIcon style={{ width: 14, height: 14 }} />
            <span>频道设置</span>
          </button>
        ) : (
          <div className="mx-botset-title-wrap">
            <button
              type="button"
              className="mx-icon-btn mx-mobile-only-btn mx-mobile-back-btn"
              aria-label="返回"
              onClick={props.onClose}
            >
              <ChevronLeftIcon />
            </button>
            <span style={{ fontSize: 14, fontWeight: 600 }}>频道设置</span>
          </div>
        )}
        <div className="mx-botset-circles">
          <button
            type="button"
            className="mx-botset-circle"
            aria-label="关闭面板"
            data-tip="关闭"
            onClick={props.onClose}
          >
            <XIcon />
          </button>
        </div>
      </div>

      {editingProfile ? (
        <ChannelProfileEditor
          key={room.id}
          space={space}
          room={room}
          memberCount={inChannel.length}
          onSave={(patch) => {
            props.onUpdateChannel?.(room.id, patch);
            setEditingRoomId(null);
          }}
        />
      ) : (
        <div className="mx-botset-scroll mx-chset-scroll">
          <div className="mx-chset-hero-card">
            {props.onUpdateChannel !== undefined ? (
              <button
                type="button"
                className="mx-chset-hero-av"
                aria-label="更换头像与名称"
                data-tip="点击编辑头像与名称"
                onClick={() => setEditingRoomId(room.id)}
              >
                <RoomFace size={46} room={room} assistants={space.assistants} />
              </button>
            ) : (
              <div className="mx-chset-hero-av" data-static="true">
                <RoomFace size={46} room={room} assistants={space.assistants} />
              </div>
            )}
            <div className="mx-chset-hero-meta">
              <div className="mx-chset-hero-title-row">
                <div className="mx-chset-hero-name">{room.title}</div>
                {isLobby && <span className="mx-chset-badge">默认频道</span>}
              </div>
              <div className="mx-chset-hero-sub">{inChannel.length} 个助手在频道中</div>
            </div>
            {props.onUpdateChannel !== undefined && (
              <button
                type="button"
                className="mx-chset-hero-edit"
                onClick={() => setEditingRoomId(room.id)}
              >
                <PencilIcon className="size-3" />
                <span>编辑</span>
              </button>
            )}
          </div>

          <div className="mx-chset-section">
            <div className="mx-chset-section-head">
              <span className="mx-chset-section-title">
                <span>频道成员</span>
                <span className="mx-chset-count">{inChannel.length}</span>
              </span>
              {inChannel.length > 0 && (
                <button
                  type="button"
                  className="mx-chset-manage-btn"
                  data-on={managingMembers}
                  onClick={() => setManagingRoomId(managingMembers ? null : room.id)}
                >
                  {managingMembers ? "完成" : "管理"}
                </button>
              )}
            </div>
            <div className="mx-chset-wall-card">
              {inChannel.length === 0 ? (
                <div className="mx-chset-wall-empty">频道里还没有助手，可以从下方加入</div>
              ) : (
                <>
                  <div className="mx-chset-wall-grid">
                    {inChannel.map((assistant) => {
                      const isSelected = selectedAssistant?.id === assistant.id;
                      return (
                        <div
                          key={assistant.id}
                          className="mx-chset-wall-cell"
                          data-selected={isSelected}
                        >
                          <button
                            type="button"
                            className="mx-chset-wall-tile"
                            aria-pressed={isSelected}
                            onMouseEnter={() => setSelectedAssistantId(assistant.id)}
                            onFocus={() => setSelectedAssistantId(assistant.id)}
                            onClick={() => {
                              setSelectedAssistantId(assistant.id);
                              if (!managingMembers) {
                                props.onOpenAssistantSettings?.(assistant.id);
                              }
                            }}
                          >
                            <span className="mx-chset-wall-av">
                              <AssistantFace assistant={assistant} size={38} />
                              {assistant.canDispatch && !managingMembers && (
                                <span className="mx-chset-wall-pip">默认</span>
                              )}
                            </span>
                            <span className="mx-chset-wall-name">{assistant.name}</span>
                          </button>
                          {managingMembers && (
                            <button
                              type="button"
                              className="mx-chset-wall-del"
                              aria-label={`移除 ${assistant.name}`}
                              data-tip={`移除 ${assistant.name}`}
                              onClick={() => removeAssistant(assistant.id)}
                            >
                              <MinusIcon className="size-2.5" strokeWidth={3} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                    {notInChannel.length > 0 && !managingMembers && (
                      <div className="mx-chset-wall-cell">
                        <button
                          type="button"
                          className="mx-chset-wall-tile mx-chset-wall-add-tile"
                          aria-label="定位到可加入的助手"
                          onClick={scrollToAvailable}
                        >
                          <span className="mx-chset-wall-add-box">
                            <PlusIcon className="size-4" />
                          </span>
                          <span className="mx-chset-wall-name mx-chset-wall-add-label">添加</span>
                        </button>
                      </div>
                    )}
                  </div>
                  {selectedAssistant !== undefined && (
                    <div className="mx-chset-wall-strip">
                      <AssistantFace assistant={selectedAssistant} size={20} />
                      <div className="mx-chset-wall-strip-text">
                        <span className="mx-chset-wall-strip-name">{selectedAssistant.name}</span>
                        {selectedAssistant.canDispatch && (
                          <span className="mx-chset-badge">默认</span>
                        )}
                        <span className="mx-chset-wall-strip-sub">
                          {selectedAssistant.tagline !== ""
                            ? `· ${selectedAssistant.tagline}`
                            : "· 暂无简介"}
                        </span>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {notInChannel.length > 0 && (
            <div ref={availableSectionRef} className="mx-chset-section">
              <div className="mx-chset-section-head">
                <span className="mx-chset-section-title">
                  <span>可加入的助手</span>
                  <span className="mx-chset-count">{notInChannel.length}</span>
                </span>
              </div>
              <div className="mx-chset-group-card">
                {notInChannel.map((assistant) => (
                  <div key={assistant.id} className="mx-chset-row">
                    <AssistantFace assistant={assistant} size={30} />
                    <div className="mx-chset-row-main">
                      <div className="mx-chset-row-name">
                        <span>{assistant.name}</span>
                      </div>
                      {assistant.tagline !== "" && (
                        <div className="mx-chset-row-sub">{assistant.tagline}</div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="mx-chset-act mx-chset-act-add"
                      aria-label={`加入 ${assistant.name}`}
                      onClick={() => addAssistant(assistant.id)}
                    >
                      <PlusIcon className="size-3" />
                      <span>加入</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(canClear || canDelete) && (
            <div className="mx-chset-section">
              {canClear && (
                <button
                  type="button"
                  className="mx-chset-danger-btn"
                  onClick={() => setConfirmClear(true)}
                >
                  <Trash2Icon className="size-3.5" />
                  <span>清空聊天记录</span>
                </button>
              )}
              {canDelete && (
                <button
                  type="button"
                  className="mx-chset-danger-btn"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2Icon className="size-3.5" />
                  <span>删除频道</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
      <ClearHistoryDialog
        open={confirmClear}
        targetLabel={room.title}
        onClose={() => setConfirmClear(false)}
        onConfirm={() => props.onClearHistory?.(room.id)}
      />
      <DeleteChannelDialog
        open={confirmDelete}
        channelName={room.title}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => props.onDeleteChannel?.(room.id)}
      />
    </aside>
  );
}
