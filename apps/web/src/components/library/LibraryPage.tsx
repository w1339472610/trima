import {
  type BotLibraryComment,
  type BotLibraryDoc,
  TrimmedNonEmptyString,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  BookOpenIcon,
  CheckIcon,
  ClockIcon,
  Code2Icon,
  CopyIcon,
  ExternalLinkIcon,
  EyeIcon,
  FilePlus2Icon,
  FileTextIcon,
  FolderIcon,
  HashIcon,
  LayoutGridIcon,
  ListIcon,
  ListTreeIcon,
  Loader2Icon,
  MessageSquareTextIcon,
  PaperclipIcon,
  PlusIcon,
  RotateCcwIcon,
  SaveIcon,
  SearchIcon,
  StarIcon,
  Trash2Icon,
  TypeIcon,
  UploadIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent } from "react";

import { formatBytes } from "~/lib/formatBytes";
import { cn } from "~/lib/utils";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { AppRouteModal, AppRouteModalClose } from "../AppRouteModal";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { toastManager } from "../ui/toast";
import {
  LibraryBlockNoteEditor,
  type LibraryDocFontSize,
  type LibraryDocTheme,
  type LibraryHeadingItem,
} from "./LibraryBlockNoteEditor";
import { LibraryCommentsPanel } from "./LibraryCommentsPanel";

type LibraryDocWidth = "standard" | "wide";

const DOC_STYLE_STORAGE_KEY = "trima:library:doc-style:v1";

interface LibraryDocStylePref {
  readonly theme: LibraryDocTheme;
  readonly fontSize: LibraryDocFontSize;
  readonly width: LibraryDocWidth;
}

const DEFAULT_DOC_STYLE: LibraryDocStylePref = {
  theme: "default",
  fontSize: "md",
  width: "standard",
};

function readStoredDocStyle(): LibraryDocStylePref {
  try {
    const raw = localStorage.getItem(DOC_STYLE_STORAGE_KEY);
    if (!raw) return DEFAULT_DOC_STYLE;
    const parsed = JSON.parse(raw) as Partial<LibraryDocStylePref>;
    const theme: LibraryDocTheme =
      parsed.theme === "feishu" || parsed.theme === "serif" || parsed.theme === "tech"
        ? parsed.theme
        : "default";
    const fontSize: LibraryDocFontSize =
      parsed.fontSize === "sm" || parsed.fontSize === "lg" ? parsed.fontSize : "md";
    const width: LibraryDocWidth = parsed.width === "wide" ? "wide" : "standard";
    return { theme, fontSize, width };
  } catch {
    return DEFAULT_DOC_STYLE;
  }
}

const DOC_THEME_OPTIONS: ReadonlyArray<{
  readonly id: LibraryDocTheme;
  readonly label: string;
  readonly desc: string;
}> = [
  { id: "default", label: "默认现代", desc: "Notion 极简无衬线" },
  { id: "feishu", label: "飞书文档", desc: "柔和引用卡片与斑马纹表格" },
  { id: "serif", label: "衬线纸感", desc: "宋体衬线与温润阅读底色" },
  { id: "tech", label: "技术文档", desc: "等宽标题前缀与醒目代码" },
];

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
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  // Active document editor state
  const [activeDoc, setActiveDoc] = useState<BotLibraryDoc | null>(null);
  const [editorTitle, setEditorTitle] = useState("");
  const [editorContent, setEditorContent] = useState("");
  const [editorMode, setEditorMode] = useState<EditorMode>("wysiwyg");
  const [editorMountKey, setEditorMountKey] = useState(0);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [tocOpen, setTocOpen] = useState(true);
  const [headings, setHeadings] = useState<ReadonlyArray<LibraryHeadingItem>>([]);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<ReadonlyArray<BotLibraryComment>>([]);
  const [selectedQuote, setSelectedQuote] = useState("");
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

  const visibleDocs = (() => {
    if (section.kind === "trash") return trashedDocs;
    let list = activeDocs;
    if (scope === "agent") {
      list = list.filter(isAgentDoc);
    } else if (scope === "mine") {
      list = list.filter((d) => !isAgentDoc(d));
    }
    switch (section.kind) {
      case "starred":
        return list.filter((d) => d.starred);
      case "channel_docs":
        return list.filter((d) => d.sourceKind === "channel_doc");
      case "attachments":
        return list.filter(
          (d) => d.sourceKind === "attachment" || d.sourceKind === "workspace_file",
        );
      case "channel":
        return list.filter((d) => d.channelId === section.channelId);
      case "folder":
        return list.filter((d) => d.folder === section.folder);
      default:
        return list;
    }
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
        return "聊天附件与引用";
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
          <header className="flex h-13 shrink-0 items-center gap-2 border-b border-border px-4">
            <Button size="sm" variant="ghost-muted" onClick={() => void handleBackToList()}>
              <ArrowLeftIcon className="size-4" />
              <span>资料库</span>
            </Button>

            <span className="h-4 w-px bg-border" />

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
              className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-foreground outline-none focus:outline-none focus-visible:outline-none focus-visible:ring-0"
            />

            <div className="flex shrink-0 items-center gap-1.5">
              <span className="hidden items-center gap-1 rounded-full bg-muted/70 px-2.5 py-0.5 text-xs text-muted-foreground sm:inline-flex">
                {saveState === "saving" ? (
                  <>
                    <Loader2Icon className="size-3 animate-spin" />
                    <span>保存中…</span>
                  </>
                ) : saveState === "dirty" ? (
                  <span>待保存</span>
                ) : saveState === "error" ? (
                  <span className="text-destructive">保存失败</span>
                ) : (
                  <>
                    <CheckIcon className="size-3 text-success" />
                    <span>已保存</span>
                  </>
                )}
              </span>

              <Popover>
                <PopoverTrigger
                  render={
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="文档样式"
                      data-testid="library-style-trigger"
                    >
                      <TypeIcon className="size-3.5" />
                      <span>Aa</span>
                    </Button>
                  }
                />
                <PopoverPopup align="end" sideOffset={6} className="w-72">
                  <div className="flex flex-col gap-3">
                    <div>
                      <div className="mb-1.5 text-2xs font-medium text-muted-foreground">
                        排版风格
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {DOC_THEME_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            data-testid={`library-theme-${opt.id}`}
                            onClick={() => updateDocStyle({ theme: opt.id })}
                            className={cn(
                              "flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer",
                              docStyle.theme === opt.id
                                ? "border-primary bg-primary/10 text-foreground"
                                : "border-border bg-background text-foreground/80 hover:bg-accent/60",
                            )}
                          >
                            <span className="text-xs font-medium">{opt.label}</span>
                            <span className="mt-0.5 text-2xs text-muted-foreground">
                              {opt.desc}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>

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

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-2xs font-medium text-muted-foreground">版心宽度</span>
                      <div className="inline-flex rounded-lg bg-muted/70 p-0.5 text-xs">
                        {(
                          [
                            { id: "standard", label: "标准" },
                            { id: "wide", label: "宽屏" },
                          ] as const
                        ).map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() => updateDocStyle({ width: w.id })}
                            className={cn(
                              "rounded-md px-2.5 py-0.5 transition-colors cursor-pointer",
                              docStyle.width === w.id
                                ? "bg-background font-medium text-foreground shadow-2xs"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {w.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </PopoverPopup>
              </Popover>

              <Button
                size="icon-sm"
                variant={tocOpen ? "secondary" : "ghost"}
                aria-label={tocOpen ? "隐藏标题目录" : "显示标题目录"}
                title={tocOpen ? "隐藏标题目录" : "显示标题目录"}
                data-testid="library-toc-toggle"
                onClick={() => setTocOpen((prev) => !prev)}
              >
                <ListTreeIcon className="size-4" />
              </Button>

              <Button
                size="sm"
                variant={commentsOpen ? "secondary" : "ghost"}
                aria-label="文档评论"
                data-testid="library-comments-toggle"
                onClick={() => setCommentsOpen((prev) => !prev)}
              >
                <MessageSquareTextIcon className="size-4" />
                <span>{openCommentCount > 0 ? `评论 ${openCommentCount}` : "评论"}</span>
              </Button>

              <div className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    if (editorMode !== "wysiwyg") {
                      setEditorMode("wysiwyg");
                      setEditorMountKey((k) => k + 1);
                    }
                  }}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors cursor-pointer",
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
                    "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors cursor-pointer",
                    editorMode === "source"
                      ? "bg-background font-medium text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Code2Icon className="size-3.5" />
                  <span>源码</span>
                </button>
              </div>

              {activeDoc.editable && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="立即保存"
                  title="保存 (⌘S)"
                  onClick={() => void flushSave()}
                >
                  <SaveIcon className="size-4" />
                </Button>
              )}

              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={activeDoc.starred ? "取消收藏" : "收藏"}
                title={activeDoc.starred ? "取消收藏" : "收藏"}
                onClick={() => void handleToggleStar(activeDoc)}
              >
                <StarIcon
                  className={cn("size-4", activeDoc.starred && "fill-warning text-warning")}
                />
              </Button>

              {activeDoc.path && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="复制本地路径"
                  title={`复制路径：${activeDoc.path}`}
                  onClick={() => handleCopyPath(activeDoc.path!)}
                >
                  <CopyIcon className="size-4" />
                </Button>
              )}

              {activeDoc.channelId && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="前往来源频道"
                  title={`前往来源：${activeDoc.channelName ?? activeDoc.channelId}`}
                  onClick={() => handleJumpToSource(activeDoc)}
                >
                  <ExternalLinkIcon className="size-4" />
                </Button>
              )}

              {!activeDoc.deletedAt && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="移入回收站"
                  title="移入回收站"
                  onClick={() => void handleTrashDoc(activeDoc)}
                >
                  <Trash2Icon className="size-4 text-muted-foreground hover:text-destructive" />
                </Button>
              )}

              <AppRouteModalClose />
            </div>
          </header>

          <div className="flex items-center justify-between border-b border-border/60 bg-muted/20 px-6 py-1.5 text-xs text-muted-foreground">
            <div className="flex items-center gap-2 truncate">
              <span>{sourceBadgeLabel(activeDoc)}</span>
              <span>·</span>
              <span>{activeDoc.authorName ?? "我"}</span>
              <span>·</span>
              <span>{formatBytes(activeDoc.sizeBytes)}</span>
              {activeDoc.sourceKind === "attachment" && (
                <span className="rounded bg-primary/10 px-1.5 py-0.5 text-2xs text-primary">
                  编辑后将自动转存为资料库副本，原聊天附件不受影响
                </span>
              )}
            </div>
            <span className="shrink-0">更新于 {formatShortTime(activeDoc.updatedAt)}</span>
          </div>

          <div className="flex min-h-0 flex-1 overflow-hidden">
            {tocOpen && (
              <aside
                data-testid="library-toc-sidebar"
                className="flex w-52 shrink-0 flex-col border-r border-border/70 bg-sidebar/40 px-3 py-3 max-md:hidden"
              >
                <div className="mb-2 flex items-center justify-between px-1.5 text-2xs font-medium text-muted-foreground">
                  <span>目录</span>
                  {headings.length > 0 && <span className="tabular-nums">{headings.length}</span>}
                </div>
                {headings.length === 0 ? (
                  <div className="px-1.5 py-2 text-xs text-muted-foreground/75">
                    输入标题（# 或 /h1）后将自动生成目录
                  </div>
                ) : (
                  <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
                    {headings.map((item) => {
                      const indentClass =
                        item.level <= 1
                          ? "pl-1.5 font-medium"
                          : item.level === 2
                            ? "pl-3.5"
                            : item.level === 3
                              ? "pl-5.5 text-muted-foreground"
                              : "pl-7.5 text-muted-foreground";
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setActiveHeadingId(item.id);
                            const el = document.querySelector(
                              `[data-blocknote-root] [data-id="${CSS.escape(item.id)}"]`,
                            );
                            el?.scrollIntoView({ behavior: "smooth", block: "start" });
                          }}
                          className={cn(
                            "w-full truncate rounded-md py-1 pr-2 text-left text-xs transition-colors cursor-pointer",
                            indentClass,
                            activeHeadingId === item.id
                              ? "bg-accent font-medium text-foreground"
                              : "text-foreground/80 hover:bg-accent/60 hover:text-foreground",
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
                    "mx-auto py-4 transition-[max-width] duration-150",
                    docStyle.width === "wide" ? "max-w-5xl" : "max-w-3xl",
                  )}
                >
                  <LibraryBlockNoteEditor
                    key={`${activeDoc.id}:${editorMountKey}`}
                    defaultValue={editorContent}
                    readOnly={!activeDoc.editable}
                    docTheme={docStyle.theme}
                    docFontSize={docStyle.fontSize}
                    onChange={(nextMarkdown) => {
                      contentRef.current = nextMarkdown;
                      setEditorContent(nextMarkdown);
                      scheduleAutoSave();
                    }}
                    onHeadingsChange={setHeadings}
                    onSelectionTextChange={(text) => {
                      setSelectedQuote(text);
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
                onClearQuote={() => setSelectedQuote("")}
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
          <aside className="flex w-56 shrink-0 flex-col border-r border-border bg-sidebar/60 p-3 max-sm:hidden">
            <div className="mb-3 flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <BookOpenIcon className="size-4 text-foreground" />
                <span className="text-sm font-semibold text-foreground">资料库</span>
              </div>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="新建文档"
                title="新建文档"
                onClick={() => void handleCreateDoc()}
              >
                <PlusIcon className="size-4" />
              </Button>
            </div>

            {/* Scope Filter Tabs */}
            <div className="mb-3 grid grid-cols-3 rounded-lg bg-muted/70 p-0.5 text-xs">
              {(
                [
                  { id: "all", label: "全部" },
                  { id: "agent", label: "Agent" },
                  { id: "mine", label: "我创建的" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScope(tab.id)}
                  className={cn(
                    "rounded-md py-1 text-center transition-colors cursor-pointer",
                    scope === tab.id
                      ? "bg-background font-medium text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto text-sm">
              <NavButton
                active={section.kind === "recent"}
                icon={<ClockIcon className="size-4" />}
                label="最近"
                count={counts.recent}
                onClick={() => setSection({ kind: "recent" })}
              />
              <NavButton
                active={section.kind === "starred"}
                icon={<StarIcon className="size-4" />}
                label="收藏"
                count={counts.starred}
                onClick={() => setSection({ kind: "starred" })}
              />
              <NavButton
                active={section.kind === "channel_docs"}
                icon={<FileTextIcon className="size-4" />}
                label="频道文档"
                count={counts.channelDocs}
                onClick={() => setSection({ kind: "channel_docs" })}
              />
              <NavButton
                active={section.kind === "attachments"}
                icon={<PaperclipIcon className="size-4" />}
                label="聊天附件与引用"
                count={counts.attachments}
                onClick={() => setSection({ kind: "attachments" })}
              />

              {channelsInDocs.length > 0 && (
                <div className="mt-4">
                  <div className="mb-1 px-2 text-2xs font-medium text-muted-foreground">按频道</div>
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
              )}

              {folders.length > 0 && (
                <div className="mt-4">
                  <div className="mb-1 px-2 text-2xs font-medium text-muted-foreground">分组</div>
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
              )}

              <div className="mt-auto pt-3 border-t border-border/60">
                <NavButton
                  active={section.kind === "trash"}
                  icon={<Trash2Icon className="size-4" />}
                  label="回收站"
                  count={counts.trash}
                  onClick={() => setSection({ kind: "trash" })}
                />
              </div>
            </nav>
          </aside>

          {/* Right Main Content */}
          <div className="flex min-h-0 flex-1 flex-col">
            <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border px-5">
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="truncate text-base font-semibold text-foreground">{sectionTitle}</h1>
                <span className="text-xs text-muted-foreground">({visibleDocs.length})</span>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative w-56 sm:w-64">
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="搜索标题和正文…"
                    aria-label="搜索标题和正文"
                    className="h-8 w-full rounded-lg border border-border bg-muted/40 pr-3 pl-8 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-ring focus:bg-background"
                  />
                </div>

                <Button
                  size="icon-sm"
                  variant={tocOpen ? "secondary" : "ghost"}
                  aria-label={tocOpen ? "隐藏标题目录" : "显示标题目录"}
                  title={tocOpen ? "隐藏标题目录" : "显示标题目录"}
                  data-testid="library-toc-toggle"
                  onClick={() => setTocOpen((prev) => !prev)}
                >
                  <ListTreeIcon className="size-4" />
                </Button>

                <div className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5">
                  <button
                    type="button"
                    aria-label="列表视图"
                    onClick={() => setViewMode("list")}
                    className={cn(
                      "inline-flex size-6.5 items-center justify-center rounded-md cursor-pointer",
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
                      "inline-flex size-6.5 items-center justify-center rounded-md cursor-pointer",
                      viewMode === "grid"
                        ? "bg-background text-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <LayoutGridIcon className="size-3.5" />
                  </button>
                </div>

                <AppRouteModalClose />
              </div>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              {/* Quick Action Cards */}
              {section.kind !== "trash" && (
                <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    data-testid="library-create-doc-btn"
                    onClick={() => void handleCreateDoc()}
                    className="group flex items-center gap-3.5 rounded-xl border border-border bg-card/60 px-4 py-3.5 text-left transition-colors hover:border-ring/50 hover:bg-accent/50 cursor-pointer"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <FilePlus2Icon className="size-4.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-foreground">新建 Markdown 文档</div>
                      <div className="text-xs text-muted-foreground">
                        写方案、纪要和说明，支持所见即所得与源码编辑
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid="library-import-doc-btn"
                    onClick={() => fileInputRef.current?.click()}
                    className="group flex items-center gap-3.5 rounded-xl border border-border bg-card/60 px-4 py-3.5 text-left transition-colors hover:border-ring/50 hover:bg-accent/50 cursor-pointer"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-warning/15 text-warning">
                      <UploadIcon className="size-4.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-foreground">导入本地 .md 文件</div>
                      <div className="text-xs text-muted-foreground">
                        从本机添加到资料库，Agent 可直接通过 @文档 引用
                      </div>
                    </div>
                  </button>
                </div>
              )}

              {/* Document List / Grid */}
              {loadingList && docs.length === 0 ? (
                <div className="flex h-48 items-center justify-center gap-2 text-sm text-muted-foreground">
                  <Loader2Icon className="size-4 animate-spin" />
                  <span>正在汇总资料库文档…</span>
                </div>
              ) : visibleDocs.length === 0 ? (
                <div className="flex h-52 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border/80 text-center">
                  <FileTextIcon className="size-7 text-muted-foreground/50" />
                  <div className="text-sm font-medium text-foreground">
                    {section.kind === "trash"
                      ? "回收站是空的"
                      : debouncedQuery
                        ? `没有找到包含「${debouncedQuery}」的文档`
                        : "这里还没有 Markdown 文档"}
                  </div>
                  <div className="max-w-sm text-xs text-muted-foreground">
                    {section.kind === "trash"
                      ? "移入回收站的文档可以在这里随时恢复"
                      : "Agent 写入频道文档空间或上传到 Trima 的 .md 文档会自动汇总到这里，你也可以随时新建"}
                  </div>
                </div>
              ) : viewMode === "list" ? (
                <div className="flex flex-col divide-y divide-border/50">
                  {visibleDocs.map((doc) => (
                    <div
                      key={doc.id}
                      className="group flex items-center gap-3 rounded-lg px-2.5 py-2.5 transition-colors hover:bg-accent/60"
                    >
                      <button
                        type="button"
                        onClick={() => void openDoc(doc.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                      >
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                          <FileTextIcon className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium text-foreground">
                              {doc.name}
                            </span>
                            {doc.starred && !doc.deletedAt && (
                              <StarIcon className="size-3 shrink-0 fill-warning text-warning" />
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                            <span className="truncate">{sourceBadgeLabel(doc)}</span>
                            <span>·</span>
                            <span className="shrink-0">{formatBytes(doc.sizeBytes)}</span>
                            {doc.excerpt && (
                              <>
                                <span>·</span>
                                <span className="truncate text-muted-foreground/80">
                                  {doc.excerpt}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="hidden w-24 shrink-0 truncate text-right text-xs text-muted-foreground md:block">
                        {doc.authorName ?? "我"}
                      </div>
                      <div className="hidden w-24 shrink-0 text-right text-xs text-muted-foreground sm:block">
                        {formatShortTime(doc.updatedAt)}
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                        {doc.deletedAt ? (
                          <>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label="恢复文档"
                              title="恢复"
                              onClick={() => void handleRestoreDoc(doc)}
                            >
                              <RotateCcwIcon className="size-3.5" />
                            </Button>
                            {doc.id.startsWith("trash:") && (
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label="永久删除"
                                title="永久删除"
                                onClick={() => void handleDeletePermanently(doc)}
                              >
                                <Trash2Icon className="size-3.5 text-destructive" />
                              </Button>
                            )}
                          </>
                        ) : (
                          <>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={doc.starred ? "取消收藏" : "收藏"}
                              title={doc.starred ? "取消收藏" : "收藏"}
                              onClick={() => void handleToggleStar(doc)}
                            >
                              <StarIcon
                                className={cn(
                                  "size-3.5",
                                  doc.starred && "fill-warning text-warning",
                                )}
                              />
                            </Button>
                            {doc.channelId && (
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label="前往来源频道"
                                title="前往来源频道"
                                onClick={() => handleJumpToSource(doc)}
                              >
                                <ExternalLinkIcon className="size-3.5" />
                              </Button>
                            )}
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label="移入回收站"
                              title="移入回收站"
                              onClick={() => void handleTrashDoc(doc)}
                            >
                              <Trash2Icon className="size-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleDocs.map((doc) => (
                    <div
                      key={doc.id}
                      className="group flex flex-col justify-between rounded-xl border border-border bg-card/50 p-3.5 transition-colors hover:border-ring/50 hover:bg-accent/40"
                    >
                      <button
                        type="button"
                        onClick={() => void openDoc(doc.id)}
                        className="text-left cursor-pointer"
                      >
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <span className="flex size-7 items-center justify-center rounded-md bg-primary/10 text-primary">
                            <FileTextIcon className="size-3.5" />
                          </span>
                          <span className="text-2xs text-muted-foreground">
                            {formatShortTime(doc.updatedAt)}
                          </span>
                        </div>
                        <div className="truncate text-sm font-medium text-foreground">
                          {doc.name}
                        </div>
                        <div className="mt-1 truncate text-xs text-muted-foreground">
                          {sourceBadgeLabel(doc)} · {formatBytes(doc.sizeBytes)}
                        </div>
                      </button>

                      <div className="mt-3 flex items-center justify-between border-t border-border/50 pt-2 text-xs text-muted-foreground">
                        <span className="truncate">{doc.authorName ?? "我"}</span>
                        <div className="flex items-center gap-0.5">
                          {!doc.deletedAt ? (
                            <>
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label="收藏"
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
                  ))}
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
          ? "bg-accent font-medium text-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
    >
      <span className="shrink-0 opacity-80">{props.icon}</span>
      <span className="min-w-0 flex-1 truncate">{props.label}</span>
      {props.count !== undefined && props.count > 0 && (
        <span className="shrink-0 text-2xs tabular-nums opacity-70">{props.count}</span>
      )}
    </button>
  );
}
