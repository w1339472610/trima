import {
  type BotLibraryComment,
  type BotLibraryDoc,
  TrimmedNonEmptyString,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  BookOpenIcon,
  ClockIcon,
  Code2Icon,
  CopyIcon,
  ExternalLinkIcon,
  EyeIcon,
  FileTextIcon,
  FolderIcon,
  HashIcon,
  LayoutGridIcon,
  ListIcon,
  ListTreeIcon,
  Loader2Icon,
  MessageSquareTextIcon,
  MoreHorizontalIcon,
  PanelRightOpenIcon,
  PaperclipIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchIcon,
  ShareIcon,
  StarIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent } from "react";

import { formatBytes } from "~/lib/formatBytes";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { globalRightPanelRef, useRightPanelStore } from "~/rightPanelStore";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { AppRouteModal, AppRouteModalClose } from "../AppRouteModal";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  LibraryMilkdownEditor,
  type LibraryDocFontSize,
  type LibraryHeadingItem,
} from "./LibraryMilkdownEditor";
import { LibraryCommentsPanel } from "./LibraryCommentsPanel";

type LibraryDocWidth = "standard" | "wide";

const DOC_STYLE_STORAGE_KEY = "trima:library:doc-style:v1";
const TOC_FLOATING_BREAKPOINT = 768;

interface LibraryDocStylePref {
  readonly fontSize: LibraryDocFontSize;
  readonly width: LibraryDocWidth;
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
    const width: LibraryDocWidth = parsed.width === "wide" ? "wide" : "standard";
    return { fontSize, width };
  } catch {
    return DEFAULT_DOC_STYLE;
  }
}

type ScopeFilter = "all" | "agent" | "mine";
type NavSection =
  | { readonly kind: "recent" }
  | { readonly kind: "starred" }
  | { readonly kind: "channel_docs" }
  | { readonly kind: "attachments" }
  | { readonly kind: "trash" }
  | { readonly kind: "channel"; readonly channelId: string; readonly channelName: string }
  | { readonly kind: "folder"; readonly folder: string };

type ViewMode = "list" | "grid";
type SortMode = "updated" | "title" | "size";
type EditorMode = "wysiwyg" | "source";
type SaveState = "saved" | "dirty" | "saving" | "error";

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  if (isToday) return `今天 ${hh}:${mm}`;
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${month}-${day} ${hh}:${mm}`;
}

function splitFileName(name: string): { readonly base: string; readonly ext: string } {
  const match = /^(.+?)(\.(?:md|mdx|markdown|txt))$/i.exec(name);
  if (!match) return { base: name, ext: "" };
  return { base: match[1] ?? name, ext: match[2] ?? "" };
}

function displayShortPath(doc: BotLibraryDoc): string | null {
  if (doc.sourceKind !== "workspace_file") return null;
  if (doc.relativePath) return doc.relativePath;
  if (!doc.path) return null;
  const parts = doc.path.split(/[\\/]/).filter(Boolean);
  return parts.length > 3 ? parts.slice(-3).join("/") : parts.join("/");
}

function authorMonogram(name: string): string {
  const trimmed = name.trim();
  return trimmed ? (trimmed[0] ?? "我") : "我";
}

function getDocSourceVisual(sourceKind: BotLibraryDoc["sourceKind"]): {
  readonly glyphClass: string;
  readonly dotClass: string;
} {
  switch (sourceKind) {
    case "channel_doc":
      return {
        glyphClass: "bg-blue-500/10 text-blue-600 dark:bg-blue-400/15 dark:text-blue-400",
        dotClass: "bg-blue-600 dark:bg-blue-400",
      };
    case "workspace_file":
      return {
        glyphClass:
          "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-400/15 dark:text-emerald-400",
        dotClass: "bg-emerald-600 dark:bg-emerald-400",
      };
    case "attachment":
      return {
        glyphClass: "bg-violet-500/10 text-violet-600 dark:bg-violet-400/15 dark:text-violet-400",
        dotClass: "bg-violet-600 dark:bg-violet-400",
      };
    default:
      return {
        glyphClass: "bg-muted text-muted-foreground",
        dotClass: "bg-muted-foreground/70",
      };
  }
}

function getAuthorAvatarClass(doc: BotLibraryDoc): string {
  if (!isAgentDoc(doc)) {
    return "bg-foreground text-background";
  }
  const key = doc.authorName ?? doc.authorId ?? "A";
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) % 3;
  }
  if (hash === 0) return "bg-blue-500/12 text-blue-700 dark:bg-blue-400/20 dark:text-blue-300";
  if (hash === 1)
    return "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300";
  return "bg-amber-500/15 text-amber-800 dark:bg-amber-400/20 dark:text-amber-300";
}

function sourceBadgeLabel(doc: BotLibraryDoc): string {
  if (doc.sourceKind === "channel_doc")
    return doc.channelName ? `# ${doc.channelName}` : "频道文档";
  if (doc.sourceKind === "attachment")
    return doc.channelName ? `附件 · ${doc.channelName}` : "聊天附件";
  if (doc.sourceKind === "workspace_file")
    return doc.channelName ? `引用 · ${doc.channelName}` : "工作区文档";
  return doc.folder ? `分组 · ${doc.folder}` : "个人文档";
}

function isAgentDoc(doc: BotLibraryDoc): boolean {
  if (doc.authorId && doc.authorId !== "user") return true;
  if (doc.sourceKind === "channel_doc" && doc.authorId !== "user") return true;
  return false;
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

export function LibraryPage(props: { readonly initialDocId?: string | undefined }) {
  const environmentId = usePrimaryEnvironmentId();
  const navigate = useNavigate();
  const openLibraryDocInRightPanel = useRightPanelStore((state) => state.openLibraryDoc);

  const runList = useAtomCommand(serverEnvironment.botLibraryList, {
    label: "load library docs",
    reportFailure: false,
  });
  const runRead = useAtomCommand(serverEnvironment.botLibraryRead, {
    label: "read library doc",
    reportFailure: false,
  });
  const runCreate = useAtomCommand(serverEnvironment.botLibraryCreate, {
    label: "create library doc",
    reportFailure: false,
  });
  const runSave = useAtomCommand(serverEnvironment.botLibrarySave, {
    label: "save library doc",
    reportFailure: false,
  });
  const runUpdateMeta = useAtomCommand(serverEnvironment.botLibraryUpdateMeta, {
    label: "update library doc meta",
    reportFailure: false,
  });
  const runComments = useAtomCommand(serverEnvironment.botLibraryComments, {
    label: "load library comments",
    reportFailure: false,
  });
  const runCommentAction = useAtomCommand(serverEnvironment.botLibraryCommentAction, {
    label: "mutate library comment",
    reportFailure: false,
  });
  const runBotCommand = useAtomCommand(serverEnvironment.botCommand, {
    label: "send library comment to bot",
    reportFailure: false,
  });

  const [docs, setDocs] = useState<ReadonlyArray<BotLibraryDoc>>([]);
  const [folders, setFolders] = useState<ReadonlyArray<string>>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [scope, setScope] = useState<ScopeFilter>("all");
  const [section, setSection] = useState<NavSection>({ kind: "recent" });
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [sortMode, setSortMode] = useState<SortMode>("updated");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Active document editor state
  const [activeDoc, setActiveDoc] = useState<BotLibraryDoc | null>(null);
  const [editorTitle, setEditorTitle] = useState("");
  const [editorContent, setEditorContent] = useState("");
  const [editorMode, setEditorMode] = useState<EditorMode>("wysiwyg");
  const [editorMountKey, setEditorMountKey] = useState(0);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [tocOpen, setTocOpen] = useState(true);
  const [isCompactToc, setIsCompactToc] = useState(false);
  const [docBodyEl, setDocBodyEl] = useState<HTMLDivElement | null>(null);
  const hasCheckedInitialTocRef = useRef(false);
  const [headings, setHeadings] = useState<ReadonlyArray<LibraryHeadingItem>>([]);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs floating TOC mode with the document body container width via ResizeObserver
  useEffect(() => {
    if (!docBodyEl) return;
    const update = (width: number) => {
      if (width <= 0) return;
      const compact = width < TOC_FLOATING_BREAKPOINT;
      setIsCompactToc(compact);
      if (!hasCheckedInitialTocRef.current) {
        hasCheckedInitialTocRef.current = true;
        if (compact) {
          setTocOpen(false);
        }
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
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<ReadonlyArray<BotLibraryComment>>([]);
  const [selectedQuote, setSelectedQuote] = useState("");
  const [draftAnchorTop, setDraftAnchorTop] = useState<number | null>(null);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [docStyle, setDocStyle] = useState<LibraryDocStylePref>(readStoredDocStyle);

  const updateDocStyle = (patch: Partial<LibraryDocStylePref>) => {
    setDocStyle((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(DOC_STYLE_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  // Mutable refs for guaranteed flush-on-switch / flush-on-unmount
  const activeDocRef = useRef<BotLibraryDoc | null>(null);
  const titleRef = useRef("");
  const contentRef = useRef("");
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const initialOpenedRef = useRef(false);

  const setActiveEditorDoc = (doc: BotLibraryDoc | null, title: string, content: string) => {
    activeDocRef.current = doc;
    titleRef.current = title;
    contentRef.current = content;
    setActiveDoc(doc);
    setEditorTitle(title);
    setEditorContent(content);
    setHeadings(doc ? extractHeadingsFromMarkdown(content) : []);
    setActiveHeadingId(null);
    setSelectedQuote("");
    if (!doc) {
      setComments([]);
    }
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads document comments whenever the active document changes
  useEffect(() => {
    const docId = activeDoc?.id;
    if (!docId || environmentId === null) return;
    let cancelled = false;
    void runComments({
      environmentId,
      input: { docId: TrimmedNonEmptyString.make(docId) },
    }).then((res) => {
      if (cancelled) return;
      if (res._tag === "Success") {
        setComments(res.value.comments);
        if (res.value.comments.some((c) => !c.resolvedAt)) {
          setCommentsOpen(true);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeDoc?.id, environmentId, runComments]);

  const refreshList = useEffectEvent(async (envId = environmentId, queryText = debouncedQuery) => {
    if (envId === null) return;
    setLoadingList(true);
    const res = await runList({
      environmentId: envId,
      input: {
        includeTrashed: true,
        ...(queryText.trim() ? { query: queryText.trim() } : {}),
      },
    });
    setLoadingList(false);
    if (res._tag === "Success") {
      setDocs(res.value.docs);
      setFolders(res.value.folders);
    }
  });

  // Debounce full-text search
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- debounces server full-text search queries
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery);
    }, 240);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches library list on mount and search change
  useEffect(() => {
    let cancelled = false;
    if (environmentId === null) return;
    void runList({
      environmentId,
      input: {
        includeTrashed: true,
        ...(debouncedQuery.trim() ? { query: debouncedQuery.trim() } : {}),
      },
    }).then((res) => {
      if (cancelled) return;
      setLoadingList(false);
      if (res._tag === "Success") {
        setDocs(res.value.docs);
        setFolders(res.value.folders);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, environmentId, runList]);

  const flushSave = useEffectEvent(async () => {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const currentDoc = activeDocRef.current;
    if (!currentDoc || !dirtyRef.current || !currentDoc.editable || environmentId === null) {
      return;
    }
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
      activeDocRef.current = savedDoc;
      setActiveDoc(savedDoc);
      setEditorTitle(savedDoc.title);
      setSaveState(dirtyRef.current ? "dirty" : "saved");
      if (currentDoc.sourceKind === "attachment" && savedDoc.sourceKind === "library") {
        toastManager.add({
          type: "info",
          title: "已转存为资料库可编辑副本",
          description: "原聊天附件已保留不变",
        });
      }
      void refreshList();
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

  // Flush pending edits when modal unmounts
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ensures pending edits flush on unmount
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

  const openDoc = useEffectEvent(async (docId: string) => {
    if (environmentId === null) return;
    if (dirtyRef.current) {
      await flushSave();
    }
    setLoadingDoc(true);
    const res = await runRead({ environmentId, input: { docId } });
    setLoadingDoc(false);
    if (res._tag === "Success") {
      dirtyRef.current = false;
      setActiveEditorDoc(res.value.doc, res.value.doc.title, res.value.content);
      setEditorMode("wysiwyg");
      setEditorMountKey((k) => k + 1);
      setSaveState("saved");
    } else {
      toastManager.add({ type: "error", title: "无法打开文档" });
    }
  });

  // Open initial `?doc=` if provided
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens deep-linked document once
  useEffect(() => {
    if (props.initialDocId && !initialOpenedRef.current && environmentId !== null) {
      initialOpenedRef.current = true;
      void openDoc(props.initialDocId);
    }
  }, [environmentId, props.initialDocId]);

  const handleBackToList = async () => {
    if (dirtyRef.current) {
      await flushSave();
    }
    setActiveEditorDoc(null, "", "");
    void refreshList();
  };

  const handleCreateDoc = async () => {
    if (environmentId === null) return;
    if (dirtyRef.current) {
      await flushSave();
    }
    const targetChannelId = section.kind === "channel" ? section.channelId : undefined;
    const targetFolder = section.kind === "folder" ? section.folder : undefined;
    const res = await runCreate({
      environmentId,
      input: {
        title: TrimmedNonEmptyString.make("未命名文档"),
        content: "# 未命名文档\n\n",
        ...(targetChannelId ? { channelId: targetChannelId } : {}),
        ...(targetFolder ? { folder: targetFolder } : {}),
      },
    });
    if (res._tag === "Success") {
      dirtyRef.current = false;
      setActiveEditorDoc(res.value.doc, res.value.doc.title, res.value.content);
      setEditorMode("wysiwyg");
      setEditorMountKey((k) => k + 1);
      setSaveState("saved");
      void refreshList();
    } else {
      toastManager.add({ type: "error", title: "新建文档失败" });
    }
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || environmentId === null) return;
    try {
      const text = await file.text();
      const baseTitle = file.name.replace(/\.(?:md|mdx|markdown|txt)$/i, "").trim() || "导入文档";
      const res = await runCreate({
        environmentId,
        input: {
          title: TrimmedNonEmptyString.make(baseTitle),
          content: text,
          ...(section.kind === "channel" ? { channelId: section.channelId } : {}),
          ...(section.kind === "folder" ? { folder: section.folder } : {}),
        },
      });
      if (res._tag === "Success") {
        dirtyRef.current = false;
        setActiveEditorDoc(res.value.doc, res.value.doc.title, res.value.content);
        setEditorMode("wysiwyg");
        setEditorMountKey((k) => k + 1);
        setSaveState("saved");
        toastManager.add({ type: "success", title: `已导入「${res.value.doc.name}」` });
        void refreshList();
      } else {
        toastManager.add({ type: "error", title: "导入失败" });
      }
    } catch {
      toastManager.add({ type: "error", title: "无法读取本地文件" });
    }
  };

  const handleToggleStar = async (doc: BotLibraryDoc) => {
    if (environmentId === null) return;
    const nextStar = !doc.starred;
    const res = await runUpdateMeta({
      environmentId,
      input: { docId: doc.id, starred: nextStar },
    });
    if (res._tag === "Success") {
      if (activeDoc?.id === doc.id && res.value.doc) {
        setActiveDoc(res.value.doc);
      }
      void refreshList();
    }
  };

  const handleTogglePin = async (doc: BotLibraryDoc) => {
    if (environmentId === null) return;
    const nextPinned = !doc.pinned;
    const res = await runUpdateMeta({
      environmentId,
      input: { docId: doc.id, pinned: nextPinned },
    });
    if (res._tag === "Success") {
      if (activeDoc?.id === doc.id && res.value.doc) {
        setActiveDoc(res.value.doc);
      }
      toastManager.add({
        type: "success",
        title: nextPinned ? `已将「${doc.title}」置顶` : `已取消置顶「${doc.title}」`,
      });
      void refreshList();
    } else {
      toastManager.add({ type: "error", title: "更新置顶状态失败" });
    }
  };

  const handleTrashDoc = async (doc: BotLibraryDoc) => {
    if (environmentId === null) return;
    const res = await runUpdateMeta({
      environmentId,
      input: { docId: doc.id, action: "trash" },
    });
    if (res._tag === "Success") {
      if (activeDoc?.id === doc.id) {
        dirtyRef.current = false;
        setActiveDoc(null);
      }
      toastManager.add({ type: "info", title: `已将「${doc.title}」移入回收站` });
      void refreshList();
    }
  };

  const handleRestoreDoc = async (doc: BotLibraryDoc) => {
    if (environmentId === null) return;
    const res = await runUpdateMeta({
      environmentId,
      input: { docId: doc.id, action: "restore" },
    });
    if (res._tag === "Success") {
      toastManager.add({ type: "success", title: `已恢复「${doc.title}」` });
      void refreshList();
    }
  };

  const handleDeletePermanently = async (doc: BotLibraryDoc) => {
    if (environmentId === null) return;
    const res = await runUpdateMeta({
      environmentId,
      input: { docId: doc.id, action: "delete_permanently" },
    });
    if (res._tag === "Success") {
      toastManager.add({ type: "info", title: `已永久删除「${doc.title}」` });
      void refreshList();
    }
  };

  const handleJumpToSource = (doc: BotLibraryDoc) => {
    if (!doc.channelId) return;
    void navigate({
      to: "/space",
      search: {
        channel: doc.channelId,
        ...(doc.thread !== undefined ? { thread: doc.thread, solo: "1" as const } : {}),
      },
    });
  };

  const handleCopyPath = (filePath: string) => {
    void navigator.clipboard?.writeText(filePath).then(
      () => toastManager.add({ type: "success", title: "已复制本地文件路径" }),
      () => toastManager.add({ type: "error", title: "复制失败" }),
    );
  };

  const handleAddComment = async (text: string, quote?: string) => {
    const doc = activeDocRef.current;
    if (!doc || environmentId === null) return;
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
    } else {
      toastManager.add({ type: "error", title: "发表评论失败" });
    }
  };

  const handleReplyComment = async (commentId: string, text: string) => {
    const doc = activeDocRef.current;
    if (!doc || environmentId === null) return;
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

  const handleResolveComment = async (commentId: string, resolve: boolean) => {
    const doc = activeDocRef.current;
    if (!doc || environmentId === null) return;
    const res = await runCommentAction({
      environmentId,
      input: {
        docId: TrimmedNonEmptyString.make(doc.id),
        action: resolve ? "resolve" : "reopen",
        commentId,
      },
    });
    if (res._tag === "Success") {
      setComments(res.value.comments);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    const doc = activeDocRef.current;
    if (!doc || environmentId === null) return;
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
    const doc = activeDocRef.current;
    if (!doc || environmentId === null) return;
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

  const openCommentCount = comments.filter((c) => !c.resolvedAt).length;

  const activeDocs = docs.filter((d) => !d.deletedAt);
  const pinnedDocs = activeDocs
    .filter((d) => Boolean(d.pinned))
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const trashedDocs = docs.filter((d) => Boolean(d.deletedAt));

  const channelsInDocs = (() => {
    const map = new Map<string, { readonly id: string; readonly name: string; count: number }>();
    for (const doc of activeDocs) {
      if (!doc.channelId) continue;
      const existing = map.get(doc.channelId);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(doc.channelId, {
          id: doc.channelId,
          name: doc.channelName ?? doc.channelId,
          count: 1,
        });
      }
    }
    return [...map.values()].toSorted((a, b) => b.count - a.count);
  })();

  const counts = {
    recent: activeDocs.length,
    starred: activeDocs.filter((d) => d.starred).length,
    channelDocs: activeDocs.filter((d) => d.sourceKind === "channel_doc").length,
    attachments: activeDocs.filter(
      (d) => d.sourceKind === "attachment" || d.sourceKind === "workspace_file",
    ).length,
    trash: trashedDocs.length,
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focuses library search on Cmd/Ctrl+K
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && !activeDoc) {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeDoc]);

  const visibleDocs = (() => {
    let list: ReadonlyArray<BotLibraryDoc>;
    if (section.kind === "trash") {
      list = trashedDocs;
    } else {
      list = activeDocs;
      if (scope === "agent") {
        list = list.filter(isAgentDoc);
      } else if (scope === "mine") {
        list = list.filter((d) => !isAgentDoc(d));
      }
      switch (section.kind) {
        case "starred":
          list = list.filter((d) => d.starred);
          break;
        case "channel_docs":
          list = list.filter((d) => d.sourceKind === "channel_doc");
          break;
        case "attachments":
          list = list.filter(
            (d) => d.sourceKind === "attachment" || d.sourceKind === "workspace_file",
          );
          break;
        case "channel":
          list = list.filter((d) => d.channelId === section.channelId);
          break;
        case "folder":
          list = list.filter((d) => d.folder === section.folder);
          break;
        default:
          break;
      }
    }
    return [...list].toSorted((a, b) => {
      const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (pinDiff !== 0) return pinDiff;
      if (sortMode === "title") return a.name.localeCompare(b.name, "zh-CN");
      if (sortMode === "size") return b.sizeBytes - a.sizeBytes;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  })();

  const sectionTitle = (() => {
    switch (section.kind) {
      case "recent":
        return "最近";
      case "starred":
        return "收藏";
      case "channel_docs":
        return "频道文档";
      case "attachments":
        return "附件与引用";
      case "trash":
        return "回收站";
      case "channel":
        return `# ${section.channelName}`;
      case "folder":
        return section.folder;
    }
  })();

  return (
    <AppRouteModal label="资料库">
      <input
        ref={fileInputRef}
        type="file"
        accept=".md,.markdown,.mdx,.txt,text/markdown,text/plain"
        className="hidden"
        onChange={(event) => void handleImportFile(event)}
      />

      {activeDoc !== null ? (
        <div className="flex min-h-0 flex-1 flex-col bg-background">
          <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-border px-4">
            <Button size="sm" variant="ghost-muted" onClick={() => void handleBackToList()}>
              <ArrowLeftIcon className="size-4" />
              <span>资料库</span>
            </Button>

            <span className="h-5 w-px bg-border" />

            <div className="flex min-w-0 flex-1 flex-col justify-center">
              <input
                type="text"
                value={editorTitle}
                disabled={!activeDoc.editable}
                onChange={(event) => {
                  const nextTitle = event.target.value;
                  titleRef.current = nextTitle;
                  setEditorTitle(nextTitle);
                  scheduleAutoSave();
                }}
                onBlur={() => {
                  if (dirtyRef.current) void flushSave();
                }}
                placeholder="输入文档标题…"
                aria-label="文档标题"
                className="min-w-0 bg-transparent text-sm font-semibold leading-5 text-foreground outline-none focus:outline-none focus-visible:outline-none focus-visible:ring-0"
              />
              <span className="inline-flex items-center gap-1 text-2xs leading-3.5 text-muted-foreground">
                {saveState === "saving" ? (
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
                      aria-label="在右侧边栏打开"
                      data-testid="library-open-right-panel"
                      onClick={() => {
                        if (!environmentId) return;
                        const ref = globalRightPanelRef(environmentId);
                        openLibraryDocInRightPanel(ref, {
                          docId: activeDoc.id,
                          title: activeDoc.title || "未命名文档",
                        });
                        void navigate({ to: "/" });
                      }}
                    >
                      <PanelRightOpenIcon className="size-4" />
                    </Button>
                  }
                />
                <TooltipPopup side="bottom">在右侧边栏打开</TooltipPopup>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      size="icon-sm"
                      variant="ghost-muted"
                      aria-label="复制分享链接"
                      data-testid="library-share-btn"
                      onClick={() => {
                        const url = `${window.location.origin}/library?doc=${encodeURIComponent(activeDoc.id)}`;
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
                    <Button
                      size="icon-sm"
                      variant="ghost-muted"
                      aria-label="更多操作"
                      data-testid="library-more-trigger"
                    >
                      <MoreHorizontalIcon className="size-4" />
                    </Button>
                  }
                />
                <PopoverPopup align="end" sideOffset={6} className="w-64">
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-2xs font-medium text-muted-foreground">字号</span>
                      <div className="inline-flex rounded-lg bg-muted/70 p-0.5 text-xs">
                        {(
                          [
                            { id: "sm", label: "小" },
                            { id: "md", label: "标准" },
                            { id: "lg", label: "大" },
                          ] as const
                        ).map((sz) => (
                          <button
                            key={sz.id}
                            type="button"
                            onClick={() => updateDocStyle({ fontSize: sz.id })}
                            className={cn(
                              "rounded-md px-2.5 py-0.5 transition-colors cursor-pointer",
                              docStyle.fontSize === sz.id
                                ? "bg-background font-medium text-foreground shadow-2xs"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {sz.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 text-2xs font-medium text-muted-foreground">
                        版心宽度
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            { id: "standard", label: "标准", barWidth: "w-6" },
                            { id: "wide", label: "宽屏", barWidth: "w-9" },
                          ] as const
                        ).map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() => updateDocStyle({ width: w.id })}
                            className={cn(
                              "flex flex-col items-center gap-1.5 rounded-md border px-2 py-2 text-xs transition-colors cursor-pointer",
                              docStyle.width === w.id
                                ? "border-primary bg-primary/10 text-primary"
                                : "border-border text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                            )}
                          >
                            <span className="flex h-6 w-12 flex-col items-center justify-center gap-0.5 rounded-xs bg-foreground/6">
                              <span
                                className={cn(
                                  "h-0.5 rounded-full bg-current opacity-70",
                                  w.barWidth,
                                )}
                              />
                              <span
                                className={cn(
                                  "h-0.5 rounded-full bg-current opacity-70",
                                  w.barWidth,
                                )}
                              />
                              <span
                                className={cn(
                                  "h-0.5 rounded-full bg-current opacity-50",
                                  w.barWidth,
                                )}
                              />
                            </span>
                            <span>{w.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="border-t border-border/60 pt-2">
                      <div className="mb-1.5 text-2xs font-medium text-muted-foreground">
                        编辑模式
                      </div>
                      <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted/60 p-0.5 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            if (editorMode !== "wysiwyg") {
                              setEditorMode("wysiwyg");
                              setEditorMountKey((k) => k + 1);
                            }
                          }}
                          className={cn(
                            "inline-flex items-center justify-center gap-1 rounded-md py-1 transition-colors cursor-pointer",
                            editorMode === "wysiwyg"
                              ? "bg-background font-medium text-foreground shadow-2xs"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <EyeIcon className="size-3.5" />
                          <span>富文本</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditorMode("source")}
                          className={cn(
                            "inline-flex items-center justify-center gap-1 rounded-md py-1 transition-colors cursor-pointer",
                            editorMode === "source"
                              ? "bg-background font-medium text-foreground shadow-2xs"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <Code2Icon className="size-3.5" />
                          <span>源码</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col gap-0.5 border-t border-border/60 pt-1.5">
                      <button
                        type="button"
                        onClick={() => void handleTogglePin(activeDoc)}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent cursor-pointer"
                      >
                        {activeDoc.pinned ? (
                          <PinOffIcon className="size-3.5 text-muted-foreground" />
                        ) : (
                          <PinIcon className="size-3.5 text-muted-foreground" />
                        )}
                        <span>{activeDoc.pinned ? "取消置顶" : "置顶文档"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleStar(activeDoc)}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent cursor-pointer"
                      >
                        <StarIcon
                          className={cn(
                            "size-3.5",
                            activeDoc.starred
                              ? "fill-warning text-warning"
                              : "text-muted-foreground",
                          )}
                        />
                        <span>{activeDoc.starred ? "取消收藏" : "收藏文档"}</span>
                      </button>
                      {activeDoc.path && (
                        <button
                          type="button"
                          onClick={() => handleCopyPath(activeDoc.path!)}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent cursor-pointer"
                        >
                          <CopyIcon className="size-3.5 text-muted-foreground" />
                          <span>复制文档路径</span>
                        </button>
                      )}
                      {activeDoc.channelId && (
                        <button
                          type="button"
                          onClick={() => handleJumpToSource(activeDoc)}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent cursor-pointer"
                        >
                          <ExternalLinkIcon className="size-3.5 text-muted-foreground" />
                          <span>前往来源频道</span>
                        </button>
                      )}
                      {!activeDoc.deletedAt && (
                        <>
                          <div className="my-1 border-t border-border/60" />
                          <button
                            type="button"
                            onClick={() => void handleTrashDoc(activeDoc)}
                            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-destructive transition-colors hover:bg-destructive/10 cursor-pointer"
                          >
                            <Trash2Icon className="size-3.5" />
                            <span>移入回收站</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </PopoverPopup>
              </Popover>

              <AppRouteModalClose />
            </div>
          </header>

          <div ref={setDocBodyEl} className="relative flex min-h-0 flex-1 overflow-hidden">
            {/* Feishu floating left outline button when TOC is collapsed */}
            {!tocOpen && (
              <button
                type="button"
                aria-label="显示标题目录"
                data-testid="library-toc-toggle"
                onClick={() => setTocOpen(true)}
                className="absolute top-6 left-4 z-20 inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
              >
                <ListTreeIcon className="size-4" />
              </button>
            )}

            {/* Feishu floating right comment pill + yellow count badge when comments panel is closed */}
            {!commentsOpen && (
              <div className="absolute top-6 right-5 z-20 flex flex-col items-center gap-2.5">
                <button
                  type="button"
                  aria-label="展开评论"
                  data-testid="library-comments-toggle"
                  onClick={() => setCommentsOpen(true)}
                  className="inline-flex size-9 items-center justify-center rounded-xl border border-border/80 bg-card text-foreground shadow-sm transition-colors hover:bg-accent cursor-pointer"
                >
                  <MessageSquareTextIcon className="size-4" />
                </button>
                {openCommentCount > 0 && (
                  <button
                    type="button"
                    aria-label={`查看 ${openCommentCount} 条评论`}
                    onClick={() => setCommentsOpen(true)}
                    className="inline-flex min-w-6 items-center justify-center rounded-md px-1.5 py-0.5 text-2xs font-semibold text-foreground shadow-xs tabular-nums cursor-pointer"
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
                data-testid="library-toc-backdrop"
                onClick={() => setTocOpen(false)}
                className="absolute inset-0 z-20 bg-background/40 cursor-default"
              />
            )}

            {tocOpen && (
              <aside
                data-testid="library-toc-sidebar"
                data-floating={isCompactToc ? "true" : "false"}
                className={cn(
                  "flex flex-col",
                  isCompactToc
                    ? "absolute top-3 bottom-3 left-3 z-30 w-56 max-w-[calc(100%-24px)] rounded-xl border border-border/80 bg-popover/95 px-3 pt-3 pb-3 shadow-lg backdrop-blur-sm"
                    : "w-48 shrink-0 bg-background px-4 pt-6 pb-4",
                )}
              >
                <div className="mb-2 flex items-center justify-between px-1 text-muted-foreground">
                  {isCompactToc && (
                    <span className="text-2xs font-medium text-muted-foreground">目录</span>
                  )}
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
                  <div className="px-1 py-2 text-xs text-muted-foreground/60">
                    输入标题自动生成目录
                  </div>
                ) : (
                  <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
                    {headings.map((item) => {
                      const indentClass =
                        item.level <= 1
                          ? "pl-1"
                          : item.level === 2
                            ? "pl-3.5"
                            : item.level === 3
                              ? "pl-6"
                              : "pl-8";
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setActiveHeadingId(item.id);
                            const el = document.querySelector(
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
              {loadingDoc ? (
                <div className="flex h-64 items-center justify-center gap-2 text-sm text-muted-foreground">
                  <Loader2Icon className="size-4 animate-spin" />
                  <span>正在加载文档…</span>
                </div>
              ) : editorMode === "wysiwyg" ? (
                <div
                  className={cn(
                    "mx-auto pt-8 pb-8 transition-[max-width] duration-150",
                    docStyle.width === "wide" ? "max-w-5xl" : "max-w-3xl",
                  )}
                >
                  {/* Feishu-style Page Header (Title + Author + Modified Time) inside canvas */}
                  <div className="px-14 pb-4 max-md:px-7">
                    <h1 className="text-3xl font-semibold tracking-tight text-foreground">
                      {activeDoc.title || "请输入标题"}
                    </h1>
                    <div className="mt-2.5 flex items-center gap-2 text-xs text-muted-foreground">
                      <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary/15 text-2xs font-medium text-primary">
                        {(activeDoc.authorName ?? "我").slice(0, 1).toUpperCase()}
                      </span>
                      <span>{activeDoc.authorName ?? "我"}</span>
                      <span className="text-border">|</span>
                      <span>{formatShortTime(activeDoc.updatedAt)} 修改</span>
                      {activeDoc.sourceKind === "attachment" && (
                        <span className="ml-1 rounded bg-primary/10 px-1.5 py-0.5 text-2xs text-primary">
                          编辑后自动转存为资料库副本
                        </span>
                      )}
                    </div>
                  </div>
                  <LibraryMilkdownEditor
                    key={`${activeDoc.id}:${editorMountKey}`}
                    defaultValue={editorContent}
                    readOnly={!activeDoc.editable}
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
                    onSelectionTextChange={(text) => {
                      setSelectedQuote(text);
                    }}
                    onRequestComment={(quote, anchorTop) => {
                      setSelectedQuote(quote);
                      setDraftAnchorTop(typeof anchorTop === "number" ? anchorTop : null);
                      setCommentsOpen(true);
                    }}
                    onSave={() => void flushSave()}
                  />
                </div>
              ) : (
                <div className="mx-auto flex h-full max-w-4xl flex-col px-6 py-5">
                  <textarea
                    value={editorContent}
                    readOnly={!activeDoc.editable}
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
                    className="min-h-130 w-full flex-1 resize-none bg-transparent font-mono text-sm leading-relaxed text-foreground outline-none focus:outline-none"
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
                onClose={() => setCommentsOpen(false)}
                onAddComment={handleAddComment}
                onReplyComment={handleReplyComment}
                onResolveComment={handleResolveComment}
                onDeleteComment={handleDeleteComment}
                onSendToBot={handleSendCommentToBot}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden bg-background">
          {/* Left Navigation Rail */}
          <aside className="flex w-52 shrink-0 flex-col border-r border-border bg-sidebar/70 px-2.5 pt-3.5 pb-2.5 max-sm:hidden">
            <div className="mb-3.5 flex items-center justify-between px-2">
              <div className="flex items-center gap-2">
                <span className="flex size-6 items-center justify-center rounded-md bg-foreground text-background">
                  <BookOpenIcon className="size-3.5" />
                </span>
                <span className="text-sm font-semibold tracking-tight text-foreground">资料库</span>
              </div>
              <span className="text-2xs text-muted-foreground">Trima</span>
            </div>

            <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
              <NavButton
                active={section.kind === "recent"}
                icon={<ClockIcon className="size-3.5" />}
                label="最近"
                count={counts.recent}
                onClick={() => setSection({ kind: "recent" })}
              />
              <NavButton
                active={section.kind === "starred"}
                icon={<StarIcon className="size-3.5" />}
                label="收藏"
                count={counts.starred}
                onClick={() => setSection({ kind: "starred" })}
              />
              <NavButton
                active={section.kind === "channel_docs"}
                icon={<FileTextIcon className="size-3.5" />}
                label="频道文档"
                count={counts.channelDocs}
                onClick={() => setSection({ kind: "channel_docs" })}
              />
              <NavButton
                active={section.kind === "attachments"}
                icon={<PaperclipIcon className="size-3.5" />}
                label="附件与引用"
                count={counts.attachments}
                onClick={() => setSection({ kind: "attachments" })}
              />

              {pinnedDocs.length > 0 && (
                <div className="mt-4.5" data-testid="library-pinned-section">
                  <div className="mb-1 flex items-center justify-between px-2.5 text-2xs font-medium text-muted-foreground">
                    <span>置顶</span>
                    <span className="font-mono tabular-nums">{pinnedDocs.length}</span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {pinnedDocs.map((doc) => {
                      const { base } = splitFileName(doc.name);
                      const visual = getDocSourceVisual(doc.sourceKind);
                      return (
                        <div
                          key={doc.id}
                          className="group flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
                        >
                          <button
                            type="button"
                            onClick={() => void openDoc(doc.id)}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                          >
                            <span
                              className={cn("size-1.5 shrink-0 rounded-full", visual.dotClass)}
                            />
                            <span className="min-w-0 flex-1 truncate">{base}</span>
                          </button>
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <button
                                  type="button"
                                  aria-label="取消置顶"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void handleTogglePin(doc);
                                  }}
                                  className="inline-flex size-4.5 shrink-0 items-center justify-center rounded text-muted-foreground/70 opacity-0 transition-opacity hover:bg-background hover:text-foreground group-focus-within:opacity-100 group-hover:opacity-100 cursor-pointer"
                                >
                                  <PinOffIcon className="size-3" />
                                </button>
                              }
                            />
                            <TooltipPopup>取消置顶</TooltipPopup>
                          </Tooltip>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {channelsInDocs.length > 0 && (
                <div className="mt-4.5">
                  <div className="mb-1 px-2.5 text-2xs font-medium text-muted-foreground">
                    按频道
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {channelsInDocs.map((ch) => (
                      <NavButton
                        key={ch.id}
                        active={section.kind === "channel" && section.channelId === ch.id}
                        icon={<HashIcon className="size-3.5" />}
                        label={ch.name}
                        count={ch.count}
                        onClick={() =>
                          setSection({ kind: "channel", channelId: ch.id, channelName: ch.name })
                        }
                      />
                    ))}
                  </div>
                </div>
              )}

              {folders.length > 0 && (
                <div className="mt-4.5">
                  <div className="mb-1 px-2.5 text-2xs font-medium text-muted-foreground">分组</div>
                  <div className="flex flex-col gap-0.5">
                    {folders.map((folder) => (
                      <NavButton
                        key={folder}
                        active={section.kind === "folder" && section.folder === folder}
                        icon={<FolderIcon className="size-3.5" />}
                        label={folder}
                        onClick={() => setSection({ kind: "folder", folder })}
                      />
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-auto border-t border-border/70 pt-2.5">
                <NavButton
                  active={section.kind === "trash"}
                  icon={<Trash2Icon className="size-3.5" />}
                  label="回收站"
                  count={counts.trash}
                  onClick={() => setSection({ kind: "trash" })}
                />
              </div>
            </nav>
          </aside>

          {/* Right Main Content */}
          <div className="flex min-h-0 flex-1 flex-col bg-background">
            {/* Primary Top Header */}
            <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border/60 px-6">
              <div className="flex min-w-0 items-baseline gap-2">
                <h1 className="truncate text-lg font-semibold tracking-tight text-foreground">
                  {sectionTitle}
                </h1>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {visibleDocs.length}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <div className="relative hidden w-56 sm:block md:w-64">
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    ref={searchInputRef}
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="搜索标题、正文或路径…"
                    aria-label="搜索标题和正文"
                    className="h-8 w-full rounded-lg border border-border bg-sidebar/60 pr-10 pl-8 text-xs text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-ring focus:bg-background"
                  />
                  <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-border bg-background px-1 py-0.5 font-mono text-3xs leading-none text-muted-foreground">
                    ⌘K
                  </kbd>
                </div>

                {section.kind !== "trash" && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      data-testid="library-import-doc-btn"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <UploadIcon className="size-3.5" />
                      <span>导入</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="default"
                      data-testid="library-create-doc-btn"
                      onClick={() => void handleCreateDoc()}
                    >
                      <PlusIcon className="size-3.5" />
                      <span>新建文档</span>
                    </Button>
                  </>
                )}

                <AppRouteModalClose />
              </div>
            </header>

            {/* Secondary Filter & View Subbar */}
            <div className="flex h-11 shrink-0 items-center justify-between gap-4 border-b border-border/60 px-6">
              {section.kind === "trash" ? (
                <span className="text-xs text-muted-foreground">
                  移入回收站的文档可随时恢复或永久删除
                </span>
              ) : (
                <div className="flex h-full items-center gap-5">
                  {(
                    [
                      { id: "all", label: "全部" },
                      { id: "agent", label: "Agent 生成" },
                      { id: "mine", label: "我创建的" },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setScope(tab.id)}
                      className={cn(
                        "relative flex h-full items-center text-xs transition-colors cursor-pointer",
                        scope === tab.id
                          ? "font-medium text-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span>{tab.label}</span>
                      {scope === tab.id && (
                        <span className="absolute right-0 bottom-0 left-0 h-0.5 rounded-t bg-foreground" />
                      )}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex shrink-0 items-center gap-2">
                <select
                  value={sortMode}
                  onChange={(event) => setSortMode(event.target.value as SortMode)}
                  aria-label="排序方式"
                  className="h-7 cursor-pointer rounded-md border border-transparent bg-transparent px-2 text-xs text-muted-foreground outline-none transition-colors hover:bg-muted/60 hover:text-foreground"
                >
                  <option value="updated">最近更新</option>
                  <option value="title">按名称</option>
                  <option value="size">按大小</option>
                </select>

                <div className="inline-flex items-center rounded-lg border border-border bg-muted/50 p-0.5">
                  <button
                    type="button"
                    aria-label="列表视图"
                    onClick={() => setViewMode("list")}
                    className={cn(
                      "inline-flex size-6 items-center justify-center rounded-md transition-colors cursor-pointer",
                      viewMode === "list"
                        ? "bg-background text-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <ListIcon className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="卡片视图"
                    onClick={() => setViewMode("grid")}
                    className={cn(
                      "inline-flex size-6 items-center justify-center rounded-md transition-colors cursor-pointer",
                      viewMode === "grid"
                        ? "bg-background text-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <LayoutGridIcon className="size-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-8">
              {/* Document List / Grid */}
              {loadingList && docs.length === 0 ? (
                <div className="flex h-52 items-center justify-center gap-2 text-sm text-muted-foreground">
                  <Loader2Icon className="size-4 animate-spin" />
                  <span>正在汇总资料库文档…</span>
                </div>
              ) : visibleDocs.length === 0 ? (
                <div className="flex h-64 flex-col items-center justify-center gap-2 text-center">
                  <span className="mb-1 flex size-11 items-center justify-center rounded-xl bg-muted text-muted-foreground/70">
                    <FileTextIcon className="size-5" />
                  </span>
                  <div className="text-sm font-medium text-foreground">
                    {section.kind === "trash"
                      ? "回收站是空的"
                      : debouncedQuery
                        ? `没有找到包含「${debouncedQuery}」的文档`
                        : "这里还没有 Markdown 文档"}
                  </div>
                  <div className="max-w-sm text-xs leading-relaxed text-muted-foreground">
                    {section.kind === "trash"
                      ? "移入回收站的文档可以在这里随时恢复"
                      : "Agent 写入频道文档或导入的 .md 文件会自动汇总到这里，也可以点击右上角直接新建"}
                  </div>
                </div>
              ) : viewMode === "list" ? (
                <div>
                  <div className="sticky top-0 z-10 grid grid-cols-[minmax(220px,1fr)_104px] items-center gap-3.5 border-b border-border/60 bg-background px-3 pt-3.5 pb-2 text-2xs font-medium text-muted-foreground sm:grid-cols-[minmax(240px,1fr)_128px_104px] md:grid-cols-[minmax(260px,1fr)_136px_112px_76px_108px]">
                    <div>名称</div>
                    <div className="hidden sm:block">来源</div>
                    <div className="hidden md:block">作者</div>
                    <div className="hidden text-right md:block">大小</div>
                    <div className="text-right">更新</div>
                  </div>
                  <div className="flex flex-col">
                    {visibleDocs.map((doc) => {
                      const { base, ext } = splitFileName(doc.name);
                      const visual = getDocSourceVisual(doc.sourceKind);
                      const shortPath = displayShortPath(doc);
                      const authorLabel = doc.authorName ?? "我";
                      return (
                        <div
                          key={doc.id}
                          className="group grid grid-cols-[minmax(220px,1fr)_104px] items-center gap-3.5 border-b border-border/50 px-3 py-3 transition-colors hover:bg-muted/45 sm:grid-cols-[minmax(240px,1fr)_128px_104px] md:grid-cols-[minmax(260px,1fr)_136px_112px_76px_108px]"
                        >
                          <button
                            type="button"
                            onClick={() => void openDoc(doc.id)}
                            className="flex min-w-0 items-start gap-3 text-left cursor-pointer"
                          >
                            <span
                              className={cn(
                                "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md",
                                visual.glyphClass,
                              )}
                            >
                              {doc.sourceKind === "workspace_file" ? (
                                <Code2Icon className="size-3.5" />
                              ) : doc.sourceKind === "attachment" ? (
                                <PaperclipIcon className="size-3.5" />
                              ) : (
                                <FileTextIcon className="size-3.5" />
                              )}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span className="truncate text-sm font-medium text-foreground">
                                  {base}
                                </span>
                                {ext && (
                                  <span className="shrink-0 font-mono text-2xs font-normal text-muted-foreground">
                                    {ext}
                                  </span>
                                )}
                                {doc.pinned && !doc.deletedAt && (
                                  <PinIcon className="size-3 shrink-0 rotate-45 text-foreground/70" />
                                )}
                                {doc.starred && !doc.deletedAt && (
                                  <StarIcon className="size-3 shrink-0 fill-warning text-warning" />
                                )}
                              </div>
                              {(shortPath || doc.excerpt) && (
                                <div className="mt-0.5 flex min-w-0 items-center gap-1.5 truncate text-xs text-muted-foreground">
                                  {shortPath && (
                                    <span className="shrink-0 rounded bg-muted px-1.5 py-px font-mono text-2xs text-foreground/70">
                                      {shortPath}
                                    </span>
                                  )}
                                  {doc.excerpt && (
                                    <span className="truncate text-muted-foreground/85">
                                      {doc.excerpt}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </button>

                          <div className="hidden min-w-0 sm:block">
                            <span className="inline-flex max-w-full items-center gap-1.5 text-xs text-muted-foreground">
                              <span
                                className={cn("size-1.5 shrink-0 rounded-full", visual.dotClass)}
                              />
                              <span className="truncate">{sourceBadgeLabel(doc)}</span>
                            </span>
                          </div>

                          <div className="hidden min-w-0 items-center gap-1.5 text-xs text-muted-foreground md:flex">
                            <span
                              className={cn(
                                "flex size-5 shrink-0 items-center justify-center rounded-full text-3xs font-semibold",
                                getAuthorAvatarClass(doc),
                              )}
                            >
                              {authorMonogram(authorLabel)}
                            </span>
                            <span className="truncate">{authorLabel}</span>
                          </div>

                          <div className="hidden text-right font-mono text-2xs tabular-nums text-muted-foreground md:block">
                            {formatBytes(doc.sizeBytes)}
                          </div>

                          {/* Zero-jump trailing slot: time crossfades with hover actions */}
                          <div className="relative flex h-7 items-center justify-end">
                            <span className="font-mono text-2xs tabular-nums text-muted-foreground transition-opacity group-focus-within:opacity-0 group-hover:opacity-0">
                              {formatShortTime(doc.updatedAt)}
                            </span>
                            <div className="pointer-events-none absolute top-1/2 right-0 flex -translate-y-1/2 items-center gap-0.5 opacity-0 transition-opacity group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100">
                              {doc.deletedAt ? (
                                <>
                                  <Tooltip>
                                    <TooltipTrigger
                                      render={
                                        <Button
                                          size="icon-sm"
                                          variant="ghost"
                                          aria-label="恢复文档"
                                          onClick={() => void handleRestoreDoc(doc)}
                                        >
                                          <RotateCcwIcon className="size-3.5" />
                                        </Button>
                                      }
                                    />
                                    <TooltipPopup>恢复</TooltipPopup>
                                  </Tooltip>
                                  {doc.id.startsWith("trash:") && (
                                    <Tooltip>
                                      <TooltipTrigger
                                        render={
                                          <Button
                                            size="icon-sm"
                                            variant="ghost"
                                            aria-label="永久删除"
                                            onClick={() => void handleDeletePermanently(doc)}
                                          >
                                            <Trash2Icon className="size-3.5 text-destructive" />
                                          </Button>
                                        }
                                      />
                                      <TooltipPopup>永久删除</TooltipPopup>
                                    </Tooltip>
                                  )}
                                </>
                              ) : (
                                <>
                                  <Tooltip>
                                    <TooltipTrigger
                                      render={
                                        <Button
                                          size="icon-sm"
                                          variant="ghost"
                                          aria-label={doc.pinned ? "取消置顶" : "置顶"}
                                          onClick={() => void handleTogglePin(doc)}
                                        >
                                          <PinIcon
                                            className={cn(
                                              "size-3.5",
                                              doc.pinned && "rotate-45 text-foreground",
                                            )}
                                          />
                                        </Button>
                                      }
                                    />
                                    <TooltipPopup>{doc.pinned ? "取消置顶" : "置顶"}</TooltipPopup>
                                  </Tooltip>
                                  <Tooltip>
                                    <TooltipTrigger
                                      render={
                                        <Button
                                          size="icon-sm"
                                          variant="ghost"
                                          aria-label={doc.starred ? "取消收藏" : "收藏"}
                                          onClick={() => void handleToggleStar(doc)}
                                        >
                                          <StarIcon
                                            className={cn(
                                              "size-3.5",
                                              doc.starred && "fill-warning text-warning",
                                            )}
                                          />
                                        </Button>
                                      }
                                    />
                                    <TooltipPopup>{doc.starred ? "取消收藏" : "收藏"}</TooltipPopup>
                                  </Tooltip>
                                  {doc.channelId && (
                                    <Tooltip>
                                      <TooltipTrigger
                                        render={
                                          <Button
                                            size="icon-sm"
                                            variant="ghost"
                                            aria-label="前往来源频道"
                                            onClick={() => handleJumpToSource(doc)}
                                          >
                                            <ExternalLinkIcon className="size-3.5" />
                                          </Button>
                                        }
                                      />
                                      <TooltipPopup>前往来源频道</TooltipPopup>
                                    </Tooltip>
                                  )}
                                  <Tooltip>
                                    <TooltipTrigger
                                      render={
                                        <Button
                                          size="icon-sm"
                                          variant="ghost"
                                          aria-label="移入回收站"
                                          onClick={() => void handleTrashDoc(doc)}
                                        >
                                          <Trash2Icon className="size-3.5" />
                                        </Button>
                                      }
                                    />
                                    <TooltipPopup>移入回收站</TooltipPopup>
                                  </Tooltip>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3.5 pt-4 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleDocs.map((doc) => {
                    const { base, ext } = splitFileName(doc.name);
                    const visual = getDocSourceVisual(doc.sourceKind);
                    const shortPath = displayShortPath(doc);
                    const authorLabel = doc.authorName ?? "我";
                    return (
                      <div
                        key={doc.id}
                        className="group flex flex-col overflow-hidden rounded-xl border border-border bg-card transition-all hover:border-foreground/25 hover:shadow-sm"
                      >
                        <button
                          type="button"
                          onClick={() => void openDoc(doc.id)}
                          className="flex flex-1 flex-col text-left cursor-pointer"
                        >
                          <div className="relative h-24 overflow-hidden border-b border-border/50 bg-muted/35 px-3.5 pt-3 pb-2">
                            <div className="truncate text-2xs font-semibold text-foreground/85">
                              {doc.title || base}
                            </div>
                            <div className="mt-1 line-clamp-3 text-2xs leading-relaxed text-muted-foreground">
                              {shortPath ? `${shortPath}: ` : ""}
                              {doc.excerpt || "点击打开编辑 Markdown 正文…"}
                            </div>
                            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-muted/60 to-transparent" />
                          </div>

                          <div className="flex flex-1 flex-col gap-2 px-3.5 pt-3 pb-2.5">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={cn("size-1.5 shrink-0 rounded-full", visual.dotClass)}
                              />
                              <span className="truncate text-sm font-medium text-foreground">
                                {base}
                              </span>
                              {ext && (
                                <span className="shrink-0 font-mono text-2xs text-muted-foreground">
                                  {ext}
                                </span>
                              )}
                              {doc.pinned && !doc.deletedAt && (
                                <PinIcon className="size-3 shrink-0 rotate-45 text-foreground/70" />
                              )}
                              {doc.starred && !doc.deletedAt && (
                                <StarIcon className="ml-auto size-3 shrink-0 fill-warning text-warning" />
                              )}
                            </div>

                            <div className="flex items-center justify-between text-2xs text-muted-foreground">
                              <span className="truncate">{sourceBadgeLabel(doc)}</span>
                              <span className="shrink-0 font-mono tabular-nums">
                                {formatBytes(doc.sizeBytes)}
                              </span>
                            </div>
                          </div>
                        </button>

                        <div className="flex items-center justify-between border-t border-border/50 px-3.5 py-2 text-xs text-muted-foreground">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              className={cn(
                                "flex size-4.5 shrink-0 items-center justify-center rounded-full text-3xs font-semibold",
                                getAuthorAvatarClass(doc),
                              )}
                            >
                              {authorMonogram(authorLabel)}
                            </span>
                            <span className="truncate">{authorLabel}</span>
                          </div>

                          <div className="flex items-center gap-0.5">
                            <span className="mr-1 font-mono text-2xs tabular-nums text-muted-foreground group-hover:hidden">
                              {formatShortTime(doc.updatedAt)}
                            </span>
                            <div className="hidden items-center gap-0.5 group-hover:flex">
                              {!doc.deletedAt ? (
                                <>
                                  <Button
                                    size="icon-sm"
                                    variant="ghost"
                                    aria-label={doc.pinned ? "取消置顶" : "置顶"}
                                    onClick={() => void handleTogglePin(doc)}
                                  >
                                    <PinIcon
                                      className={cn(
                                        "size-3.5",
                                        doc.pinned && "rotate-45 text-foreground",
                                      )}
                                    />
                                  </Button>
                                  <Button
                                    size="icon-sm"
                                    variant="ghost"
                                    aria-label={doc.starred ? "取消收藏" : "收藏"}
                                    onClick={() => void handleToggleStar(doc)}
                                  >
                                    <StarIcon
                                      className={cn(
                                        "size-3.5",
                                        doc.starred && "fill-warning text-warning",
                                      )}
                                    />
                                  </Button>
                                  <Button
                                    size="icon-sm"
                                    variant="ghost"
                                    aria-label="移入回收站"
                                    onClick={() => void handleTrashDoc(doc)}
                                  >
                                    <Trash2Icon className="size-3.5" />
                                  </Button>
                                </>
                              ) : (
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  aria-label="恢复"
                                  onClick={() => void handleRestoreDoc(doc)}
                                >
                                  <RotateCcwIcon className="size-3.5" />
                                </Button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </AppRouteModal>
  );
}

function NavButton(props: {
  readonly active: boolean;
  readonly icon: React.ReactNode;
  readonly label: string;
  readonly count?: number;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer",
        props.active
          ? "bg-background font-medium text-foreground shadow-2xs ring-1 ring-border/70"
          : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
      )}
    >
      <span
        className={cn("shrink-0", props.active ? "text-foreground" : "text-muted-foreground/80")}
      >
        {props.icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{props.label}</span>
      {props.count !== undefined && props.count > 0 && (
        <span
          className={cn(
            "shrink-0 font-mono text-2xs tabular-nums",
            props.active ? "text-muted-foreground" : "text-muted-foreground/75",
          )}
        >
          {props.count}
        </span>
      )}
    </button>
  );
}
