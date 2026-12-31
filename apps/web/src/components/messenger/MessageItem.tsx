import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  type EnvironmentId,
  ProviderDriverKind,
  type ScopedThreadRef,
  type ServerProvider,
  ThreadId,
} from "@t3tools/contracts";
import { BOT_REF_KEYWORDS, splitBotMentions } from "@t3tools/shared/botMentions";
import { useGT } from "gt-react";
import { useTheme } from "~/hooks/useTheme";
import { AssistantProposalBlock } from "./AssistantProposalBlock";
import { BotMentionPill } from "./BotMentionPill";
import { BotSessionWorkLog } from "./BotSessionWorkLog";
import { ForwardedBundleCard } from "./ForwardedBundleCard";
import { parentDirectoryOf } from "~/components/files/filesRootPreference";
import {
  globalRightPanelRef,
  hostRightPanel,
  useRightPanelStore,
  type FileSurfaceWorkspace,
} from "~/rightPanelStore";
import { useProjects, useQuietThreadShell } from "~/state/entities";
import {
  AtSignIcon,
  BellIcon,
  BrainIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsUpDownIcon,
  ClockIcon,
  CopyIcon,
  CornerDownRightIcon,
  FileTextIcon,
  ForwardIcon,
  GitForkIcon,
  ListChecksIcon,
  MessageSquareIcon,
  MoreHorizontalIcon,
  PaperclipIcon,
  PencilIcon,
  ReplyIcon,
  RotateCcwIcon,
  SearchIcon,
  SendIcon,
  BotIcon,
  SquareArrowOutUpRightIcon,
  TerminalIcon,
  Trash2Icon,
  Undo2Icon,
} from "lucide-react";
import { useLayoutEffect, useState, type CSSProperties, type ReactNode } from "react";

import { useAssetUrls, useAssetUrlState } from "~/assets/assetUrls";
import ChatMarkdown from "~/components/ChatMarkdown";
import { ExpandedImageDialog } from "~/components/chat/ExpandedImageDialog";
import type { ExpandedImagePreview } from "~/components/chat/ExpandedImagePreview";
import { HtmlRenderFrame } from "~/components/chat/HtmlRenderFrame";
import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import {
  ToolActivityIconView,
  type WorkEntryIconName,
} from "~/components/chat/TimelineToolActivityIcon";
import {
  Menu,
  MenuItem,
  MenuItemLabel,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { formatBytes } from "~/lib/formatBytes";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";

import {
  MobileBottomSheet,
  MobileBottomSheetItem,
  MobileBottomSheetSeparator,
} from "../mobile/MobileBottomSheet";
import { CollapsibleMessageBody } from "./CollapsibleMessageBody";
import { TaskDispatchRelay } from "./TaskDispatchRelay";
import {
  briefingGreetingZh,
  buildSnoozePresets,
  formatBriefingDateZh,
  formatSnoozeUntilZh,
  partitionDigestItems,
  shownDigestRowCount,
} from "./digestSnooze";
import { AssistantFace, IdentityFace } from "./Faces";
import { useFlash } from "./messengerContext";
import {
  ME,
  HOST,
  allAssistants,
  anyAssistantOf,
  assistantOf,
  elapsedText,
  fullDateTime,
  groupProcessItems,
  hhmm,
  isDepartedAssistant,
  messageTime,
  oneLine,
  partitionLiveProcess,
  quoteChainRootSeq,
  resolveTopicState,
  speakerName,
  stampKeys,
  stepDid,
  stepDoing,
  tally,
  TASK_WORDS,
  threadReplies,
  tookText,
  type MxActions,
  type MxChoice,
  type MxDigest,
  type MxDigestItem,
  type MxFile,
  type MxFileRef,
  type MxMessage,
  type MxPicture,
  type MxSession,
  type MxSpace,
  type ProcessTimelineEntry,
  type MxTask,
} from "./messengerModel";

/** The four-point star that beats while an assistant works; grey and still when it is not. */
export function Star(props: { readonly still?: boolean }) {
  return (
    <span className="mx-star" data-still={props.still || undefined}>
      <i className={props.still ? undefined : "mx-live-beat"} aria-hidden />
    </span>
  );
}

function Chevron() {
  return (
    <span className="mx-chev">
      <ChevronRightIcon />
    </span>
  );
}

/** The message this one answers, as a line above the bubble. */
function Quote(props: {
  readonly space: MxSpace;
  readonly quoted: MxMessage;
  readonly userName: string;
  readonly onOpenQuote?: ((quoted: MxMessage) => void) | undefined;
  readonly quoteTip?: string | undefined;
}) {
  const text =
    oneLine(props.quoted.text) ||
    (props.quoted.task !== undefined ? props.quoted.task.title : "") ||
    props.quoted.files?.[0]?.attachment.name ||
    (props.quoted.pictures !== undefined && props.quoted.pictures.length > 0 ? "[图片]" : "");
  const content = (
    <>
      <b>{speakerName(props.space, props.quoted.by, props.userName)}</b>
      <span>{text}</span>
    </>
  );
  if (props.onOpenQuote !== undefined) {
    const tip = props.quoteTip ?? "查看引用链";
    return (
      <button
        type="button"
        className="mx-quote mx-quote-btn"
        aria-label={`${tip}：${text || speakerName(props.space, props.quoted.by, props.userName)}`}
        data-tip={tip}
        data-tip-pos="below"
        onClick={() => props.onOpenQuote?.(props.quoted)}
      >
        {content}
      </button>
    );
  }
  return <div className="mx-quote">{content}</div>;
}

function SubagentProviderIcon(props: {
  readonly driver?: string | undefined;
  readonly providerInstanceId?: string | undefined;
}) {
  const driver = props.driver?.trim();
  if (!driver) {
    return <BotIcon className="size-3.5" />;
  }
  return (
    <ProviderInstanceIcon
      driverKind={ProviderDriverKind.make(driver)}
      displayName={props.providerInstanceId ?? driver}
      size="compact"
      iconClassName="size-3.5"
    />
  );
}

function stepIconName(k: string): WorkEntryIconName {
  switch (k) {
    case "think":
      return "brain";
    case "read":
    case "shot":
      return "eye";
    case "find":
      return "search";
    case "edit":
      return "square-pen";
    case "shell":
    case "test":
      return "terminal";
    case "check":
      return "check";
    case "web":
      return "globe";
    case "git":
    case "commit":
      return "code";
    case "write":
      return "message-circle";
    case "subagent":
      return "bot";
    case "tool":
    default:
      return "wrench";
  }
}

function formatStepTime(at: number | undefined): string | undefined {
  if (at === undefined || !Number.isFinite(at)) return undefined;
  const date = new Date(at);
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function StepIcon(props: {
  readonly step: {
    readonly k: string;
    readonly failed?: boolean;
    readonly driver?: string;
    readonly providerInstanceId?: string;
  };
}) {
  const { step } = props;
  if (step.failed) {
    return (
      <span className="mx-step-icon" aria-hidden>
        <ToolActivityIconView
          icon={undefined}
          fallbackName="x"
          className="block size-3.5 shrink-0 stroke-2"
          muted={false}
        />
      </span>
    );
  }
  if (step.k === "subagent") {
    return (
      <span
        className="mx-step-icon mx-proc-subagent-icon mx-subagent-icon"
        data-provider-driver={step.driver}
      >
        <SubagentProviderIcon driver={step.driver} providerInstanceId={step.providerInstanceId} />
      </span>
    );
  }
  return (
    <span className="mx-step-icon" aria-hidden>
      <ToolActivityIconView
        icon={undefined}
        fallbackName={stepIconName(step.k)}
        className="block size-3.5 shrink-0 stroke-2"
        muted
      />
    </span>
  );
}

function StepRow(props: {
  readonly step: {
    readonly k: string;
    readonly target?: string;
    readonly failed?: boolean;
    readonly driver?: string;
    readonly providerInstanceId?: string;
    readonly at?: number;
    readonly detail?: string;
  };
  readonly label: string;
}) {
  const { step, label } = props;
  const [expanded, setExpanded] = useState(false);
  const detailText = step.detail?.trim() ?? "";
  const rawTarget = step.target?.trim() ?? "";
  const isDuplicateLabel =
    detailText === label.trim() ||
    (rawTarget !== "" && detailText === rawTarget && !detailText.includes("\n"));
  const expandable = detailText !== "" && !isDuplicateLabel;
  const timeText = formatStepTime(step.at);
  const isMono = step.k === "shell";
  const isInlineTargetCode =
    step.target !== undefined &&
    step.k !== "think" &&
    step.k !== "shell" &&
    step.k !== "read" &&
    !step.failed &&
    label.endsWith(step.target);
  const inner = (
    <>
      <StepIcon step={step} />
      <span className={isMono ? "mx-step-text mx-step-text-mono" : "mx-step-text"}>
        {isInlineTargetCode ? (
          <>
            {label.slice(0, label.length - (step.target?.length ?? 0))}
            <code>{step.target}</code>
          </>
        ) : (
          label
        )}
      </span>
      {timeText !== undefined && <span className="mx-step-time">{timeText}</span>}
      {expandable && (
        <span className="mx-step-chev" data-open={expanded || undefined} aria-hidden>
          <Chevron />
        </span>
      )}
    </>
  );

  if (!expandable) {
    return <li data-failed={step.failed || undefined}>{inner}</li>;
  }

  return (
    <li className="mx-step-expandable" data-failed={step.failed || undefined}>
      <button
        type="button"
        className="mx-step-row-btn"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        {inner}
      </button>
      {expanded && (
        <div
          className={step.k === "think" ? "mx-step-detail mx-step-detail-prose" : "mx-step-detail"}
        >
          {detailText}
        </div>
      )}
    </li>
  );
}

function StepList(props: {
  readonly trail: ReadonlyArray<{
    readonly k: string;
    readonly target?: string;
    readonly failed?: boolean;
    readonly driver?: string;
    readonly providerInstanceId?: string;
    readonly at?: number;
    readonly detail?: string;
  }>;
}) {
  const [earlier, setEarlier] = useState(false);
  const trail = props.trail;
  const shown = earlier ? trail : trail.slice(-6);
  const hidden = trail.length - shown.length;
  const lines = stampKeys(shown.map((step) => stepDid(step)));
  return (
    <ul className="mx-steps">
      {hidden > 0 && (
        <li>
          <button type="button" className="mx-steps-earlier" onClick={() => setEarlier(true)}>
            <span className="mx-step-icon" aria-hidden>
              <ChevronsUpDownIcon className="block size-3.5 shrink-0 stroke-2 opacity-70" />
            </span>
            <span className="mx-step-text">更早的 {hidden} 步</span>
          </button>
        </li>
      )}
      {shown.map((step, index) => {
        const line = lines[index];
        if (line === undefined) return null;
        return <StepRow key={line.key} step={step} label={line.value} />;
      })}
    </ul>
  );
}

function QuoteList(props: {
  readonly space: MxSpace;
  readonly quoted: ReadonlyArray<MxMessage>;
  readonly userName: string;
  readonly onOpenQuote?: ((quoted: MxMessage) => void) | undefined;
  readonly quoteTip?: string | undefined;
}) {
  if (props.quoted.length === 0) return null;
  return (
    <>
      {props.quoted.map((item) => (
        <Quote
          key={item.seq}
          space={props.space}
          quoted={item}
          userName={props.userName}
          onOpenQuote={props.onOpenQuote}
          quoteTip={props.quoteTip}
        />
      ))}
    </>
  );
}

function QueuedTopicReply(props: {
  readonly space: MxSpace;
  readonly quoted: ReadonlyArray<MxMessage>;
  readonly userName: string;
  readonly onOpenQuote?: ((quoted: MxMessage) => void) | undefined;
  readonly onSteer?: (() => void) | undefined;
}) {
  const gt = useGT();
  return (
    <div className="mx-bubble mx-queued-bubble w-fit max-w-full">
      <QuoteList
        space={props.space}
        quoted={props.quoted}
        userName={props.userName}
        onOpenQuote={props.onOpenQuote}
      />
      <div className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
        <span className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <span className="mx-wait-dots text-info-foreground" aria-hidden>
            <span />
            <span />
            <span />
          </span>
          <span role="status">{gt`Queued`}</span>
        </span>
        {props.onSteer !== undefined && (
          <button type="button" className="mx-steer-pill" onClick={props.onSteer}>
            <CornerDownRightIcon className="size-3.5" aria-hidden />
            {gt`Steer into session`}
          </button>
        )}
      </div>
    </div>
  );
}

type LiveActionKind =
  | "think"
  | "read"
  | "search"
  | "edit"
  | "shell"
  | "write"
  | "subagent"
  | "dispatch"
  | "wait";

function resolveLiveActionKind(args: {
  readonly waiting: boolean;
  readonly last: { k: string; target?: string } | undefined;
  readonly statusText: string | undefined;
  readonly hasNotes: boolean;
  readonly hasActiveSubtask: boolean;
}): LiveActionKind {
  if (args.waiting) return "wait";
  if (
    args.last?.k === "subagent" ||
    args.statusText?.startsWith("子代理") === true ||
    args.statusText?.includes("个子代理") === true
  ) {
    return "subagent";
  }
  const kind = args.last?.k;
  if (kind === "read") return "read";
  if (kind === "find" || kind === "web" || kind === "git") return "search";
  if (kind === "edit" || kind === "commit") return "edit";
  if (kind === "shell" || kind === "test" || kind === "check") return "shell";
  if (kind === "write" || args.statusText === "在写回答" || (kind === undefined && args.hasNotes)) {
    return "write";
  }
  if (args.hasActiveSubtask || (kind === "tool" && args.last?.target === "chat_start_task")) {
    return "dispatch";
  }
  return "think";
}

function LiveActionIcon(props: {
  readonly kind: LiveActionKind;
  readonly subagentSteps?: ReadonlyArray<{
    readonly driver?: string;
    readonly providerInstanceId?: string;
  }>;
}) {
  switch (props.kind) {
    case "read":
      return <FileTextIcon />;
    case "search":
      return <SearchIcon />;
    case "edit":
      return <PencilIcon />;
    case "shell":
      return <TerminalIcon />;
    case "write":
      return <MessageSquareIcon />;
    case "subagent": {
      const steps = props.subagentSteps ?? [];
      if (steps.length > 1) {
        const seenCounts = new Map<string, number>();
        const stackItems = steps.slice(0, 3).map((step) => {
          const base = step.providerInstanceId ?? step.driver ?? "subagent";
          const seen = (seenCounts.get(base) ?? 0) + 1;
          seenCounts.set(base, seen);
          return { key: `${base}#${seen}`, step };
        });
        return (
          <span className="mx-live-subagent-stack">
            {stackItems.map(({ key, step }) => (
              <span
                key={key}
                className="mx-live-subagent-avatar"
                data-provider-driver={step.driver}
              >
                <SubagentProviderIcon
                  driver={step.driver}
                  providerInstanceId={step.providerInstanceId}
                />
              </span>
            ))}
          </span>
        );
      }
      const only = steps[0];
      return (
        <SubagentProviderIcon driver={only?.driver} providerInstanceId={only?.providerInstanceId} />
      );
    }
    case "dispatch":
      return <SendIcon />;
    case "wait":
      return <ClockIcon />;
    case "think":
    default:
      return <BrainIcon />;
  }
}

function ProcessStepGroupRow(props: {
  readonly entry: Extract<ProcessTimelineEntry, { kind: "steps" }>;
}) {
  const { entry } = props;
  const [open, setOpen] = useState(false);
  if (entry.steps.length === 1) {
    const step = entry.steps[0]!;
    return (
      <ul className="mx-steps mx-proc-single-list">
        <StepRow step={step} label={stepDid(step)} />
      </ul>
    );
  }
  return (
    <div className="mx-proc-group" data-open={open || undefined}>
      <button
        type="button"
        className="mx-proc-group-head"
        aria-expanded={open}
        data-failed={entry.hasFailure || undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="mx-proc-step-dot" aria-hidden />
        <span className="mx-proc-group-label">{entry.summary}</span>
        <Chevron />
      </button>
      {open && <StepList trail={entry.steps} />}
    </div>
  );
}

function ProcessThoughtRow(props: { readonly text: string }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="mx-proc-thought-wrap">
      <button
        type="button"
        className="mx-proc-thought mx-proc-thought-btn"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        <BrainIcon className="mx-proc-thought-icon" aria-hidden />
        <span className="mx-proc-thought-text">{props.text}</span>
        <span className="mx-step-chev" data-open={expanded || undefined} aria-hidden>
          <Chevron />
        </span>
      </button>
      {expanded && <div className="mx-step-detail mx-step-detail-prose">{props.text}</div>}
    </div>
  );
}

/** Session-aligned chronological process timeline: grouped tool steps, reasoning, and non-conclusion text. */
function ProcessTimeline(props: {
  readonly entries: ReadonlyArray<ProcessTimelineEntry>;
  readonly markdownContext?: MarkdownContext | undefined;
}) {
  return (
    <div className="mx-proc-timeline">
      {props.entries.map((entry) => {
        if (entry.kind === "steps") {
          return <ProcessStepGroupRow key={entry.key} entry={entry} />;
        }
        if (entry.kind === "thought") {
          return <ProcessThoughtRow key={entry.key} text={entry.text} />;
        }
        return (
          <div key={entry.key} className="mx-proc-msg">
            {props.markdownContext !== undefined ? (
              <Markdown text={entry.text} context={props.markdownContext} />
            ) : (
              <p>{entry.text}</p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function formatFoldedProcessLabel(stepCount: number, messageCount: number): string {
  const parts: string[] = [];
  if (stepCount > 0) parts.push(`已执行 ${stepCount} 步`);
  if (messageCount > 0) parts.push(`${messageCount} 条过程记录`);
  return parts.length > 0 ? parts.join(" · ") : "历史过程";
}

/** An assistant's turn under way: session-synced live process with historical folding + active status bar. */
const TRANSIENT_STARTUP_NOTES = new Set(["重新开始执行", "前置任务已完成，排队启动中"]);

function visibleNotes(notes: ReadonlyArray<string>, hasProgress: boolean): ReadonlyArray<string> {
  if (!hasProgress) return notes;
  return notes.filter((note) => !TRANSIENT_STARTUP_NOTES.has(note));
}

function LiveStatus(props: {
  readonly space: MxSpace;
  readonly message: MxMessage;
  readonly now: number;
  readonly userName: string;
  readonly quoted: ReadonlyArray<MxMessage>;
  readonly sessionRef?: ScopedThreadRef | undefined;
  readonly markdownContext?: MarkdownContext | undefined;
  readonly onOpenQuote?: ((quoted: MxMessage) => void) | undefined;
  readonly onStop?: (() => void) | undefined;
  readonly dockedThreadEntry?: ReactNode;
}) {
  const { space, message, now } = props;
  const gt = useGT();
  const trail = message.trail ?? [];
  const processItems = message.process ?? [];
  const notes = visibleNotes(message.notes ?? [], trail.length > 0 || processItems.length > 0);
  const liveProcess = partitionLiveProcess(processItems);
  const [open, setOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const last = liveProcess.activeStep ?? trail.at(-1);
  const waiting = message.waiting === true;
  const hasDockedThread = props.dockedThreadEntry !== undefined;
  const hasFoldedHistory = liveProcess.foldedEntries.length > 0;
  const hasProcessAboveBar =
    hasFoldedHistory ||
    liveProcess.activeMessage !== undefined ||
    liveProcess.activeThought !== undefined;
  const activeSubtask = hasDockedThread
    ? threadReplies(space, message.seq, message.roomId)
        .map((reply) => reply.task)
        .findLast(
          (candidate): candidate is NonNullable<MxMessage["task"]> =>
            candidate !== undefined &&
            (candidate.status === "running" ||
              candidate.status === "queued" ||
              candidate.status === "waiting_dependency" ||
              candidate.status === "waiting"),
        )
    : undefined;
  const activeSubtaskDoer =
    activeSubtask === undefined ? undefined : assistantOf(space, activeSubtask.doerId);
  const activeSubagentSteps = processItems
    .filter((item) => item.kind === "step" && item.step.k === "subagent" && item.active === true)
    .map((item) => (item.kind === "step" ? item.step : undefined))
    .filter((step): step is NonNullable<typeof step> => step !== undefined);
  const fallbackSubagentStep =
    last?.k === "subagent" ? last : trail.findLast((step) => step.k === "subagent");
  const subagentSteps =
    activeSubagentSteps.length > 0
      ? activeSubagentSteps
      : fallbackSubagentStep !== undefined
        ? [fallbackSubagentStep]
        : [];
  const actionKind = resolveLiveActionKind({
    waiting,
    last,
    statusText: message.statusText,
    hasNotes: notes.length > 0 || liveProcess.activeMessage !== undefined,
    hasActiveSubtask: activeSubtask !== undefined,
  });
  const word = waiting
    ? "等你回答"
    : (message.statusText ??
      (actionKind === "dispatch" && activeSubtaskDoer !== undefined
        ? `已派发给 ${activeSubtaskDoer.name}，等待结果`
        : last === undefined
          ? message.startedAt === undefined
            ? "正在思考…"
            : gt`Reading your message`
          : stepDoing(last)));
  const waited = now - (message.startedAt ?? message.at);
  const counts = tally(trail);
  return (
    <div
      className="mx-bubble"
      data-kind="live"
      data-filled={notes.length > 0 || hasProcessAboveBar || undefined}
      data-waiting={waiting || undefined}
      data-open={open || undefined}
      data-has-thread={hasDockedThread || undefined}
    >
      <QuoteList
        space={space}
        quoted={props.quoted}
        userName={props.userName}
        onOpenQuote={props.onOpenQuote}
      />
      <BotSessionWorkLog
        sessionRef={props.sessionRef}
        cwd={props.markdownContext?.cwd}
        isWorking
        startedAt={message.startedAt}
        messageAt={message.at}
        onStop={props.onStop}
        fallback={
          <>
            <div ref={!waiting ? observeVisibleAnimation : undefined} className="mx-live-bar">
              <button
                type="button"
                className="mx-live-head"
                aria-expanded={open}
                onClick={() => setOpen((value) => !value)}
              >
                <span
                  className="mx-live-icon"
                  data-action={actionKind}
                  data-provider-driver={
                    actionKind === "subagent" ? subagentSteps[0]?.driver : undefined
                  }
                  aria-hidden
                >
                  <LiveActionIcon kind={actionKind} subagentSteps={subagentSteps} />
                </span>
                <span className={waiting ? "mx-live-text" : "mx-live-text live-tool-shine"}>
                  {word}
                </span>
                {waited >= (message.startedAt === undefined ? 60_000 : 1_000) && (
                  <span className="mx-live-time">{elapsedText(waited)}</span>
                )}
                <Chevron />
              </button>
              {props.onStop !== undefined && (
                <button type="button" className="mx-live-stop" onClick={props.onStop}>
                  <span className="mx-live-stop-dot" aria-hidden />
                  <span>停止</span>
                </button>
              )}
            </div>
            {open && (
              <div className="mx-work-body">
                {trail.length > 0 ? <StepList trail={trail} /> : <p>还没动手</p>}
              </div>
            )}
            {hasFoldedHistory && (
              <div className="mx-proc-fold" data-open={historyOpen || undefined}>
                <button
                  type="button"
                  className="mx-proc-fold-head"
                  aria-expanded={historyOpen}
                  onClick={() => setHistoryOpen((value) => !value)}
                >
                  <span>
                    {formatFoldedProcessLabel(
                      liveProcess.foldedStepCount,
                      liveProcess.foldedMessageCount,
                    )}
                  </span>
                  <Chevron />
                </button>
                {historyOpen && (
                  <div className="mx-proc-fold-body">
                    <ProcessTimeline
                      entries={liveProcess.foldedEntries}
                      markdownContext={props.markdownContext}
                    />
                  </div>
                )}
              </div>
            )}
            {liveProcess.activeThought !== undefined && (
              <div className="mx-proc-thought mx-proc-thought-live">
                <BrainIcon className="mx-proc-thought-icon" aria-hidden />
                <span className="mx-proc-thought-text">{liveProcess.activeThought.text}</span>
              </div>
            )}
            {liveProcess.activeMessage !== undefined && (
              <div
                className="mx-proc-live-msg"
                data-streaming={liveProcess.activeMessage.streaming || undefined}
              >
                {props.markdownContext !== undefined ? (
                  <Markdown text={liveProcess.activeMessage.text} context={props.markdownContext} />
                ) : (
                  <p>{liveProcess.activeMessage.text}</p>
                )}
              </div>
            )}
            {counts.length > 1 && !hasProcessAboveBar && (
              <div className="mx-tally">
                {counts.map((count) => (
                  <span key={count.label}>
                    {count.label} <b>{count.count}</b>
                  </span>
                ))}
              </div>
            )}
          </>
        }
      />
      {notes.length > 0 && (
        <div className="mx-notes">
          {stampKeys(notes).map((note) => (
            <p key={note.key}>{note.value}</p>
          ))}
        </div>
      )}
      {props.dockedThreadEntry}
    </div>
  );
}

/** 「✓ 处理了 5s ›」 over a finished answer; opens to historical reasoning, non-conclusion text, and tool groups. */
function WorkLine(props: {
  readonly message: MxMessage;
  readonly sessionRef?: ScopedThreadRef | undefined;
  readonly markdownContext?: MarkdownContext | undefined;
  readonly sessionTitle?: string | undefined;
  readonly onOpenSession?: (() => void) | undefined;
}) {
  const { message } = props;
  const [open, setOpen] = useState(false);
  const trail = message.trail ?? [];
  const processEntries = groupProcessItems(message.process ?? []);
  const notes = visibleNotes(message.notes ?? [], trail.length > 0 || processEntries.length > 0);
  const took = message.tookMs ?? 0;
  const hasFallbackWork =
    took >= 60_000 || trail.length > 0 || notes.length > 0 || processEntries.length > 0;
  const summaryLabel = took > 0 ? `处理了 ${tookText(took)}` : "查看过程";
  const fallbackNode = hasFallbackWork ? (
    <div className="mx-work" data-open={open || undefined}>
      <button
        type="button"
        className="mx-work-head"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="mx-check">
          <CheckIcon />
        </span>
        {summaryLabel}
        <Chevron />
      </button>
      {open && (
        <div className="mx-work-body">
          {stampKeys(notes).map((note) => (
            <p key={note.key}>{note.value}</p>
          ))}
          {processEntries.length > 0 ? (
            <ProcessTimeline entries={processEntries} markdownContext={props.markdownContext} />
          ) : (
            trail.length > 0 && <StepList trail={trail} />
          )}
          {props.onOpenSession !== undefined && (
            <button type="button" className="mx-link" onClick={props.onOpenSession}>
              看完整过程
              <SquareArrowOutUpRightIcon />
            </button>
          )}
        </div>
      )}
    </div>
  ) : null;
  if (props.sessionRef === undefined) return fallbackNode;
  return (
    <BotSessionWorkLog
      sessionRef={props.sessionRef}
      cwd={props.markdownContext?.cwd}
      isWorking={false}
      startedAt={message.startedAt}
      messageAt={message.at}
      fallback={fallbackNode}
    />
  );
}

export { TASK_WORDS };

function TaskMirrorCard(props: {
  readonly space: MxSpace;
  readonly task: MxTask;
  readonly onOpen: () => void;
}) {
  const { space, task } = props;
  const gt = useGT();
  const requesterName = anyAssistantOf(space, task.requesterId)?.name ?? task.requesterId;
  const originRoom = space.rooms.find((candidate) => candidate.id === task.roomId);
  const source =
    originRoom?.kind === "channel"
      ? gt`Assigned by ${{ requesterName }} · From ${{ channelName: originRoom.title }}`
      : gt`Assigned by ${{ requesterName }}`;
  const status = {
    queued: gt`Queued`,
    waiting_dependency: TASK_WORDS.waiting_dependency,
    running: gt`In progress`,
    waiting: gt`Waiting for you`,
    done: gt`Completed`,
    failed: gt`Unfinished`,
  }[task.status];
  const statusTone =
    task.status === "done"
      ? "done"
      : task.status === "failed"
        ? "failed"
        : task.status === "waiting" || task.status === "waiting_dependency"
          ? "warn"
          : "working";
  return (
    <button type="button" className="mx-task-mirror" onClick={props.onOpen}>
      <div className="mx-task-mirror-head">
        <span className="mx-task-mirror-title">{task.title}</span>
        <span className="mx-task-mirror-meta">
          <span className="mx-task-mirror-pill" data-tone={statusTone}>
            {task.status === "done" ? "✓ " : "● "}
            {status}
          </span>
        </span>
      </div>
      <div className="mx-task-mirror-sub">
        <span>{source}</span>
        <Chevron />
      </div>
    </button>
  );
}

/** Mira-style main-flow task bubble: dispatch shows natural copy (thread link below); report keeps the bubble clean (topic link sits below). */
function TaskReportBubble(props: {
  readonly space: MxSpace;
  readonly message: MxMessage;
  readonly userName: string;
  readonly quoted: ReadonlyArray<MxMessage>;
  readonly actions: MxActions;
  readonly onOpenQuote?: ((quoted: MxMessage) => void) | undefined;
  readonly onExpandBody?: (() => void) | undefined;
  readonly markdownContext: MarkdownContext;
  readonly dockedThreadEntry?: ReactNode;
}) {
  const { space, message } = props;
  const mentionsMe = message.by !== ME && message.mentions?.includes("user") === true;
  return (
    <div
      className="mx-bubble"
      data-kind={message.kind}
      data-has-thread={props.dockedThreadEntry !== undefined || undefined}
      data-mention-me={mentionsMe || undefined}
    >
      <QuoteList
        space={space}
        quoted={props.quoted}
        userName={props.userName}
        onOpenQuote={props.onOpenQuote}
      />
      {message.text !== "" && (
        <CollapsibleMessageBody onExpand={props.onExpandBody}>
          <Markdown
            text={message.text}
            context={props.markdownContext}
            highlightUserMention={mentionsMe}
          />
        </CollapsibleMessageBody>
      )}
      <MessageArtifacts
        message={message}
        environmentId={props.markdownContext.environmentId}
        threadRef={props.markdownContext.threadRef}
        cwd={props.markdownContext.cwd}
      />
      {props.dockedThreadEntry}
    </div>
  );
}

/** Strips inline markdown link targets and code backticks for clean topic preview lines. */
function previewPlainText(text: string): string {
  return oneLine(text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/`([^`]+)`/g, "$1"));
}

/** The way into a topic, docked inside or under the bubble it hangs under. */
function ThreadEntry(props: {
  readonly space: MxSpace;
  readonly message: MxMessage;
  readonly userName: string;
  readonly docked?: boolean | undefined;
  readonly active?: boolean | undefined;
  readonly onOpen: () => void;
}) {
  const { space, message, userName } = props;
  const topicState = resolveTopicState(space, message.roomId, message.seq, { root: message });
  const {
    replies,
    tasks: topicTasks,
    status,
    archived,
    live,
    primaryTask: activeTask,
    activeActorId,
  } = topicState;
  const doer = activeTask === undefined ? undefined : anyAssistantOf(space, activeTask.doerId);
  const activeActor =
    activeActorId === undefined ? doer : (anyAssistantOf(space, activeActorId) ?? doer);
  const failed = !live && !archived && status === "failed";
  const allDone = !live && !archived && status === "done" && topicTasks.length > 0;
  const authorIds = [
    ...new Set([...replies.map((reply) => reply.by), ...topicTasks.map((item) => item.doerId)]),
  ].filter((id) => id !== ME);
  const faces =
    authorIds.length === 0 && doer !== undefined
      ? [doer]
      : authorIds
          .map((id) => anyAssistantOf(space, id))
          .filter((assistant) => assistant !== undefined)
          .slice(0, 4);
  let label: ReactNode;
  if (live && status !== undefined) {
    label = (
      <b data-warn={status !== "running" || undefined}>
        {activeActor?.name ?? ""} {status === "running" ? "工作中" : TASK_WORDS[status]}
      </b>
    );
  } else if (archived) {
    label = (
      <b data-done={status !== "failed" || undefined} data-warn={status === "failed" || undefined}>
        {status === "failed" ? "已收尾 · 没做完" : "已收尾"}
        {replies.length > 0 ? ` · ${replies.length} 条` : ""}
      </b>
    );
  } else if (failed) {
    label = <b data-warn>{doer?.name ?? ""} 没做完</b>;
  } else if (allDone && replies.length > 0) {
    label = <b data-done>✓ 已完成 · {replies.length} 条</b>;
  } else if (replies.length > 0) {
    label = <b>{replies.length} 条讨论</b>;
  } else {
    label = <b>{doer?.name ?? ""} 已完成</b>;
  }

  const previewItems = replies
    .map((reply) => {
      const cleaned = previewPlainText(reply.text);
      if (cleaned !== "") {
        return {
          seq: reply.seq,
          who: speakerName(space, reply.by, userName),
          text: cleaned,
        };
      }
      if (reply.state === "working") {
        const hasProgress = (reply.trail?.length ?? 0) > 0 || (reply.process?.length ?? 0) > 0;
        const note = visibleNotes(reply.notes ?? [], hasProgress).at(-1);
        return {
          seq: reply.seq,
          who: speakerName(space, reply.by, userName),
          text: note ? previewPlainText(note) : "正在处理…",
        };
      }
      return undefined;
    })
    .filter((item): item is { seq: number; who: string; text: string } => item !== undefined)
    .slice(-3);

  return (
    <button
      type="button"
      className="mx-thread"
      data-docked={props.docked || undefined}
      data-active={props.active || undefined}
      data-working={live || undefined}
      data-has-preview={previewItems.length > 0 || undefined}
      onClick={props.onOpen}
    >
      <span className="mx-thread-row">
        <span className="mx-thread-avs">
          {faces.map((assistant) => (
            <AssistantFace key={assistant.id} assistant={assistant} size={18} ring working={live} />
          ))}
        </span>
        {label}
        {replies.length > 0 &&
          (() => {
            const latestAt = replies.at(-1)?.at ?? message.at;
            return (
              <span
                className="mx-thread-time"
                data-tip={fullDateTime(latestAt)}
                data-tip-pos="above"
              >
                {messageTime(latestAt, space.now)}
              </span>
            );
          })()}
        <Chevron />
      </span>
      {previewItems.length > 0 && (
        <span className="mx-thread-previews">
          {previewItems.map((item) => (
            <span key={item.seq} className="mx-thread-line">
              <strong>{item.who}:</strong> {item.text}
            </span>
          ))}
        </span>
      )}
    </button>
  );
}

function Pictures(props: {
  readonly pictures: ReadonlyArray<MxPicture>;
  readonly environmentId?: EnvironmentId | undefined;
}) {
  const attachmentResources = props.pictures.flatMap((picture) =>
    picture.previewUrl === undefined && picture.attachment?.type === "image"
      ? [{ _tag: "attachment" as const, attachmentId: picture.attachment.id }]
      : [],
  );
  if (props.environmentId !== undefined && attachmentResources.length > 0) {
    return (
      <EnvironmentPictures
        pictures={props.pictures}
        environmentId={props.environmentId}
        attachmentResources={attachmentResources}
      />
    );
  }
  return <PicturesGrid pictures={props.pictures} environmentId={props.environmentId} />;
}

/** Resolves server-stored attachment URLs for a message's pictures. */
function EnvironmentPictures(props: {
  readonly pictures: ReadonlyArray<MxPicture>;
  readonly environmentId: EnvironmentId;
  readonly attachmentResources: ReadonlyArray<{
    readonly _tag: "attachment";
    readonly attachmentId: string;
  }>;
}) {
  const resolvedUrls = useAssetUrls(props.environmentId, props.attachmentResources);
  const urlByAttachmentId = new Map<string, string>();
  for (const [index, resource] of props.attachmentResources.entries()) {
    const url = resolvedUrls[index];
    if (url !== null && url !== undefined) {
      urlByAttachmentId.set(resource.attachmentId, url);
    }
  }
  return (
    <PicturesGrid
      pictures={props.pictures}
      environmentId={props.environmentId}
      urlByAttachmentId={urlByAttachmentId}
    />
  );
}

function PicturesGrid(props: {
  readonly pictures: ReadonlyArray<MxPicture>;
  readonly environmentId?: EnvironmentId | undefined;
  readonly urlByAttachmentId?: ReadonlyMap<string, string> | undefined;
}) {
  const gt = useGT();
  const [expandedPreview, setExpandedPreview] = useState<ExpandedImagePreview | null>(null);
  const resolvedPictures = props.pictures.map((picture) => {
    const attachmentId = picture.attachment?.type === "image" ? picture.attachment.id : undefined;
    const src =
      picture.previewUrl ??
      (attachmentId !== undefined ? props.urlByAttachmentId?.get(attachmentId) : undefined) ??
      null;
    return { picture, attachmentId, src };
  });

  const openPicturePreview = (clickedPicture: MxPicture) => {
    const previewable = resolvedPictures.filter(
      (entry): entry is typeof entry & { readonly src: string } => entry.src !== null,
    );
    const selectedIndex = previewable.findIndex((entry) => entry.picture === clickedPicture);
    if (selectedIndex < 0) return;
    setExpandedPreview({
      images: previewable.map(({ picture, attachmentId, src }) => ({
        src,
        name: picture.name,
        ...(picture.attachment?.mimeType ? { mimeType: picture.attachment.mimeType } : {}),
        actionsSource: {
          kind: "image",
          name: picture.name,
          src,
          ...(attachmentId !== undefined && props.environmentId !== undefined
            ? {
                asset: {
                  environmentId: props.environmentId,
                  resource: { _tag: "attachment" as const, attachmentId },
                },
              }
            : {}),
        },
      })),
      index: selectedIndex,
    });
  };

  return (
    <>
      <div className="mx-pics">
        {resolvedPictures.map(({ picture, src }, index) => (
          <div
            key={picture.attachment?.id ?? `${picture.name}:${index}`}
            className="mx-pic"
            style={
              picture.hue === undefined ? undefined : ({ "--pic-h": picture.hue } as CSSProperties)
            }
          >
            {src !== null ? (
              <button
                type="button"
                className="mx-pic-btn mx-pic-btn-zoom"
                aria-label={gt`Preview ${{ label: picture.name }}`}
                onClick={() => openPicturePreview(picture)}
              >
                <img src={src} alt={picture.name} loading="lazy" />
              </button>
            ) : null}
          </div>
        ))}
      </div>
      {expandedPreview !== null && (
        <ExpandedImageDialog preview={expandedPreview} onClose={() => setExpandedPreview(null)} />
      )}
    </>
  );
}

function Files(props: { readonly files: ReadonlyArray<MxFile> }) {
  return (
    <div className="mx-msg-files">
      {props.files.map((file) => (
        <span
          key={file.attachment.id}
          className="mx-msg-file"
          data-tip={file.attachment.name}
          data-tip-pos="above"
        >
          <PaperclipIcon />
          <span className="mx-msg-file-name">{file.attachment.name}</span>
          <span className="mx-msg-file-size">{formatBytes(file.attachment.sizeBytes)}</span>
        </span>
      ))}
    </div>
  );
}

const IMAGE_FILE_REF_RE = /\.(?:png|jpe?g|webp|gif|svg|bmp|ico)$/i;

function isAbsoluteFileRefPath(filePath: string): boolean {
  return filePath.startsWith("/") || filePath.startsWith("~/") || /^[a-zA-Z]:[\\/]/.test(filePath);
}

function resolveFileRefPath(ref: MxFileRef, fallbackCwd?: string): string {
  if (isAbsoluteFileRefPath(ref.path)) return ref.path;
  const base = ref.workspace?.trim() || fallbackCwd?.trim();
  if (base !== undefined && base !== "") {
    return `${base.replace(/[\\/]+$/, "")}/${ref.path.replace(/^[\\/]+/, "")}`;
  }
  return ref.path;
}

function fileRefDisplayName(ref: MxFileRef): string {
  if (ref.name !== undefined && ref.name !== "") return ref.name;
  return ref.path.split(/[\\/]/).pop() ?? ref.path;
}

function WorkspacePicture(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly path: string;
  readonly name: string;
  readonly onOpen?: (() => void) | undefined;
}) {
  const asset = useAssetUrlState(props.environmentId, {
    _tag: "draft-workspace-file",
    cwd: props.cwd,
    path: props.path,
  });
  if (asset._tag !== "Success") return null;
  const img = <img src={asset.url} alt={props.name} loading="lazy" />;
  if (props.onOpen === undefined) return img;
  return (
    <button
      type="button"
      className="mx-pic-btn"
      onClick={props.onOpen}
      aria-label={props.name}
      data-tip={props.name}
      data-tip-pos="above"
    >
      {img}
    </button>
  );
}

function FileRefs(props: {
  readonly fileRefs: ReadonlyArray<MxFileRef>;
  readonly environmentId?: EnvironmentId | undefined;
  readonly cwd?: string | undefined;
}) {
  const imageRefs: Array<{
    ref: MxFileRef;
    resolved: string;
    name: string;
    cwd: string;
    workspaceRoot: string | undefined;
  }> = [];
  const otherRefs: Array<{
    ref: MxFileRef;
    resolved: string;
    name: string;
    cwd: string | undefined;
  }> = [];
  for (const ref of props.fileRefs) {
    const name = fileRefDisplayName(ref);
    const resolved = resolveFileRefPath(ref, props.cwd);
    const refWorkspace = ref.workspace?.trim() || props.cwd?.trim();
    const baseCwd = refWorkspace || "/";
    if (IMAGE_FILE_REF_RE.test(name) && props.environmentId !== undefined) {
      imageRefs.push({ ref, resolved, name, cwd: baseCwd, workspaceRoot: refWorkspace });
    } else {
      otherRefs.push({ ref, resolved, name, cwd: refWorkspace });
    }
  }
  const openFile = (resolvedPath: string, workspaceRoot?: string) => {
    if (props.environmentId === undefined) return;
    const effectiveRoot = workspaceRoot ?? parentDirectoryOf(resolvedPath);
    useRightPanelStore
      .getState()
      .openFile(
        globalRightPanelRef(props.environmentId),
        resolvedPath,
        undefined,
        effectiveRoot ? { workspaceRoot: effectiveRoot } : undefined,
      );
  };
  return (
    <>
      {imageRefs.length > 0 && props.environmentId !== undefined && (
        <div className="mx-pics">
          {imageRefs.map(({ resolved, name, cwd, workspaceRoot }) => (
            <div key={resolved} className="mx-pic">
              <WorkspacePicture
                environmentId={props.environmentId!}
                cwd={cwd}
                path={resolved}
                name={name}
                onOpen={() => openFile(resolved, workspaceRoot)}
              />
            </div>
          ))}
        </div>
      )}
      {otherRefs.length > 0 && (
        <div className="mx-msg-files">
          {otherRefs.map(({ resolved, name, cwd }) =>
            props.environmentId !== undefined ? (
              <button
                key={resolved}
                type="button"
                className="mx-msg-file mx-msg-file-btn"
                data-tip={resolved}
                data-tip-pos="above"
                onClick={() => openFile(resolved, cwd)}
              >
                <FileTextIcon />
                <span className="mx-msg-file-name">{name}</span>
              </button>
            ) : (
              <span key={resolved} className="mx-msg-file" data-tip={resolved} data-tip-pos="above">
                <FileTextIcon />
                <span className="mx-msg-file-name">{name}</span>
              </span>
            ),
          )}
        </div>
      )}
    </>
  );
}

function MessageArtifacts(props: {
  readonly message: MxMessage;
  readonly environmentId?: EnvironmentId | undefined;
  readonly threadRef?: ScopedThreadRef | undefined;
  readonly cwd?: string | undefined;
}) {
  const { message, environmentId, threadRef, cwd } = props;
  const hasHtmlRenders =
    environmentId !== undefined &&
    message.htmlRenders !== undefined &&
    message.htmlRenders.length > 0;
  return (
    <>
      {message.pictures !== undefined && message.pictures.length > 0 && (
        <Pictures pictures={message.pictures} environmentId={environmentId} />
      )}
      {message.files !== undefined && message.files.length > 0 && <Files files={message.files} />}
      {message.fileRefs !== undefined && message.fileRefs.length > 0 && (
        <FileRefs fileRefs={message.fileRefs} environmentId={environmentId} cwd={cwd} />
      )}
      {hasHtmlRenders && (
        <div className="mx-msg-html-renders">
          {message.htmlRenders!.map((htmlRender) => (
            <HtmlRenderFrame
              key={htmlRender.attachmentId}
              environmentId={environmentId}
              htmlRender={htmlRender}
              threadRef={threadRef}
            />
          ))}
        </div>
      )}
    </>
  );
}

const DIGEST_PREVIEW_LIMIT = 5;

interface DigestUndoState {
  readonly itemIds: ReadonlyArray<string>;
  readonly label: string;
  readonly undoAction: "restore" | "done";
}

function DigestSnoozeMenu(props: {
  readonly nowMs: number;
  readonly onPick: (untilIso: string) => void;
  readonly triggerClassName?: string;
  readonly triggerLabel?: string;
  readonly iconOnly?: boolean;
}) {
  const presets = buildSnoozePresets(props.nowMs);
  return (
    <Menu>
      <MenuTrigger
        render={
          <button
            type="button"
            className={props.triggerClassName ?? "mx-digest-icon-btn"}
            data-tip="稍后处理"
            aria-label="稍后处理"
            onClick={(event) => event.stopPropagation()}
          >
            <ClockIcon className="size-3.5" />
            {props.iconOnly !== true && <span>{props.triggerLabel ?? "稍后"}</span>}
          </button>
        }
      />
      <MenuPopup align="end" sideOffset={4}>
        {presets.map((preset) => (
          <MenuItem
            key={preset.id}
            onClick={(event) => {
              event.stopPropagation();
              props.onPick(preset.untilIso);
            }}
          >
            <MenuItemLabel>{preset.label}</MenuItemLabel>
            <span className="ml-auto pl-4 text-xs text-muted-foreground tabular-nums">
              {preset.hint}
            </span>
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}

/** Aggregated proactive reminder / daily briefing card (left-rail editorial brief + inline hover wrap-up & snooze). */
function DigestCard(props: {
  readonly space: MxSpace;
  readonly roomId: string;
  readonly seq: number;
  readonly at?: number;
  readonly digest: MxDigest;
  readonly actions: MxActions;
}) {
  const { space, roomId, seq, at, digest, actions } = props;
  const [expandedAttentionAll, setExpandedAttentionAll] = useState(false);
  const [expandedWhenHandled, setExpandedWhenHandled] = useState(false);
  const [openAuto, setOpenAuto] = useState(false);
  const [openLow, setOpenLow] = useState(false);
  const [openHandled, setOpenHandled] = useState(false);
  const [lastUndo, setLastUndo] = useState<DigestUndoState | null>(null);

  const canAct = actions.actDigestItem !== undefined;
  const isTriagedBriefing =
    digest.kind === "briefing" &&
    digest.items.some((item) => item.tier !== undefined || item.id !== undefined);

  const { needsYou, urgent, attention, autoClosed, low, handled } = partitionDigestItems(
    digest.items,
  );
  const isAllHandled = isTriagedBriefing && needsYou.length === 0;
  const isCollapsed = isAllHandled && !expandedWhenHandled;
  const visibleAttentionLimit = expandedAttentionAll
    ? attention.length
    : shownDigestRowCount(attention.length, DIGEST_PREVIEW_LIMIT);
  const visibleAttention = attention.slice(0, visibleAttentionLimit);
  const hiddenAttentionCount = attention.length - visibleAttention.length;

  const navigateItem = (item: MxDigestItem): (() => void) | undefined => {
    if (item.taskId !== undefined) {
      const taskMsg = space.messages.find((candidate) => candidate.task?.id === item.taskId);
      const targetTask = taskMsg?.task;
      if (targetTask !== undefined && targetTask.recordSeq !== undefined) {
        const recordSeq = targetTask.recordSeq;
        return () => actions.openThread(targetTask.roomId, recordSeq);
      }
      if (item.channelId !== undefined && item.seq !== undefined) {
        const { channelId, seq: targetSeq } = item;
        return () => actions.openThread(channelId, targetSeq);
      }
    }
    if (item.channelId !== undefined) {
      const targetChannelId = item.channelId;
      return () => actions.openRoom(targetChannelId);
    }
    return undefined;
  };

  const runAction = (
    item: MxDigestItem,
    action: "done" | "snooze" | "restore" | "reopen_auto",
    snoozedUntil?: string,
  ) => {
    if (!canAct || item.id === undefined) return;
    actions.actDigestItem?.(roomId, seq, item.id, action, snoozedUntil);
    if (action === "done") {
      setLastUndo({ itemIds: [item.id], label: "已收尾", undoAction: "restore" });
      setExpandedWhenHandled(false);
    } else if (action === "snooze") {
      setLastUndo({ itemIds: [item.id], label: "已延后", undoAction: "restore" });
      setExpandedWhenHandled(false);
    } else if (action === "reopen_auto") {
      setLastUndo({ itemIds: [item.id], label: "已撤回收尾", undoAction: "done" });
    } else {
      setLastUndo(null);
    }
  };

  const runBatchDone = (batchItems: ReadonlyArray<MxDigestItem>) => {
    if (!canAct) return;
    const ids: Array<string> = [];
    for (const item of batchItems) {
      if (item.id === undefined) continue;
      actions.actDigestItem?.(roomId, seq, item.id, "done", undefined);
      ids.push(item.id);
    }
    if (ids.length > 0) {
      setLastUndo({
        itemIds: ids,
        label: `已批量收尾 ${ids.length} 项`,
        undoAction: "restore",
      });
      setExpandedWhenHandled(false);
    }
  };

  const triggerUndo = () => {
    if (lastUndo === null || !canAct) return;
    for (const itemId of lastUndo.itemIds) {
      actions.actDigestItem?.(roomId, seq, itemId, lastUndo.undoAction, undefined);
    }
    setLastUndo(null);
  };

  const headerParts: Array<string> = [];
  if (isTriagedBriefing) {
    if (needsYou.length > 0) {
      headerParts.push(`${needsYou.length} 项需接手`);
    } else {
      headerParts.push("已全部处理");
    }
    if (autoClosed.length > 0) headerParts.push(`${autoClosed.length} 项自动收尾`);
    if (low.length > 0) headerParts.push(`${low.length} 项低优`);
  }

  // Non-triaged digest (e.g. stall reminders): keep compact interactive list.
  if (!isTriagedBriefing) {
    return (
      <section className="mx-digest" data-kind={digest.kind}>
        <header>
          <span className="mx-digest-kind" data-kind={digest.kind}>
            {digest.kind === "stall" ? <BellIcon /> : <BotIcon />}
          </span>
          <div className="mx-digest-head-text">
            <h4>{digest.title}</h4>
            <span className="mx-digest-summary">
              {digest.summary ?? `${digest.items.length} 项`}
            </span>
          </div>
          <span className="mx-state-pill" data-s={digest.kind === "stall" ? "waiting" : "brand"}>
            {digest.items.length} 项
          </span>
        </header>
        <div className="mx-digest-list">
          {digest.items.map((item, idx) => {
            const key =
              item.id ?? `stall:${item.taskId ?? item.channelId ?? ""}:${item.seq ?? ""}:${idx}`;
            const onOpen = navigateItem(item);
            const tone = item.tone ?? (digest.kind === "stall" ? "warn" : "info");
            return (
              <div key={key} className="mx-digest-item">
                <div
                  role="button"
                  tabIndex={0}
                  className="mx-digest-row"
                  onClick={() => onOpen?.()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onOpen?.();
                    }
                  }}
                >
                  <span className="mx-digest-dot-only" data-tone={tone} />
                  <span className="mx-digest-title" data-tip={item.title}>
                    {item.title}
                  </span>
                  <span className="mx-digest-tail">
                    {item.meta !== undefined && <span className="mx-digest-meta">{item.meta}</span>}
                    {onOpen !== undefined && <ChevronRightIcon className="mx-digest-chev" />}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  const timestampMs = at ?? space.now;
  const greeting = briefingGreetingZh(timestampMs);
  const dateLabel = formatBriefingDateZh(timestampMs);

  const renderBriefEntry = (item: MxDigestItem, idx: number, band: "urgent" | "attention") => {
    const key =
      item.id ?? `${band}:${item.taskId ?? item.channelId ?? ""}:${item.seq ?? ""}:${idx}`;
    const onOpen = navigateItem(item);
    const actionable = canAct && item.id !== undefined;
    const primaryCopy = item.detail?.trim() || item.reason?.trim() || "";
    const secondaryCopy =
      item.detail?.trim() && item.reason?.trim() && item.detail.trim() !== item.reason.trim()
        ? item.reason.trim()
        : "";
    const channelTitle =
      item.channelId !== undefined
        ? space.rooms.find((room) => room.id === item.channelId)?.title
        : undefined;
    const linkLabel = channelTitle ?? "查看关联话题";

    return (
      <div
        key={key}
        className="mx-brief-entry"
        data-band={band}
        data-approval={item.approval === true ? "true" : undefined}
      >
        <div className="mx-brief-prose">
          <strong className="mx-brief-entry-title">{item.title}</strong>
          {primaryCopy !== "" && <span className="mx-brief-entry-text">：{primaryCopy}</span>}
          {secondaryCopy !== "" && (
            <span className="mx-brief-entry-reason">（{secondaryCopy}）</span>
          )}
        </div>
        <div className="mx-brief-entry-foot">
          <div className="mx-brief-ref-group">
            {onOpen !== undefined ? (
              <button type="button" className="mx-brief-ref" onClick={onOpen}>
                {item.taskId !== undefined ? (
                  <FileTextIcon className="mx-brief-ref-icon" />
                ) : (
                  <MessageSquareIcon className="mx-brief-ref-icon" />
                )}
                <span className="mx-brief-ref-title">{linkLabel}</span>
              </button>
            ) : null}
            {item.meta !== undefined && (
              <span className="mx-brief-meta">
                {onOpen !== undefined ? `· ${item.meta}` : item.meta}
              </span>
            )}
          </div>
          {actionable && (
            <div className="mx-brief-actions">
              <button
                type="button"
                className="mx-brief-act"
                data-primary="true"
                aria-label="收尾"
                onClick={() => runAction(item, "done")}
              >
                <CheckIcon className="size-3" />
                <span>收尾</span>
              </button>
              <DigestSnoozeMenu
                nowMs={space.now}
                triggerClassName="mx-brief-act"
                triggerLabel="稍后"
                onPick={(untilIso) => runAction(item, "snooze", untilIso)}
              />
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderFooterRow = (item: MxDigestItem, idx: number, group: "auto" | "low" | "handled") => {
    const key =
      item.id ?? `${group}:${item.taskId ?? item.channelId ?? ""}:${item.seq ?? ""}:${idx}`;
    const onOpen = navigateItem(item);
    const actionable = canAct && item.id !== undefined;
    const note =
      group === "handled"
        ? item.status === "snoozed"
          ? `延至 ${formatSnoozeUntilZh(item.snoozedUntil, space.now)}`
          : "已收尾"
        : (item.reason ?? item.detail ?? item.meta);

    return (
      <div key={key} className="mx-brief-fold-row" data-group={group}>
        <div className="mx-brief-fold-main">
          {onOpen !== undefined ? (
            <button type="button" className="mx-brief-fold-title" onClick={onOpen}>
              {item.title}
            </button>
          ) : (
            <span className="mx-brief-fold-title">{item.title}</span>
          )}
          {note !== undefined && note !== "" && (
            <span className="mx-brief-fold-note">· {note}</span>
          )}
        </div>
        {actionable && (
          <div className="mx-brief-fold-actions">
            {group === "auto" && (
              <button
                type="button"
                className="mx-brief-act"
                aria-label="撤回收尾"
                onClick={() => runAction(item, "reopen_auto")}
              >
                <RotateCcwIcon className="size-3" />
                <span>撤回收尾</span>
              </button>
            )}
            {group === "low" && (
              <>
                <button
                  type="button"
                  className="mx-brief-act"
                  aria-label="收尾"
                  onClick={() => runAction(item, "done")}
                >
                  <CheckIcon className="size-3" />
                  <span>收尾</span>
                </button>
                <DigestSnoozeMenu
                  nowMs={space.now}
                  triggerClassName="mx-brief-act"
                  triggerLabel="稍后"
                  onPick={(untilIso) => runAction(item, "snooze", untilIso)}
                />
              </>
            )}
            {group === "handled" && (
              <button
                type="button"
                className="mx-brief-act"
                aria-label={item.status === "snoozed" ? "取消延后" : "恢复"}
                onClick={() => runAction(item, "restore")}
              >
                <RotateCcwIcon className="size-3" />
                <span>{item.status === "snoozed" ? "取消延后" : "恢复"}</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const hasFooterDisclosures = autoClosed.length > 0 || low.length > 0 || handled.length > 0;

  return (
    <section
      className="mx-digest mx-brief"
      data-kind={digest.kind}
      data-settled={isAllHandled || undefined}
      data-open={!isCollapsed || undefined}
    >
      {isAllHandled ? (
        <header
          className="mx-brief-settled-head"
          role="button"
          tabIndex={0}
          aria-expanded={!isCollapsed}
          onClick={() => setExpandedWhenHandled((value) => !value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              setExpandedWhenHandled((value) => !value);
            }
          }}
        >
          <span className="mx-digest-kind" data-kind={digest.kind} data-settled>
            <CheckIcon />
          </span>
          <div className="mx-digest-head-text">
            <h4>{digest.title}</h4>
            <span className="mx-digest-summary">{headerParts.join(" · ")}</span>
          </div>
          {lastUndo !== null && canAct && (
            <button
              type="button"
              className="mx-brief-undo"
              onClick={(event) => {
                event.stopPropagation();
                triggerUndo();
              }}
            >
              <Undo2Icon className="size-3" />
              <span>撤销</span>
            </button>
          )}
          <ChevronRightIcon
            className="mx-digest-fold-chev"
            data-open={!isCollapsed ? "true" : undefined}
          />
        </header>
      ) : (
        <header className="mx-brief-head">
          <div className="mx-brief-greeting">
            {greeting}，今天有 {needsYou.length} 件事需要你处理。
          </div>
          <div className="mx-brief-date">
            {digest.title}
            {dateLabel !== "" ? ` · ${dateLabel}` : ""}
          </div>
        </header>
      )}

      {!isCollapsed && (
        <div className="mx-brief-body">
          {urgent.length > 0 || attention.length > 0 ? (
            <div className="mx-brief-bands">
              {urgent.length > 0 && (
                <div className="mx-brief-band" data-band="urgent">
                  <div className="mx-brief-rail">
                    <span className="mx-brief-rail-label" data-tone="error">
                      <span className="mx-brief-rail-dot" data-tone="error" />
                      <span>阻断</span>
                    </span>
                    {urgent.length > 1 && canAct && (
                      <button
                        type="button"
                        className="mx-brief-rail-batch"
                        onClick={() => runBatchDone(urgent)}
                      >
                        全部收尾
                      </button>
                    )}
                  </div>
                  <div className="mx-brief-band-items">
                    {urgent.map((item, idx) => renderBriefEntry(item, idx, "urgent"))}
                  </div>
                </div>
              )}

              {attention.length > 0 && (
                <div className="mx-brief-band" data-band="attention">
                  <div className="mx-brief-rail">
                    <span className="mx-brief-rail-label" data-tone="warn">
                      <span className="mx-brief-rail-dot" data-tone="warn" />
                      <span>待处理</span>
                    </span>
                    {attention.length > 1 && canAct && (
                      <button
                        type="button"
                        className="mx-brief-rail-batch"
                        onClick={() => runBatchDone(attention)}
                      >
                        全部收尾
                      </button>
                    )}
                  </div>
                  <div className="mx-brief-band-items">
                    {visibleAttention.map((item, idx) => renderBriefEntry(item, idx, "attention"))}
                    {hiddenAttentionCount > 0 && (
                      <button
                        type="button"
                        className="mx-brief-more"
                        onClick={() => setExpandedAttentionAll((value) => !value)}
                      >
                        {expandedAttentionAll
                          ? "收起其余事项"
                          : `展开其余 ${hiddenAttentionCount} 项`}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : !hasFooterDisclosures ? (
            <div className="mx-digest-clear">暂无需要你立即接手的事项</div>
          ) : null}

          {(hasFooterDisclosures || (lastUndo !== null && canAct && !isAllHandled)) && (
            <footer className="mx-brief-footer">
              {hasFooterDisclosures && (
                <div className="mx-brief-fold-triggers">
                  {autoClosed.length > 0 && (
                    <button
                      type="button"
                      className="mx-brief-fold-trigger"
                      aria-expanded={openAuto}
                      onClick={() => setOpenAuto((value) => !value)}
                    >
                      <span>✦ {autoClosed.length} 项 Agent 已自动收尾</span>
                      <ChevronRightIcon
                        className="mx-digest-fold-chev"
                        data-open={openAuto ? "true" : undefined}
                      />
                    </button>
                  )}
                  {low.length > 0 && (
                    <button
                      type="button"
                      className="mx-brief-fold-trigger"
                      aria-expanded={openLow}
                      onClick={() => setOpenLow((value) => !value)}
                    >
                      <span>{low.length} 项低优与知会</span>
                      <ChevronRightIcon
                        className="mx-digest-fold-chev"
                        data-open={openLow ? "true" : undefined}
                      />
                    </button>
                  )}
                  {handled.length > 0 && (
                    <button
                      type="button"
                      className="mx-brief-fold-trigger"
                      aria-expanded={openHandled}
                      onClick={() => setOpenHandled((value) => !value)}
                    >
                      <span>{handled.length} 项已处理</span>
                      <ChevronRightIcon
                        className="mx-digest-fold-chev"
                        data-open={openHandled ? "true" : undefined}
                      />
                    </button>
                  )}
                </div>
              )}

              {openAuto && autoClosed.length > 0 && (
                <div className="mx-brief-fold-list">
                  {autoClosed.map((item, idx) => renderFooterRow(item, idx, "auto"))}
                </div>
              )}
              {openLow && low.length > 0 && (
                <div className="mx-brief-fold-list">
                  {low.map((item, idx) => renderFooterRow(item, idx, "low"))}
                </div>
              )}
              {openHandled && handled.length > 0 && (
                <div className="mx-brief-fold-list">
                  {handled.map((item, idx) => renderFooterRow(item, idx, "handled"))}
                </div>
              )}

              {lastUndo !== null && canAct && !isAllHandled && (
                <div className="mx-brief-toast">
                  <span>{lastUndo.label}</span>
                  <button type="button" className="mx-brief-undo" onClick={triggerUndo}>
                    <Undo2Icon className="size-3" />
                    <span>撤销</span>
                  </button>
                </div>
              )}
            </footer>
          )}
        </div>
      )}
    </section>
  );
}

/** A card the assistant asks the person to choose on. Answered, it folds to one line. */
function ChoiceCard(props: {
  readonly choice: MxChoice;
  readonly onPick?: (label: string) => void;
}) {
  const { choice } = props;
  const answered = choice.answer !== undefined;
  const [open, setOpen] = useState(false);
  const pick = props.onPick;
  return (
    <section
      className="mx-choice"
      data-answered={answered || undefined}
      data-open={open || undefined}
    >
      <header
        role={answered ? "button" : undefined}
        tabIndex={answered ? 0 : undefined}
        aria-expanded={answered ? open : undefined}
        onClick={answered ? () => setOpen((value) => !value) : undefined}
        onKeyDown={
          answered
            ? (event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setOpen((value) => !value);
                }
              }
            : undefined
        }
      >
        <span className="mx-choice-kind">
          <ListChecksIcon />
        </span>
        <h4>{choice.title}</h4>
        {answered && <span className="mx-choice-picked">{choice.answer}</span>}
        <span className="mx-state-pill" data-s={answered ? "done" : "waiting"}>
          {answered ? "已提交" : "待你选择"}
        </span>
        {answered && <Chevron />}
      </header>
      {(!answered || open) && (
        <div className="mx-choice-body">
          {choice.options.map((option) => (
            <button
              type="button"
              key={option.label}
              className="mx-opt"
              data-picked={(answered && choice.answer === option.label) || undefined}
              disabled={answered}
              onClick={pick === undefined ? undefined : () => pick(option.label)}
            >
              <span className="mx-radio" />
              <span className="mx-opt-text">
                <b>
                  {option.label}
                  {option.recommended && <span className="mx-opt-tag">推荐</span>}
                </b>
                {option.desc !== undefined && <em>{option.desc}</em>}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

type MessageSessionTarget =
  | { readonly kind: "task"; readonly taskId: string }
  | { readonly kind: "thread"; readonly threadId: string; readonly title: string };

function resolveMessageSessionTarget(input: {
  readonly space: MxSpace;
  readonly room: MxSpace["rooms"][number] | undefined;
  readonly message: MxMessage;
  readonly inThread: boolean;
  readonly queued: boolean | undefined;
  readonly rootTask: MxTask | undefined;
  readonly canOpenThreadSession: boolean;
}): MessageSessionTarget | undefined {
  const { space, room, message, inThread, queued, rootTask, canOpenThreadSession } = input;
  if (message.task?.sessionTitle !== undefined) {
    return { kind: "task", taskId: message.task.id };
  }
  if (queued === true) return undefined;
  if (
    inThread &&
    message.by !== ME &&
    rootTask?.sessionTitle !== undefined &&
    message.by === rootTask.doerId
  ) {
    return { kind: "task", taskId: rootTask.id };
  }
  const bindingAssistantId =
    message.by !== ME && message.by !== HOST
      ? message.by
      : room?.kind === "dm"
        ? room.assistantId
        : undefined;
  if (bindingAssistantId === undefined || !canOpenThreadSession) return undefined;
  const binding = space.bindings?.find(
    (candidate) =>
      candidate.roomId === message.roomId &&
      candidate.assistantId === bindingAssistantId &&
      candidate.thread === message.thread,
  );
  if (binding === undefined) return undefined;
  const title = assistantOf(space, binding.assistantId)?.name ?? binding.assistantId;
  return { kind: "thread", threadId: binding.threadId, title };
}

/** What can be done with a message, by the bubble, on hover. */
function HoverBar(props: {
  readonly space: MxSpace;
  readonly sessions: ReadonlyArray<MxSession>;
  readonly message: MxMessage;
  readonly userName: string;
  readonly inThread: boolean;
  readonly hasThread: boolean;
  readonly queued?: boolean;
  readonly rootTask?: MxTask | undefined;
  readonly onOpenThread: () => void;
  readonly onReply?: ((message: MxMessage) => void) | undefined;
  readonly actions: MxActions;
  readonly onMentionAssistant?: ((assistantId: string) => boolean) | undefined;
  readonly selecting?: boolean | undefined;
  readonly onStartSelect?: (() => void) | undefined;
  readonly onSelectUpToHere?: (() => void) | undefined;
  readonly onForkFromHere?: (() => void) | undefined;
}) {
  const { space, message, actions } = props;
  const flash = useFlash();
  const [menu, setMenu] = useState(false);
  const task = message.task;
  const room = space.rooms.find((candidate) => candidate.id === message.roomId);
  const sessionTarget = resolveMessageSessionTarget({
    space,
    room,
    message,
    inThread: props.inThread,
    queued: props.queued,
    rootTask: props.rootTask,
    canOpenThreadSession: actions.openThreadSession !== undefined,
  });
  const canOpenSession = sessionTarget !== undefined;
  const openSession = () => {
    if (sessionTarget === undefined) return;
    if (sessionTarget.kind === "task") {
      actions.openSession(sessionTarget.taskId);
      return;
    }
    actions.openThreadSession?.(sessionTarget.threadId, sessionTarget.title);
  };
  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      flash("复制失败");
      return;
    }
    flash(done);
  };
  const sender = speakerName(space, message.by, props.userName);
  const shareText =
    message.text.trim() !== "" ? message.text.trim() : task !== undefined ? task.title : "";
  const forwardToRoom = (targetRoomId: string, targetTitle: string) => {
    if (shareText === "") {
      flash("这条消息没有可转发的文字");
      return;
    }
    void actions.send(targetRoomId, `转发来自 ${sender}：\n${shareText}`);
    flash(`已转发到「${targetTitle}」`);
  };
  const topicLabel = props.hasThread ? "在话题中回复" : "新建话题";
  if (props.selecting === true) {
    if (props.onSelectUpToHere === undefined) return null;
    return (
      <div className="mx-acts">
        <button
          type="button"
          className="mx-sel-up-btn"
          onClick={(event) => {
            event.stopPropagation();
            props.onSelectUpToHere?.();
          }}
        >
          选此条及以上
        </button>
      </div>
    );
  }
  return (
    <div className="mx-acts" data-open={menu || undefined}>
      {message.kind !== "dispatch" &&
        message.kind !== "task-mirror" &&
        (!props.inThread ? !props.hasThread : props.onReply !== undefined) && (
          <button
            type="button"
            aria-label="回复"
            data-tip="回复"
            data-tip-pos="below"
            onClick={() => {
              if (props.onReply !== undefined) {
                props.onReply(message);
                return;
              }
              actions.replyTo(message.roomId, message.seq);
              if (room?.kind !== "dm" && message.by !== ME && message.by !== HOST) {
                props.onMentionAssistant?.(message.by);
              }
            }}
          >
            <ReplyIcon />
          </button>
        )}
      {!props.inThread && (
        <button
          type="button"
          aria-label={topicLabel}
          data-tip={topicLabel}
          data-tip-pos="below"
          onClick={props.onOpenThread}
        >
          <MessageSquareIcon />
        </button>
      )}
      {props.inThread && props.onForkFromHere !== undefined && (
        <button
          type="button"
          aria-label="从此处分叉"
          data-tip="从此处分叉"
          data-tip-pos="below"
          onClick={props.onForkFromHere}
        >
          <GitForkIcon />
        </button>
      )}
      {canOpenSession && (
        <button
          type="button"
          aria-label="打开会话"
          data-tip="打开会话"
          data-tip-pos="below"
          onClick={openSession}
        >
          <FileTextIcon />
        </button>
      )}
      <Menu open={menu} onOpenChange={setMenu}>
        <MenuTrigger
          render={
            <button
              type="button"
              aria-label="更多"
              data-tip={menu ? undefined : "更多"}
              data-tip-pos="below"
              data-on={menu || undefined}
            />
          }
        >
          <MoreHorizontalIcon />
        </MenuTrigger>
        <MenuPopup align="end">
          <MenuItem onClick={() => void copy(shareText, "已复制文字")}>
            <CopyIcon className="size-4" />
            <MenuItemLabel>复制文字</MenuItemLabel>
          </MenuItem>
          {props.onStartSelect !== undefined && (
            <MenuItem onClick={props.onStartSelect}>
              <ListChecksIcon className="size-4" />
              <MenuItemLabel>多选</MenuItemLabel>
            </MenuItem>
          )}
          {props.inThread && props.onForkFromHere !== undefined && (
            <MenuItem onClick={props.onForkFromHere}>
              <GitForkIcon className="size-4" />
              <MenuItemLabel>从此处分叉</MenuItemLabel>
            </MenuItem>
          )}
          <MenuSeparator />
          <MenuSub>
            <MenuSubTrigger>
              <ForwardIcon className="size-4" />
              <span>转发</span>
            </MenuSubTrigger>
            <MenuSubPopup>
              {space.rooms.map((target) => (
                <MenuItem key={target.id} onClick={() => forwardToRoom(target.id, target.title)}>
                  <MenuItemLabel>
                    {target.kind === "channel" ? `# ${target.title}` : target.title}
                  </MenuItemLabel>
                </MenuItem>
              ))}
            </MenuSubPopup>
          </MenuSub>
          {canOpenSession && (
            <MenuItem onClick={openSession}>
              <SquareArrowOutUpRightIcon className="size-4" />
              <MenuItemLabel>打开会话</MenuItemLabel>
            </MenuItem>
          )}
          {actions.sendToSession !== undefined && (
            <MenuSub>
              <MenuSubTrigger>
                <SendIcon className="size-4" />
                <span>发给会话</span>
              </MenuSubTrigger>
              <MenuSubPopup>
                {props.sessions.length === 0 ? (
                  <MenuItem disabled>
                    <MenuItemLabel>暂无可用会话</MenuItemLabel>
                  </MenuItem>
                ) : (
                  props.sessions.map((session) => (
                    <MenuItem
                      key={session.threadId}
                      onClick={() => {
                        if (shareText === "") {
                          flash("这条消息没有可发送的文字");
                          return;
                        }
                        actions.sendToSession?.(session.threadId, session.title, shareText);
                      }}
                    >
                      <MenuItemLabel>{session.title}</MenuItemLabel>
                    </MenuItem>
                  ))
                )}
              </MenuSubPopup>
            </MenuSub>
          )}
          {(actions.recallMessage !== undefined || actions.deleteMessage !== undefined) && (
            <>
              <MenuSeparator />
              {actions.recallMessage !== undefined && (
                <MenuItem
                  variant="destructive"
                  onClick={() => actions.recallMessage?.(message.roomId, message.seq)}
                >
                  <Undo2Icon className="size-4" />
                  <MenuItemLabel>撤回</MenuItemLabel>
                </MenuItem>
              )}
              {actions.deleteMessage !== undefined && (
                <MenuItem
                  variant="destructive"
                  onClick={() => actions.deleteMessage?.(message.roomId, message.seq)}
                >
                  <Trash2Icon className="size-4" />
                  <MenuItemLabel>彻底删除</MenuItemLabel>
                </MenuItem>
              )}
            </>
          )}
        </MenuPopup>
      </Menu>
    </div>
  );
}

function MobileMessageActionBar(props: {
  readonly space: MxSpace;
  readonly message: MxMessage;
  readonly inThread: boolean;
  readonly hasThread: boolean;
  readonly onReply?: ((message: MxMessage) => void) | undefined;
  readonly actions: MxActions;
  readonly onOpenSheet: () => void;
  readonly onMentionAssistant?: ((assistantId: string) => void) | undefined;
}) {
  const { space, message, actions } = props;
  const flash = useFlash();
  const task = message.task;
  const room = space.rooms.find((candidate) => candidate.id === message.roomId);
  const shareText =
    message.text.trim() !== "" ? message.text.trim() : task !== undefined ? task.title : "";
  const canReply =
    message.kind !== "dispatch" &&
    message.kind !== "task-mirror" &&
    (!props.inThread ? !props.hasThread : props.onReply !== undefined);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
    } catch {
      flash("复制失败");
      return;
    }
    flash("已复制文字");
  };

  return (
    <div className="mx-mobile-acts">
      {shareText !== "" ? (
        <button
          type="button"
          className="mx-mobile-act-btn"
          aria-label="复制消息"
          onClick={() => {
            void copy();
          }}
        >
          <CopyIcon />
        </button>
      ) : null}
      {canReply ? (
        <button
          type="button"
          className="mx-mobile-act-btn"
          aria-label="回复消息"
          onClick={() => {
            if (props.onReply !== undefined) {
              props.onReply(message);
              return;
            }
            actions.replyTo(message.roomId, message.seq);
            if (room?.kind !== "dm" && message.by !== ME && message.by !== HOST) {
              props.onMentionAssistant?.(message.by);
            }
          }}
        >
          <ReplyIcon />
        </button>
      ) : null}
      <button
        type="button"
        className="mx-mobile-act-btn"
        aria-label="更多操作"
        onClick={props.onOpenSheet}
      >
        <MoreHorizontalIcon />
      </button>
    </div>
  );
}

function MobileMessageActionSheet(props: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly space: MxSpace;
  readonly message: MxMessage;
  readonly sessions: ReadonlyArray<MxSession>;
  readonly userName: string;
  readonly inThread: boolean;
  readonly hasThread: boolean;
  readonly queued?: boolean | undefined;
  readonly rootTask?: MxTask | undefined;
  readonly onOpenThread: () => void;
  readonly onReply?: ((message: MxMessage) => void) | undefined;
  readonly actions: MxActions;
  readonly onMentionAssistant?: ((assistantId: string) => void) | undefined;
}) {
  const { space, message, actions } = props;
  const flash = useFlash();
  const [view, setView] = useState<"main" | "forward" | "session">("main");
  const task = message.task;
  const room = space.rooms.find((candidate) => candidate.id === message.roomId);
  const sessionTarget = resolveMessageSessionTarget({
    space,
    room,
    message,
    inThread: props.inThread,
    queued: props.queued,
    rootTask: props.rootTask,
    canOpenThreadSession: actions.openThreadSession !== undefined,
  });
  const canOpenSession = sessionTarget !== undefined;
  const openSession = () => {
    if (sessionTarget === undefined) return;
    if (sessionTarget.kind === "task") {
      actions.openSession(sessionTarget.taskId);
      return;
    }
    actions.openThreadSession?.(sessionTarget.threadId, sessionTarget.title);
  };
  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      flash("复制失败");
      return;
    }
    flash(done);
  };
  const shareText =
    message.text.trim() !== "" ? message.text.trim() : task !== undefined ? task.title : "";
  const canReply =
    message.kind !== "dispatch" &&
    message.kind !== "task-mirror" &&
    (!props.inThread ? !props.hasThread : props.onReply !== undefined);
  const canMention =
    props.onMentionAssistant !== undefined &&
    room?.kind !== "dm" &&
    message.by !== ME &&
    message.by !== HOST;
  const topicLabel = props.hasThread ? "在话题中回复" : "新建话题";
  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) setView("main");
    props.onOpenChange(nextOpen);
  };
  const close = () => handleOpenChange(false);
  const forwardToRoom = (targetRoomId: string, targetTitle: string) => {
    if (shareText === "") {
      flash("这条消息没有可转发的文字");
      return;
    }
    const sender = speakerName(space, message.by, props.userName);
    const body = `> 转发自 ${sender}\n${shareText}`;
    void actions.send(targetRoomId, body);
    flash(`已转发到 ${targetTitle}`);
    close();
  };
  const sheetTitle =
    view === "forward"
      ? "转发到…"
      : view === "session"
        ? "发给会话"
        : speakerName(space, message.by, props.userName);

  return (
    <MobileBottomSheet open={props.open} onOpenChange={handleOpenChange} title={sheetTitle}>
      {view === "forward" ? (
        <>
          <MobileBottomSheetItem
            icon={<ChevronLeftIcon className="size-5" />}
            label="返回"
            onClick={() => setView("main")}
          />
          <MobileBottomSheetSeparator />
          {space.rooms.map((target) => (
            <MobileBottomSheetItem
              key={target.id}
              label={target.kind === "channel" ? `# ${target.title}` : target.title}
              onClick={() => forwardToRoom(target.id, target.title)}
            />
          ))}
        </>
      ) : view === "session" ? (
        <>
          <MobileBottomSheetItem
            icon={<ChevronLeftIcon className="size-5" />}
            label="返回"
            onClick={() => setView("main")}
          />
          <MobileBottomSheetSeparator />
          {props.sessions.length === 0 ? (
            <div className="px-4 py-6 text-center text-sm text-muted-foreground">暂无可用会话</div>
          ) : (
            props.sessions.map((session) => (
              <MobileBottomSheetItem
                key={session.threadId}
                label={session.title}
                onClick={() => {
                  if (shareText === "") {
                    flash("这条消息没有可发送的文字");
                    return;
                  }
                  actions.sendToSession?.(session.threadId, session.title, shareText);
                  close();
                }}
              />
            ))
          )}
        </>
      ) : (
        <>
          {canReply ? (
            <MobileBottomSheetItem
              icon={<ReplyIcon className="size-5" />}
              label="回复"
              onClick={() => {
                close();
                if (props.onReply !== undefined) {
                  props.onReply(message);
                  return;
                }
                actions.replyTo(message.roomId, message.seq);
                if (room?.kind !== "dm" && message.by !== ME && message.by !== HOST) {
                  props.onMentionAssistant?.(message.by);
                }
              }}
            />
          ) : null}

          {canMention ? (
            <MobileBottomSheetItem
              icon={<AtSignIcon className="size-5" />}
              label={`@${speakerName(space, message.by, props.userName)}`}
              onClick={() => {
                close();
                props.onMentionAssistant?.(message.by);
              }}
            />
          ) : null}

          {!props.inThread ? (
            <MobileBottomSheetItem
              icon={<MessageSquareIcon className="size-5" />}
              label={topicLabel}
              onClick={() => {
                close();
                props.onOpenThread();
              }}
            />
          ) : null}

          {shareText !== "" ? (
            <MobileBottomSheetItem
              icon={<CopyIcon className="size-5" />}
              label="复制文字"
              onClick={() => {
                close();
                void copy(shareText, "已复制文字");
              }}
            />
          ) : null}

          {shareText !== "" ? (
            <MobileBottomSheetItem
              icon={<ForwardIcon className="size-5" />}
              label="转发"
              trailing={<ChevronRightIcon className="size-4 text-muted-foreground" />}
              onClick={() => setView("forward")}
            />
          ) : null}

          {canOpenSession ? (
            <MobileBottomSheetItem
              icon={<SquareArrowOutUpRightIcon className="size-5" />}
              label="打开会话"
              onClick={() => {
                close();
                openSession();
              }}
            />
          ) : null}

          {actions.sendToSession !== undefined && shareText !== "" ? (
            <MobileBottomSheetItem
              icon={<SendIcon className="size-5" />}
              label="发给会话"
              trailing={<ChevronRightIcon className="size-4 text-muted-foreground" />}
              onClick={() => setView("session")}
            />
          ) : null}

          {actions.recallMessage !== undefined || actions.deleteMessage !== undefined ? (
            <>
              <MobileBottomSheetSeparator />
              {actions.recallMessage !== undefined ? (
                <MobileBottomSheetItem
                  icon={<Undo2Icon className="size-5" />}
                  label="撤回"
                  tone="danger"
                  onClick={() => {
                    close();
                    actions.recallMessage?.(message.roomId, message.seq);
                  }}
                />
              ) : null}
              {actions.deleteMessage !== undefined ? (
                <MobileBottomSheetItem
                  icon={<Trash2Icon className="size-5" />}
                  label="彻底删除"
                  tone="danger"
                  onClick={() => {
                    close();
                    actions.deleteMessage?.(message.roomId, message.seq);
                  }}
                />
              ) : null}
            </>
          ) : null}
        </>
      )}
    </MobileBottomSheet>
  );
}

/**
 * What a person wrote, as they wrote it; the assistants, sessions, and topics they name are
 * picked out.
 */
function TypedText(props: {
  readonly text: string;
  readonly environmentId?: EnvironmentId | undefined;
}) {
  const { resolvedTheme } = useTheme();
  const parts = splitBotMentions(props.text);
  const labels = parts.map((part) =>
    part.type === "text"
      ? part.text
      : part.type === "name"
        ? `@${part.name}`
        : `@${BOT_REF_KEYWORDS[part.kind]}[${part.title}]`,
  );
  return (
    <div className="mx-text">
      {stampKeys(labels).map(({ key, value }, index) => {
        const part = parts[index];
        if (!part || part.type === "text") return value;
        if (part.type === "ref") {
          if (part.title.trim() === "") return value;
          const canOpenFile =
            part.kind === "file" &&
            props.environmentId !== undefined &&
            (part.title.startsWith("/") ||
              part.title.startsWith("~/") ||
              /^[a-zA-Z]:[\\/]/.test(part.title));
          const envId = props.environmentId;
          return (
            <BotMentionPill
              key={key}
              kind={part.kind}
              label={part.title}
              theme={resolvedTheme}
              onClick={
                canOpenFile && envId !== undefined
                  ? () => {
                      const parent = parentDirectoryOf(part.title);
                      useRightPanelStore
                        .getState()
                        .openFile(
                          globalRightPanelRef(envId),
                          part.title,
                          undefined,
                          parent ? { workspaceRoot: parent } : undefined,
                        );
                    }
                  : undefined
              }
            />
          );
        }
        return (
          <BotMentionPill
            key={key}
            kind={part.name === "我" ? "user" : "assistant"}
            label={part.name}
            theme={resolvedTheme}
          />
        );
      })}
    </div>
  );
}

interface MarkdownContext {
  readonly environmentId: EnvironmentId | undefined;
  readonly threadRef: ScopedThreadRef | undefined;
  readonly cwd: string | undefined;
}

/** An assistant's words: markdown. */
function Markdown(props: {
  readonly text: string;
  readonly context: MarkdownContext;
  readonly highlightUserMention?: boolean | undefined;
}) {
  return (
    <div className="mx-md">
      <ChatMarkdown
        text={props.text}
        cwd={props.context.cwd}
        threadRef={props.context.threadRef}
        environmentId={props.context.environmentId}
        highlightUserMention={props.highlightUserMention === true}
        lineBreaks
        className="wrap-anywhere"
      />
    </div>
  );
}

export interface MessageItemProps {
  readonly space: MxSpace;
  readonly environmentId?: EnvironmentId | null | undefined;
  readonly providers?: ReadonlyArray<ServerProvider> | undefined;
  readonly sessions?: ReadonlyArray<MxSession> | undefined;
  readonly message: MxMessage;
  readonly now: number;
  readonly userName: string;
  readonly actions: MxActions;
  /** Continues the run above it: no avatar and name, the time on hover. */
  readonly grouped?: boolean | undefined;
  /** The next message continues this run. */
  readonly joined?: boolean | undefined;
  /** Drawn inside a topic, under the task it belongs to. */
  readonly inThread?: boolean | undefined;
  readonly rootTask?: MxTask | undefined;
  /** The assistant's card this message is the answer to, drawn folded under it. */
  readonly foldedChoice?: MxChoice | undefined;
  /** The card on this message is drawn under the person's answer instead. */
  readonly choiceFolded?: boolean | undefined;
  readonly compact?: boolean | undefined;
  readonly avatarSize?: number | undefined;
  readonly threadActive?: boolean | undefined;
  readonly activeThreadSeq?: number | undefined;
  readonly onExpandBody?: (() => void) | undefined;
  readonly onOpenThread: (seq: number) => void;
  readonly onReply?: ((message: MxMessage) => void) | undefined;
  readonly onOpenQuote?: ((quoted: MxMessage) => void) | undefined;
  readonly onMentionAssistant?: ((assistantId: string) => boolean) | undefined;
  readonly selecting?: boolean | undefined;
  readonly selected?: boolean | undefined;
  readonly onToggleSelect?: (() => void) | undefined;
  readonly onStartSelect?: (() => void) | undefined;
  readonly onSelectUpToHere?: (() => void) | undefined;
  readonly onForkFromHere?: (() => void) | undefined;
}

/** One line of a conversation, as Mira draws it: avatar, a small name row, a bubble. */
export function MessageItem(props: MessageItemProps) {
  const { space, message, now, userName, actions } = props;
  const rootTask = props.rootTask;
  const projects = useProjects();
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  const task = message.task;
  const environmentId = props.environmentId ?? undefined;
  const room = space.rooms.find((candidate) => candidate.id === message.roomId);
  const own = message.by === ME;
  const mentionsMe = !own && message.mentions?.includes("user") === true;
  const bindingAssistantId =
    !own && message.by !== HOST ? message.by : room?.kind === "dm" ? room.assistantId : undefined;
  const binding =
    bindingAssistantId === undefined
      ? undefined
      : (space.bindings?.find(
          (candidate) =>
            candidate.roomId === message.roomId &&
            candidate.assistantId === bindingAssistantId &&
            candidate.thread === message.thread,
        ) ??
        space.bindings?.find(
          (candidate) =>
            candidate.roomId === message.roomId &&
            candidate.assistantId === bindingAssistantId &&
            candidate.thread === undefined,
        ));
  // The session a message comes from: a task's, its topic's, or the assistant's in this room.
  const sessionThreadId = task?.threadId ?? props.rootTask?.threadId ?? binding?.threadId;
  const sessionRef =
    environmentId !== undefined && sessionThreadId !== undefined
      ? scopeThreadRef(environmentId, ThreadId.make(sessionThreadId))
      : undefined;
  const session = useQuietThreadShell(sessionRef ?? null);
  const gt = useGT();
  const sessionProject =
    environmentId !== undefined && session !== null
      ? projects.find(
          (project) => project.environmentId === environmentId && project.id === session.projectId,
        )
      : undefined;
  const sessionRoot =
    session?.worktreePath ??
    sessionProject?.workspaceRoot ??
    task?.workspaceRoot ??
    props.rootTask?.workspaceRoot;
  const sessionWorkspace: FileSurfaceWorkspace | undefined =
    sessionRoot === undefined
      ? undefined
      : {
          workspaceRoot: sessionRoot,
          threadRef: sessionRef,
          ...(sessionProject === undefined
            ? {}
            : { projectName: sessionProject.title, projectId: sessionProject.id }),
        };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps this message's session hosted in the global right panel, as a session view hosts its thread, while the message is shown
  useLayoutEffect(() => {
    if (sessionRef === undefined || environmentId === undefined) return;
    return hostRightPanel(sessionRef, globalRightPanelRef(environmentId), sessionWorkspace);
  }, [sessionRef, environmentId, sessionWorkspace]);
  if (message.by === HOST) {
    return (
      <div className="mx-sys" data-chat-msg={message.seq}>
        {message.text}
      </div>
    );
  }
  const assistant = own ? undefined : assistantOf(space, message.by);
  const queued = props.inThread === true && message.queued === true;
  const working = message.state === "working" && !queued && message.kind !== "task-mirror";
  const markdownContext: MarkdownContext = {
    environmentId,
    threadRef:
      sessionRef ?? (environmentId !== undefined ? globalRightPanelRef(environmentId) : undefined),
    cwd: sessionRoot,
  };
  const grouped = props.grouped === true;
  const quotedSeqs =
    grouped || props.compact === true
      ? []
      : message.replyToSeqs !== undefined && message.replyToSeqs.length > 0
        ? [...new Set(message.replyToSeqs)]
        : message.replyTo !== undefined
          ? [message.replyTo]
          : [];
  const quotedList = quotedSeqs
    .map((seq) => space.messages.find((item) => item.seq === seq && item.roomId === message.roomId))
    .filter((item): item is MxMessage => item !== undefined);
  const onOpenQuote =
    props.compact === true
      ? undefined
      : props.onOpenQuote !== undefined
        ? props.onOpenQuote
        : !props.inThread && actions.openQuoteChain !== undefined
          ? (quoted: MxMessage) => {
              const rootSeq = quoteChainRootSeq(space, message.roomId, quoted.seq);
              actions.openQuoteChain?.(message.roomId, rootSeq);
            }
          : undefined;
  const quoteTip = props.onOpenQuote !== undefined ? "跳转到原消息" : undefined;
  const quote =
    quotedList.length > 0 ? (
      <QuoteList
        space={space}
        quoted={quotedList}
        userName={userName}
        onOpenQuote={onOpenQuote}
        quoteTip={quoteTip}
      />
    ) : null;
  const openThread = () => {
    if (message.kind === "task-mirror" && task !== undefined) {
      actions.openThread(task.roomId, task.recordSeq ?? message.seq);
      return;
    }
    props.onOpenThread(message.kind === "report" ? (task?.recordSeq ?? message.seq) : message.seq);
  };

  const replies = props.inThread ? [] : threadReplies(space, message.seq, message.roomId);
  const pendingTask =
    task !== undefined &&
    (task.status === "running" ||
      task.status === "queued" ||
      task.status === "waiting_dependency" ||
      task.status === "waiting");
  const showThread =
    !props.inThread &&
    message.kind !== "report" &&
    message.kind !== "task-mirror" &&
    (replies.length > 0 || pendingTask);
  const dockedThread = showThread && !queued && message.digest === undefined;

  const topicLinks: Array<{
    readonly key: string;
    readonly channelId: string;
    readonly recordSeq: number;
    readonly label: string;
    readonly active: boolean;
    readonly onClick: () => void;
  }> = [];
  const seenTopicKeys = new Set<string>();
  if (!props.inThread && message.kind === "report" && task !== undefined) {
    const targetSeq = task.recordSeq ?? message.seq;
    const key = `${task.roomId}:${targetSeq}`;
    seenTopicKeys.add(key);
    topicLinks.push({
      key,
      channelId: task.roomId,
      recordSeq: targetSeq,
      label: task.title,
      active: props.threadActive === true,
      onClick: openThread,
    });
  }
  for (const ref of message.topicRefs ?? []) {
    if (ref.channelId === message.roomId && ref.recordSeq === message.seq) continue;
    if (
      props.inThread === true &&
      ref.channelId === message.roomId &&
      ref.recordSeq === message.thread
    ) {
      continue;
    }
    const key = `${ref.channelId}:${ref.recordSeq}`;
    if (seenTopicKeys.has(key)) continue;
    seenTopicKeys.add(key);
    const liveTask =
      (ref.taskId !== undefined
        ? space.messages.find((candidate) => candidate.task?.id === ref.taskId)?.task
        : undefined) ??
      space.messages.find(
        (candidate) =>
          candidate.task !== undefined &&
          candidate.task.roomId === ref.channelId &&
          candidate.task.recordSeq === ref.recordSeq,
      )?.task;
    const baseTitle = liveTask?.title ?? ref.title;
    const targetRoom =
      ref.channelId !== message.roomId
        ? space.rooms.find((candidate) => candidate.id === ref.channelId)
        : undefined;
    const label =
      targetRoom !== undefined
        ? `${targetRoom.kind === "channel" ? `#${targetRoom.title}` : targetRoom.title} · ${baseTitle}`
        : baseTitle;
    const active =
      ref.channelId === message.roomId &&
      props.activeThreadSeq !== undefined &&
      props.activeThreadSeq === ref.recordSeq;
    topicLinks.push({
      key,
      channelId: ref.channelId,
      recordSeq: ref.recordSeq,
      label,
      active,
      onClick: () => actions.openThread(ref.channelId, ref.recordSeq),
    });
  }
  const showTopicChip = topicLinks.length > 0;

  let bubble: ReactNode = null;
  if (message.kind === "task-mirror" && task !== undefined) {
    bubble = <TaskMirrorCard space={space} task={task} onOpen={openThread} />;
  } else if (message.kind === "dispatch" || message.kind === "report") {
    bubble = (
      <TaskReportBubble
        space={space}
        message={message}
        userName={userName}
        quoted={quotedList}
        actions={actions}
        onOpenQuote={onOpenQuote}
        onExpandBody={props.onExpandBody}
        markdownContext={markdownContext}
        dockedThreadEntry={
          dockedThread && message.kind === "dispatch" ? (
            <ThreadEntry
              space={space}
              message={message}
              userName={userName}
              docked
              active={props.threadActive}
              onOpen={openThread}
            />
          ) : undefined
        }
      />
    );
  } else if (queued) {
    bubble = (
      <QueuedTopicReply
        space={space}
        quoted={quotedList}
        userName={userName}
        onOpenQuote={onOpenQuote}
        onSteer={
          actions.steerTurn !== undefined && rootTask?.status !== "queued"
            ? () => actions.steerTurn?.(message.roomId, message.seq)
            : undefined
        }
      />
    );
  } else if (working) {
    bubble = (
      <LiveStatus
        space={space}
        message={message}
        now={now}
        userName={userName}
        quoted={quotedList}
        sessionRef={sessionRef}
        markdownContext={markdownContext}
        onOpenQuote={onOpenQuote}
        onStop={
          actions.stopTurn === undefined
            ? undefined
            : () => actions.stopTurn?.(message.roomId, message.seq)
        }
        dockedThreadEntry={
          dockedThread ? (
            <ThreadEntry
              space={space}
              message={message}
              userName={userName}
              docked
              active={props.threadActive}
              onOpen={openThread}
            />
          ) : undefined
        }
      />
    );
  } else if (message.digest !== undefined) {
    bubble = (
      <div className="mx-digest-wrap">
        <DigestCard
          space={space}
          roomId={message.roomId}
          seq={message.seq}
          at={message.at}
          digest={message.digest}
          actions={actions}
        />
      </div>
    );
  } else if (message.forwardedBundle !== undefined && message.text === "") {
    bubble = (
      <div
        className="mx-bundle-wrap"
        data-own={own || undefined}
        data-has-thread={dockedThread || undefined}
      >
        {quote}
        <MessageArtifacts
          message={message}
          environmentId={environmentId}
          threadRef={markdownContext.threadRef}
          cwd={markdownContext.cwd}
        />
        <div className="mx-bundle-shell" data-has-thread={dockedThread || undefined}>
          <ForwardedBundleCard
            space={space}
            bundle={message.forwardedBundle}
            userName={userName}
            actions={actions}
            now={now}
            markdownContext={markdownContext}
          />
          {dockedThread && (
            <ThreadEntry
              space={space}
              message={message}
              userName={userName}
              docked
              active={props.threadActive}
              onOpen={openThread}
            />
          )}
        </div>
      </div>
    );
  } else if (message.assistantProposal !== undefined && message.text === "") {
    bubble = (
      <div className="mx-ap-wrap">
        {quote}
        <AssistantProposalBlock
          proposal={message.assistantProposal}
          existingAssistants={space.assistants}
          onResolve={(action, assistants) =>
            actions.resolveAssistantProposal?.(message.roomId, message.seq, action, assistants)
          }
          onOpenAssistant={(assistantId) => actions.openRoom(`dm-${assistantId}`)}
        />
      </div>
    );
  } else if (message.kind === "answer") {
    bubble = (
      <div
        className="mx-bubble"
        data-has-thread={dockedThread || undefined}
        data-mention-me={mentionsMe || undefined}
      >
        {quote}
        <WorkLine
          message={message}
          sessionRef={sessionRef}
          markdownContext={markdownContext}
          onOpenSession={
            props.inThread && task?.sessionTitle !== undefined
              ? () => actions.openSession(task.id)
              : undefined
          }
        />
        {message.text !== "" && (
          <CollapsibleMessageBody onExpand={props.onExpandBody}>
            <Markdown
              text={message.text}
              context={markdownContext}
              highlightUserMention={mentionsMe}
            />
          </CollapsibleMessageBody>
        )}
        <MessageArtifacts
          message={message}
          environmentId={environmentId}
          threadRef={markdownContext.threadRef}
          cwd={markdownContext.cwd}
        />
        {message.state === "failed" && actions.retryTurn !== undefined && (
          <div style={{ marginTop: 8 }}>
            <button
              type="button"
              className="mx-head-btn"
              onClick={() => actions.retryTurn?.(message.roomId, message.seq)}
            >
              重试这一轮
            </button>
          </div>
        )}
        {dockedThread && (
          <ThreadEntry
            space={space}
            message={message}
            userName={userName}
            docked
            active={props.threadActive}
            onOpen={openThread}
          />
        )}
      </div>
    );
  } else {
    bubble = (
      <div
        className="mx-bubble"
        data-own={own || undefined}
        data-has-thread={dockedThread || undefined}
        data-mention-me={mentionsMe || undefined}
      >
        {quote}
        <MessageArtifacts
          message={message}
          environmentId={environmentId}
          threadRef={markdownContext.threadRef}
          cwd={markdownContext.cwd}
        />
        {message.forwardedBundle !== undefined && (
          <ForwardedBundleCard
            space={space}
            bundle={message.forwardedBundle}
            userName={userName}
            actions={actions}
            now={now}
            markdownContext={markdownContext}
          />
        )}
        {message.text !== "" && (
          <CollapsibleMessageBody onExpand={props.onExpandBody}>
            {assistant === undefined ? (
              <TypedText text={message.text} environmentId={environmentId} />
            ) : (
              <Markdown
                text={message.text}
                context={markdownContext}
                highlightUserMention={mentionsMe}
              />
            )}
          </CollapsibleMessageBody>
        )}
        {dockedThread && (
          <ThreadEntry
            space={space}
            message={message}
            userName={userName}
            docked
            active={props.threadActive}
            onOpen={openThread}
          />
        )}
      </div>
    );
  }
  const showChoice =
    message.choice !== undefined &&
    !props.choiceFolded &&
    !own &&
    message.choice.answer === undefined;
  const showDispatchRelay =
    props.inThread === true &&
    props.compact !== true &&
    task !== undefined &&
    (message.kind === "dispatch" || (message.kind === "text" && message.by !== task.doerId));

  return (
    <div
      className="mx-msg"
      tabIndex={-1}
      data-chat-msg={message.seq}
      data-own={own || undefined}
      data-ai={assistant !== undefined || undefined}
      data-grouped={grouped || undefined}
      data-joined={props.joined || undefined}
      data-live={(working && !own) || undefined}
      data-mention-me={mentionsMe || undefined}
      data-selecting={props.selecting || undefined}
      data-selected={props.selected || undefined}
      onClick={
        props.selecting === true
          ? () => {
              props.onToggleSelect?.();
            }
          : undefined
      }
    >
      {props.selecting === true && (
        <div className="mx-sel-col">
          <span
            className="mx-sel-check"
            role="checkbox"
            aria-checked={props.selected === true}
            data-checked={props.selected || undefined}
          >
            {props.selected === true && <CheckIcon className="size-3" />}
          </span>
        </div>
      )}
      <div className="mx-gutter">
        {grouped ? (
          <span className="mx-gtime" data-tip={fullDateTime(message.at)} data-tip-pos="above">
            {hhmm(message.at)}
          </span>
        ) : assistant === undefined ? (
          <IdentityFace
            id={message.by}
            size={props.avatarSize ?? 32}
            assistants={allAssistants(space)}
            userName={userName}
            working={working}
          />
        ) : (
          (() => {
            const room = space.rooms.find((candidate) => candidate.id === message.roomId);
            const canMentionByContext =
              room?.kind !== "dm" && props.onMentionAssistant !== undefined;
            const label = speakerName(space, message.by, userName);
            const tip = canMentionByContext
              ? `左键设置 · 右键 @${label}`
              : `点击打开 ${label} 设置`;
            return (
              <button
                type="button"
                className="mx-avatar-btn"
                aria-label={
                  canMentionByContext ? `打开 ${label} 设置，右键 @ ${label}` : `打开 ${label} 设置`
                }
                data-tip={tip}
                data-tip-pos="below"
                onClick={() => actions.openAssistantSettings?.(assistant.id)}
                onContextMenu={
                  canMentionByContext
                    ? (event) => {
                        event.preventDefault();
                        props.onMentionAssistant?.(assistant.id);
                      }
                    : undefined
                }
              >
                <IdentityFace
                  id={message.by}
                  size={props.avatarSize ?? 32}
                  assistants={space.assistants}
                  userName={userName}
                  working={working}
                />
              </button>
            );
          })()
        )}
      </div>
      <div className="mx-body">
        {!grouped && (
          <div className="mx-meta">
            {!own && <span className="mx-name">{speakerName(space, message.by, userName)}</span>}
            {!own && isDepartedAssistant(space, message.by) && (
              <span className="mx-departed-tag">已离职</span>
            )}
            {mentionsMe && !message.text.includes("@我") && (
              <span className="mx-mention mx-mention-me-meta" data-kind="user">
                @我
              </span>
            )}
            {working && !own && message.kind !== "dispatch" ? (
              <span className="mx-replying-now">
                {message.waiting === true ? "等你回答" : "正在回复"}
              </span>
            ) : (
              <span className="mx-time" data-tip={fullDateTime(message.at)} data-tip-pos="above">
                {messageTime(message.at, now)}
              </span>
            )}
            {message.fromSession !== undefined && (
              <button
                type="button"
                className="mx-from-session"
                aria-label="在原生会话中查看"
                data-tip="在原生会话中查看"
                onClick={() => {
                  const sourceThreadId = message.fromSession;
                  if (sourceThreadId === undefined) return;
                  const matchedTask =
                    (task?.threadId === sourceThreadId ? task : undefined) ??
                    (props.rootTask?.threadId === sourceThreadId ? props.rootTask : undefined);
                  if (matchedTask !== undefined) {
                    actions.openSession(matchedTask.id);
                    return;
                  }
                  const label = own ? "会话" : `${speakerName(space, message.by, userName)}的会话`;
                  actions.openThreadSession?.(sourceThreadId, label);
                }}
              >
                · 来自会话
              </button>
            )}
          </div>
        )}
        <div className="mx-lead">
          <div className="mx-rowline">
            {bubble}
            {!props.compact && (
              <HoverBar
                space={space}
                sessions={props.sessions ?? []}
                message={message}
                userName={userName}
                inThread={props.inThread === true}
                hasThread={showThread || message.kind === "report"}
                queued={queued}
                rootTask={props.rootTask}
                onOpenThread={openThread}
                onReply={props.onReply}
                actions={actions}
                onMentionAssistant={props.onMentionAssistant}
                selecting={props.selecting}
                onStartSelect={props.onStartSelect}
                onSelectUpToHere={props.onSelectUpToHere}
                onForkFromHere={props.onForkFromHere}
              />
            )}
          </div>
          {showDispatchRelay && (
            <TaskDispatchRelay
              space={space}
              task={task}
              userName={userName}
              providers={props.providers}
              onExpand={props.onExpandBody}
            />
          )}
          {own && message.joinedInto !== undefined && (
            <div className="mt-1 text-right text-2xs text-muted-foreground">
              {gt`Steered into session`}
            </div>
          )}
          {showChoice && (
            <ChoiceCard
              choice={message.choice as MxChoice}
              onPick={(label) => actions.answer(message.roomId, message.seq, label)}
            />
          )}
          {message.assistantProposal !== undefined && message.text !== "" && (
            <AssistantProposalBlock
              proposal={message.assistantProposal}
              existingAssistants={space.assistants}
              onResolve={(action, assistants) =>
                actions.resolveAssistantProposal?.(message.roomId, message.seq, action, assistants)
              }
              onOpenAssistant={(assistantId) => actions.openRoom(`dm-${assistantId}`)}
            />
          )}
          {own && props.foldedChoice !== undefined && <ChoiceCard choice={props.foldedChoice} />}
          {showThread && !dockedThread && (
            <ThreadEntry
              space={space}
              message={message}
              userName={userName}
              active={props.threadActive}
              onOpen={openThread}
            />
          )}
          {(showTopicChip || !props.compact) && (
            <div className="mx-msg-footer" data-has-topic={showTopicChip || undefined}>
              {showTopicChip && (
                <div className="mx-topic-chips">
                  {topicLinks.map((link) => (
                    <button
                      key={link.key}
                      type="button"
                      className="mx-topic-chip"
                      data-active={link.active || undefined}
                      onClick={link.onClick}
                    >
                      <CornerDownRightIcon className="mx-topic-chip-icon" aria-hidden />
                      <span className="mx-topic-chip-title">{link.label}</span>
                      <Chevron />
                    </button>
                  ))}
                </div>
              )}
              {!props.compact && (
                <MobileMessageActionBar
                  space={space}
                  message={message}
                  inThread={props.inThread === true}
                  hasThread={showThread || message.kind === "report"}
                  onReply={props.onReply}
                  actions={actions}
                  onOpenSheet={() => setMobileSheetOpen(true)}
                  onMentionAssistant={props.onMentionAssistant}
                />
              )}
            </div>
          )}
        </div>
        {!props.compact && mobileSheetOpen ? (
          <MobileMessageActionSheet
            open={mobileSheetOpen}
            onOpenChange={setMobileSheetOpen}
            space={space}
            message={message}
            sessions={props.sessions ?? []}
            userName={userName}
            inThread={props.inThread === true}
            hasThread={showThread || message.kind === "report"}
            queued={queued}
            rootTask={props.rootTask}
            onOpenThread={openThread}
            onReply={props.onReply}
            actions={actions}
            onMentionAssistant={props.onMentionAssistant}
          />
        ) : null}
      </div>
    </div>
  );
}
