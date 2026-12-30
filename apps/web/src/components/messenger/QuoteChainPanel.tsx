import type { EnvironmentId } from "@t3tools/contracts";
import { ArrowDownIcon, ChevronLeftIcon, Maximize2Icon, Minimize2Icon, XIcon } from "lucide-react";
import { useRef } from "react";

import { useMediaQuery } from "~/hooks/useMediaQuery";
import { BotSelectionToolbar } from "./BotSelectionToolbar";
import { LoadEarlierMessages } from "./LoadEarlierMessages";
import { MessageItem } from "./MessageItem";
import { MessengerComposer } from "./MessengerComposer";
import { useAutoScroll, useVisibleMessages } from "./messengerHooks";
import {
  assistantOf,
  quoteChainMessages,
  threadReplies,
  type MxActions,
  type MxMessage,
  type MxRoom,
  type MxSession,
  type MxSpace,
} from "./messengerModel";

/** A side drawer that stitches a main-flow quote chain in chronological order. */
export function QuoteChainPanel(props: {
  readonly space: MxSpace;
  readonly room: MxRoom;
  readonly environmentId?: EnvironmentId | null | undefined;
  readonly sessions: ReadonlyArray<MxSession>;
  readonly root: MxMessage;
  readonly now: number;
  readonly userName: string;
  readonly actions: MxActions;
  readonly expanded?: boolean;
  readonly onToggleExpand?: () => void;
  readonly onRestoreDraftRef?: ((restore: (text: string) => boolean) => void) | undefined;
  readonly demo?: boolean;
}) {
  const { space, root, now, actions } = props;
  const isMobile = useMediaQuery("max-md");
  const chain = quoteChainMessages(space, props.room.id, root.seq);
  const {
    attach: scrollRef,
    isAway,
    pauseFollowing,
    scrollToBottom,
    element: scrollElement,
  } = useAutoScroll();
  const {
    visible: visibleMessages,
    hiddenCount,
    step: loadStep,
    loadEarlier,
  } = useVisibleMessages(`chain:${props.room.id}:${root.seq}`, chain, {
    scrollElement,
    onBeforeLoadEarlier: pauseFollowing,
  });
  const quoteRef = useRef<(text: string) => boolean>(() => false);
  const replyTarget =
    chain.findLast(
      (candidate) =>
        candidate.kind !== "dispatch" &&
        candidate.kind !== "task-mirror" &&
        threadReplies(space, candidate.seq, props.room.id).length === 0,
    ) ??
    chain.at(-1) ??
    root;
  const working = chain.some((message) => message.state === "working" && message.queued !== true);
  const replyTargetAssistant = assistantOf(space, replyTarget.by);
  const defaultRoomAssistant =
    props.room.kind === "dm"
      ? assistantOf(space, props.room.assistantId)
      : props.room.autoReplyAssistantId !== undefined &&
          props.room.members.includes(props.room.autoReplyAssistantId)
        ? assistantOf(space, props.room.autoReplyAssistantId)
        : undefined;
  const recipient = replyTargetAssistant ?? defaultRoomAssistant;
  const expanded = props.expanded === true;
  const expandLabel = expanded ? "还原宽度" : "展开面板";
  const chainActions: MxActions = {
    ...actions,
    send(roomId, text, _thread, attachments, delivery) {
      return actions.send(roomId, text, undefined, attachments, delivery, replyTarget.seq);
    },
  };

  return (
    <aside className="mx-drawer" data-kind="thread" aria-label="引用链">
      <div className="mx-drawer-head">
        <button
          type="button"
          className="mx-icon-btn mx-mobile-only-btn mx-mobile-back-btn"
          aria-label="返回"
          onClick={actions.closePanel}
        >
          <ChevronLeftIcon className="size-4" />
        </button>
        <div className="mx-thread-head-main">
          <h2 className="mx-thread-heading">引用链</h2>
          <span className="mx-thread-room">
            {props.room.kind === "channel" ? `# ${props.room.title}` : props.room.title}
          </span>
          <span className="mx-quote-chain-pill">{chain.length} 条</span>
        </div>
        <div className="mx-thread-head-acts">
          {props.onToggleExpand !== undefined && (
            <button
              type="button"
              className="mx-icon-btn"
              aria-label={expandLabel}
              data-tip={expandLabel}
              data-tip-pos="below"
              data-on={expanded || undefined}
              onClick={props.onToggleExpand}
            >
              {expanded ? (
                <Minimize2Icon className="size-4" />
              ) : (
                <Maximize2Icon className="size-4" />
              )}
            </button>
          )}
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
        </div>
      </div>
      <div className="mx-scroll-wrap">
        <div
          className="mx-scroll"
          key={`chain-scroll-${props.room.id}-${root.seq}`}
          ref={scrollRef}
        >
          <div className="mx-scroll-inner">
            <LoadEarlierMessages hiddenCount={hiddenCount} step={loadStep} onLoad={loadEarlier} />
            <div className="mx-quote-chain" aria-label="历史引用链路">
              {visibleMessages.map((item) => (
                <MessageItem
                  key={item.seq}
                  space={space}
                  environmentId={props.environmentId}
                  sessions={props.sessions}
                  message={item}
                  now={now}
                  userName={props.userName}
                  actions={actions}
                  inThread
                  onExpandBody={pauseFollowing}
                  onOpenThread={(seq) => actions.openThread(props.room.id, seq)}
                />
              ))}
            </div>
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
      <MessengerComposer
        key={`chain-composer-${props.room.id}-${root.seq}`}
        draftKey={`bot:${props.room.id}:chain:${root.seq}`}
        space={space}
        room={props.room}
        environmentId={props.environmentId}
        demo={props.demo ?? false}
        actions={chainActions}
        userName={props.userName}
        replyTo={replyTarget}
        sessionBusy={working}
        {...(recipient === undefined ? {} : { topicRecipient: recipient.name })}
        onQuoteRef={(quote) => {
          quoteRef.current = quote;
        }}
        {...(props.onRestoreDraftRef === undefined
          ? {}
          : { onRestoreDraftRef: props.onRestoreDraftRef })}
      />
      {!isMobile ? (
        <BotSelectionToolbar viewport={scrollElement} onQuote={(text) => quoteRef.current(text)} />
      ) : null}
    </aside>
  );
}
