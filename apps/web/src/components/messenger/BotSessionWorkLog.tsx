import {
  deriveRunlessWorkStartedAt,
  deriveThreadActivityRun,
  deriveThreadStructureRuntime,
} from "@t3tools/client-runtime/state/thread-execution";
import { createQuestionHistoryProjector } from "@t3tools/client-runtime/state/thread-requests";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  type OrchestrationV2ProjectedTurnItem,
  type OrchestrationV2Run,
  type OrchestrationV2ThreadProjection,
  type RunId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { type TimestampFormat } from "@t3tools/contracts/settings";
import { type LegendListRef } from "@legendapp/list/react";
import * as DateTime from "effect/DateTime";
import { useRef, useState, type ReactNode } from "react";
import { useIncrementalTimelineEntries } from "~/hooks/useIncrementalTimelineEntries";
import { useRenderedAppearance } from "~/hooks/useTheme";
import { useClientSettings } from "~/hooks/useSettings";
import { deriveActiveWorkStartedAt, derivePhase } from "~/session-logic";
import { useThreadProjection } from "../../state/entities";
import { useIncrementalTimelineRows } from "../chat/useTimelineRows";
import { WorkLogBlock } from "../chat/WorkLog";
import {
  LiveWorkEntryTimelineRow,
  ThinkingTimelineRow,
  WorkGroupSection,
  WorkGroupToggleTimelineRow,
  WorkingTimelineRow,
} from "../chat/TimelineWorkGroupRows";
import { V2EventTimelineRow } from "../chat/TimelineV2EventRow";
import {
  TimelineRowActivityCtx,
  TimelineRowCtx,
  type TimelineRow,
  type TimelineRowActivityState,
  type TimelineRowSharedState,
  type WorkGroupViewState,
} from "../chat/timelineRowContext";
import { EMPTY_SET, EMPTY_TURN_DIFFS } from "./botWorkLogConstants";

const ignore = () => {};
const NO_APPROVALS = new Map();
const NO_IDS: ReadonlyArray<never> = [];
const NO_SKILLS: ReadonlyArray<never> = [];
const NO_OPTIMISTIC_MESSAGES: ReadonlyArray<never> = [];
const EMPTY_ATTACHMENT_URLS = new Map<string, string>();
const EMPTY_REVERT_COUNTS = new Set<number>();

function toMillis(raw: DateTime.Utc | null | undefined): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  const ms = DateTime.toEpochMillis(raw);
  return Number.isFinite(ms) ? ms : undefined;
}

function matchRunIdForMessage(params: {
  readonly runs: ReadonlyArray<OrchestrationV2Run>;
  readonly activeRunId: RunId | null;
  readonly isWorking: boolean;
  readonly startedAt: number | undefined;
  readonly messageAt: number;
}): RunId | null {
  const { runs, activeRunId, isWorking, startedAt, messageAt } = params;
  if (isWorking) {
    return activeRunId ?? runs.at(-1)?.id ?? null;
  }
  if (runs.length === 0) return null;
  const target = startedAt ?? messageAt;
  let best: { runId: RunId; diff: number } | null = null;
  for (const run of runs) {
    const anchor = toMillis(run.startedAt) ?? toMillis(run.completedAt);
    if (anchor === undefined) continue;
    const diff = Math.abs(anchor - target);
    // Only match a run that actually belongs to this bot message (within 2 minutes).
    if (diff <= 120_000 && (best === null || diff < best.diff)) {
      best = { runId: run.id, diff };
    }
  }
  return best?.runId ?? null;
}

function isWorkLogTimelineRow(row: TimelineRow): boolean {
  if (
    row.kind === "working" ||
    row.kind === "work" ||
    row.kind === "work-live" ||
    row.kind === "work-toggle" ||
    row.kind === "thinking"
  ) {
    return true;
  }
  return row.kind === "event" && row.projectedItem.item.type === "subagent";
}

function BotSessionWorkLogInner(props: {
  readonly sessionRef: ScopedThreadRef;
  readonly cwd: string | undefined;
  readonly isWorking: boolean;
  readonly startedAt: number | undefined;
  readonly messageAt: number;
  readonly onStop?: (() => void) | undefined;
  readonly fallback: ReactNode;
}) {
  const { sessionRef, cwd, isWorking, startedAt, messageAt, onStop, fallback } = props;
  const thread = useThreadProjection(sessionRef);
  const projection = thread?.projection;
  const resolvedTheme = useRenderedAppearance();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const listRef = useRef<LegendListRef | null>(null);
  const [projectQuestionHistory] = useState(() => createQuestionHistoryProjector());
  const [expandedWorkGroupIds, setExpandedWorkGroupIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [workGroupViewState] = useState<WorkGroupViewState>(() => ({
    scrollPositions: new Map(),
    expandedEntries: new Set(),
  }));

  if (!projection) return <>{fallback}</>;

  const activityRun = deriveThreadActivityRun(projection);
  const targetRunId = matchRunIdForMessage({
    runs: projection.runs,
    activeRunId: activityRun?.runId ?? null,
    isWorking,
    startedAt,
    messageAt,
  });
  if (targetRunId === null) return <>{fallback}</>;

  const projectedItems = projectQuestionHistory(projection);
  const filteredItems: OrchestrationV2ProjectedTurnItem[] = projectedItems.filter(
    (entry) => entry.item.runId === targetRunId && entry.item.type !== "user_message",
  );
  if (filteredItems.length === 0 && !isWorking) return <>{fallback}</>;

  const threadKey = `${scopedThreadKey(sessionRef)}:bot-worklog:${targetRunId}`;
  return (
    <BotSessionWorkLogRows
      sessionRef={sessionRef}
      threadKey={threadKey}
      cwd={cwd}
      projection={projection}
      targetRunId={targetRunId}
      filteredItems={filteredItems}
      isWorking={isWorking}
      resolvedTheme={resolvedTheme}
      timestampFormat={timestampFormat}
      listRef={listRef}
      expandedWorkGroupIds={expandedWorkGroupIds}
      setExpandedWorkGroupIds={setExpandedWorkGroupIds}
      workGroupViewState={workGroupViewState}
      onStop={onStop}
      fallback={fallback}
    />
  );
}

function BotSessionWorkLogRows(props: {
  readonly sessionRef: ScopedThreadRef;
  readonly threadKey: string;
  readonly cwd: string | undefined;
  readonly projection: OrchestrationV2ThreadProjection;
  readonly targetRunId: RunId;
  readonly filteredItems: ReadonlyArray<OrchestrationV2ProjectedTurnItem>;
  readonly isWorking: boolean;
  readonly resolvedTheme: "light" | "dark";
  readonly timestampFormat: TimestampFormat;
  readonly listRef: React.RefObject<LegendListRef | null>;
  readonly expandedWorkGroupIds: ReadonlySet<string>;
  readonly setExpandedWorkGroupIds: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>;
  readonly workGroupViewState: WorkGroupViewState;
  readonly onStop?: (() => void) | undefined;
  readonly fallback: ReactNode;
}) {
  const {
    sessionRef,
    threadKey,
    cwd,
    projection,
    targetRunId,
    filteredItems,
    isWorking,
    resolvedTheme,
    timestampFormat,
    listRef,
    expandedWorkGroupIds,
    setExpandedWorkGroupIds,
    workGroupViewState,
    onStop,
    fallback,
  } = props;

  const entries = useIncrementalTimelineEntries(threadKey, {
    visibleTurnItems: filteredItems,
    optimisticMessages: NO_OPTIMISTIC_MESSAGES,
    attachmentUrlById: EMPTY_ATTACHMENT_URLS,
    attempts: projection.attempts,
    nodes: projection.nodes,
    plans: projection.plans,
  });

  const activityRun = deriveThreadActivityRun(projection);
  const runtime = deriveThreadStructureRuntime(projection);
  const runlessWorkStartedAt = deriveRunlessWorkStartedAt(projection);
  const runIsWorking =
    isWorking && (derivePhase(runtime) === "running" || runlessWorkStartedAt !== null);
  const workStartedAt =
    deriveActiveWorkStartedAt(activityRun, runtime, null) ?? runlessWorkStartedAt;

  const rows = useIncrementalTimelineRows(threadKey, {
    timelineEntries: entries,
    pendingApprovalRequestIds: EMPTY_SET,
    latestRun: activityRun?.runId === targetRunId ? activityRun : null,
    usageLimitRunId: null,
    runningRunId: runIsWorking ? targetRunId : null,
    expandedRunIds: EMPTY_SET,
    expandedAttemptIds: EMPTY_SET,
    expandedWorkGroupIds,
    isWorking: runIsWorking,
    runlessWorkActive: runlessWorkStartedAt !== null,
    activeTurnStartedAt: workStartedAt,
    turnDiffSummaries: EMPTY_TURN_DIFFS,
    supportsConversationRollback: false,
    threadStartCheckpointAvailable: false,
    availableRevertTurnCounts: EMPTY_REVERT_COUNTS,
    worktreeSetup: null,
    toolCallVisibility: "showAll",
    revealedMessageId: null,
  });

  const workRows = rows.filter(isWorkLogTimelineRow);
  if (workRows.length === 0) return <>{fallback}</>;

  const sharedState: TimelineRowSharedState = {
    pendingApprovals: NO_APPROVALS,
    respondingRequestIds: NO_IDS,
    canOperateThread: false,
    onRespondToApproval: undefined,
    citationRequest: null,
    onReplyToResponse: undefined,
    listRef,
    timestampFormat,
    routeThreadKey: scopedThreadKey(sessionRef),
    threadRef: sessionRef,
    markdownCwd: cwd,
    resolvedTheme,
    workspaceRoot: cwd,
    skills: NO_SKILLS,
    runs: projection.runs.map((run) => ({
      id: run.id,
      ordinal: run.ordinal,
      providerInstanceId: run.providerInstanceId,
      modelSelection: run.modelSelection,
    })),
    activeThreadEnvironmentId: sessionRef.environmentId,
    onRevertToTurnCount: ignore,
    onUseArtifactTemplate: ignore,
    onSendAppMessage: undefined,
    onAppFullscreenChange: ignore,
    onRunShellCommand: undefined,
    findActive: false,
    onImageExpand: ignore,
    onOpenToolDiff: undefined,
    renderHtmlRender: undefined,
    turnItemSource: undefined,
    onOpenThread: ignore,
    workflowOpening: null,
    onForkFromRun: undefined,
    onToggleTurnFold: ignore,
    onToggleAttemptFold: ignore,
    onFileOpen: ignore,
    onFileDownload: ignore,
    openPullRequest: ignore,
    onToggleWorkGroup: (groupId) => {
      setExpandedWorkGroupIds((current) => {
        const next = new Set(current);
        if (next.has(groupId)) next.delete(groupId);
        else next.add(groupId);
        return next;
      });
    },
    onToggleWorkEntry: ignore,
    onCancelWorktreeSetup: null,
    retryableWorkspacePreparationRunIds: EMPTY_SET,
    onRetryWorkspacePreparation: null,
    onWorktreeSetupWorkLocally: null,
    onOpenWorktreeSetupTerminal: null,
    workGroupViewState,
  };

  const activityState: TimelineRowActivityState = {
    isWorking: runIsWorking,
    isCompacting: false,
    isRevertingCheckpoint: false,
    awaitingUser: false,
    isPreparingWorktree: false,
    providerStartingLabel: null,
    providerStarting: null,
    latestRunId: targetRunId,
    backgroundWorktreeSetup: null,
    liveAnswerPreview: null,
  };

  return (
    <div className="mx-session-worklog">
      <TimelineRowCtx value={sharedState}>
        <TimelineRowActivityCtx value={activityState}>
          {workRows.map((row) => {
            const isExpandedToolGroup = row.kind === "work" && row.isExpandedToolGroup;
            const isSubagentGroup =
              row.kind === "event" && row.projectedItem.item.type === "subagent";
            const isExpandedToolGroupHeader =
              (row.kind === "work-toggle" || row.kind === "work-live" || row.kind === "thinking") &&
              row.expanded === true;
            if (isSubagentGroup) {
              return (
                <div key={row.id} className="py-0.5">
                  <V2EventTimelineRow row={row} />
                </div>
              );
            }
            if (row.kind === "working") {
              return (
                <div key={row.id} className="mx-session-worklog-head">
                  <div className="min-w-0 flex-1">
                    <WorkingTimelineRow row={row} />
                  </div>
                  {isWorking && onStop !== undefined && (
                    <button type="button" className="mx-live-stop" onClick={onStop}>
                      <span className="mx-live-stop-dot" aria-hidden />
                      <span>停止</span>
                    </button>
                  )}
                </div>
              );
            }
            return (
              <WorkLogBlock
                key={row.id}
                continues={row.continuesWorkLog}
                layout={
                  isExpandedToolGroup
                    ? "group-content"
                    : isExpandedToolGroupHeader
                      ? "group-header"
                      : "standalone"
                }
              >
                {row.kind === "work" ? (
                  <WorkGroupSection
                    anchorKey={row.id}
                    groupedEntries={row.groupedEntries}
                    isExpandedToolGroup={row.isExpandedToolGroup}
                    displayLabel={row.displayLabel}
                  />
                ) : null}
                {row.kind === "work-live" ? <LiveWorkEntryTimelineRow row={row} /> : null}
                {row.kind === "work-toggle" ? <WorkGroupToggleTimelineRow row={row} /> : null}
                {row.kind === "thinking" ? <ThinkingTimelineRow row={row} /> : null}
              </WorkLogBlock>
            );
          })}
        </TimelineRowActivityCtx>
      </TimelineRowCtx>
    </div>
  );
}

/**
 * Renders the session page's exact WorkLog / subagent / reasoning / tool rows
 * inside a Bot reply bubble when a live session projection is available.
 * Falls back cleanly to the snapshot-based Bot process view otherwise.
 */
export function BotSessionWorkLog(props: {
  readonly sessionRef: ScopedThreadRef | undefined;
  readonly cwd: string | undefined;
  readonly isWorking: boolean;
  readonly startedAt: number | undefined;
  readonly messageAt: number;
  readonly onStop?: (() => void) | undefined;
  readonly fallback: ReactNode;
}) {
  if (props.sessionRef === undefined) {
    return <>{props.fallback}</>;
  }
  return (
    <BotSessionWorkLogInner
      sessionRef={props.sessionRef}
      cwd={props.cwd}
      isWorking={props.isWorking}
      startedAt={props.startedAt}
      messageAt={props.messageAt}
      onStop={props.onStop}
      fallback={props.fallback}
    />
  );
}
