import type { BotLibraryComment } from "@t3tools/contracts";
import {
  BotIcon,
  CheckCircle2Icon,
  ChevronsRightIcon,
  MessageSquarePlusIcon,
  RotateCcwIcon,
  SendIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";

function formatCommentTime(iso: string): string {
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

function avatarInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.slice(0, 1).toUpperCase() : "我";
}

export interface LibraryCommentsPanelProps {
  readonly comments: ReadonlyArray<BotLibraryComment>;
  readonly selectedQuote: string;
  readonly draftAnchorTop?: number | null;
  readonly activeCommentId?: string | null;
  readonly onSelectComment?: (comment: BotLibraryComment) => void;
  readonly onClearQuote: () => void;
  readonly onClose?: () => void;
  readonly onAddComment: (text: string, quote?: string) => Promise<void>;
  readonly onReplyComment: (commentId: string, text: string) => Promise<void>;
  readonly onResolveComment: (commentId: string, resolve: boolean) => Promise<void>;
  readonly onDeleteComment: (commentId: string) => Promise<void>;
  readonly onSendToBot?: (comment: BotLibraryComment) => Promise<void>;
}

export function LibraryCommentsPanel(props: LibraryCommentsPanelProps) {
  const [filter, setFilter] = useState<"open" | "resolved">("open");
  const [draft, setDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");

  const draftCardRef = useRef<HTMLDivElement | null>(null);

  const openComments = props.comments.filter((c) => !c.resolvedAt);
  const resolvedComments = props.comments.filter((c) => Boolean(c.resolvedAt));
  const rawShown = filter === "open" ? openComments : resolvedComments;
  const hasDraft = props.selectedQuote.trim() !== "";

  // Measure each comment's vertical position in the document so cards & inline draft appear in exact doc order
  const getCommentDocY = (commentId: string): number => {
    if (typeof document === "undefined") return Number.POSITIVE_INFINITY;
    const el = document.querySelector(
      `[data-milkdown-root] [data-comment-id="${CSS.escape(commentId)}"]`,
    );
    if (!(el instanceof HTMLElement)) return Number.POSITIVE_INFINITY;
    return el.getBoundingClientRect().top;
  };

  const orderedEntries: Array<
    | { readonly kind: "draft"; readonly y: number }
    | { readonly kind: "comment"; readonly comment: BotLibraryComment; readonly y: number }
  > = rawShown.map((comment) => ({
    kind: "comment" as const,
    comment,
    y: getCommentDocY(comment.id),
  }));

  if (hasDraft) {
    const measuredDraftY = getCommentDocY("__draft__");
    const fallbackY = typeof props.draftAnchorTop === "number" ? props.draftAnchorTop : 0;
    orderedEntries.push({
      kind: "draft",
      y: Number.isFinite(measuredDraftY) ? measuredDraftY : fallbackY,
    });
  }

  orderedEntries.sort((a, b) => a.y - b.y);

  // Scroll the inline draft composer smoothly into view when user clicks "评论" on selected text
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the inline comment composer card into view when a new quote is selected
  useEffect(() => {
    if (!hasDraft) return;
    draftCardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [hasDraft]);

  const submitNew = async () => {
    const trimmed = draft.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await props.onAddComment(trimmed, props.selectedQuote.trim() || undefined);
      setDraft("");
      props.onClearQuote();
      setFilter("open");
    } finally {
      setSubmitting(false);
    }
  };

  const submitReply = async (commentId: string) => {
    const trimmed = replyDraft.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await props.onReplyComment(commentId, trimmed);
      setReplyDraft("");
      setReplyingId(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <aside
      data-testid="library-comments-sidebar"
      className="flex w-76 shrink-0 flex-col border-l border-border/60 bg-background"
    >
      {/* Feishu Comments Header */}
      <div className="flex items-center justify-between border-b border-border/60 px-4 py-2.5">
        <span className="text-sm font-medium text-foreground">
          评论 <span className="text-muted-foreground tabular-nums">({openComments.length})</span>
        </span>
        <div className="flex items-center gap-1">
          <div className="inline-flex items-center rounded-md bg-muted/60 p-0.5 text-2xs">
            <button
              type="button"
              onClick={() => setFilter("open")}
              className={cn(
                "rounded px-1.5 py-0.5 transition-colors cursor-pointer",
                filter === "open"
                  ? "bg-background font-medium text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              待处理
            </button>
            <button
              type="button"
              onClick={() => setFilter("resolved")}
              className={cn(
                "rounded px-1.5 py-0.5 transition-colors cursor-pointer",
                filter === "resolved"
                  ? "bg-background font-medium text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              已解决
            </button>
          </div>
          {props.onClose && (
            <button
              type="button"
              aria-label="收起评论"
              onClick={props.onClose}
              className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
            >
              <ChevronsRightIcon className="size-4" />
            </button>
          )}
        </div>
      </div>

      {/* Comments List (Feishu yellow-top cards sorted strictly by document order, with inline draft inserted at matching position) */}
      <div className="min-h-0 flex-1 overflow-y-auto p-3.5">
        <div className="flex flex-col gap-3">
          {orderedEntries.length === 0 ? (
            <div className="py-12 text-center text-xs text-muted-foreground">
              {filter === "open" ? "暂无待处理评论，选中正文即可划词批注" : "还没有已解决的评论"}
            </div>
          ) : (
            orderedEntries.map((entry) => {
              if (entry.kind === "draft") {
                return (
                  <div
                    key="__draft__"
                    ref={draftCardRef}
                    className="rounded-lg border border-primary/50 bg-card p-3 shadow-sm"
                    style={{ borderTopWidth: "3px", borderTopColor: "#ffc60a" }}
                  >
                    <div className="mb-2 flex items-start gap-1.5 border-l-2 border-border pl-2 text-2xs text-muted-foreground">
                      <span className="min-w-0 flex-1 line-clamp-2">
                        {props.selectedQuote.trim()}
                      </span>
                      <button
                        type="button"
                        aria-label="取消评论"
                        onClick={props.onClearQuote}
                        className="shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <XIcon className="size-3" />
                      </button>
                    </div>
                    <textarea
                      value={draft}
                      autoFocus
                      onChange={(event) => setDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                          event.preventDefault();
                          void submitNew();
                        } else if (event.key === "Escape") {
                          props.onClearQuote();
                        }
                      }}
                      rows={2}
                      placeholder="输入评论… (⌘↵ 发送)"
                      aria-label="添加文档评论"
                      className="w-full resize-none rounded-md border border-primary/60 bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
                    />
                    <div className="mt-2 flex items-center justify-end gap-1.5">
                      <Button size="xs" variant="ghost" onClick={props.onClearQuote}>
                        取消
                      </Button>
                      <Button
                        size="xs"
                        disabled={!draft.trim() || submitting}
                        data-testid="library-comment-submit"
                        onClick={() => void submitNew()}
                      >
                        <MessageSquarePlusIcon className="size-3.5" />
                        <span>发送</span>
                      </Button>
                    </div>
                  </div>
                );
              }
              const { comment } = entry;
              return (
                <div
                  key={comment.id}
                  data-comment-card-id={comment.id}
                  onClick={() => props.onSelectComment?.(comment)}
                  className={cn(
                    "overflow-hidden rounded-lg border bg-card transition-shadow cursor-pointer",
                    props.activeCommentId === comment.id
                      ? "border-primary/70 shadow-md ring-2 ring-primary/15"
                      : "border-border/80 shadow-xs",
                  )}
                  style={{
                    borderTopWidth: "3px",
                    borderTopColor: comment.resolvedAt ? "var(--border)" : "#ffc60a",
                  }}
                >
                  <div className="p-3">
                    {comment.quote && (
                      <div className="mb-2.5 flex items-center gap-1.5 border-l-2 border-border pl-2 text-2xs text-muted-foreground line-clamp-2">
                        <span>{comment.quote}</span>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-2xs font-medium text-primary">
                          {comment.authorIsBot ? (
                            <BotIcon className="size-3" />
                          ) : (
                            avatarInitial(comment.authorName)
                          )}
                        </span>
                        <span className="truncate text-xs font-medium text-foreground">
                          {comment.authorName}
                        </span>
                      </div>
                      <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
                        {formatCommentTime(comment.createdAt)}
                      </span>
                    </div>

                    <div className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-foreground">
                      {comment.text}
                    </div>

                    {comment.replies.length > 0 && (
                      <div className="mt-2.5 flex flex-col gap-2 border-t border-border/50 pt-2">
                        {comment.replies.map((reply) => (
                          <div key={reply.id} className="rounded-md bg-muted/40 px-2.5 py-1.5">
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-2xs font-medium text-foreground">
                                {reply.authorName}
                              </span>
                              <span className="text-2xs text-muted-foreground tabular-nums">
                                {formatCommentTime(reply.createdAt)}
                              </span>
                            </div>
                            <div className="mt-0.5 whitespace-pre-wrap text-xs text-foreground/90">
                              {reply.text}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {replyingId === comment.id && (
                      <div className="mt-2.5 flex flex-col gap-1.5 border-t border-border/50 pt-2">
                        <textarea
                          value={replyDraft}
                          onChange={(event) => setReplyDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                              event.preventDefault();
                              void submitReply(comment.id);
                            }
                          }}
                          rows={2}
                          placeholder="输入回复… (⌘↵)"
                          className="w-full resize-none rounded-md border border-primary/60 bg-background px-2 py-1.5 text-xs outline-none focus:border-primary"
                        />
                        <div className="flex justify-end gap-1.5">
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => {
                              setReplyingId(null);
                              setReplyDraft("");
                            }}
                          >
                            取消
                          </Button>
                          <Button
                            size="xs"
                            disabled={!replyDraft.trim() || submitting}
                            onClick={() => void submitReply(comment.id)}
                          >
                            回复
                          </Button>
                        </div>
                      </div>
                    )}

                    <div className="mt-2.5 flex items-center justify-between gap-1 border-t border-border/40 pt-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setReplyingId(replyingId === comment.id ? null : comment.id);
                            setReplyDraft("");
                          }}
                          className="rounded px-1.5 py-0.5 text-2xs text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                        >
                          回复
                        </button>
                        {!comment.resolvedAt && props.onSendToBot && (
                          <button
                            type="button"
                            onClick={() => void props.onSendToBot?.(comment)}
                            className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-2xs text-primary hover:bg-primary/10 cursor-pointer"
                          >
                            <SendIcon className="size-2.5" />
                            <span>发给助手</span>
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          aria-label={comment.resolvedAt ? "重新打开" : "标记已解决"}
                          onClick={() =>
                            void props.onResolveComment(comment.id, !comment.resolvedAt)
                          }
                          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-2xs text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                        >
                          {comment.resolvedAt ? (
                            <>
                              <RotateCcwIcon className="size-3" />
                              <span>重开</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2Icon className="size-3 text-success" />
                              <span>解决</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label="删除评论"
                          onClick={() => void props.onDeleteComment(comment.id)}
                          className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-destructive cursor-pointer"
                        >
                          <Trash2Icon className="size-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}
