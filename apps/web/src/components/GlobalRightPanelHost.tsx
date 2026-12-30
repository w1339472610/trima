import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { formatFilePathForClipboard } from "@t3tools/client-runtime/media-actions";
import {
  AuthPreviewOperateScope,
  AuthTerminalOperateScope,
  type ProjectId,
  type PreviewSessionSnapshot,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { getTerminalLabel, resolveTerminalSessionLabel } from "@t3tools/shared/terminalLabelsCopy";
import { useLocation } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { PanelRightIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { usePreviewAvailable } from "../browser/previewRuntime";
import { previewRuntimeTabId } from "../browser/previewRuntimeTabId";
import { isElectron } from "../env";
import { GlobalRightPanelHostContext, useGlobalRightPanelBridge } from "../globalRightPanelBridge";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useOpenSurfaceInMainView } from "../hooks/useOpenSurfaceInMainView";
import { useRightPanelSurfaceClose } from "../hooks/useRightPanelSurfaceClose";
import { useStableCallback } from "../hooks/useStableCallback";
import { shortcutLabelForCommand, type ShortcutMatchContext } from "../keybindings";
import { isPreviewFocused } from "../lib/previewFocus";
import { confirmTerminalClose } from "../lib/terminalCloseConfirm";
import { focusActivePanelTerminal, focusTerminal, isTerminalFocused } from "../lib/terminalFocus";
import { cn } from "../lib/utils";
import { requestWorkspaceContentFocus } from "../lib/workspaceFocus";
import { usePanelAnimationSettings, usePanelPresence } from "../panelAnimations";
import { setActivePreviewTab, usePanelPreviewState } from "../previewStateStore";
import { RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY } from "../rightPanelLayout";
import {
  fileSigningThread,
  type FileSurfaceWorkspace,
  globalRightPanelRef,
  selectActiveRightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
  type RightPanelSurface,
} from "../rightPanelStore";
import { registerCommands, registerMenuAction } from "../shortcuts/dispatcher";
import { useDeviceState } from "../state/device";
import {
  useEnvironmentSupportsServerBrowser,
  useProjects,
  useServerConfigs,
  useThreadShellsForProjectRefs,
} from "../state/entities";
import { usePrimaryEnvironmentId } from "../state/environments";
import { previewEnvironment } from "../state/preview";
import { primaryServerKeybindingsAtom } from "../state/server";
import { readEnvironmentScope, useEnvironmentScope } from "../state/session";
import { useKnownTerminalSessions } from "../state/terminalSessions";
import { useAtomCommand } from "../state/use-atom-command";
import { useTerminalUiStateStore } from "../terminalUiStateStore";
import { MAX_TERMINALS_PER_GROUP } from "../types";
import { ChatRightPanel } from "./chat/ChatRightPanel";
import { RightPanelMaximizeControl } from "./chat/PanelLayoutControls";
import { RightPanelSurfaceContent } from "./chat/RightPanelSurfaceContent";
import {
  FILES_ROOT_STORAGE_KEY,
  FilesRootPreferenceMapSchema,
  resolvePreferredFilesWorkspace,
  serializeFilesRootPreference,
} from "./files/filesRootPreference";
import { RightPanelTerminalReconciler } from "./PersistentThreadTerminals";
import { addBrowserSurface } from "./preview/addBrowserSurface";
import { useAssistantPreviewSessions, usePreviewSession } from "./preview/usePreviewSession";
import { useThreadTerminalActions } from "./terminal/useThreadTerminalActions";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { Toggle } from "./ui/toggle";

const EMPTY_PENDING_SURFACE_IDS = new Set<string>();
const EMPTY_PULL_REQUESTS = [] as const;
const NOOP = () => undefined;

function PreviewSessionSync({ threadRef }: { threadRef: ScopedThreadRef }) {
  usePreviewSession(threadRef);
  useAssistantPreviewSessions(threadRef.environmentId);
  return null;
}

function isDedicatedListDetailRoute(pathname: string): boolean {
  return pathname === "/pull-requests" || pathname === "/issues" || pathname === "/workflows";
}

function isSurfaceVisibleWithoutThread(surface: RightPanelSurface): boolean {
  return surface.kind !== "diff" && surface.kind !== "pull-requests";
}

export function GlobalRightPanelHost(props: {
  readonly modalOpen: boolean;
  readonly children: ReactNode;
}) {
  const { modalOpen, children } = props;
  const gt = useGT();
  const messages = useMessages();
  const pathname = useLocation({ select: (location) => location.pathname });
  const isMobile = useMediaQuery("max-md");
  const suppressGlobalPanel = isMobile || isDedicatedListDetailRoute(pathname);

  const threadBridge = useGlobalRightPanelBridge((state) => state.activeThread);
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const activeEnvironmentId = threadBridge?.environmentId ?? primaryEnvironmentId;
  const panelRef =
    threadBridge?.threadRef ??
    (activeEnvironmentId ? globalRightPanelRef(activeEnvironmentId) : null);
  const panelKey = panelRef ? scopedThreadKey(panelRef) : "";

  const projects = useProjects();
  const envProjects =
    threadBridge === null && activeEnvironmentId !== null
      ? projects.filter((project) => project.environmentId === activeEnvironmentId)
      : [];
  const fallbackProject =
    envProjects.find((project) => !project.workspaceRoot.includes("/.t3/bot/")) ??
    envProjects[0] ??
    null;

  const [preferredFilesRoots, setPreferredFilesRoots] = useLocalStorage(
    FILES_ROOT_STORAGE_KEY,
    {},
    FilesRootPreferenceMapSchema,
  );
  const preferredFilesWorkspace =
    threadBridge === null
      ? resolvePreferredFilesWorkspace(preferredFilesRoots, activeEnvironmentId, envProjects)
      : undefined;

  const effectiveProjectId = threadBridge?.projectId ?? fallbackProject?.id ?? null;
  const effectiveProjectName = threadBridge?.projectName ?? fallbackProject?.title ?? null;
  const effectiveWorkspaceRoot = threadBridge?.workspaceRoot ?? fallbackProject?.workspaceRoot;
  const effectiveFileWorkspace: FileSurfaceWorkspace | undefined =
    threadBridge && threadBridge.workspaceRoot
      ? {
          workspaceRoot: threadBridge.workspaceRoot,
          ...(threadBridge.projectName ? { projectName: threadBridge.projectName } : {}),
          ...(threadBridge.projectId ? { projectId: threadBridge.projectId } : {}),
          threadRef: threadBridge.threadRef,
        }
      : threadBridge
        ? undefined
        : preferredFilesWorkspace;

  const serverConfigs = useServerConfigs();
  const serverConfig =
    activeEnvironmentId !== null ? (serverConfigs.get(activeEnvironmentId) ?? null) : null;
  const availableEditors = threadBridge?.availableEditors ?? serverConfig?.availableEditors ?? [];
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);

  const canOperatePreview = useEnvironmentScope(activeEnvironmentId, AuthPreviewOperateScope);
  const canOperateTerminal = useEnvironmentScope(activeEnvironmentId, AuthTerminalOperateScope);
  const browserAvailable = usePreviewAvailable(activeEnvironmentId);
  const supportsServerBrowser = useEnvironmentSupportsServerBrowser(activeEnvironmentId);

  const rightPanelState = useRightPanelStore((state) =>
    selectThreadRightPanelState(state.byThreadKey, panelRef),
  );
  const rawActiveSurface = useRightPanelStore((state) =>
    selectActiveRightPanelSurface(state.byThreadKey, panelRef),
  );

  const visibleSurfaces =
    threadBridge !== null
      ? rightPanelState.surfaces
      : rightPanelState.surfaces.filter(isSurfaceVisibleWithoutThread);
  const activeSurface =
    rawActiveSurface !== null &&
    (threadBridge !== null || isSurfaceVisibleWithoutThread(rawActiveSurface))
      ? rawActiveSurface
      : (visibleSurfaces[0] ?? null);

  const prefersSheet = useMediaQuery(RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY);
  const shouldUseSheet = prefersSheet && rightPanelState.maximized !== true;
  const rightPanelOpen = !suppressGlobalPanel && rightPanelState.isOpen;
  const { active: panelAnimationsActive, durationMs: panelAnimationDurationMs } =
    usePanelAnimationSettings();

  const presenceValue = { activeSurface, surfaces: visibleSurfaces };
  const presence = usePanelPresence(
    rightPanelOpen && panelRef !== null,
    presenceValue,
    panelAnimationsActive,
    panelKey,
    panelAnimationDurationMs,
  );
  const rightPanelPresent = presence.present;
  const renderedSurface = presence.value?.activeSurface ?? null;
  const renderedSurfaces = presence.value?.surfaces ?? [];
  // The server signs a file through a thread. A file tab that carries none of its own, such as
  // one saved before tabs did, is signed by a thread of its project that reads the same folder.
  const renderedFileSurface =
    renderedSurface !== null &&
    (renderedSurface.kind === "file" || renderedSurface.kind === "files")
      ? renderedSurface
      : null;
  const renderedFileProjectId =
    (renderedFileSurface?.projectId as ProjectId | undefined) ?? effectiveProjectId;
  const renderedFileProject = projects.find(
    (project) =>
      project.environmentId === activeEnvironmentId && project.id === renderedFileProjectId,
  );
  const projectThreads = useThreadShellsForProjectRefs(
    renderedFileSurface !== null &&
      renderedFileSurface.threadRef === undefined &&
      activeEnvironmentId !== null &&
      renderedFileProjectId !== null
      ? [{ environmentId: activeEnvironmentId, projectId: renderedFileProjectId }]
      : [],
  );
  const fileSigningRef =
    renderedFileSurface?.threadRef ??
    fileSigningThread(
      projectThreads,
      renderedFileProject?.workspaceRoot,
      renderedFileSurface?.workspaceRoot ?? renderedFileProject?.workspaceRoot,
    );
  const rightPanelMaximized =
    !suppressGlobalPanel &&
    !modalOpen &&
    !shouldUseSheet &&
    rightPanelOpen &&
    rightPanelState.maximized === true;

  const [workspaceLayoutElement, setWorkspaceLayoutElement] = useState<HTMLDivElement | null>(null);
  const [fallbackPendingFileIds, setFallbackPendingFileIds] = useState<ReadonlySet<string>>(
    () => EMPTY_PENDING_SURFACE_IDS,
  );

  // Each tab is read under the thread that owns it: assistants open browsers in their own threads.
  const panelPreview = usePanelPreviewState(
    panelRef,
    rightPanelState.surfaces.flatMap((surface) =>
      surface.kind === "preview" && surface.resourceId ? [surface.resourceId] : [],
    ),
  );
  const resolvePreviewRuntimeTabId = panelRef
    ? (tabId: string) =>
        panelPreview.runtimeTabIds[tabId] ?? previewRuntimeTabId(panelRef, null, tabId)
    : undefined;

  const { state: deviceState, loaded: deviceStateLoaded } = useDeviceState(activeEnvironmentId);

  const knownTerminalSessions = useKnownTerminalSessions({
    environmentId: panelRef?.environmentId ?? null,
    threadId: panelRef?.threadId ?? null,
  });
  const terminalLabelsById = new Map<string, string>();
  for (const session of knownTerminalSessions ?? []) {
    terminalLabelsById.set(
      session.target.terminalId,
      resolveTerminalSessionLabel(session.target.terminalId, session.state.summary, messages),
    );
  }

  const terminalActions = useThreadTerminalActions(panelRef);
  const storeCloseTerminal = useTerminalUiStateStore((state) => state.closeTerminal);
  const openPreview = useAtomCommand(previewEnvironment.open, { reportFailure: false });
  const surfaceClose = useRightPanelSurfaceClose({
    threadRef: panelRef,
    terminalLabelsById,
  });
  const openInMainView = useOpenSurfaceInMainView(panelRef);

  const getFallbackShortcutContext = (): ShortcutMatchContext => ({
    isWeb: !isElectron,
    isDesktop: isElectron,
    terminalFocus: isTerminalFocused(),
    previewFocus: isPreviewFocused(),
    terminalOpen: false,
    previewOpen: activeSurface?.kind === "preview" && browserAvailable,
    rightPanelOpen,
  });
  const getShortcutContext = threadBridge?.getShortcutContext ?? getFallbackShortcutContext;

  const createBrowserSurface = (profileId?: string, duplicateFrom?: PreviewSessionSnapshot) => {
    if (!panelRef || !canOperatePreview) return;
    void addBrowserSurface({
      threadRef: panelRef,
      openPreview,
      ...(profileId === undefined ? {} : { profileId }),
      ...(duplicateFrom === undefined ? {} : { duplicateFrom }),
    });
  };
  const createBrowserSurfaceStable = useStableCallback(createBrowserSurface);

  const duplicateBrowserSurfaceStable = useStableCallback((surface: RightPanelSurface) => {
    if (surface.kind !== "preview" || !surface.resourceId) return;
    const source = panelPreview.sessions[surface.resourceId];
    if (!source) return;
    createBrowserSurface(undefined, source);
  });

  const addTerminalSurfaceStable = useStableCallback(() => {
    if (!panelRef || !canOperateTerminal || !effectiveWorkspaceRoot) return;
    const launched = terminalActions.launchTerminal({
      place: (terminalId) => useRightPanelStore.getState().openTerminal(panelRef, terminalId),
    });
    if (!launched) return;
    focusTerminal(panelRef, launched.terminalId);
    void launched.result;
  });

  const splitPanelTerminal = (direction: "horizontal" | "vertical" = "horizontal") => {
    if (
      !panelRef ||
      activeSurface?.kind !== "terminal" ||
      activeSurface.terminalIds.length >= MAX_TERMINALS_PER_GROUP
    ) {
      return;
    }
    const surfaceId = activeSurface.id;
    const launched = terminalActions.launchTerminal({
      place: (terminalId) =>
        useRightPanelStore.getState().splitTerminal(panelRef, surfaceId, terminalId, direction),
    });
    if (!launched) return;
    focusTerminal(panelRef, launched.terminalId);
    void launched.result;
  };
  const splitPanelTerminalStable = useStableCallback(() => splitPanelTerminal("horizontal"));
  const splitPanelTerminalVerticalStable = useStableCallback(() => splitPanelTerminal("vertical"));

  const activatePanelTerminalStable = useStableCallback((terminalId: string) => {
    if (!panelRef || activeSurface?.kind !== "terminal") return;
    useRightPanelStore.getState().activateTerminal(panelRef, activeSurface.id, terminalId);
    focusTerminal(panelRef, terminalId);
  });

  const closePanelTerminal = (terminalId: string, target = panelRef) => {
    if (!target || !readEnvironmentScope(target.environmentId, AuthTerminalOperateScope)) return;
    const store = useRightPanelStore.getState();
    const surface = selectThreadRightPanelState(store.byThreadKey, target).surfaces.find(
      (entry) => entry.kind === "terminal" && entry.terminalIds.includes(terminalId),
    );
    if (!surface) return;
    terminalActions.closeTerminalSession(terminalId, target);
    storeCloseTerminal(target, terminalId);
    store.closeTerminal(target, surface.id, terminalId);
    focusActivePanelTerminal(target);
  };
  const requestClosePanelTerminalStable = useStableCallback(
    (terminalId: string, target?: ScopedThreadRef) => {
      const resolvedTarget = target ?? panelRef;
      if (
        !resolvedTarget ||
        !readEnvironmentScope(resolvedTarget.environmentId, AuthTerminalOperateScope)
      ) {
        return;
      }
      const label = terminalLabelsById.get(terminalId) ?? getTerminalLabel(terminalId, messages);
      void confirmTerminalClose([label]).then((confirmed) => {
        if (
          confirmed &&
          readEnvironmentScope(resolvedTarget.environmentId, AuthTerminalOperateScope)
        ) {
          closePanelTerminal(terminalId, resolvedTarget);
        }
      });
    },
  );

  const addDiffSurfaceStable = useStableCallback(() => {
    if (!panelRef || !threadBridge?.diffAvailable) return;
    threadBridge.onDiffPanelOpen();
    useRightPanelStore.getState().open(panelRef, "diff");
  });

  const addFilesSurfaceStable = useStableCallback(() => {
    if (!panelRef) return;
    useRightPanelStore.getState().open(panelRef, "files", effectiveFileWorkspace);
  });

  const openLibraryDocStable = useStableCallback(
    (doc: { readonly docId: string; readonly title: string }) => {
      if (!panelRef) return;
      useRightPanelStore.getState().openLibraryDoc(panelRef, doc);
    },
  );

  const handleChangeFilesRootStable = useStableCallback((workspace: FileSurfaceWorkspace) => {
    if (threadBridge !== null || activeEnvironmentId === null) return;
    setPreferredFilesRoots((current) => ({
      ...current,
      [activeEnvironmentId]: serializeFilesRootPreference(workspace),
    }));
  });

  const addDeviceSurfaceStable = useStableCallback(() => {
    if (!panelRef) return;
    if (deviceStateLoaded && deviceState.hostStatus === "disabled") {
      useRightPanelStore.getState().open(panelRef, "device");
      return;
    }
    useRightPanelStore.getState().open(panelRef, "device");
  });

  const activateSurfaceStable = useStableCallback((surface: RightPanelSurface) => {
    if (!panelRef) return;
    useRightPanelStore.getState().activateSurface(panelRef, surface.id);
    if (surface.kind === "preview" && surface.resourceId) {
      setActivePreviewTab(panelPreview.owners[surface.resourceId] ?? panelRef, surface.resourceId);
    } else if (surface.kind === "terminal") {
      focusActivePanelTerminal(panelRef);
    }
  });

  const closeSurfaceStable = useStableCallback((surface: RightPanelSurface) => {
    surfaceClose.closeSurface(surface);
  });

  const closeSelectedSurfacesStable = useStableCallback(
    (surfaces: readonly RightPanelSurface[]) => {
      surfaceClose.closeSelectedSurfaces(surfaces);
    },
  );

  const closeOtherSurfacesStable = useStableCallback((surface: RightPanelSurface) => {
    surfaceClose.closeOtherSurfaces(surface);
  });

  const closeSurfacesToRightStable = useStableCallback((surface: RightPanelSurface) => {
    surfaceClose.closeSurfacesToRight(surface);
  });

  const closeAllSurfacesStable = useStableCallback(() => {
    surfaceClose.closeAllSurfaces();
  });

  const togglePinSurfaceStable = useStableCallback((surface: RightPanelSurface) => {
    if (!panelRef) return;
    useRightPanelStore.getState().togglePinSurface(panelRef, surface.id);
  });

  const moveSurfacesStable = useStableCallback(
    (surfaceIds: readonly string[], targetId: string) => {
      if (!panelRef) return;
      useRightPanelStore.getState().moveSurfaces(panelRef, surfaceIds, targetId);
    },
  );

  const copyFilePathStable = useStableCallback((relativePath: string) => {
    const formatted = formatFilePathForClipboard(relativePath, effectiveWorkspaceRoot ?? undefined);
    void navigator.clipboard?.writeText(formatted);
  });

  const openFallbackFileStable = useStableCallback(
    (relativePath: string, workspace?: FileSurfaceWorkspace) => {
      if (!panelRef) return;
      useRightPanelStore
        .getState()
        .openFile(panelRef, relativePath, undefined, workspace ?? effectiveFileWorkspace);
    },
  );

  const handleFallbackFilePendingChangeStable = useStableCallback(
    (relativePath: string, pending: boolean) => {
      const surfaceId = `file:${relativePath}`;
      setFallbackPendingFileIds((current) => {
        const has = current.has(surfaceId);
        if (pending === has) return current;
        const next = new Set(current);
        if (pending) next.add(surfaceId);
        else next.delete(surfaceId);
        return next;
      });
    },
  );

  const toggleRightPanelStable = useStableCallback(() => {
    if (!panelRef) return;
    useRightPanelStore.getState().toggleVisibility(panelRef);
  });

  const toggleRightPanelMaximizedStable = useStableCallback(() => {
    if (!panelRef || !rightPanelOpen) return;
    useRightPanelStore.getState().setMaximized(panelRef, !rightPanelMaximized);
  });

  const closeRightPanelStable = useStableCallback(() => {
    if (!panelRef) return;
    useRightPanelStore.getState().close(panelRef);
  });

  // Register right-panel keyboard shortcuts and menu actions when no ChatView owns them
  // (for example on Mira Bot /space or the home route).
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- global right-panel shortcuts outside ChatView
  useEffect(() => {
    if (threadBridge !== null || modalOpen || suppressGlobalPanel || panelRef === null) return;
    const unregisterShortcuts = registerCommands(
      {
        "rightPanel.toggle": (event) => {
          event.preventDefault();
          toggleRightPanelStable();
        },
        "rightPanel.toggleMaximized": (event) => {
          if (!rightPanelOpen) return false;
          event.preventDefault();
          toggleRightPanelMaximizedStable();
        },
        "rightPanel.close": (event) => {
          if (!rightPanelOpen) return false;
          event.preventDefault();
          const tabsHandle = useGlobalRightPanelBridge.getState().tabsHandle;
          if (tabsHandle?.closeSelectedTabs()) return;
          if (activeSurface) {
            closeSurfaceStable(activeSurface);
          } else {
            closeRightPanelStable();
          }
        },
      },
      {
        context: getShortcutContext,
      },
    );
    const disposers = [
      unregisterShortcuts,
      registerMenuAction("rightPanel.toggle", () => toggleRightPanelStable()),
      registerMenuAction("rightPanel.toggleMaximized", () => toggleRightPanelMaximizedStable()),
      registerMenuAction("rightPanel.close", () => {
        const tabsHandle = useGlobalRightPanelBridge.getState().tabsHandle;
        if (tabsHandle?.closeSelectedTabs()) return;
        if (activeSurface) {
          closeSurfaceStable(activeSurface);
        } else {
          closeRightPanelStable();
        }
      }),
    ];
    return () => {
      for (const dispose of disposers) dispose();
    };
  }, [
    activeSurface,
    closeRightPanelStable,
    closeSurfaceStable,
    getShortcutContext,
    modalOpen,
    panelRef,
    rightPanelOpen,
    suppressGlobalPanel,
    threadBridge,
    toggleRightPanelMaximizedStable,
    toggleRightPanelStable,
  ]);

  const splitTerminalShortcutLabel = shortcutLabelForCommand(keybindings, "terminal.split");
  const splitTerminalVerticalShortcutLabel = shortcutLabelForCommand(
    keybindings,
    "terminal.splitVertical",
  );
  const newTerminalShortcutLabel = shortcutLabelForCommand(keybindings, "terminal.new");
  const closeTerminalShortcutLabel = shortcutLabelForCommand(keybindings, "terminal.close");
  const rightPanelShortcutLabel = shortcutLabelForCommand(keybindings, "rightPanel.toggle");
  const rightPanelMaximizeShortcutLabel = shortcutLabelForCommand(
    keybindings,
    "rightPanel.toggleMaximized",
  );

  const fallbackLayoutControls = rightPanelOpen ? (
    <div className="mr-px flex items-center gap-1 [-webkit-app-region:no-drag]">
      {!shouldUseSheet ? (
        <RightPanelMaximizeControl
          maximized={rightPanelMaximized}
          onToggle={toggleRightPanelMaximizedStable}
          shortcutLabel={rightPanelMaximizeShortcutLabel}
        />
      ) : null}
      <SharedTooltipTrigger
        render={<span className="flex shrink-0" />}
        label={
          rightPanelShortcutLabel
            ? gt`Toggle right panel (${{ shortcut: rightPanelShortcutLabel }})`
            : gt`Toggle right panel`
        }
        side="bottom"
      >
        <Toggle
          className="shrink-0 [-webkit-app-region:no-drag]"
          pressed={rightPanelOpen}
          onPressedChange={() => {
            toggleRightPanelStable();
            requestWorkspaceContentFocus();
          }}
          aria-label={gt`Toggle right panel`}
          data-right-panel-toggle
          variant="ghost"
          size="sm"
        >
          <PanelRightIcon className="size-4" />
        </Toggle>
      </SharedTooltipTrigger>
    </div>
  ) : null;

  const effectiveLayoutControls =
    threadBridge !== null ? threadBridge.layoutControls : fallbackLayoutControls;

  const renderedPreviewOwner =
    renderedSurface !== null &&
    renderedSurface.kind === "preview" &&
    renderedSurface.resourceId !== null
      ? (panelPreview.owners[renderedSurface.resourceId] ?? panelRef)
      : panelRef;
  // A tab of another thread cannot be annotated into this thread's chat.
  const previewAnnotationTarget =
    threadBridge !== null &&
    (renderedSurface?.kind !== "preview" ||
      renderedPreviewOwner?.threadId === threadBridge.threadRef.threadId)
      ? threadBridge.onSendAnnotation
      : NOOP;

  const rightPanelContent =
    panelRef && activeEnvironmentId ? (
      <RightPanelSurfaceContent
        surface={renderedSurface}
        activeSurfaceId={activeSurface?.id ?? null}
        threadRef={panelRef}
        environmentId={activeEnvironmentId}
        visible={rightPanelOpen && !modalOpen}
        composerDraftTarget={threadBridge?.composerDraftTarget ?? panelRef}
        keybindings={keybindings}
        previewScripts={threadBridge?.previewScripts}
        workspaceMutationId={threadBridge?.workspaceMutationId ?? null}
        workspaceRevision={threadBridge?.workspaceRevision ?? null}
        getShortcutContext={getShortcutContext}
        onSendAnnotation={previewAnnotationTarget}
        onCloseSurface={closeSurfaceStable}
        sideChatParentPanel={
          threadBridge?.sideChatParentPanel ?? {
            hostRef: panelRef,
            openToolDiff: NOOP,
            runShellCommand: NOOP,
          }
        }
        terminal={{
          launchContext:
            threadBridge?.terminalLaunchContext ??
            (effectiveWorkspaceRoot ? { cwd: effectiveWorkspaceRoot, worktreePath: null } : null),
          keybindings,
          onAddTerminalContext: threadBridge?.onAddTerminalContext ?? NOOP,
          onSplitTerminal: splitPanelTerminalStable,
          onSplitTerminalVertical: splitPanelTerminalVerticalStable,
          onNewTerminal: addTerminalSurfaceStable,
          onActiveTerminalChange: activatePanelTerminalStable,
          onCloseTerminal: requestClosePanelTerminalStable,
          splitShortcutLabel: splitTerminalShortcutLabel ?? undefined,
          splitVerticalShortcutLabel: splitTerminalVerticalShortcutLabel ?? undefined,
          newShortcutLabel: newTerminalShortcutLabel ?? undefined,
          closeShortcutLabel: closeTerminalShortcutLabel ?? undefined,
        }}
        pullRequest={
          threadBridge?.pullRequest ?? {
            capabilityKnown: serverConfig !== null,
            supported: serverConfig?.environment.capabilities.pullRequests === true,
            projectId: effectiveProjectId,
            pullRequests: EMPTY_PULL_REQUESTS,
            linkedPullRequest: null,
            branchPullRequest: null,
            onBack: undefined,
          }
        }
        issuesSupported={
          threadBridge?.issuesSupported ?? serverConfig?.environment.capabilities.issues === true
        }
        files={{
          projectId: threadBridge
            ? (effectiveProjectId ?? undefined)
            : (effectiveFileWorkspace?.projectId as ProjectId | undefined),
          projectName: threadBridge
            ? effectiveProjectName
            : (effectiveFileWorkspace?.projectName ?? null),
          workspaceRoot: effectiveFileWorkspace?.workspaceRoot,
          threadRef: threadBridge?.threadRef ?? fileSigningRef,
          availableEditors,
          pendingSurfaceIds: threadBridge?.pendingFileSurfaceIds ?? fallbackPendingFileIds,
          onOpenFile: threadBridge?.onOpenFile ?? openFallbackFileStable,
          onChangeRoot: threadBridge !== null ? undefined : handleChangeFilesRootStable,
          onAttachFile: threadBridge?.onAttachFile,
          onPendingChange:
            threadBridge?.onFilePendingChange ?? handleFallbackFilePendingChangeStable,
        }}
      />
    ) : null;

  return (
    <GlobalRightPanelHostContext value={true}>
      <div
        ref={setWorkspaceLayoutElement}
        className="flex h-dvh min-h-0 min-w-0 flex-1 overflow-hidden"
        data-global-right-panel-layout=""
      >
        <div
          className={cn(
            "flex min-h-0 min-w-0",
            rightPanelMaximized ? "w-0 flex-none overflow-hidden" : "flex-1",
          )}
          data-global-main-column-maximized-away={rightPanelMaximized ? "true" : "false"}
          inert={rightPanelMaximized || undefined}
        >
          {children}
        </div>

        {canOperatePreview && panelRef && supportsServerBrowser ? (
          <PreviewSessionSync threadRef={panelRef} />
        ) : null}
        {panelRef ? <RightPanelTerminalReconciler threadRef={panelRef} /> : null}

        {rightPanelPresent && panelRef && !suppressGlobalPanel ? (
          <ChatRightPanel
            ref={(handle) => {
              useGlobalRightPanelBridge.getState().setTabsHandle(handle);
            }}
            sheet={shouldUseSheet}
            workspaceLayoutElement={workspaceLayoutElement}
            widthStorageKey="t3code:preview-panel-width"
            sheetAnimationDurationMs={panelAnimationsActive ? panelAnimationDurationMs : 0}
            onCloseSheet={closeRightPanelStable}
            open={rightPanelOpen}
            keybindings={keybindings}
            getShortcutContext={getShortcutContext}
            maximized={rightPanelMaximized}
            layoutControls={effectiveLayoutControls}
            inlineLayoutControls={threadBridge === null ? fallbackLayoutControls : undefined}
            surfaces={renderedSurfaces}
            pinnedSurfaceIds={rightPanelState.pinnedSurfaceIds}
            selectionScope={panelKey}
            environmentId={panelRef.environmentId}
            activeSurfaceId={renderedSurface?.id ?? null}
            pendingSurfaceIds={threadBridge?.pendingFileSurfaceIds ?? fallbackPendingFileIds}
            previewSessions={panelPreview.sessions}
            desktopByTabId={panelPreview.desktopByTabId}
            previewRuntimeTabId={resolvePreviewRuntimeTabId}
            terminalLabelsById={terminalLabelsById}
            onActivate={activateSurfaceStable}
            onCloseSurface={closeSurfaceStable}
            onCloseSelectedSurfaces={closeSelectedSurfacesStable}
            onOpenInMainView={threadBridge?.onOpenInMainView ?? openInMainView}
            onRenameDevice={(surfaceId, title) => {
              useRightPanelStore.getState().renameDevice(panelRef, surfaceId, title);
            }}
            onCloseOtherSurfaces={closeOtherSurfacesStable}
            onCloseSurfacesToRight={closeSurfacesToRightStable}
            onCloseAllSurfaces={closeAllSurfacesStable}
            onTogglePinSurface={togglePinSurfaceStable}
            onMoveSurfaces={moveSurfacesStable}
            onCopyFilePath={copyFilePathStable}
            onAddBrowser={() => createBrowserSurface()}
            onAddBrowserInProfile={createBrowserSurfaceStable}
            onDuplicateBrowser={duplicateBrowserSurfaceStable}
            onAddTerminal={addTerminalSurfaceStable}
            onAddDiff={addDiffSurfaceStable}
            onAddFiles={addFilesSurfaceStable}
            onOpenLibraryDoc={openLibraryDocStable}
            onAddPullRequest={threadBridge?.onAddPullRequest ?? NOOP}
            onAddPullRequests={threadBridge?.onAddPullRequests ?? NOOP}
            onAddDevice={addDeviceSurfaceStable}
            onAddSideChat={threadBridge?.sideChatOffered ? threadBridge.onAddSideChat : undefined}
            browserAvailable={canOperatePreview && browserAvailable}
            terminalAvailable={Boolean(effectiveWorkspaceRoot) && canOperateTerminal}
            diffAvailable={threadBridge?.diffAvailable ?? false}
            filesAvailable={activeEnvironmentId !== null}
            libraryDocsAvailable={activeEnvironmentId !== null}
            pullRequestAvailable={threadBridge?.pullRequestAvailable ?? false}
            pullRequestsAvailable={threadBridge?.pullRequestsAvailable ?? false}
            deviceAvailable={panelRef !== null}
            sideChatAvailable={threadBridge?.sideChatAvailable ?? false}
            sideChatDisabledReason={threadBridge?.sideChatDisabledReason ?? null}
            {...(threadBridge?.pullRequestStatusSeeds !== undefined
              ? { pullRequestStatusSeeds: threadBridge.pullRequestStatusSeeds }
              : {})}
          >
            {rightPanelContent}
          </ChatRightPanel>
        ) : null}
      </div>
    </GlobalRightPanelHostContext>
  );
}
