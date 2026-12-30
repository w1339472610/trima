import type { EnvironmentId, ServerProvider } from "@t3tools/contracts";
import { splitBotMentions } from "@t3tools/shared/botMentions";
import {
  ArrowDownIcon,
  BookmarkCheckIcon,
  BookmarkPlusIcon,
  ChevronLeftIcon,
  CircleCheckIcon,
  ExternalLinkIcon,
  ListChecksIcon,
  Maximize2Icon,
  Minimize2Icon,
  MoreHorizontalIcon,
  PanelRightIcon,
  PencilIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  Share2Icon,
  SquarePenIcon,
  XIcon,
} from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import {
  Menu,
  MenuItem,
  MenuItemLabel,
  MenuPopup,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { Toggle } from "~/components/ui/toggle";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

import { isElectron } from "~/env";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { LoadEarlierMessages } from "./LoadEarlierMessages";
import { ForwardMessagesDialog, MultiSelectActionBar } from "./ForwardedBundleCard";
import { MessageItem, Star, TASK_WORDS } from "./MessageItem";
import { MessengerComposer } from "./MessengerComposer";
import { useAutoScroll, useVisibleMessages } from "./messengerHooks";
import { useFlash } from "./messengerContext";
import { BotSelectionToolbar } from "./BotSelectionToolbar";

import {
  ME,
  assistantOf,
  isTopicSubscribed,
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
  const [forwardOpen, setForwardOpen] = useState(false);
  const [forwarding, setForwarding] = useState(false);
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
  } = useVisibleMessages(`${props.room.id}:${root.seq}`, replies, {
    scrollElement,
    onBeforeLoadEarlier: pauseFollowing,
  });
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
  const baseTopicAssistant =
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
  const archiveLabel = archived ? "重新打开" : "收尾";
  const expanded = props.expanded === true;
  const standalone = props.standalone === true;
  const isMobile = useMediaQuery("max-md");
  const expandLabel = expanded ? "还原宽度" : "展开面板";
  const subscribed = isTopicSubscribed(space, props.room.id, root.seq, { root, replies });
  const subscribeLabel = subscribed ? "取消订阅话题" : "订阅话题";
  const dmAssistant =
    props.room.kind === "dm" ? assistantOf(space, props.room.assistantId) : undefined;
  const originLabel =
    props.room.kind === "channel"
      ? `# ${props.room.title}`
      : `${dmAssistant?.name ?? props.room.title}和${props.userName || "你"}的会话`;
  const toggleSubscribe = () => {
    if (actions.setTopicSubscription === undefined) return;
    const nextSubscribed = !subscribed;
    actions.setTopicSubscription(props.room.id, root.seq, nextSubscribed);
    flash(nextSubscribed ? "已订阅话题" : "已取消订阅");
  };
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

  let status: ReactNode = null;
  if (live && topicStatus !== "waiting") {
    status = (
      <span
        className="mx-thread-live"
        role="img"
        aria-label={topicStatus !== undefined ? TASK_WORDS[topicStatus] : "进行中"}
      >
        <Star />
      </span>
    );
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
              <span className="mx-thread-origin-prefix">来自：</span>
              <button
                type="button"
                className="mx-thread-room mx-thread-origin-link"
                onClick={() => actions.openRoom(props.room.id)}
              >
                {originLabel}
              </button>
            </div>
          </div>
        </div>
        <div className="mx-thread-head-acts">
          {canMultiSelect && (
            <button
              type="button"
              className="mx-icon-btn"
              aria-label={selecting ? "退出多选" : "多选消息"}
              aria-pressed={selecting}
              data-tip={selecting ? "退出多选" : "多选消息"}
              data-tip-pos="below"
              data-on={selecting || undefined}
              onClick={() => {
                if (selecting) exitSelect();
                else {
                  setSelectingTopicKey(currentTopicKey);
                  setSelectedSeqs([]);
                }
              }}
            >
              <ListChecksIcon />
            </button>
          )}
          {actions.setTopicSubscription !== undefined && (
            <button
              type="button"
              className="mx-icon-btn mx-thread-sub-btn"
              aria-label={subscribeLabel}
              aria-pressed={subscribed}
              data-tip={subscribeLabel}
              data-tip-pos="below"
              data-on={subscribed || undefined}
              onClick={toggleSubscribe}
            >
              {subscribed ? <BookmarkCheckIcon /> : <BookmarkPlusIcon />}
            </button>
          )}
          {showArchiveButton && (
            <button
              type="button"
              className="mx-icon-btn"
              aria-label={archiveLabel}
              data-tip={archiveLabel}
              data-tip-pos="below"
              onClick={toggleArchive}
            >
              {archived ? <RotateCcwIcon /> : <CircleCheckIcon />}
            </button>
          )}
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
              <ExternalLinkIcon />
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
                {expanded ? <Minimize2Icon /> : <Maximize2Icon />}
              </button>
            )
          )}
          <Menu>
            <MenuTrigger
              render={
                <button
                  type="button"
                  className="mx-icon-btn"
                  aria-label="更多"
                  data-tip="更多"
                  data-tip-pos="below"
                />
              }
            >
              <MoreHorizontalIcon />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuSub>
                <MenuSubTrigger>
                  <Share2Icon className="size-4" />
                  <span>分享到聊天…</span>
                </MenuSubTrigger>
                <MenuSubPopup>
                  {space.rooms.map((target) => (
                    <MenuItem key={target.id} onClick={() => shareToRoom(target)}>
                      <MenuItemLabel>
                        {target.kind === "channel" ? `# ${target.title}` : target.title}
                      </MenuItemLabel>
                    </MenuItem>
                  ))}
                </MenuSubPopup>
              </MenuSub>
              {canRename && (
                <MenuItem onClick={startRename}>
                  <SquarePenIcon className="size-4" />
                  <MenuItemLabel>重命名</MenuItemLabel>
                </MenuItem>
              )}
              {actions.setSessionSync !== undefined && (
                <MenuItem
                  onClick={() => {
                    const next = space.syncSessionMessages === false;
                    actions.setSessionSync?.(next);
                    flash(next ? "已开启会话消息同步" : "已关闭会话消息同步");
                  }}
                >
                  <RefreshCwIcon className="size-4" />
                  <MenuItemLabel>
                    {space.syncSessionMessages !== false
                      ? "同步会话消息：已开启"
                      : "同步会话消息：已关闭"}
                  </MenuItemLabel>
                </MenuItem>
              )}
            </MenuPopup>
          </Menu>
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
              <XIcon />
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
              selecting={selecting}
              selected={activeSelectedSeqs.includes(root.seq)}
              onToggleSelect={() => toggleSelectSeq(root.seq)}
              onStartSelect={canMultiSelect ? () => startSelectWith(root.seq) : undefined}
              onSelectUpToHere={canMultiSelect ? () => selectUpToSeq(root.seq) : undefined}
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
                selecting={selecting}
                selected={activeSelectedSeqs.includes(reply.seq)}
                onToggleSelect={() => toggleSelectSeq(reply.seq)}
                onStartSelect={canMultiSelect ? () => startSelectWith(reply.seq) : undefined}
                onSelectUpToHere={canMultiSelect ? () => selectUpToSeq(reply.seq) : undefined}
              />
            ))}
          </div>
        </div>
        {isAway && (
          <button
            type="button"
            className="mx-to-bottom"
            onClick={scrollToBottom}
            aria-label="回到最新消息"
          >
            <ArrowDownIcon className="size-3.5" />
            <span>回到最新</span>
          </button>
        )}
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
          actions={actions}
          userName={props.userName}
          thread={root.seq}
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
