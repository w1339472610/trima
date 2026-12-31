import {
  type BotLibraryComment,
  type BotLibraryDoc,
  type EnvironmentId,
  type ScopedThreadRef,
  TrimmedNonEmptyString,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import {
  Code2Icon,
  CopyIcon,
  ExternalLinkIcon,
  EyeIcon,
  ListTreeIcon,
  Loader2Icon,
  MessageSquareTextIcon,
  MoreHorizontalIcon,
  PinIcon,
  PinOffIcon,
  RefreshCwIcon,
  ShareIcon,
  StarIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { LibraryHeadingItem } from "./LibraryBlockNoteEditor";
import { LibraryMilkdownEditor, type LibraryDocFontSize } from "./LibraryMilkdownEditor";
import { LibraryCommentsPanel } from "./LibraryCommentsPanel";

const DOC_STYLE_STORAGE_KEY = "trima:library:doc-style:v1";
const TOC_FLOATING_BREAKPOINT = 720;

interface LibraryDocStylePref {
  readonly fontSize: LibraryDocFontSize;
  readonly width: "standard" | "wide";
}

const DEFAULT_DOC_STYLE: LibraryDocStylePref = {
  fontSize: "md",
  width: "standard",
};

function readStoredDocStyle(): LibraryDocStylePref {
  try {
    const raw = localStorage.getItem(DOC_STYLE_STORAGE_KEY);
    if (!raw) return DEFAULT_DOC_STYLE;
    const parsed = JSON.parse(raw) as Partial<LibraryDocStylePref>;
    const fontSize: LibraryDocFontSize =
      parsed.fontSize === "sm" || parsed.fontSize === "lg" ? parsed.fontSize : "md";
    const width = parsed.width === "wide" ? "wide" : "standard";
    return { fontSize, width };
  } catch {
    return DEFAULT_DOC_STYLE;
  }
}

type EditorMode = "wysiwyg" | "source";
type SaveState = "saved" | "dirty" | "saving" | "error";

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${month}-${day} ${hh}:${mm}`;
}

function extractHeadingsFromMarkdown(markdown: string): ReadonlyArray<LibraryHeadingItem> {
  const headings: Array<LibraryHeadingItem> = [];
  let inFence = false;
  const lines = markdown.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const level = match[1]?.length ?? 1;
    const text = (match[2] ?? "").replace(/[*_`~]/g, "").trim();
    if (text) {
      headings.push({ id: `md-line-${i}`, level, text });
    }
  }
  return headings;
}

export interface LibraryDocRightPanelProps {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  readonly surfaceId: string;
  readonly docId: string;
}

export default function LibraryDocRightPanel(props: LibraryDocRightPanelProps) {
  const { environmentId, threadRef, surfaceId, docId } = props;
  const navigate = useNavigate();

  const runRead = useAtomCommand(serverEnvironment.botLibraryRead, {
    label: "read library doc in right panel",
    reportFailure: false,
  });
  const runSave = useAtomCommand(serverEnvironment.botLibrarySave, {
    label: "save library doc in right panel",
    reportFailure: false,
  });
  const runUpdateMeta = useAtomCommand(serverEnvironment.botLibraryUpdateMeta, {
    label: "update library doc meta in right panel",
    reportFailure: false,
  });
  const runComments = useAtomCommand(serverEnvironment.botLibraryComments, {
    label: "load library comments in right panel",
    reportFailure: false,
  });
  const runCommentAction = useAtomCommand(serverEnvironment.botLibraryCommentAction, {
    label: "mutate library comment in right panel",
    reportFailure: false,
  });
  const runBotCommand = useAtomCommand(serverEnvironment.botCommand, {
    label: "send library comment to bot from right panel",
    reportFailure: false,
  });

  const [doc, setDoc] = useState<BotLibraryDoc | null>(null);
  const [editorTitle, setEditorTitle] = useState("");
  const [editorContent, setEditorContent] = useState("");
  const [editorMode, setEditorMode] = useState<EditorMode>("wysiwyg");
  const [editorMountKey, setEditorMountKey] = useState(0);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<ReadonlyArray<BotLibraryComment>>([]);
  const [selectedQuote, setSelectedQuote] = useState("");
  const [draftAnchorTop, setDraftAnchorTop] = useState<number | null>(null);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [docStyle, setDocStyle] = useState<LibraryDocStylePref>(readStoredDocStyle);
  const [tocOpen, setTocOpen] = useState(false);
  const [isCompactToc, setIsCompactToc] = useState(false);
  const [docBodyEl, setDocBodyEl] = useState<HTMLDivElement | null>(null);
  const [headings, setHeadings] = useState<ReadonlyArray<LibraryHeadingItem>>([]);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs floating TOC mode with the document body container width via ResizeObserver
  useEffect(() => {
    if (!docBodyEl) return;
    const update = (width: number) => {
      if (width > 0) {
        setIsCompactToc(width < TOC_FLOATING_BREAKPOINT);
      }
    };
    update(docBodyEl.getBoundingClientRect().width);
    return observeResize(docBodyEl, (entries) => {
      const entry = entries[0];
      if (!entry) return;
      update(entry.contentRect.width);
    });
  }, [docBodyEl]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for Escape while the floating TOC overlay is open
  useEffect(() => {
    if (!tocOpen || !isCompactToc) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setTocOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tocOpen, isCompactToc]);

  const targetKey = `${environmentId}:${docId}:${reloadNonce}`;
  const loading = loadedKey !== targetKey;

  const panelRootRef = useRef<HTMLDivElement | null>(null);
  const docRef = useRef<BotLibraryDoc | null>(null);
  const titleRef = useRef("");
  const contentRef = useRef("");
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestSeqRef = useRef(0);

  const updateDocStyle = (patch: Partial<LibraryDocStylePref>) => {
    setDocStyle((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(DOC_STYLE_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const flushSave = useEffectEvent(async () => {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const currentDoc = docRef.current;
    if (!currentDoc || !dirtyRef.current || !currentDoc.editable) return;
    const nextContent = contentRef.current;
    const nextTitle = titleRef.current.trim();
    dirtyRef.current = false;
    setSaveState("saving");

    const titleChanged =
      nextTitle.length > 0 &&
      nextTitle !== currentDoc.title &&
      (currentDoc.sourceKind === "library" ||
        currentDoc.sourceKind === "channel_doc" ||
        currentDoc.sourceKind === "attachment");

    const res = await runSave({
      environmentId,
      input: {
        docId: currentDoc.id,
        content: nextContent,
        ...(titleChanged ? { title: TrimmedNonEmptyString.make(nextTitle) } : {}),
      },
    });
    if (res._tag === "Success") {
      const savedDoc = res.value.doc;
      docRef.current = savedDoc;
      setDoc(savedDoc);
      setEditorTitle(savedDoc.title);
      setSaveState(dirtyRef.current ? "dirty" : "saved");
      useRightPanelStore.getState().setLibraryDocTitle(threadRef, surfaceId, savedDoc.title);
      if (currentDoc.sourceKind === "attachment" && savedDoc.sourceKind === "library") {
        toastManager.add({
          type: "info",
          title: "已转存为资料库可编辑副本",
          description: "原聊天附件已保留不变",
        });
      }
    } else {
      dirtyRef.current = true;
      setSaveState("error");
      toastManager.add({ type: "error", title: "保存文档失败" });
    }
  });

  const scheduleAutoSave = () => {
    dirtyRef.current = true;
    setSaveState("dirty");
    if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      void flushSave();
    }, 600);
  };

  const fetchDocument = useEffectEvent(
    (targetEnvId: EnvironmentId, targetDocId: string, key: string) => {
      const seq = (requestSeqRef.current += 1);
      void runRead({
        environmentId: targetEnvId,
        input: { docId: TrimmedNonEmptyString.make(targetDocId) },
      }).then((res) => {
        if (requestSeqRef.current !== seq) return;
        setLoadedKey(key);
        if (res._tag === "Success") {
          const loadedDoc = res.value.doc;
          docRef.current = loadedDoc;
          titleRef.current = loadedDoc.title;
          contentRef.current = res.value.content;
          dirtyRef.current = false;
          setDoc(loadedDoc);
          setLoadError(null);
          setEditorTitle(loadedDoc.title);
          setEditorContent(res.value.content);
          setHeadings(extractHeadingsFromMarkdown(res.value.content));
          setActiveHeadingId(null);
          setEditorMode("wysiwyg");
          setEditorMountKey((k) => k + 1);
          setSaveState("saved");
          setSelectedQuote("");
          useRightPanelStore.getState().setLibraryDocTitle(threadRef, surfaceId, loadedDoc.title);
        } else {
          setDoc(null);
          setLoadError("无法读取该文档，可能已被删除或移动。");
        }
      });
    },
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the library document when docId, environmentId, or reloadNonce changes
  useEffect(() => {
    fetchDocument(environmentId, docId, targetKey);
  }, [docId, environmentId, targetKey]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads document comments when the loaded document changes
  useEffect(() => {
    const loadedId = doc?.id;
    if (!loadedId) return;
    let cancelled = false;
    void runComments({
      environmentId,
      input: { docId: TrimmedNonEmptyString.make(loadedId) },
    }).then((res) => {
      if (cancelled) return;
      if (res._tag === "Success") {
        setComments(res.value.comments);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [doc?.id, environmentId, runComments]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- flushes pending edits when the panel tab unmounts
  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        clearTimeout(saveTimerRef.current);
      }
      if (dirtyRef.current) {
        void flushSave();
      }
    };
  }, []);

  const handleToggleStar = async () => {
    if (!doc) return;
    const res = await runUpdateMeta({
      environmentId,
      input: { docId: doc.id, starred: !doc.starred },
    });
    if (res._tag === "Success" && res.value.doc) {
      docRef.current = res.value.doc;
      setDoc(res.value.doc);
    }
  };

  const handleTogglePin = async () => {
    if (!doc) return;
    const nextPinned = !doc.pinned;
    const res = await runUpdateMeta({
      environmentId,
      input: { docId: doc.id, pinned: nextPinned },
    });
    if (res._tag === "Success" && res.value.doc) {
      docRef.current = res.value.doc;
      setDoc(res.value.doc);
      toastManager.add({
        type: "success",
        title: nextPinned ? `已将「${doc.title}」置顶` : `已取消置顶「${doc.title}」`,
      });
    } else {
      toastManager.add({ type: "error", title: "更新置顶状态失败" });
    }
  };

  const handleCopyPath = (path: string) => {
    void navigator.clipboard?.writeText(path);
    toastManager.add({ type: "success", title: "已复制本地路径" });
  };

  const handleAddComment = async (text: string, quote?: string) => {
    if (!doc) return;
    const res = await runCommentAction({
      environmentId,
      input: {
        docId: TrimmedNonEmptyString.make(doc.id),
        action: "add",
        text,
        ...(quote ? { quote } : {}),
      },
    });
    if (res._tag === "Success") {
      setComments(res.value.comments);
      setSelectedQuote("");
    } else {
      toastManager.add({ type: "error", title: "发表评论失败" });
    }
  };

  const handleReplyComment = async (commentId: string, text: string) => {
    if (!doc) return;
    const res = await runCommentAction({
      environmentId,
      input: {
        docId: TrimmedNonEmptyString.make(doc.id),
        action: "reply",
        commentId,
        text,
      },
    });
    if (res._tag === "Success") {
      setComments(res.value.comments);
    } else {
      toastManager.add({ type: "error", title: "回复评论失败" });
    }
  };

  const handleResolveComment = async (commentId: string, resolved: boolean) => {
    if (!doc) return;
    const res = await runCommentAction({
      environmentId,
      input: {
        docId: TrimmedNonEmptyString.make(doc.id),
        action: resolved ? "resolve" : "reopen",
        commentId,
      },
    });
    if (res._tag === "Success") {
      setComments(res.value.comments);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!doc) return;
    const res = await runCommentAction({
      environmentId,
      input: {
        docId: TrimmedNonEmptyString.make(doc.id),
        action: "delete",
        commentId,
      },
    });
    if (res._tag === "Success") {
      setComments(res.value.comments);
    }
  };

  const handleSendCommentToBot = async (comment: BotLibraryComment) => {
    if (!doc) return;
    const targetChannelId = doc.channelId ?? "general";
    const quoteLine = comment.quote ? `\n> ${comment.quote}\n` : "\n";
    const messageText = `请处理文档《${doc.name}》（评论 ID: ${comment.id}）的批注：${quoteLine}\n批注意见：${comment.text}\n\n修改文档后，可直接用 \`chat_doc_comment\` 回复或标记该评论已解决。`;
    const res = await runBotCommand({
      environmentId,
      input: {
        type: "postMessage",
        channelId: targetChannelId,
        text: messageText,
      },
    });
    if (res._tag === "Success") {
      toastManager.add({
        type: "success",
        title: `已发送给「${doc.channelName ?? "大厅"}」处理`,
      });
    } else {
      toastManager.add({ type: "error", title: "发送失败" });
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2Icon className="size-4 animate-spin" />
        <span>正在加载文档…</span>
      </div>
    );
  }

  if (loadError || !doc) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-sm text-muted-foreground">{loadError ?? "无法加载文档"}</p>
        <Button size="sm" variant="outline" onClick={() => setReloadNonce((n) => n + 1)}>
          <RefreshCwIcon className="size-3.5" />
          <span>重试</span>
        </Button>
      </div>
    );
  }

  const openCommentCount = comments.filter((c) => !c.resolvedAt).length;

  return (
    <div
      ref={panelRootRef}
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background"
      data-testid="right-panel-library-doc"
    >
      {/* Feishu-aligned Header Toolbar */}
      <header className="flex h-13 shrink-0 items-center justify-between gap-2 border-b border-border/70 px-3.5">
        <div className="flex min-w-0 flex-1 flex-col justify-center">
          <input
            type="text"
            value={editorTitle}
            readOnly={
              !doc.editable ||
              (doc.sourceKind !== "library" &&
                doc.sourceKind !== "channel_doc" &&
                doc.sourceKind !== "attachment")
            }
            onChange={(event) => {
              const nextTitle = event.target.value;
              titleRef.current = nextTitle;
              setEditorTitle(nextTitle);
              scheduleAutoSave();
            }}
            onBlur={() => {
              if (dirtyRef.current) void flushSave();
            }}
            placeholder="文档标题"
            aria-label="文档标题"
            className="min-w-0 bg-transparent text-sm font-semibold leading-5 text-foreground outline-none focus:outline-none"
          />
          <span className="inline-flex items-center gap-1 text-2xs leading-3.5 text-muted-foreground">
            {!doc.editable ? (
              <span>只读</span>
            ) : saveState === "saving" ? (
              <>
                <Loader2Icon className="size-2.5 animate-spin" />
                <span>保存中…</span>
              </>
            ) : saveState === "dirty" ? (
              <span>待保存</span>
            ) : saveState === "error" ? (
              <span className="text-destructive">保存失败</span>
            ) : (
              <span>已保存</span>
            )}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="icon-sm"
                  variant="ghost-muted"
                  aria-label="复制分享链接"
                  data-testid="right-panel-doc-share"
                  onClick={() => {
                    const url = `${window.location.origin}/library?doc=${encodeURIComponent(doc.id)}`;
                    void navigator.clipboard?.writeText(url);
                    toastManager.add({ type: "success", title: "已复制分享链接" });
                  }}
                >
                  <ShareIcon className="size-4" />
                </Button>
              }
            />
            <TooltipPopup side="bottom">复制分享链接</TooltipPopup>
          </Tooltip>

          <Popover>
            <PopoverTrigger
              render={
                <Button size="icon-sm" variant="ghost-muted" aria-label="更多操作">
                  <MoreHorizontalIcon className="size-4" />
                </Button>
              }
            />
            <PopoverPopup align="end" side="bottom" sideOffset={6} className="w-56">
              <div className="flex flex-col gap-2.5">
                <div>
                  <div className="mb-1.5 text-2xs font-medium text-muted-foreground">字号</div>
                  <div className="grid grid-cols-3 gap-1 rounded-md bg-muted/60 p-0.5 text-xs">
                    {(
                      [
                        { id: "sm", label: "紧凑" },
                        { id: "md", label: "标准" },
                        { id: "lg", label: "大号" },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => updateDocStyle({ fontSize: item.id })}
                        className={cn(
                          "rounded py-1 text-center transition-colors cursor-pointer",
                          docStyle.fontSize === item.id
                            ? "bg-background font-medium text-foreground shadow-2xs"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-border/60 pt-2">
                  <div className="mb-1.5 text-2xs font-medium text-muted-foreground">编辑模式</div>
                  <div className="grid grid-cols-2 gap-1 rounded-md bg-muted/60 p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        if (editorMode !== "wysiwyg") {
                          setEditorMode("wysiwyg");
                          setEditorMountKey((k) => k + 1);
                        }
                      }}
                      className={cn(
                        "inline-flex items-center justify-center gap-1 rounded py-1 transition-colors cursor-pointer",
                        editorMode === "wysiwyg"
                          ? "bg-background font-medium text-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <EyeIcon className="size-3" />
                      <span>富文本</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditorMode("source")}
                      className={cn(
                        "inline-flex items-center justify-center gap-1 rounded py-1 transition-colors cursor-pointer",
                        editorMode === "source"
                          ? "bg-background font-medium text-foreground shadow-2xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Code2Icon className="size-3" />
                      <span>源码</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-0.5 border-t border-border/60 pt-1.5">
                  <button
                    type="button"
                    onClick={() => void handleTogglePin()}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent cursor-pointer"
                  >
                    {doc.pinned ? (
                      <PinOffIcon className="size-3.5 text-muted-foreground" />
                    ) : (
                      <PinIcon className="size-3.5 text-muted-foreground" />
                    )}
                    <span>{doc.pinned ? "取消置顶" : "置顶文档"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleStar()}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent cursor-pointer"
                  >
                    <StarIcon
                      className={cn(
                        "size-3.5",
                        doc.starred ? "fill-warning text-warning" : "text-muted-foreground",
                      )}
                    />
                    <span>{doc.starred ? "取消收藏" : "收藏文档"}</span>
                  </button>
                  {doc.path && (
                    <button
                      type="button"
                      onClick={() => handleCopyPath(doc.path!)}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent cursor-pointer"
                    >
                      <CopyIcon className="size-3.5 text-muted-foreground" />
                      <span>复制文档路径</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void navigate({ to: "/library", search: { doc: doc.id } });
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent cursor-pointer"
                  >
                    <ExternalLinkIcon className="size-3.5 text-muted-foreground" />
                    <span>在资料库中打开</span>
                  </button>
                </div>
              </div>
            </PopoverPopup>
          </Popover>
        </div>
      </header>

      {/* Document Body + Floating Outline/Comment Controls + Optional Sidebars */}
      <div ref={setDocBodyEl} className="relative flex min-h-0 flex-1 overflow-hidden">
        {!tocOpen && (
          <button
            type="button"
            aria-label="显示标题目录"
            data-testid="right-panel-toc-toggle"
            onClick={() => setTocOpen(true)}
            className="absolute top-4 left-3 z-20 inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
          >
            <ListTreeIcon className="size-4" />
          </button>
        )}

        {!commentsOpen && (
          <div className="absolute top-4 right-4 z-20 flex flex-col items-center gap-2">
            <button
              type="button"
              aria-label="展开评论"
              onClick={() => setCommentsOpen(true)}
              className="inline-flex size-8 items-center justify-center rounded-lg border border-border/80 bg-card text-foreground shadow-sm transition-colors hover:bg-accent cursor-pointer"
            >
              <MessageSquareTextIcon className="size-3.5" />
            </button>
            {openCommentCount > 0 && (
              <button
                type="button"
                aria-label={`查看 ${openCommentCount} 条评论`}
                onClick={() => setCommentsOpen(true)}
                className="inline-flex min-w-5 items-center justify-center rounded px-1 py-0.5 text-2xs font-semibold shadow-xs tabular-nums cursor-pointer"
                style={{ background: "#ffc60a", color: "#1f2329" }}
              >
                {openCommentCount}
              </button>
            )}
          </div>
        )}

        {tocOpen && isCompactToc && (
          <button
            type="button"
            aria-label="关闭悬浮目录"
            data-testid="right-panel-toc-backdrop"
            onClick={() => setTocOpen(false)}
            className="absolute inset-0 z-20 bg-background/40 cursor-default"
          />
        )}

        {tocOpen && (
          <aside
            data-testid="right-panel-toc-sidebar"
            data-floating={isCompactToc ? "true" : "false"}
            className={cn(
              "flex flex-col",
              isCompactToc
                ? "absolute top-3 bottom-3 left-3 z-30 w-56 max-w-[calc(100%-24px)] rounded-xl border border-border/80 bg-popover/95 px-3 pt-3 pb-3 shadow-lg backdrop-blur-sm"
                : "w-44 shrink-0 border-r border-border/50 bg-background px-3 pt-4 pb-4",
            )}
          >
            <div className="mb-2 flex items-center justify-between px-1 text-muted-foreground">
              <span className="text-2xs font-medium text-muted-foreground">目录</span>
              <button
                type="button"
                aria-label="收起目录"
                onClick={() => setTocOpen(false)}
                className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
              >
                <span className="text-sm leading-none">«</span>
              </button>
            </div>
            {headings.length === 0 ? (
              <div className="px-1 py-2 text-xs text-muted-foreground/60">输入标题自动生成目录</div>
            ) : (
              <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
                {headings.map((item) => {
                  const indentClass =
                    item.level <= 1
                      ? "pl-1"
                      : item.level === 2
                        ? "pl-3"
                        : item.level === 3
                          ? "pl-5"
                          : "pl-7";
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveHeadingId(item.id);
                        const el = panelRootRef.current?.querySelector(
                          `[data-milkdown-root] [data-id="${CSS.escape(item.id)}"]`,
                        );
                        el?.scrollIntoView({ behavior: "smooth", block: "start" });
                        if (isCompactToc) {
                          setTocOpen(false);
                        }
                      }}
                      className={cn(
                        "w-full truncate rounded py-1 pr-2 text-left text-xs transition-colors cursor-pointer",
                        indentClass,
                        activeHeadingId === item.id
                          ? "font-medium text-primary"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {item.text}
                    </button>
                  );
                })}
              </nav>
            )}
          </aside>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
          {editorMode === "wysiwyg" ? (
            <div className="mx-auto max-w-3xl pt-6 pb-4">
              {/* Feishu-style Page Header inside right panel canvas */}
              <div className="px-14 pb-3">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                  {doc.title || "请输入标题"}
                </h1>
                <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary/15 text-2xs font-medium text-primary">
                    {(doc.authorName ?? "我").slice(0, 1).toUpperCase()}
                  </span>
                  <span>{doc.authorName ?? "我"}</span>
                  <span className="text-border">|</span>
                  <span>{formatShortTime(doc.updatedAt)} 修改</span>
                </div>
              </div>
              <LibraryMilkdownEditor
                key={`${doc.id}:${editorMountKey}`}
                defaultValue={editorContent}
                readOnly={!doc.editable}
                docFontSize={docStyle.fontSize}
                commentAnchors={comments
                  .filter((c) => !c.resolvedAt && Boolean(c.quote?.trim()))
                  .map((c) => ({ id: c.id, quote: c.quote!.trim() }))}
                activeCommentId={activeCommentId}
                draftCommentQuote={commentsOpen ? selectedQuote : null}
                onCommentClick={(commentId) => {
                  if (commentId === "__draft__") return;
                  setActiveCommentId(commentId);
                  setCommentsOpen(true);
                  window.setTimeout(() => {
                    const card = document.querySelector(
                      `[data-comment-card-id="${CSS.escape(commentId)}"]`,
                    );
                    card?.scrollIntoView({ behavior: "smooth", block: "center" });
                  }, 60);
                }}
                onChange={(nextMarkdown) => {
                  contentRef.current = nextMarkdown;
                  setEditorContent(nextMarkdown);
                  scheduleAutoSave();
                }}
                onHeadingsChange={setHeadings}
                onSelectionTextChange={setSelectedQuote}
                onRequestComment={(quote, anchorTop) => {
                  setSelectedQuote(quote);
                  setDraftAnchorTop(typeof anchorTop === "number" ? anchorTop : null);
                  setCommentsOpen(true);
                }}
                onSave={() => void flushSave()}
              />
            </div>
          ) : (
            <div className="flex h-full flex-col px-4 py-3">
              <textarea
                value={editorContent}
                readOnly={!doc.editable}
                onChange={(event) => {
                  const nextMarkdown = event.target.value;
                  contentRef.current = nextMarkdown;
                  setEditorContent(nextMarkdown);
                  setHeadings(extractHeadingsFromMarkdown(nextMarkdown));
                  scheduleAutoSave();
                }}
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
                    event.preventDefault();
                    void flushSave();
                  }
                }}
                spellCheck={false}
                className="min-h-80 w-full flex-1 resize-none bg-transparent font-mono text-xs leading-relaxed text-foreground outline-none focus:outline-none"
                placeholder="在此编写 Markdown 源码…"
              />
            </div>
          )}
        </div>

        {commentsOpen && (
          <LibraryCommentsPanel
            comments={comments}
            selectedQuote={selectedQuote}
            draftAnchorTop={draftAnchorTop}
            activeCommentId={activeCommentId}
            onClose={() => setCommentsOpen(false)}
            onSelectComment={(comment) => {
              setActiveCommentId(comment.id);
              const markEl = document.querySelector(
                `[data-milkdown-root] [data-comment-id="${CSS.escape(comment.id)}"]`,
              );
              markEl?.scrollIntoView({ behavior: "smooth", block: "center" });
            }}
            onClearQuote={() => {
              setSelectedQuote("");
              setDraftAnchorTop(null);
            }}
            onAddComment={handleAddComment}
            onReplyComment={handleReplyComment}
            onResolveComment={handleResolveComment}
            onDeleteComment={handleDeleteComment}
            onSendToBot={handleSendCommentToBot}
          />
        )}
      </div>
    </div>
  );
}
