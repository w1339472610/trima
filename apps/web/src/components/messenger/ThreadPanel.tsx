import type { EnvironmentId, ServerProvider } from "@t3tools/contracts";
import { splitBotMentions } from "@t3tools/shared/botMentions";
import {
  ArrowUpRightIcon,
  ChevronLeftIcon,
  CircleCheckIcon,
  GitForkIcon,
  Maximize2Icon,
  Minimize2Icon,
  PanelRightIcon,
  PencilIcon,
  RotateCcwIcon,
  ShareIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Menu, MenuItem, MenuItemLabel, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { Toggle } from "~/components/ui/toggle";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

import { isElectron } from "~/env";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { ChatJumpPills, type JumpAlign, useChatJumpPills } from "./ChatJumpPills";
import { LoadEarlierMessages } from "./LoadEarlierMessages";
import { ForwardMessagesDialog, MultiSelectActionBar } from "./ForwardedBundleCard";
import { MessageItem, TASK_WORDS } from "./MessageItem";
import { MessengerComposer } from "./MessengerComposer";
import { useAutoScroll, useVisibleMessages } from "./messengerHooks";
import { useFlash } from "./messengerContext";
import { BotSelectionToolbar } from "./BotSelectionToolbar";

import {
  ME,
  assistantOf,
  oneLine,
  resolveTopicState,
  resolveTopicTitle,
  speakerName,
  type MxActions,
  type MxAssistant,
  type MxMessage,
  type MxRoom,
  type MxSession,
  type MxSpace,
} from "./messengerModel";

/** A topic beside the conversation: the work handed to an assistant, and what came of it. */
export function ThreadPanel(props: {
  readonly space: MxSpace;
  readonly room: MxRoom;
  readonly environmentId?: EnvironmentId | null | undefined;
  readonly providers?: ReadonlyArray<ServerProvider> | undefined;
  /** The T3 sessions someone can `@` in a message. */
  readonly sessions: ReadonlyArray<MxSession>;
  readonly root: MxMessage;
  readonly now: number;
  readonly userName: string;
  readonly actions: MxActions;
  readonly expanded?: boolean;
  readonly standalone?: boolean;
  readonly onToggleExpand?: () => void;
  readonly onOpenStandalone?: () => void;
  readonly rightPanelOpen?: boolean;
  readonly showRightPanelToggle?: boolean;
  readonly rightPanelShortcutLabel?: string | null | undefined;
  readonly onToggleRightPanel?: () => void;
  readonly onRestoreDraftRef?: ((restore: (text: string) => boolean) => void) | undefined;
  /** The page runs on made-up content; nothing is uploaded. */
  readonly demo?: boolean;
}) {
  const { space, root, now, actions } = props;
  const flash = useFlash();
  const [renaming, setRenaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [selectingTopicKey, setSelectingTopicKey] = useState<string | null>(null);
  const [selectedSeqs, setSelectedSeqs] = useState<ReadonlyArray<number>>([]);
  const [replySeq, setReplySeq] = useState<number | null>(null);
  const [forwardOpen, setForwardOpen] = useState(false);
  const [forwarding, setForwarding] = useState(false);
  const [forking, setForking] = useState(false);
  const currentTopicKey = `${props.room.id}:${root.seq}`;
  const selecting = selectingTopicKey === currentTopicKey;
  const activeSelectedSeqs = selecting ? selectedSeqs : [];
  const topicState = resolveTopicState(space, props.room.id, root.seq, { root });
  const {
    replies,
    tasks: allTopicTasks,
    status: topicStatus,
    archived,
    live,
    inProgress,
  } = topicState;
  const replyTarget =
    replySeq === null
      ? null
      : replySeq === root.seq
        ? root
        : (replies.find((item) => item.seq === replySeq) ?? null);
  const threadActions: MxActions = {
    ...actions,
    send(roomId, text, thread, attachments, delivery) {
      const target = replyTarget?.seq;
      setReplySeq(null);
      return actions.send(roomId, text, thread, attachments, delivery, target);
    },
  };
  const task = root.task ?? topicState.primaryTask;
  const {
    attach: scrollRef,
    isAway,
    pauseFollowing,
    scrollToBottom,
    element: scrollElement,
  } = useAutoScroll();
  const {
    visible: visibleReplies,
    hiddenCount,
    step: loadStep,
    loadEarlier,
    revealSeq,
  } = useVisibleMessages(`${props.room.id}:${root.seq}`, replies, {
    scrollElement,
    onBeforeLoadEarlier: pauseFollowing,
  });
  const pendingJumpSeqRef = useRef<number | null>(null);
  const pendingJumpAlignRef = useRef<JumpAlign>("center");
  const jumpFlashTimerRef = useRef<number | null>(null);
  const jumpFlashElRef = useRef<HTMLElement | null>(null);

  const clearJumpFlash = () => {
    if (jumpFlashTimerRef.current !== null) {
      window.clearTimeout(jumpFlashTimerRef.current);
      jumpFlashTimerRef.current = null;
    }
    if (jumpFlashElRef.current !== null) {
      delete jumpFlashElRef.current.dataset.jumpFlash;
      jumpFlashElRef.current = null;
    }
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the jump-highlight timer when the panel unmounts
  useEffect(() => {
    return () => {
      if (jumpFlashTimerRef.current !== null) {
        window.clearTimeout(jumpFlashTimerRef.current);
        jumpFlashTimerRef.current = null;
      }
      if (jumpFlashElRef.current !== null) {
        delete jumpFlashElRef.current.dataset.jumpFlash;
        jumpFlashElRef.current = null;
      }
    };
  }, []);

  const highlightAndScrollTo = (target: HTMLElement, align: JumpAlign = "center") => {
    pauseFollowing();
    target.scrollIntoView({ block: align === "top" ? "start" : "center", behavior: "smooth" });
    clearJumpFlash();
    void target.offsetWidth;
    target.dataset.jumpFlash = "true";
    jumpFlashElRef.current = target;
    jumpFlashTimerRef.current = window.setTimeout(() => {
      delete target.dataset.jumpFlash;
      if (jumpFlashElRef.current === target) jumpFlashElRef.current = null;
      jumpFlashTimerRef.current = null;
    }, 1800);
  };

  const focusMessage = (seq: number, align: JumpAlign = "center") => {
    pauseFollowing();
    const existing = scrollElement?.querySelector<HTMLElement>(`[data-chat-msg="${seq}"]`);
    if (existing !== null && existing !== undefined) {
      pendingJumpSeqRef.current = null;
      highlightAndScrollTo(existing, align);
      return;
    }
    pendingJumpSeqRef.current = seq;
    pendingJumpAlignRef.current = align;
    void revealSeq(seq).then((found) => {
      if (!found && pendingJumpSeqRef.current === seq) {
        pendingJumpSeqRef.current = null;
      }
    });
  };

  const threadMessages = [root, ...replies];
  const visibleThreadMessages = [root, ...visibleReplies];
  const jumpPills = useChatJumpPills({
    scopeKey: `${props.room.id}:${root.seq}`,
    scrollElement,
    isAway,
    messages: threadMessages,
    visibleMessages: visibleThreadMessages,
    assistants: space.assistants,
    topInset: 12,
    bottomInset: 80,
    onJumpToSeq: (seq, align) => focusMessage(seq, align),
    onScrollToBottom: scrollToBottom,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls to a quoted message once revealed in the DOM
  useEffect(() => {
    const seq = pendingJumpSeqRef.current;
    if (seq === null || scrollElement === null || visibleReplies.length === 0) return;
    const target = scrollElement.querySelector<HTMLElement>(`[data-chat-msg="${seq}"]`);
    if (target === null) return;
    const align = pendingJumpAlignRef.current;
    pendingJumpSeqRef.current = null;
    pauseFollowing();
    target.scrollIntoView({ block: align === "top" ? "start" : "center", behavior: "smooth" });
    if (jumpFlashTimerRef.current !== null) {
      window.clearTimeout(jumpFlashTimerRef.current);
      jumpFlashTimerRef.current = null;
    }
    if (jumpFlashElRef.current !== null) {
      delete jumpFlashElRef.current.dataset.jumpFlash;
      jumpFlashElRef.current = null;
    }
    void target.offsetWidth;
    target.dataset.jumpFlash = "true";
    jumpFlashElRef.current = target;
    jumpFlashTimerRef.current = window.setTimeout(() => {
      delete target.dataset.jumpFlash;
      if (jumpFlashElRef.current === target) jumpFlashElRef.current = null;
      jumpFlashTimerRef.current = null;
    }, 1800);
  }, [scrollElement, visibleReplies.length, pauseFollowing]);
  const doer = task === undefined ? undefined : assistantOf(space, task.doerId);
  const mentionPool =
    props.room.kind === "dm"
      ? space.assistants
      : space.assistants.filter((assistant) => props.room.members.includes(assistant.id));
  const selectableDoer =
    doer !== undefined && mentionPool.some((assistant) => assistant.id === doer.id)
      ? doer
      : undefined;
  const defaultRoomAssistant =
    props.room.kind === "dm"
      ? assistantOf(space, props.room.assistantId)
      : props.room.autoReplyAssistantId !== undefined &&
          props.room.members.includes(props.room.autoReplyAssistantId)
        ? assistantOf(space, props.room.autoReplyAssistantId)
        : undefined;
  const requester = task === undefined ? undefined : assistantOf(space, task.requesterId);
  const forkBundle = root.forwardedBundle?.kind === "fork" ? root.forwardedBundle : undefined;
  const forkSourceAssistant =
    forkBundle?.sourceAssistantId !== undefined
      ? mentionPool.find((assistant) => assistant.id === forkBundle.sourceAssistantId)
      : undefined;
  const baseTopicAssistant =
    forkSourceAssistant ??
    selectableDoer ??
    defaultRoomAssistant ??
    requester ??
    doer ??
    mentionPool.find((assistant) => assistant.id === root.by);
  const findMentionedAssistant = (reply: MxMessage): MxAssistant | undefined => {
    const byId = reply.mentions
      ?.map((id) => mentionPool.find((assistant) => assistant.id === id))
      .find((assistant) => assistant !== undefined);
    if (byId !== undefined) return byId;
    for (const part of splitBotMentions(reply.text)) {
      if (part.type !== "name") continue;
      const found = mentionPool.find((assistant) => assistant.name === part.name);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  let lastTopicAssistant: MxAssistant | undefined;
  let previousDistinctAssistant: MxAssistant | undefined;
  for (let index = replies.length - 1; index >= 0; index -= 1) {
    const reply = replies[index];
    if (reply === undefined) continue;
    if (
      reply.kind === "text" &&
      reply.task !== undefined &&
      reply.by !== ME &&
      reply.by !== reply.task.doerId
    ) {
      continue;
    }
    const candidate =
      reply.by === ME
        ? findMentionedAssistant(reply)
        : mentionPool.find((assistant) => assistant.id === reply.by);
    if (candidate === undefined) continue;
    if (lastTopicAssistant === undefined) {
      lastTopicAssistant = candidate;
    } else if (candidate.id !== lastTopicAssistant.id) {
      previousDistinctAssistant = candidate;
      break;
    }
  }
  const topicRecipient = lastTopicAssistant ?? baseTopicAssistant;
  const topicSwitchBackRecipient =
    topicRecipient === undefined
      ? undefined
      : baseTopicAssistant !== undefined && baseTopicAssistant.id !== topicRecipient.id
        ? baseTopicAssistant
        : baseTopicAssistant === undefined
          ? previousDistinctAssistant
          : undefined;
  const name = doer?.name ?? replies.at(-1)?.by ?? "";
  const title = resolveTopicTitle(space, props.room.id, root.seq, {
    root,
    task,
    fallback: speakerName(space, root.by, props.userName) || "话题",
  });
  const canRename =
    actions.renameTopic !== undefined || (task !== undefined && actions.renameTask !== undefined);
  const showArchiveButton =
    !inProgress && (actions.archiveTopic !== undefined || allTopicTasks.length > 0);
  const expanded = props.expanded === true;
  const standalone = props.standalone === true;
  const isMobile = useMediaQuery("max-md");
  const expandLabel = expanded ? "还原宽度" : "展开面板";
  const dmAssistant =
    props.room.kind === "dm" ? assistantOf(space, props.room.assistantId) : undefined;
  const originLabel =
    props.room.kind === "channel"
      ? `# ${props.room.title}`
      : `${dmAssistant?.name ?? props.room.title}和${props.userName || "你"}的会话`;
  const toggleArchive = () => {
    if (inProgress) return;
    const nextArchived = !archived;
    if (actions.archiveTopic !== undefined) {
      actions.archiveTopic(props.room.id, root.seq, nextArchived);
      flash(archived ? "已重新打开" : "已收尾");
      return;
    }
    if (allTopicTasks.length === 0) return;
    const targets = allTopicTasks.filter((item) =>
      nextArchived ? item.archived !== true : item.archived === true,
    );
    for (const target of targets.length > 0 ? targets : allTopicTasks) {
      actions.archiveTask(target.id, nextArchived);
    }
    flash(archived ? "已重新打开" : "已收尾");
  };
  const quoteRef = useRef<(text: string) => boolean>(() => false);
  const startRename = () => {
    if (!canRename) return;
    setDraftTitle(title);
    setRenaming(true);
  };
  const commitRename = () => {
    setRenaming(false);
    if (!canRename) return;
    const next = draftTitle.trim();
    if (!next || next === title) return;
    if (actions.renameTopic !== undefined) {
      actions.renameTopic(props.room.id, root.seq, next);
      return;
    }
    if (task !== undefined && actions.renameTask !== undefined) {
      actions.renameTask(task.id, next);
    }
  };
  const shareToRoom = (target: MxRoom) => {
    const latestReply = [...replies].reverse().find((reply) => oneLine(reply.text) !== "");
    const summary = latestReply
      ? oneLine(latestReply.text).slice(0, 140)
      : oneLine(root.text).slice(0, 140);
    const body = summary ? `分享话题「${title}」\n${summary}` : `分享话题「${title}」`;
    void actions.send(target.id, body);
    flash(`已分享到「${target.title}」`);
  };
  const canMultiSelect = actions.forwardMessages !== undefined;
  const orderedTopicSeqs = [root.seq, ...replies.map((reply) => reply.seq)];
  const selectedSeqSet = new Set(activeSelectedSeqs);
  const allTopicSelected =
    orderedTopicSeqs.length > 0 && orderedTopicSeqs.every((seq) => selectedSeqSet.has(seq));
  const exitSelect = () => {
    setSelectingTopicKey(null);
    setSelectedSeqs([]);
    setForwardOpen(false);
  };
  const startSelectWith = (seq: number) => {
    setSelectingTopicKey(currentTopicKey);
    setSelectedSeqs([seq]);
  };
  const toggleSelectSeq = (seq: number) => {
    setSelectedSeqs((current) =>
      current.includes(seq) ? current.filter((item) => item !== seq) : [...current, seq],
    );
  };
  const toggleSelectAllTopic = () => {
    setSelectingTopicKey(currentTopicKey);
    setSelectedSeqs(allTopicSelected ? [] : orderedTopicSeqs);
  };
  const selectUpToSeq = (seq: number) => {
    const idx = orderedTopicSeqs.indexOf(seq);
    if (idx < 0) return;
    setSelectingTopicKey(currentTopicKey);
    setSelectedSeqs(orderedTopicSeqs.slice(0, idx + 1));
  };
  const handleOpenNewTopic = () => {
    if (actions.forwardMessages === undefined || activeSelectedSeqs.length === 0 || forwarding) {
      return;
    }
    setForwarding(true);
    void actions
      .forwardMessages({
        mode: "new_topic",
        sourceChannelId: props.room.id,
        sourceThread: root.seq,
        messageSeqs: activeSelectedSeqs,
      })
      .then(
        (err) => {
          setForwarding(false);
          if (err === null) exitSelect();
        },
        () => {
          setForwarding(false);
        },
      );
  };
  const canForkTopic = actions.forkTopic !== undefined;
  const handleForkFrom = (cutoffSeq?: number) => {
    if (actions.forkTopic === undefined || forking) return;
    setForking(true);
    void actions
      .forkTopic({
        channelId: props.room.id,
        threadSeq: root.seq,
        ...(cutoffSeq === undefined ? {} : { cutoffSeq }),
      })
      .finally(() => {
        setForking(false);
      });
  };
  const forkSourceRoot =
    forkBundle?.sourceThread !== undefined
      ? space.messages.find(
          (candidate) =>
            candidate.roomId === forkBundle.sourceChannelId &&
            candidate.seq === forkBundle.sourceThread,
        )
      : undefined;
  const forkSourceTopicTitle =
    forkBundle?.sourceThread !== undefined
      ? resolveTopicTitle(space, forkBundle.sourceChannelId, forkBundle.sourceThread, {
          root: forkSourceRoot,
          task: forkSourceRoot?.task,
          fallback: originLabel,
        })
      : undefined;

  let status: ReactNode = null;
  if (live && topicStatus !== "waiting") {
    const label = topicStatus !== undefined ? TASK_WORDS[topicStatus] : "进行中";
    status = (
      <span className="mx-state-pill mx-thread-live-pill" data-s="live" role="status">
        <span className="mx-live-dot" aria-hidden="true">
          <span className="mx-live-dot-halo" />
          <span className="mx-live-dot-core" />
        </span>
        <span className="mx-thread-live-label">{label}</span>
      </span>
    );
  } else if (showArchiveButton) {
    if (topicStatus === "waiting") {
      status = (
        <button
          type="button"
          className="mx-state-pill mx-state-pill-btn"
          data-s="waiting"
          aria-label="收尾"
          data-tip="点击收尾"
          data-tip-pos="below"
          onClick={toggleArchive}
        >
          <span className="mx-pill-default">{TASK_WORDS.waiting}</span>
          <span className="mx-pill-hover">
            <CircleCheckIcon aria-hidden="true" />
            <span>收尾</span>
          </span>
        </button>
      );
    } else if (archived) {
      status = (
        <button
          type="button"
          className="mx-state-pill mx-state-pill-btn"
          data-s="archived"
          aria-label="重新打开"
          data-tip="点击重新打开"
          data-tip-pos="below"
          onClick={toggleArchive}
        >
          <span className="mx-pill-default">已收尾</span>
          <span className="mx-pill-hover">
            <RotateCcwIcon aria-hidden="true" />
            <span>重新打开</span>
          </span>
        </button>
      );
    } else if (task !== undefined && topicStatus !== undefined) {
      status = (
        <button
          type="button"
          className="mx-state-pill mx-state-pill-btn"
          data-s={topicStatus}
          aria-label={`${TASK_WORDS[topicStatus]}，点击收尾`}
          data-tip="点击收尾"
          data-tip-pos="below"
          onClick={toggleArchive}
        >
          <span className="mx-pill-default">{TASK_WORDS[topicStatus]}</span>
          <span className="mx-pill-hover">
            <CircleCheckIcon aria-hidden="true" />
            <span>收尾</span>
          </span>
        </button>
      );
    } else {
      status = (
        <button
          type="button"
          className="mx-state-pill mx-state-pill-btn"
          data-s="plain"
          aria-label="收尾"
          data-tip="点击收尾"
          data-tip-pos="below"
          onClick={toggleArchive}
        >
          <CircleCheckIcon aria-hidden="true" />
          <span>收尾</span>
        </button>
      );
    }
  } else if (topicStatus === "waiting") {
    status = (
      <span className="mx-state-pill" data-s="waiting">
        {TASK_WORDS.waiting}
      </span>
    );
  } else if (archived) {
    status = <span className="mx-state-pill">已收尾</span>;
  } else if (task !== undefined && topicStatus !== undefined) {
    status = (
      <span className="mx-state-pill" data-s={topicStatus}>
        {TASK_WORDS[topicStatus]}
      </span>
    );
  }

  return (
    <aside className="mx-drawer" data-kind="thread" aria-label="话题">
      <div className={isElectron ? "mx-drawer-head drag-region" : "mx-drawer-head"}>
        <button
          type="button"
          className="mx-icon-btn mx-mobile-only-btn mx-mobile-back-btn"
          aria-label="返回"
          onClick={actions.closePanel}
        >
          <ChevronLeftIcon />
        </button>
        <div className="mx-thread-head-left">
          <div className="mx-thread-head-main">
            <div className="mx-thread-title-row">
              {renaming ? (
                <input
                  type="text"
                  className="mx-thread-rename-input mx-thread-title-input"
                  aria-label="重命名话题"
                  value={draftTitle}
                  autoFocus
                  onChange={(event) => setDraftTitle(event.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      commitRename();
                    } else if (event.key === "Escape") {
                      event.preventDefault();
                      setRenaming(false);
                    }
                  }}
                />
              ) : canRename ? (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        className="mx-thread-title-btn"
                        aria-label={`修改话题标题：${title}`}
                        onClick={startRename}
                      >
                        <h2 className="mx-thread-heading">{title}</h2>
                        <PencilIcon className="mx-thread-title-edit-ico" aria-hidden="true" />
                      </button>
                    }
                  />
                  <TooltipPopup>{title}</TooltipPopup>
                </Tooltip>
              ) : (
                <Tooltip>
                  <TooltipTrigger render={<h2 className="mx-thread-heading">{title}</h2>} />
                  <TooltipPopup>{title}</TooltipPopup>
                </Tooltip>
              )}
              {!renaming && status}
            </div>
            <div className="mx-thread-origin">
              {forkBundle?.sourceThread !== undefined ? (
                <>
                  <span className="mx-thread-origin-prefix">分叉自：</span>
                  <button
                    type="button"
                    className="mx-thread-room mx-thread-origin-link"
                    onClick={() =>
                      actions.openThread(forkBundle.sourceChannelId, forkBundle.sourceThread!)
                    }
                  >
                    {forkSourceTopicTitle}
                  </button>
                </>
              ) : (
                <>
                  <span className="mx-thread-origin-prefix">来自：</span>
                  <button
                    type="button"
                    className="mx-thread-room mx-thread-origin-link"
                    onClick={() => actions.openRoom(props.room.id)}
                  >
                    {originLabel}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
        <div className="mx-thread-head-acts">
          {canForkTopic && (
            <button
              type="button"
              className="mx-icon-btn"
              aria-label="分叉话题"
              data-tip="分叉话题"
              data-tip-pos="below"
              disabled={forking}
              onClick={() => handleForkFrom()}
            >
              <GitForkIcon className="size-4" />
            </button>
          )}
          <Menu>
            <MenuTrigger
              render={
                <button
                  type="button"
                  className="mx-icon-btn"
                  aria-label="分享到聊天"
                  data-tip="分享到聊天"
                  data-tip-pos="below"
                />
              }
            >
              <ShareIcon className="size-4" />
            </MenuTrigger>
            <MenuPopup align="end">
              {space.rooms.map((target) => (
                <MenuItem key={target.id} onClick={() => shareToRoom(target)}>
                  <MenuItemLabel>
                    {target.kind === "channel" ? `# ${target.title}` : target.title}
                  </MenuItemLabel>
                </MenuItem>
              ))}
            </MenuPopup>
          </Menu>
          {props.onOpenStandalone !== undefined && !standalone ? (
            <button
              type="button"
              className="mx-icon-btn"
              aria-label="独立打开话题"
              data-tip="独立打开话题"
              data-tip-pos="below"
              data-tip-align="end"
              onClick={props.onOpenStandalone}
            >
              <ArrowUpRightIcon className="size-4" />
            </button>
          ) : (
            props.onToggleExpand !== undefined && (
              <button
                type="button"
                className="mx-icon-btn"
                aria-label={expandLabel}
                data-tip={expandLabel}
                data-tip-pos="below"
                data-tip-align="end"
                data-on={expanded || undefined}
                onClick={props.onToggleExpand}
              >
                {expanded ? (
                  <Minimize2Icon className="size-4" />
                ) : (
                  <Maximize2Icon className="size-4" />
                )}
              </button>
            )
          )}
          {props.showRightPanelToggle && props.onToggleRightPanel !== undefined && (
            <Toggle
              size="sm"
              pressed={props.rightPanelOpen === true}
              onPressedChange={props.onToggleRightPanel}
              aria-label="展开 / 收起右侧面板"
              data-right-panel-toggle=""
              data-tip={
                props.rightPanelShortcutLabel
                  ? `展开 / 收起右侧面板 (${props.rightPanelShortcutLabel})`
                  : "展开 / 收起右侧面板"
              }
              data-tip-pos="below"
              data-tip-align="end"
            >
              <PanelRightIcon className="size-4" />
            </Toggle>
          )}
          {!standalone && (
            <button
              type="button"
              className="mx-icon-btn mx-desktop-only-action"
              aria-label="关闭"
              data-tip="关闭"
              data-tip-pos="below"
              onClick={actions.closePanel}
            >
              <XIcon className="size-4" />
            </button>
          )}
        </div>
      </div>
      <div className="mx-scroll-wrap">
        <div className="mx-scroll" key={`scroll-${props.room.id}-${root.seq}`} ref={scrollRef}>
          <div className="mx-scroll-inner">
            <MessageItem
              space={space}
              environmentId={props.environmentId}
              providers={props.providers}
              sessions={props.sessions}
              message={root}
              now={now}
              userName={props.userName}
              actions={actions}
              inThread
              rootTask={task}
              onExpandBody={pauseFollowing}
              onOpenThread={() => {}}
              onReply={(target) => setReplySeq(target.seq)}
              onOpenQuote={(quoted) => focusMessage(quoted.seq)}
              selecting={selecting}
              selected={activeSelectedSeqs.includes(root.seq)}
              onToggleSelect={() => toggleSelectSeq(root.seq)}
              onStartSelect={canMultiSelect ? () => startSelectWith(root.seq) : undefined}
              onSelectUpToHere={canMultiSelect ? () => selectUpToSeq(root.seq) : undefined}
              onForkFromHere={canForkTopic ? () => handleForkFrom(root.seq) : undefined}
            />
            {(live || replies.length > 0) && (
              <div className="mx-new">
                <span>新消息</span>
              </div>
            )}
            {replies.length === 0 && (
              <div className="mx-empty">
                <span>
                  {live
                    ? `${name} 正在做`
                    : forkBundle !== undefined
                      ? forkSourceAssistant !== undefined
                        ? `已从原话题分叉，直接继续说即可复用 ${forkSourceAssistant.name} 的原会话上下文`
                        : "已带入原话题上下文，直接继续说或 @ 任意助手即可接力"
                      : root.forwardedBundle !== undefined
                        ? "已带入聊天记录，直接 @ 任意助手即可接力"
                        : "还没有回复"}
                </span>
              </div>
            )}
            <LoadEarlierMessages hiddenCount={hiddenCount} step={loadStep} onLoad={loadEarlier} />
            {visibleReplies.map((reply) => (
              <MessageItem
                key={reply.seq}
                space={space}
                environmentId={props.environmentId}
                providers={props.providers}
                sessions={props.sessions}
                message={reply}
                now={now}
                userName={props.userName}
                actions={actions}
                inThread
                rootTask={task}
                onExpandBody={pauseFollowing}
                onOpenThread={(seq) => actions.openThread(props.room.id, seq)}
                onReply={(target) => setReplySeq(target.seq)}
                onOpenQuote={(quoted) => focusMessage(quoted.seq)}
                selecting={selecting}
                selected={activeSelectedSeqs.includes(reply.seq)}
                onToggleSelect={() => toggleSelectSeq(reply.seq)}
                onStartSelect={canMultiSelect ? () => startSelectWith(reply.seq) : undefined}
                onSelectUpToHere={canMultiSelect ? () => selectUpToSeq(reply.seq) : undefined}
                onForkFromHere={canForkTopic ? () => handleForkFrom(reply.seq) : undefined}
              />
            ))}
          </div>
        </div>
        <ChatJumpPills controller={jumpPills} />
      </div>
      {selecting ? (
        <MultiSelectActionBar
          count={activeSelectedSeqs.length}
          busy={forwarding}
          allSelected={allTopicSelected}
          selectAllLabel="全选话题"
          onToggleSelectAll={toggleSelectAllTopic}
          onCancel={exitSelect}
          onForward={() => setForwardOpen(true)}
          onNewTopic={() => void handleOpenNewTopic()}
        />
      ) : (
        <MessengerComposer
          key={`composer-${props.room.id}-${root.seq}`}
          space={space}
          room={props.room}
          environmentId={props.environmentId}
          demo={props.demo ?? false}
          actions={threadActions}
          userName={props.userName}
          thread={root.seq}
          replyTo={replyTarget}
          onCancelReply={() => setReplySeq(null)}
          sessionBusy={topicState.workingReply !== undefined || task?.status === "running"}
          {...(topicRecipient === undefined ? {} : { topicRecipient: topicRecipient.name })}
          {...(topicSwitchBackRecipient === undefined
            ? {}
            : { topicSwitchBackRecipient: topicSwitchBackRecipient.name })}
          onQuoteRef={(quote) => {
            quoteRef.current = quote;
          }}
          {...(props.onRestoreDraftRef === undefined
            ? {}
            : { onRestoreDraftRef: props.onRestoreDraftRef })}
        />
      )}
      <ForwardMessagesDialog
        open={forwardOpen}
        space={space}
        count={activeSelectedSeqs.length}
        sourceChannelId={props.room.id}
        onClose={() => setForwardOpen(false)}
        onSubmit={async (payload) => {
          if (actions.forwardMessages === undefined || activeSelectedSeqs.length === 0) return;
          const err = await actions.forwardMessages({
            ...payload,
            sourceChannelId: props.room.id,
            sourceThread: root.seq,
            messageSeqs: activeSelectedSeqs,
          });
          if (err === null) exitSelect();
        }}
      />
      {!isMobile ? (
        <BotSelectionToolbar viewport={scrollElement} onQuote={(text) => quoteRef.current(text)} />
      ) : null}
    </aside>
  );
}
