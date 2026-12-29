import type { BotLibraryComment } from "@t3tools/contracts";
import {
  BotIcon,
  CheckCircle2Icon,
  MessageSquarePlusIcon,
  RotateCcwIcon,
  SendIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";

function formatCommentTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${month}-${day} ${hh}:${mm}`;
}

export interface LibraryCommentsPanelProps {
  readonly comments: ReadonlyArray<BotLibraryComment>;
  readonly selectedQuote: string;
  readonly onClearQuote: () => void;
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

  const openComments = props.comments.filter((c) => !c.resolvedAt);
  const resolvedComments = props.comments.filter((c) => Boolean(c.resolvedAt));
  const shown = filter === "open" ? openComments : resolvedComments;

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
      className="flex w-76 shrink-0 flex-col border-l border-border/70 bg-sidebar/40"
    >
      <div className="flex items-center justify-between border-b border-border/60 px-3 py-2.5">
        <div className="inline-flex items-center rounded-lg bg-muted/70 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setFilter("open")}
            className={cn(
              "rounded-md px-2.5 py-1 transition-colors cursor-pointer",
              filter === "open"
                ? "bg-background font-medium text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            待处理 ({openComments.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter("resolved")}
            className={cn(
              "rounded-md px-2.5 py-1 transition-colors cursor-pointer",
              filter === "resolved"
                ? "bg-background font-medium text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            已解决 ({resolvedComments.length})
          </button>
        </div>
      </div>

      {/* New Comment Composer */}
      <div className="border-b border-border/60 p-3">
        {props.selectedQuote.trim() !== "" && (
          <div className="mb-2 flex items-start gap-1.5 rounded-md border-l-2 border-primary bg-muted/70 px-2 py-1.5 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1 line-clamp-2">「{props.selectedQuote.trim()}」</span>
            <button
              type="button"
              aria-label="清除引用"
              onClick={props.onClearQuote}
              className="shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <XIcon className="size-3.5" />
            </button>
          </div>
        )}
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.preventDefault();
              void submitNew();
            }
          }}
          rows={2}
          placeholder={
            props.selectedQuote.trim()
              ? "针对选中内容写下评论… (⌘↵ 发送)"
              : "写下文档评论，或在正文划词引用… (⌘↵ 发送)"
          }
          aria-label="添加文档评论"
          className="w-full resize-none rounded-lg border border-border bg-background px-2.5 py-2 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-ring"
        />
        <div className="mt-2 flex items-center justify-between">
          <span className="text-2xs text-muted-foreground">人或助手均可在文档下评论</span>
          <Button
            size="xs"
            disabled={!draft.trim() || submitting}
            data-testid="library-comment-submit"
            onClick={() => void submitNew()}
          >
            <MessageSquarePlusIcon className="size-3.5" />
            <span>评论</span>
          </Button>
        </div>
      </div>

      {/* Comments List */}
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {shown.length === 0 ? (
          <div className="py-10 text-center text-xs text-muted-foreground">
            {filter === "open" ? "暂无待处理评论，选中正文即可划词批注" : "还没有已解决的评论"}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {shown.map((comment) => (
              <div
                key={comment.id}
                className="rounded-xl border border-border/80 bg-background p-3 shadow-2xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="truncate text-xs font-medium text-foreground">
                      {comment.authorName}
                    </span>
                    {comment.authorIsBot && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-primary/12 px-1.5 py-0.5 text-2xs font-medium text-primary">
                        <BotIcon className="size-2.5" />
                        <span>Bot</span>
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 text-2xs text-muted-foreground">
                    {formatCommentTime(comment.createdAt)}
                  </span>
                </div>

                {comment.quote && (
                  <div className="mt-2 rounded border-l-2 border-primary/60 bg-muted/60 px-2 py-1 text-2xs text-muted-foreground line-clamp-3">
                    {comment.quote}
                  </div>
                )}

                <div className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-foreground">
                  {comment.text}
                </div>

                {comment.replies.length > 0 && (
                  <div className="mt-2.5 flex flex-col gap-2 border-t border-border/60 pt-2">
                    {comment.replies.map((reply) => (
                      <div key={reply.id} className="rounded-lg bg-muted/45 px-2.5 py-1.5">
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1">
                            <span className="text-2xs font-medium text-foreground">
                              {reply.authorName}
                            </span>
                            {reply.authorIsBot && (
                              <span className="rounded bg-primary/12 px-1 text-2xs text-primary">
                                Bot
                              </span>
                            )}
                          </div>
                          <span className="text-2xs text-muted-foreground">
                            {formatCommentTime(reply.createdAt)}
                          </span>
                        </div>
                        <div className="mt-1 whitespace-pre-wrap text-xs text-foreground/90">
                          {reply.text}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {replyingId === comment.id && (
                  <div className="mt-2.5 flex flex-col gap-1.5 border-t border-border/60 pt-2">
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
                      className="w-full resize-none rounded-md border border-border bg-background px-2 py-1.5 text-xs outline-none focus:border-ring"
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

                <div className="mt-2.5 flex items-center justify-between gap-1 border-t border-border/50 pt-2">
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
                      onClick={() => void props.onResolveComment(comment.id, !comment.resolvedAt)}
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
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
