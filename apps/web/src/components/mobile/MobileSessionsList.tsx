import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  buildHomeProjectScopes,
  findHomeProjectScope,
  homeProjectIconFallbacksByKey,
  sortHomeProjectScopes,
} from "@t3tools/client-runtime/state/home-project-scopes";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  createInboxReturnTracker,
  isThreadWorking,
} from "@t3tools/client-runtime/state/thread-inbox";
import {
  deriveThreadListShelves,
  partitionThreadList,
  resolveOlderSettledScopes,
  searchThreadList,
  THREAD_LIST_SETTLED_INITIAL_COUNT,
  THREAD_LIST_SETTLED_PAGE_COUNT,
} from "@t3tools/client-runtime/state/thread-list";
import {
  threadSearchMatchKey,
  type EnvironmentThreadSearchMatch,
} from "@t3tools/client-runtime/state/thread-search";
import { threadWokeAt } from "@t3tools/client-runtime/state/thread-settled";
import type { EnvironmentId } from "@t3tools/contracts";
import { foldSearchQuery } from "@t3tools/shared/paletteSearch";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { part, plural, T, useGT, useMessages } from "gt-react";
import {
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  FolderIcon,
  ListFilterIcon,
  MenuIcon,
  MessageSquareTextIcon,
  PlusIcon,
  SearchIcon,
  WifiOffIcon,
  XIcon,
} from "lucide-react";
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useNowMinute } from "~/hooks/useNowMinute";
import { updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { useAcknowledgeThreadWoke, useThreadActions } from "~/hooks/useThreadActions";
import { cn } from "~/lib/utils";
import {
  useAllEnvironmentShellsBootstrapped,
  useDelegatedUnderParent,
  useProjects,
  useServerConfigs,
  useVisibleThreadShells,
} from "~/state/entities";
import {
  useEnvironmentMachines,
  useEnvironments,
  usePrimaryEnvironmentId,
} from "~/state/environments";
import { useOlderSettledShelf, useOlderSettledShelfGrowth } from "~/state/olderSettledShelf";
import { useThreadSearch } from "~/state/queries";
import { sidebarProviderEntriesAtom } from "../Sidebar";
import { useSnoozeWakeClock } from "../Sidebar.logic";
import type { SidebarProviderEntry } from "../sidebar/SidebarThreadRow";
import { filterSidebarBotThreads } from "../sidebar/sidebarViewOptions";
import { SidebarInset } from "../ui/sidebar";
import { stackedThreadToast, toastManager } from "../ui/toast";
import {
  MobileBottomSheet,
  MobileBottomSheetItem,
  MobileBottomSheetSeparator,
} from "./MobileBottomSheet";
import { MobileLeftDrawer } from "./MobileLeftDrawer";
import { MobileThreadRow } from "./MobileThreadRow";
import { MobileThreadUndoNotice } from "./MobileThreadUndoNotice";
import { setMobileDockStatus } from "./mobileNavStore";

const SNOOZED_SHELF_EXPANDED_KEY = "t3code:sidebar:snoozed-expanded";
const EMPTY_PROVIDER_ENTRIES: ReadonlyMap<string, SidebarProviderEntry> = new Map();

const mobileInboxReturns = createInboxReturnTracker();

type MobileSessionsFilter = "all" | "completed" | "working" | "settled";

function MobileShelfHeader(props: {
  readonly label: string;
  readonly count: number;
  readonly expanded: boolean;
  readonly onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={props.expanded}
      onClick={props.onToggle}
      className="flex min-h-10 w-full items-center gap-2 px-4 pt-3 pb-1.5 text-left transition-opacity active:opacity-65"
    >
      <span className="min-w-0 flex-1 truncate text-xs font-medium text-muted-foreground">
        {props.label}
      </span>
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{props.count}</span>
      <ChevronDownIcon
        aria-hidden="true"
        className={cn(
          "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150",
          !props.expanded && "-rotate-90",
        )}
      />
    </button>
  );
}

export function MobileSessionsList(props?: {
  readonly background?: boolean;
  readonly hidden?: boolean;
}) {
  const background = props?.background ?? false;
  const hidden = props?.hidden ?? false;
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const savedScrollTopRef = useRef(0);
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const delegatedUnderParent = useDelegatedUnderParent();
  const serverConfigs = useServerConfigs();
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const { environments, networkStatus } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const machineByEnvironmentId = useEnvironmentMachines();
  const providerEntriesByEnvironment = useAtomValue(sidebarProviderEntriesAtom);
  const handleNewThread = useNewThreadHandler();
  const threadActions = useThreadActions();
  const acknowledgeThreadWoke = useAcknowledgeThreadWoke();

  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const workingShelfEnabled = useClientSettings((settings) => settings.sidebarWorkingShelfEnabled);
  const projectGroupingMode = useClientSettings((settings) => settings.sidebarProjectGroupingMode);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<EnvironmentId | null>(null);
  const [selectedProjectKey, setSelectedProjectKey] = useState<string | null>(null);
  const [openSwipeKey, setOpenSwipeKey] = useState<string | null>(null);

  const [sessionFilter, setSessionFilter] = useState<MobileSessionsFilter>("all");
  const [snoozedShelfExpanded, setSnoozedShelfExpanded] = useLocalStorage(
    SNOOZED_SHELF_EXPANDED_KEY,
    false,
    Schema.Boolean,
  );
  const hideAssistantThreads = useClientSettings((settings) => settings.hideAssistantThreads);
  const filteredThreads = filterSidebarBotThreads(threads, hideAssistantThreads);
  const [completedShelfExpanded, setCompletedShelfExpanded] = useState(true);
  const [workingShelfExpanded, setWorkingShelfExpanded] = useState(true);
  const [settledShelfExpanded, setSettledShelfExpanded] = useState(false);

  const scopeResetKey = `${selectedEnvironmentId ?? "all"}:${selectedProjectKey ?? "all"}:${hideAssistantThreads ? "hide-bot" : "all"}:${query.trim()}`;
  const [settledTail, setSettledTail] = useState({
    scopeKey: scopeResetKey,
    count: THREAD_LIST_SETTLED_INITIAL_COUNT,
  });
  if (settledTail.scopeKey !== scopeResetKey) {
    setSettledTail({ scopeKey: scopeResetKey, count: THREAD_LIST_SETTLED_INITIAL_COUNT });
  }
  const settledVisibleCount =
    settledTail.scopeKey === scopeResetKey ? settledTail.count : THREAD_LIST_SETTLED_INITIAL_COUNT;

  const enabledEnvironments = environments.filter((environment) => environment.entry.enabled);
  const environmentLabelById = new Map(
    environments.map((environment) => [environment.environmentId, environment.label] as const),
  );
  const selectedEnvironment =
    selectedEnvironmentId === null
      ? null
      : (enabledEnvironments.find(
          (environment) => environment.environmentId === selectedEnvironmentId,
        ) ?? null);
  const effectiveEnvironmentId = selectedEnvironment?.environmentId ?? null;

  const projectScopes = buildHomeProjectScopes(
    {
      projects,
      environmentId: effectiveEnvironmentId,
      projectGroupingMode,
    },
    messages,
  );
  const projectIconFallbacksByKey = homeProjectIconFallbacksByKey(projectScopes);
  const sortedProjectScopes = pickableProjectGroups(
    sortHomeProjectScopes({
      scopes: projectScopes,
      threads: filteredThreads,
      pendingTasks: [],
      projectSortOrder: "updated_at",
    }),
    { includeBotWorkspaces: !hideAssistantThreads },
  );
  const selectedProjectScope = findHomeProjectScope(sortedProjectScopes, selectedProjectKey);
  const scopedProjectKeys =
    selectedProjectScope === null
      ? null
      : new Set(
          selectedProjectScope.projectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`),
        );

  const projectByKey = new Map<string, (typeof projects)[number]>(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project] as const),
  );
  const projectTitleByKey = new Map<string, string>(
    projectScopes.flatMap((scope) =>
      scope.projectRefs.map(
        (ref) => [`${ref.environmentId}:${ref.projectId}`, scope.title] as const,
      ),
    ),
  );

  const searchEnvironmentIds =
    effectiveEnvironmentId === null
      ? enabledEnvironments
          .filter((environment) => environment.connection.phase === "connected")
          .map((environment) => environment.environmentId)
      : enabledEnvironments.some(
            (environment) =>
              environment.environmentId === effectiveEnvironmentId &&
              environment.connection.phase === "connected",
          )
        ? [effectiveEnvironmentId]
        : [];
  const threadSearch = useThreadSearch(
    searchEnvironmentIds,
    query,
    selectedProjectScope === null
      ? {}
      : { projectIds: selectedProjectScope.projectRefs.map((ref) => ref.projectId) },
  );
  const searchMatchByKey = new Map<string, EnvironmentThreadSearchMatch>(
    threadSearch.matches.map((match) => [threadSearchMatchKey(match), match] as const),
  );

  const nowMinute = useNowMinute();
  const snoozeWakeClock = useSnoozeWakeClock(filteredThreads);
  const inboxReturnsVersion = useSyncExternalStore(
    mobileInboxReturns.subscribe,
    mobileInboxReturns.getSnapshot,
  );
  // Keep inbox return version read so React Compiler re-evaluates partition when exit grace expires.
  void inboxReturnsVersion;
  const nowMinuteMs = Date.parse(`${nowMinute}:00.000Z`);
  const nowIso = new Date(
    Number.isFinite(nowMinuteMs) ? Math.max(nowMinuteMs, snoozeWakeClock) : snoozeWakeClock,
  ).toISOString();
  const inboxObservation = mobileInboxReturns.observe(workingShelfEnabled ? filteredThreads : null);

  const partition = partitionThreadList({
    threads: filteredThreads.filter((thread) => thread.archivedAt === null),
    now: nowIso,
    environmentId: effectiveEnvironmentId,
    scopedProjectKeys,
    delegatedUnderParent,
    settlementEnvironmentIds: serverConfigs,
    snoozeEnvironmentIds: serverConfigs,
    workingShelfEnabled,
    isWorking: inboxObservation.isWorking,
    inboxReturnAt: inboxObservation.returnedAt,
  });

  const olderSettledScopes = resolveOlderSettledScopes({
    environmentIds:
      effectiveEnvironmentId === null ? [...serverConfigs.keys()] : [effectiveEnvironmentId],
    scopedProjectKeys,
  });
  const olderSettledShelf = useOlderSettledShelf({
    scopes: olderSettledScopes,
    expanded: settledShelfExpanded,
    visibleCount: query.trim().length === 0 ? settledVisibleCount : 0,
  });
  const shelves = deriveThreadListShelves({
    workingThreads: partition.workingThreads,
    snoozedThreads: partition.snoozedThreads,
    settledThreads: partition.settledThreads,
    workingShelfExpanded: sessionFilter === "working" || workingShelfExpanded,
    snoozedShelfExpanded,
    settledShelfExpanded: settledShelfExpanded,
    workingRouteThreadKey: null,
    parkedRouteThreadKey: null,
    settledLimit: settledVisibleCount,
    isListedSettled: olderSettledShelf.isListed,
    unloadedSettledCount: olderSettledShelf.unloadedCount(partition.visibleThreads),
  });
  useOlderSettledShelfGrowth(olderSettledShelf, shelves.listedSettledThreads);

  const isSearching = foldSearchQuery(query).length > 0;
  const searchResult = isSearching
    ? searchThreadList(
        partition.searchableThreads,
        query,
        new Set(searchMatchByKey.keys()),
        Date.parse(nowIso),
      )
    : null;
  const contentOnlyMatchKeys = new Set(
    (searchResult?.contentMatches ?? []).map((thread) =>
      threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id }),
    ),
  );
  const slimThreadSet = new Set([...partition.snoozedThreads, ...partition.settledThreads]);
  const snoozedThreadSet = new Set(partition.snoozedThreads);
  const pinnedThreadSet = new Set(partition.pinnedThreads);
  const searchRows = searchResult
    ? [...searchResult.titleMatches, ...searchResult.contentMatches]
    : [];

  const connectingEnvironments = enabledEnvironments.filter(
    (environment) =>
      environment.connection.phase === "connecting" ||
      environment.connection.phase === "reconnecting",
  );
  const hasConnectedEnvironment = enabledEnvironments.some(
    (environment) => environment.connection.phase === "connected",
  );
  const connectionBannerLabel =
    networkStatus === "offline"
      ? gt`You are offline`
      : !hasConnectedEnvironment && connectingEnvironments.length === 1
        ? gt`Reconnecting to ${{ environment: connectingEnvironments[0]!.label }}`
        : !hasConnectedEnvironment && connectingEnvironments.length > 1
          ? gt`${plural(
              { count: connectingEnvironments.length },
              {
                one: part`Reconnecting ${{ count: connectingEnvironments.length }} environment`,
                other: part`Reconnecting ${{ count: connectingEnvironments.length }} environments`,
              },
            )}`
          : null;

  const composeProject =
    selectedProjectScope?.representative ?? sortedProjectScopes[0]?.representative ?? null;
  const handleCompose =
    composeProject !== null
      ? () => {
          void handleNewThread(scopeProjectRef(composeProject.environmentId, composeProject.id), {
            replace: false,
          });
        }
      : undefined;

  const openThread = (thread: EnvironmentThreadShell) => {
    setOpenSwipeKey(null);
    void navigate({
      to: "/$environmentId/$threadId",
      params: {
        environmentId: thread.environmentId,
        threadId: thread.id,
      },
    });
  };

  const reportFailure = (title: string, error: unknown) => {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title,
        description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
      }),
    );
  };

  const handleSettle = (thread: EnvironmentThreadShell) => {
    void threadActions
      .settleThread(scopeThreadRef(thread.environmentId, thread.id))
      .then((result) => {
        if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
          reportFailure(gt`Failed to settle thread`, squashAtomCommandFailure(result));
        }
      });
  };

  const handleUnsettle = (thread: EnvironmentThreadShell) => {
    void threadActions
      .unsettleThread(scopeThreadRef(thread.environmentId, thread.id))
      .then((result) => {
        if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
          reportFailure(gt`Failed to un-settle thread`, squashAtomCommandFailure(result));
        }
      });
  };

  const handleSnooze = (thread: EnvironmentThreadShell, snoozedUntil: string) => {
    void threadActions
      .snoozeThread(scopeThreadRef(thread.environmentId, thread.id), snoozedUntil)
      .then((result) => {
        if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
          reportFailure(gt`Failed to snooze thread`, squashAtomCommandFailure(result));
        }
      });
  };

  const handleUnsnooze = (thread: EnvironmentThreadShell) => {
    void threadActions
      .unsnoozeThread(scopeThreadRef(thread.environmentId, thread.id))
      .then((result) => {
        if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
          reportFailure(gt`Failed to wake thread`, squashAtomCommandFailure(result));
        }
      });
  };

  const handleArchive = (thread: EnvironmentThreadShell) => {
    void threadActions
      .archiveThread(scopeThreadRef(thread.environmentId, thread.id))
      .then((result) => {
        if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
          reportFailure(gt`Failed to archive thread`, squashAtomCommandFailure(result));
        }
      });
  };

  const selectSessionFilter = (filter: MobileSessionsFilter) => {
    setSessionFilter(filter);
    setCompletedShelfExpanded(filter === "all" || filter === "completed");
    setWorkingShelfExpanded(filter === "all" || filter === "working");
    setSettledShelfExpanded(filter === "settled");
  };

  const renderThreadRow = (input: {
    readonly thread: EnvironmentThreadShell;
    readonly variant: "card" | "slim";
    readonly snoozed: boolean;
    readonly pinned: boolean;
    readonly showSeparator: boolean;
    readonly searchMatch?: EnvironmentThreadSearchMatch;
  }) => {
    const { thread, variant, snoozed, pinned, showSeparator } = input;
    const rowKey = `${thread.environmentId}:${thread.id}`;
    const projectKey = `${thread.environmentId}:${thread.projectId}`;
    const project = projectByKey.get(projectKey) ?? null;
    const wokeAt =
      variant === "slim" || thread.settledOverride === "settled"
        ? null
        : threadWokeAt(thread, { now: nowIso });
    const settlementSupported = serverConfigs.has(thread.environmentId);
    const snoozeSupported = serverConfigs.has(thread.environmentId);

    return (
      <MobileThreadRow
        key={rowKey}
        thread={thread}
        variant={variant}
        snoozed={snoozed}
        pinned={pinned}
        wokeAt={wokeAt}
        nowIso={nowIso}
        timestampFormat={timestampFormat}
        project={project}
        projectIconFallbacks={projectIconFallbacksByKey.get(projectKey) ?? []}
        projectTitle={projectTitleByKey.get(projectKey) ?? null}
        environmentLabel={environmentLabelById.get(thread.environmentId) ?? null}
        environmentMachine={machineByEnvironmentId.get(thread.environmentId) ?? "desktop"}
        providerEntryByInstanceId={
          providerEntriesByEnvironment.get(thread.environmentId) ?? EMPTY_PROVIDER_ENTRIES
        }
        {...(input.searchMatch !== undefined
          ? { searchMatch: input.searchMatch, searchQuery: threadSearch.query || query }
          : {})}
        showSeparator={showSeparator}
        settlementSupported={settlementSupported}
        snoozeSupported={snoozeSupported}
        isSwipeOpen={openSwipeKey === rowKey}
        onSwipeOpenChange={(open) => {
          setOpenSwipeKey((current) => (open ? rowKey : current === rowKey ? null : current));
        }}
        onSwipeStart={() => {
          setOpenSwipeKey((current) => (current !== null && current !== rowKey ? null : current));
        }}
        onOpen={() => openThread(thread)}
        onSettle={() => handleSettle(thread)}
        onUnsettle={() => handleUnsettle(thread)}
        onSnooze={(until) => handleSnooze(thread, until)}
        onUnsnooze={() => handleUnsnooze(thread)}
        onArchive={() => handleArchive(thread)}
        onAcknowledgeWoke={(at) =>
          acknowledgeThreadWoke(scopeThreadRef(thread.environmentId, thread.id), at)
        }
      />
    );
  };

  const primaryRows = [
    ...partition.pinnedThreads.map((thread) => ({ thread, pinned: true })),
    ...partition.activeThreads.map((thread) => ({ thread, pinned: false })),
  ];
  const completedCount = primaryRows.length;
  const allSessionsCount =
    completedCount + shelves.workingCount + shelves.snoozedCount + shelves.settledCount;
  const hasAnyVisibleSection =
    primaryRows.length > 0 ||
    shelves.workingCount > 0 ||
    shelves.snoozedCount > 0 ||
    shelves.settledCount > 0;
  const hasFilters = effectiveEnvironmentId !== null || selectedProjectScope !== null;
  const hasWorking = filteredThreads.some((thread) => isThreadWorking(thread));

  const renderCompletedRows = () =>
    primaryRows.map(({ thread, pinned }, index) =>
      renderThreadRow({
        thread,
        variant: "card",
        snoozed: false,
        pinned,
        showSeparator: index < primaryRows.length - 1,
      }),
    );

  const renderWorkingRows = () =>
    shelves.visibleWorkingThreads.map((thread, index) =>
      renderThreadRow({
        thread,
        variant: "card",
        snoozed: false,
        pinned: false,
        showSeparator: index < shelves.visibleWorkingThreads.length - 1,
      }),
    );

  const renderSettledRows = () => (
    <>
      {shelves.renderedSettledThreads.map((thread, index) =>
        renderThreadRow({
          thread,
          variant: "slim",
          snoozed: false,
          pinned: thread.pinnedAt != null,
          showSeparator: index < shelves.renderedSettledThreads.length - 1,
        }),
      )}
      {shelves.hiddenSettledCount > 0 ? (
        <button
          type="button"
          disabled={olderSettledShelf.loading}
          onClick={() => {
            if (olderSettledShelf.loading) return;
            olderSettledShelf.retry();
            if (!olderSettledShelf.failed) {
              setSettledTail((current) => ({
                scopeKey: current.scopeKey,
                count: current.count + THREAD_LIST_SETTLED_PAGE_COUNT,
              }));
            }
          }}
          className="flex min-h-10 w-full items-center gap-2 px-4 py-2 text-left text-sm text-muted-foreground transition-opacity active:opacity-65 disabled:opacity-50"
        >
          <ChevronDownIcon className="size-4 shrink-0" aria-hidden="true" />
          <span>
            {olderSettledShelf.loading
              ? gt`Loading`
              : olderSettledShelf.failed
                ? gt`Could not load older threads. Retry`
                : gt`${plural(
                    {
                      count: Math.min(shelves.hiddenSettledCount, THREAD_LIST_SETTLED_PAGE_COUNT),
                    },
                    {
                      one: part`Show ${{ count: Math.min(shelves.hiddenSettledCount, THREAD_LIST_SETTLED_PAGE_COUNT) }} more`,
                      other: part`Show ${{ count: Math.min(shelves.hiddenSettledCount, THREAD_LIST_SETTLED_PAGE_COUNT) }} more`,
                    },
                  )}`}
          </span>
        </button>
      ) : null}
    </>
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the layout-owned dock's working dot in step with the visible tab
  useLayoutEffect(() => {
    setMobileDockStatus({ sessionsWorking: hasWorking });
  }, [hasWorking]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restores scrollTop after display:none hides and reveals the kept-alive list
  useLayoutEffect(() => {
    if (hidden) return;
    const container = scrollContainerRef.current;
    if (container !== null && container.scrollTop !== savedScrollTopRef.current) {
      container.scrollTop = savedScrollTopRef.current;
    }
  }, [hidden]);

  const primaryEnv =
    selectedEnvironment ??
    enabledEnvironments.find((environment) => environment.environmentId === primaryEnvironmentId) ??
    enabledEnvironments[0];

  return (
    <SidebarInset
      className={cn("h-dvh! min-h-0! overflow-hidden", hidden && "hidden")}
      inert={background || hidden}
    >
      <div className="relative flex h-dvh min-h-0 flex-1 flex-col bg-background text-foreground">
        <header className="mobile-floating-top pointer-events-none sticky top-0 z-20 shrink-0 px-4 pb-2">
          <div className="pointer-events-auto flex items-center justify-between gap-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <button
                type="button"
                aria-label={gt`Open navigation menu`}
                onClick={() => {
                  setOpenSwipeKey(null);
                  setDrawerOpen(true);
                }}
                className="mobile-glass-circle flex size-11 shrink-0 items-center justify-center rounded-full text-foreground transition-transform active:scale-95"
              >
                <MenuIcon className="size-5" strokeWidth={1.9} />
              </button>
              <div className="min-w-0">
                {connectionBannerLabel ? (
                  <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                    <WifiOffIcon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="truncate text-base font-semibold tracking-tight">
                      {connectionBannerLabel}
                    </span>
                  </div>
                ) : (
                  <>
                    <h1 className="truncate text-xl font-semibold tracking-tight text-foreground">
                      <T>Chats</T>
                    </h1>
                    {primaryEnv ? (
                      <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
                        <span
                          className={
                            primaryEnv.connection.phase === "connected"
                              ? "size-1.5 shrink-0 rounded-full bg-success"
                              : "size-1.5 shrink-0 rounded-full bg-muted-foreground/45"
                          }
                          aria-hidden="true"
                        />
                        <span className="truncate">{primaryEnv.label}</span>
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>

            <div className="mobile-glass-capsule flex h-11 shrink-0 items-center gap-0.5 rounded-full px-1">
              <button
                type="button"
                aria-label={searchOpen ? gt`Close search` : gt`Search chats`}
                aria-expanded={searchOpen}
                onClick={() => {
                  setOpenSwipeKey(null);
                  if (searchOpen) {
                    setQuery("");
                    setSearchOpen(false);
                  } else {
                    setSearchOpen(true);
                  }
                }}
                className="flex size-9 items-center justify-center rounded-full text-foreground transition-colors active:bg-foreground/[0.06]"
              >
                {searchOpen ? (
                  <XIcon className="size-[19px]" strokeWidth={1.9} />
                ) : (
                  <SearchIcon className="size-[19px]" strokeWidth={1.9} />
                )}
              </button>

              <span className="h-4 w-px bg-border/70" aria-hidden="true" />
              <button
                type="button"
                aria-label={gt`Filter chats`}
                onClick={() => {
                  setOpenSwipeKey(null);
                  setFilterSheetOpen(true);
                }}
                className="relative flex size-9 items-center justify-center rounded-full text-foreground transition-colors active:bg-foreground/[0.06]"
              >
                <ListFilterIcon className="size-[19px]" strokeWidth={1.9} />
                {hasFilters || !hideAssistantThreads ? (
                  <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-primary" />
                ) : null}
              </button>

              {handleCompose !== undefined ? (
                <>
                  <span className="h-4 w-px bg-border/70" aria-hidden="true" />
                  <button
                    type="button"
                    aria-label={gt`New thread`}
                    onClick={handleCompose}
                    className="flex size-9 items-center justify-center rounded-full text-foreground transition-colors active:bg-foreground/[0.06]"
                  >
                    <PlusIcon className="size-5" strokeWidth={2} />
                  </button>
                </>
              ) : null}
            </div>
          </div>

          {searchOpen || query.length > 0 ? (
            <div className="mobile-glass-search pointer-events-auto mt-2.5 flex h-11 items-center gap-2.5 rounded-full px-4">
              <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <input
                type="search"
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
                placeholder={gt`Search chats`}
                aria-label={gt`Search chats`}
                className="min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              {query.length > 0 ? (
                <button
                  type="button"
                  aria-label={gt`Clear search`}
                  onClick={() => setQuery("")}
                  className="-mr-1.5 flex size-9 items-center justify-center rounded-full text-muted-foreground"
                >
                  <XIcon className="size-4" />
                </button>
              ) : null}
            </div>
          ) : null}

          {hasFilters ? (
            <div className="pointer-events-auto mt-2 flex items-center gap-2 overflow-x-auto">
              {selectedEnvironment !== null ? (
                <button
                  type="button"
                  data-active="true"
                  onClick={() => setFilterSheetOpen(true)}
                  className="mobile-filter-pill inline-flex h-8 max-w-44 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-medium"
                >
                  <span className="truncate">{selectedEnvironment.label}</span>
                </button>
              ) : null}
              {selectedProjectScope !== null ? (
                <button
                  type="button"
                  data-active="true"
                  onClick={() => setFilterSheetOpen(true)}
                  className="mobile-filter-pill inline-flex h-8 max-w-44 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-medium"
                >
                  <span className="truncate">{selectedProjectScope.title}</span>
                </button>
              ) : null}
              <button
                type="button"
                aria-label={gt`Reset thread filters`}
                onClick={() => {
                  setSelectedEnvironmentId(null);
                  setSelectedProjectKey(null);
                }}
                className="mobile-filter-pill inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-medium"
              >
                <XIcon className="size-3.5" />
                <span>
                  <T>Clear</T>
                </span>
              </button>
            </div>
          ) : null}
        </header>

        <div
          ref={scrollContainerRef}
          data-mobile-sessions-scroll=""
          className="mobile-dock-spacer min-h-0 flex-1 overflow-y-auto"
          onScroll={(event) => {
            if (!hidden) {
              savedScrollTopRef.current = event.currentTarget.scrollTop;
            }
            if (openSwipeKey !== null) setOpenSwipeKey(null);
          }}
        >
          {isSearching ? (
            searchRows.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-6 py-20 text-center">
                <MessageSquareTextIcon className="size-7 text-muted-foreground/60" />
                <p className="text-sm font-medium text-foreground">
                  {threadSearch.isPending ? (
                    <T>Searching thread messages…</T>
                  ) : (
                    <T>No matching chats</T>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  <T>Try a different keyword.</T>
                </p>
              </div>
            ) : (
              <div>
                {searchRows.map((thread, index) => {
                  const matchKey = threadSearchMatchKey({
                    environmentId: thread.environmentId,
                    threadId: thread.id,
                  });
                  const searchMatch = contentOnlyMatchKeys.has(matchKey)
                    ? searchMatchByKey.get(matchKey)
                    : undefined;
                  return renderThreadRow({
                    thread,
                    variant: slimThreadSet.has(thread) ? "slim" : "card",
                    snoozed: snoozedThreadSet.has(thread),
                    pinned: pinnedThreadSet.has(thread),
                    showSeparator: index < searchRows.length - 1,
                    ...(searchMatch !== undefined ? { searchMatch } : {}),
                  });
                })}
              </div>
            )
          ) : !hasAnyVisibleSection ? (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-20 text-center">
              <MessageSquareTextIcon className="size-7 text-muted-foreground/60" />
              <p className="text-sm font-medium text-foreground">
                {!bootstrapped ? <T>Loading chats…</T> : <T>No chats yet</T>}
              </p>
              <p className="text-xs text-muted-foreground">
                {hasFilters ? (
                  <T>Choose another filter or start a new thread.</T>
                ) : composeProject ? (
                  <T>Tap the + button above to start a new thread.</T>
                ) : (
                  <T>Add a project on desktop to start coding threads.</T>
                )}
              </p>
            </div>
          ) : (
            <div>
              {!isSearching && hasAnyVisibleSection ? (
                <>
                  <div className="mobile-sticky-filter-tabs pointer-events-auto flex items-center gap-2 overflow-x-auto px-4 pb-1.5">
                    <button
                      type="button"
                      data-active={sessionFilter === "all" ? "true" : undefined}
                      onClick={() => selectSessionFilter("all")}
                      className="mobile-filter-pill inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors"
                    >
                      <span>
                        <T>All</T>
                      </span>
                      <span className="tabular-nums opacity-75">{allSessionsCount}</span>
                    </button>
                    <button
                      type="button"
                      data-active={sessionFilter === "completed" ? "true" : undefined}
                      onClick={() => selectSessionFilter("completed")}
                      className="mobile-filter-pill inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors"
                    >
                      <span>
                        <T>Completed</T>
                      </span>
                      <span className="tabular-nums opacity-75">{completedCount}</span>
                    </button>
                    <button
                      type="button"
                      data-active={sessionFilter === "working" ? "true" : undefined}
                      onClick={() => selectSessionFilter("working")}
                      className="mobile-filter-pill inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors"
                    >
                      <span>
                        <T>Working</T>
                      </span>
                      <span className="tabular-nums opacity-75">{shelves.workingCount}</span>
                    </button>
                    <button
                      type="button"
                      data-active={sessionFilter === "settled" ? "true" : undefined}
                      onClick={() => selectSessionFilter("settled")}
                      className="mobile-filter-pill inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors"
                    >
                      <span>
                        <T>Settled</T>
                      </span>
                      <span className="tabular-nums opacity-75">{shelves.settledCount}</span>
                    </button>
                  </div>
                </>
              ) : null}

              {sessionFilter === "all" ? (
                <>
                  {completedCount > 0 ? (
                    <section aria-label={gt({ context: "thread list section" })`Completed`}>
                      <MobileShelfHeader
                        label={gt({ context: "thread list section" })`Completed`}
                        count={completedCount}
                        expanded={completedShelfExpanded}
                        onToggle={() => setCompletedShelfExpanded((value) => !value)}
                      />
                      {completedShelfExpanded ? renderCompletedRows() : null}
                    </section>
                  ) : null}

                  {shelves.snoozedCount > 0 ? (
                    <section aria-label={gt({ context: "thread list section" })`Snoozed`}>
                      <MobileShelfHeader
                        label={gt({ context: "thread list section" })`Snoozed`}
                        count={shelves.snoozedCount}
                        expanded={snoozedShelfExpanded}
                        onToggle={() => setSnoozedShelfExpanded((value) => !value)}
                      />
                      {snoozedShelfExpanded
                        ? shelves.visibleSnoozedThreads.map((thread, index) =>
                            renderThreadRow({
                              thread,
                              variant: "slim",
                              snoozed: true,
                              pinned: false,
                              showSeparator: index < shelves.visibleSnoozedThreads.length - 1,
                            }),
                          )
                        : null}
                    </section>
                  ) : null}

                  {shelves.workingCount > 0 ? (
                    <section aria-label={gt({ context: "thread list section" })`Working`}>
                      <MobileShelfHeader
                        label={gt({ context: "thread list section" })`Working`}
                        count={shelves.workingCount}
                        expanded={workingShelfExpanded}
                        onToggle={() => setWorkingShelfExpanded((value) => !value)}
                      />
                      {workingShelfExpanded ? renderWorkingRows() : null}
                    </section>
                  ) : null}

                  {shelves.settledCount > 0 ? (
                    <section aria-label={gt({ context: "thread list section" })`Settled`}>
                      <MobileShelfHeader
                        label={gt({ context: "thread list section" })`Settled`}
                        count={shelves.settledCount}
                        expanded={settledShelfExpanded}
                        onToggle={() => setSettledShelfExpanded((value) => !value)}
                      />
                      {settledShelfExpanded ? renderSettledRows() : null}
                    </section>
                  ) : null}
                </>
              ) : null}

              {sessionFilter === "completed" ? (
                completedCount > 0 ? (
                  renderCompletedRows()
                ) : (
                  <div className="px-6 py-16 text-center">
                    <p className="text-sm font-medium text-foreground">
                      <T>No completed chats</T>
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      <T>Idle coding sessions will show up here.</T>
                    </p>
                  </div>
                )
              ) : null}

              {sessionFilter === "working" ? (
                shelves.visibleWorkingThreads.length > 0 ? (
                  renderWorkingRows()
                ) : (
                  <div className="px-6 py-16 text-center">
                    <p className="text-sm font-medium text-foreground">
                      <T>No working chats</T>
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      <T>Active coding sessions will show up here.</T>
                    </p>
                  </div>
                )
              ) : null}

              {sessionFilter === "settled" ? (
                shelves.renderedSettledThreads.length > 0 || olderSettledShelf.loading ? (
                  renderSettledRows()
                ) : (
                  <div className="px-6 py-16 text-center">
                    <p className="text-sm font-medium text-foreground">
                      <T>No settled chats</T>
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      <T>Settle a chat to file it away here.</T>
                    </p>
                  </div>
                )
              ) : null}
            </div>
          )}
        </div>

        <MobileThreadUndoNotice />

        <MobileLeftDrawer
          open={drawerOpen}
          onOpenChange={setDrawerOpen}
          selectedEnvironmentId={effectiveEnvironmentId}
          onSelectEnvironment={(environmentId) => {
            setSelectedEnvironmentId(environmentId);
            setSelectedProjectKey(null);
          }}
          {...(handleCompose !== undefined
            ? { onPrimaryCreate: handleCompose, primaryCreateLabel: gt`New thread` }
            : {})}
        />

        <MobileBottomSheet
          open={filterSheetOpen}
          onOpenChange={setFilterSheetOpen}
          title={gt`Filter chats`}
        >
          <MobileBottomSheetItem
            icon={<BotIcon className="size-4.5" />}
            label={gt`Hide assistant threads`}
            description={<T>Hide assistant tasks, routines, and working folders</T>}
            selected={hideAssistantThreads}
            trailing={hideAssistantThreads ? <CheckIcon className="size-4 text-primary" /> : null}
            onClick={() => {
              updateClientSettings({ hideAssistantThreads: !hideAssistantThreads });
              setFilterSheetOpen(false);
            }}
          />
          {enabledEnvironments.length > 1 || sortedProjectScopes.length > 0 ? (
            <MobileBottomSheetSeparator />
          ) : null}
          {enabledEnvironments.length > 1 ? (
            <>
              <MobileBottomSheetItem
                label={<T>All environments</T>}
                selected={effectiveEnvironmentId === null}
                trailing={
                  effectiveEnvironmentId === null ? (
                    <CheckIcon className="size-4 text-primary" />
                  ) : null
                }
                onClick={() => {
                  setSelectedEnvironmentId(null);
                  setFilterSheetOpen(false);
                }}
              />
              {enabledEnvironments.map((environment) => {
                const active = environment.environmentId === effectiveEnvironmentId;
                return (
                  <MobileBottomSheetItem
                    key={environment.environmentId}
                    label={environment.label}
                    selected={active}
                    trailing={active ? <CheckIcon className="size-4 text-primary" /> : null}
                    onClick={() => {
                      setSelectedEnvironmentId(environment.environmentId);
                      setSelectedProjectKey(null);
                      setFilterSheetOpen(false);
                    }}
                  />
                );
              })}
              {sortedProjectScopes.length > 0 ? <MobileBottomSheetSeparator /> : null}
            </>
          ) : null}

          {sortedProjectScopes.length > 0 ? (
            <>
              <MobileBottomSheetItem
                label={<T>All projects</T>}
                selected={selectedProjectScope === null}
                trailing={
                  selectedProjectScope === null ? (
                    <CheckIcon className="size-4 text-primary" />
                  ) : null
                }
                onClick={() => {
                  setSelectedProjectKey(null);
                  setFilterSheetOpen(false);
                }}
              />
              {sortedProjectScopes.map((scope) => {
                const active = scope.key === selectedProjectScope?.key;
                return (
                  <MobileBottomSheetItem
                    key={scope.key}
                    icon={<FolderIcon className="size-4.5" />}
                    label={scope.title}
                    selected={active}
                    trailing={active ? <CheckIcon className="size-4 text-primary" /> : null}
                    onClick={() => {
                      setSelectedProjectKey(scope.key);
                      setFilterSheetOpen(false);
                    }}
                  />
                );
              })}
            </>
          ) : null}
        </MobileBottomSheet>
      </div>
    </SidebarInset>
  );
}
