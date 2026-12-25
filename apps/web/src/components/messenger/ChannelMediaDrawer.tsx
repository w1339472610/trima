import type { ChatFileAttachment, EnvironmentId } from "@t3tools/contracts";
import {
  ChevronLeftIcon,
  CopyIcon,
  ExternalLinkIcon,
  FileTextIcon,
  GlobeIcon,
  ImageIcon,
  LinkIcon,
  LocateFixedIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";

import { useAssetUrlState } from "~/assets/assetUrls";
import { formatBytes } from "~/lib/formatBytes";
import { parentDirectoryOf } from "~/components/files/filesRootPreference";
import { globalRightPanelRef, useRightPanelStore } from "~/rightPanelStore";

import {
  collectChannelMedia,
  groupChannelMediaByMonth,
  type ChannelFileItem,
  type ChannelImageItem,
  type ChannelLinkItem,
  type ChannelMediaKind,
} from "./channelMedia";
import { useFlash } from "./messengerContext";
import { speakerName, type MxRoom, type MxSpace } from "./messengerModel";

const TABS: ReadonlyArray<{ readonly key: ChannelMediaKind; readonly label: string }> = [
  { key: "file", label: "文件" },
  { key: "image", label: "图片" },
  { key: "link", label: "链接" },
];

let lastMediaTab: ChannelMediaKind = "file";

function shortDateTime(at: number): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "";
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${month}/${day} ${hh}:${mm}`;
}

function MediaImageThumb(props: {
  readonly item: ChannelImageItem;
  readonly environmentId?: EnvironmentId | null | undefined;
  readonly onPreview: (src: string | null) => void;
}) {
  const { item, environmentId } = props;
  const attachmentId =
    item.picture.attachment?.type === "image" ? item.picture.attachment.id : undefined;

  if (item.picture.previewUrl !== undefined) {
    return (
      <button
        type="button"
        className="mx-media-tile"
        aria-label={item.name}
        onClick={() => props.onPreview(item.picture.previewUrl ?? null)}
      >
        <img src={item.picture.previewUrl} alt={item.name} loading="lazy" />
      </button>
    );
  }

  if (attachmentId !== undefined && environmentId != null) {
    return (
      <ServerMediaImageThumb
        environmentId={environmentId}
        attachmentId={attachmentId}
        name={item.name}
        onPreview={props.onPreview}
      />
    );
  }

  return (
    <button
      type="button"
      className="mx-media-tile mx-media-tile-placeholder"
      style={
        item.picture.hue === undefined
          ? undefined
          : ({ "--pic-h": item.picture.hue } as CSSProperties)
      }
      aria-label={item.name}
      onClick={() => props.onPreview(null)}
    >
      <ImageIcon className="size-5 opacity-60" />
      <span className="mx-media-tile-name">{item.name}</span>
    </button>
  );
}

function ServerMediaImageThumb(props: {
  readonly environmentId: EnvironmentId;
  readonly attachmentId: string;
  readonly name: string;
  readonly onPreview: (src: string | null) => void;
}) {
  const asset = useAssetUrlState(props.environmentId, {
    _tag: "attachment",
    attachmentId: props.attachmentId,
  });
  const src = asset._tag === "Success" ? asset.url : null;
  return (
    <button
      type="button"
      className="mx-media-tile"
      aria-label={props.name}
      onClick={() => props.onPreview(src)}
    >
      {src !== null ? (
        <img src={src} alt={props.name} loading="lazy" />
      ) : (
        <ImageIcon className="size-4 opacity-40" />
      )}
    </button>
  );
}

function FileRow(props: {
  readonly item: ChannelFileItem;
  readonly sender: string;
  readonly onOpen: () => void;
  readonly onCopyPath?: () => void;
  readonly onJump?: () => void;
}) {
  const { item, sender } = props;
  const metaLead =
    item.kind === "attachment"
      ? formatBytes(item.sizeBytes)
      : item.displayPath !== item.name
        ? item.displayPath
        : formatBytes(item.sizeBytes);
  const showExtBadge = item.kind === "attachment" || item.extension !== null;

  return (
    <div className="mx-media-row" data-media-file-kind={item.kind}>
      <button type="button" className="mx-media-row-main" onClick={props.onOpen}>
        <span
          className="mx-media-file-icon"
          data-badge={showExtBadge && item.extension !== null ? "true" : undefined}
        >
          {showExtBadge && item.extension !== null ? (
            <span className="mx-media-file-ext">{item.extension}</span>
          ) : (
            <FileTextIcon className="size-4" />
          )}
        </span>
        <span className="mx-media-row-body">
          <span className="mx-media-row-title">{item.name}</span>
          <span className="mx-media-row-sub">
            <span className="mx-media-row-path">{metaLead}</span>
            <span className="mx-media-row-dot">·</span>
            <span className="mx-media-row-meta">
              {sender} · {shortDateTime(item.at)}
            </span>
          </span>
        </span>
      </button>
      <div className="mx-media-row-acts">
        {props.onCopyPath !== undefined && (
          <button
            type="button"
            className="mx-media-act-btn"
            aria-label="复制文件路径"
            data-tip="复制路径"
            onClick={props.onCopyPath}
          >
            <CopyIcon className="size-3.5" />
          </button>
        )}
        {props.onJump !== undefined && (
          <button
            type="button"
            className="mx-media-act-btn"
            aria-label="定位到消息"
            data-tip={item.thread !== undefined ? "在话题中查看" : "定位到消息"}
            onClick={props.onJump}
          >
            <LocateFixedIcon className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

function LinkRow(props: {
  readonly item: ChannelLinkItem;
  readonly sender: string;
  readonly onCopy: () => void;
  readonly onJump: () => void;
}) {
  const { item, sender } = props;
  return (
    <div className="mx-media-row">
      <a className="mx-media-row-main" href={item.url} target="_blank" rel="noopener noreferrer">
        <span className="mx-media-file-icon">
          <GlobeIcon className="size-4" />
        </span>
        <span className="mx-media-row-body">
          <span className="mx-media-row-title">{item.label}</span>
          <span className="mx-media-row-sub">
            <span className="mx-media-row-path">{item.host}</span>
            <span className="mx-media-row-dot">·</span>
            <span className="mx-media-row-meta">
              {sender} · {shortDateTime(item.at)}
            </span>
          </span>
        </span>
      </a>
      <div className="mx-media-row-acts">
        <a
          className="mx-media-act-btn"
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="打开链接"
          data-tip="打开链接"
        >
          <ExternalLinkIcon className="size-3.5" />
        </a>
        <button
          type="button"
          className="mx-media-act-btn"
          aria-label="复制链接"
          data-tip="复制链接"
          onClick={props.onCopy}
        >
          <CopyIcon className="size-3.5" />
        </button>
        {props.onJump !== undefined && (
          <button
            type="button"
            className="mx-media-act-btn"
            aria-label="定位到消息"
            data-tip={item.thread !== undefined ? "在话题中查看" : "定位到消息"}
            onClick={props.onJump}
          >
            <LocateFixedIcon className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

export function ChannelMediaDrawer(props: {
  readonly space: MxSpace;
  readonly room: MxRoom;
  readonly environmentId?: EnvironmentId | null | undefined;
  readonly userName: string;
  readonly onJumpToMessage: (seq: number, thread?: number) => void;
  readonly onClose: () => void;
}) {
  const { space, room, environmentId, userName } = props;
  const flash = useFlash();
  const [tab, setTab] = useState<ChannelMediaKind>(() => lastMediaTab);
  const [preview, setPreview] = useState<{
    readonly item: ChannelImageItem;
    readonly src: string | null;
  } | null>(null);

  const collection = collectChannelMedia(space, room.id);
  const counts: Record<ChannelMediaKind, number> = {
    file: collection.files.length,
    image: collection.images.length,
    link: collection.links.length,
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- persists tab choice for next mount
  useEffect(() => {
    lastMediaTab = tab;
  }, [tab]);

  const copyText = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text).then(
      () => flash(`已复制${label}`),
      () => flash("复制失败"),
    );
  };

  const openFileItem = (item: ChannelFileItem) => {
    if (environmentId == null) {
      if (item.kind === "local") copyText(item.path, "文件路径");
      return;
    }
    const panelRef = globalRightPanelRef(environmentId);
    if (item.kind === "local") {
      const parent = parentDirectoryOf(item.path);
      useRightPanelStore
        .getState()
        .openFile(panelRef, item.path, undefined, parent ? { workspaceRoot: parent } : undefined);
      return;
    }
    if (item.attachment.type === "file") {
      useRightPanelStore.getState().openAttachment(panelRef, item.attachment as ChatFileAttachment);
    }
  };

  const fileGroups = groupChannelMediaByMonth(collection.files);
  const imageGroups = groupChannelMediaByMonth(collection.images);
  const linkGroups = groupChannelMediaByMonth(collection.links);

  return (
    <aside className="mx-drawer mx-media-drawer" data-kind="media" aria-label="图片、文件和链接">
      <div className="mx-media-head">
        <button
          type="button"
          className="mx-icon-btn mx-mobile-only-btn mx-mobile-back-btn"
          aria-label="返回"
          onClick={props.onClose}
        >
          <ChevronLeftIcon />
        </button>
        <div className="mx-media-head-titles">
          <strong className="mx-media-head-title">图片、文件和链接</strong>
          <span className="mx-media-head-sub">{room.title}</span>
        </div>
        <button
          type="button"
          className="mx-botset-circle mx-desktop-only-action"
          aria-label="关闭面板"
          data-tip="关闭"
          onClick={props.onClose}
        >
          <XIcon />
        </button>
      </div>

      <div className="mx-media-tabs" role="tablist" aria-label="媒体类型">
        {TABS.map((entry) => {
          const active = tab === entry.key;
          const count = counts[entry.key];
          return (
            <button
              key={entry.key}
              type="button"
              role="tab"
              aria-selected={active}
              className="mx-media-tab"
              data-on={active || undefined}
              onClick={() => setTab(entry.key)}
            >
              <span>{entry.label}</span>
              {count > 0 && <span className="mx-media-tab-count">{count}</span>}
            </button>
          );
        })}
      </div>

      <div className="mx-media-scroll">
        {tab === "file" &&
          (fileGroups.length === 0 ? (
            <div className="mx-media-empty">
              <FileTextIcon className="size-6 opacity-40" />
              <span>这里还没有文件</span>
              <span className="mx-media-empty-hint">
                上传的附件和助手写入本频道文档空间的文档会汇集到这里
              </span>
            </div>
          ) : (
            fileGroups.map((group) => (
              <section key={group.key} className="mx-media-group" aria-label={group.label}>
                <div className="mx-media-month">{group.label}</div>
                <div className="mx-media-list">
                  {group.items.map((item) => (
                    <FileRow
                      key={item.key}
                      item={item}
                      sender={
                        item.kind === "local" && item.source === "doc"
                          ? "频道文档"
                          : speakerName(space, item.by, userName)
                      }
                      onOpen={() => openFileItem(item)}
                      {...(item.kind === "local"
                        ? { onCopyPath: () => copyText(item.path, "文件路径") }
                        : {})}
                      {...(item.seq > 0
                        ? { onJump: () => props.onJumpToMessage(item.seq, item.thread) }
                        : {})}
                    />
                  ))}
                </div>
              </section>
            ))
          ))}

        {tab === "image" &&
          (imageGroups.length === 0 ? (
            <div className="mx-media-empty">
              <ImageIcon className="size-6 opacity-40" />
              <span>这里还没有图片</span>
            </div>
          ) : (
            imageGroups.map((group) => (
              <section key={group.key} className="mx-media-group" aria-label={group.label}>
                <div className="mx-media-month">{group.label}</div>
                <div className="mx-media-grid">
                  {group.items.map((item) => (
                    <MediaImageThumb
                      key={item.key}
                      item={item}
                      environmentId={environmentId}
                      onPreview={(src) => setPreview({ item, src })}
                    />
                  ))}
                </div>
              </section>
            ))
          ))}

        {tab === "link" &&
          (linkGroups.length === 0 ? (
            <div className="mx-media-empty">
              <LinkIcon className="size-6 opacity-40" />
              <span>这里还没有链接</span>
            </div>
          ) : (
            linkGroups.map((group) => (
              <section key={group.key} className="mx-media-group" aria-label={group.label}>
                <div className="mx-media-month">{group.label}</div>
                <div className="mx-media-list">
                  {group.items.map((item) => (
                    <LinkRow
                      key={item.key}
                      item={item}
                      sender={speakerName(space, item.by, userName)}
                      onCopy={() => copyText(item.url, "链接")}
                      onJump={() => props.onJumpToMessage(item.seq, item.thread)}
                    />
                  ))}
                </div>
              </section>
            ))
          ))}
      </div>

      {preview !== null && (
        <div
          className="mx-media-lightbox"
          role="dialog"
          aria-label={preview.item.name}
          onClick={() => setPreview(null)}
        >
          <div className="mx-media-lightbox-box" onClick={(event) => event.stopPropagation()}>
            <div className="mx-media-lightbox-bar">
              <span className="mx-media-lightbox-name">{preview.item.name}</span>
              <div className="mx-media-lightbox-acts">
                <button
                  type="button"
                  className="mx-media-act-btn"
                  aria-label="定位到消息"
                  data-tip="定位到消息"
                  onClick={() => {
                    const target = preview.item;
                    setPreview(null);
                    props.onJumpToMessage(target.seq, target.thread);
                  }}
                >
                  <LocateFixedIcon className="size-3.5" />
                </button>
                <button
                  type="button"
                  className="mx-media-act-btn"
                  aria-label="关闭预览"
                  onClick={() => setPreview(null)}
                >
                  <XIcon className="size-3.5" />
                </button>
              </div>
            </div>
            {preview.src !== null ? (
              <img className="mx-media-lightbox-img" src={preview.src} alt={preview.item.name} />
            ) : (
              <div className="mx-media-lightbox-empty">暂无可预览的图片内容</div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
