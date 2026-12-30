import { useGT } from "gt-react";
import type {
  EditorId,
  EnvironmentId,
  IssueTrackerKind,
  PreviewAnnotationPayload,
  ProjectId,
  ProjectScript,
  ResolvedKeybindingsConfig,
  ScopedThreadRef,
  ThreadLinkedPullRequest,
  ThreadPullRequestLink,
} from "@t3tools/contracts";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { isHostPath } from "@t3tools/shared/path";
import { lazy, Suspense, useLayoutEffect } from "react";
import { LinkedThreadPane } from "./LinkedThreadPane";
import SideThreadPane from "./SideThreadPane";
import type { ComposerImageAttachment, DraftId } from "../../composerDraftStore";
import type { ShortcutMatchContext } from "../../keybindings";
import type { SideChatParentPanel } from "../../lib/sideChatPane";
import { findPreviewTabThreadRef } from "../../previewStateStore";
import {
  hostRightPanel,
  type FileSurfaceWorkspace,
  type RightPanelSurface,
  useRightPanelStore,
} from "../../rightPanelStore";
import {
  PersistentThreadTerminalPanel,
  type PersistentThreadTerminalPanelProps,
} from "../PersistentThreadTerminals";
import { IssueDetailPanel } from "../issue/IssueDetailPanel";
import { FileRootEmptyState } from "../files/FileRootHeader";
import { parentDirectoryOf, resolveFilesRootDisplayName } from "../files/filesRootPreference";
import { getConfiguredPreviewUrls } from "../preview/previewEmptyStateLogic";
import { pullRequestPanelContext } from "../pullRequest/pullRequestDetail.logic";
import { PullRequestDetailPanel } from "../pullRequest/PullRequestDetailPanel";
import { PullRequestDetailGhost } from "../pullRequest/PullRequestGhosts";
import { PullRequestsUnavailableState } from "../pullRequest/PullRequestsUnavailableState";
import { ThreadPullRequestsPanel } from "../pullRequest/ThreadPullRequestsPanel";

const PreviewPanel = lazy(() =>
  import("../preview/PreviewPanel").then((module) => ({ default: module.PreviewPanel })),
);
const DiffPanel = lazy(() => import("../DiffPanel"));
const DevicePanel = lazy(() =>
  import("../device/DevicePanel").then((module) => ({ default: module.DevicePanel })),
);
const FilePreviewPanel = lazy(() => import("../files/FilePreviewPanel"));
const LibraryDocRightPanel = lazy(() => import("../library/LibraryDocRightPanel"));

type RightPanelTerminalProps = Omit<
  PersistentThreadTerminalPanelProps,
  "visible" | "threadRef" | "surface"
>;

interface RightPanelPullRequestProps {
  readonly capabilityKnown: boolean;
  readonly supported: boolean;
  readonly projectId: ProjectId | null;
  readonly pullRequests: ReadonlyArray<ThreadPullRequestLink>;
  readonly linkedPullRequest: ThreadLinkedPullRequest | null;
  readonly branchPullRequest: ThreadLinkedPullRequest | null | undefined;
  readonly onBack: (() => void) | undefined;
}

interface RightPanelFileProps {
  readonly onAttachFile?: ((readFile: () => Promise<File>) => Promise<void>) | undefined;
  readonly projectId?: ProjectId | undefined;
  readonly projectName: string | null;
  readonly workspaceRoot: string | undefined;
  /** The thread whose workspace a file tab reads when it carries none of its own. */
  readonly threadRef?: ScopedThreadRef | undefined;
  readonly availableEditors: ReadonlyArray<EditorId>;
  readonly pendingSurfaceIds: ReadonlySet<string>;
  readonly onOpenFile: (relativePath: string, workspace?: FileSurfaceWorkspace) => void;
  readonly onChangeRoot?: ((workspace: FileSurfaceWorkspace) => void) | undefined;
  readonly onPendingChange: (relativePath: string, pending: boolean) => void;
}

/**
 * A tab opened from another thread keeps that thread's links and browser previews landing in the
 * panel showing it, after the chat that opened the tab is gone.
 */
function FileSurfaceThreadHost(props: {
  readonly threadRef: ScopedThreadRef;
  readonly hostRef: ScopedThreadRef;
  readonly workspaceRoot: string;
  readonly projectName: string;
  readonly projectId: ProjectId | undefined;
}) {
  const { threadRef, hostRef, workspaceRoot, projectName, projectId } = props;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- routes a file tab's thread to the panel showing it
  useLayoutEffect(() => {
    if (scopedThreadKey(threadRef) === scopedThreadKey(hostRef)) return;
    return hostRightPanel(threadRef, hostRef, {
      workspaceRoot,
      threadRef,
      projectName,
      ...(projectId ? { projectId } : {}),
    });
  }, [threadRef, hostRef, workspaceRoot, projectName, projectId]);
  return null;
}

export function RightPanelSurfaceContent(props: {
  readonly surface: RightPanelSurface | null;
  readonly activeSurfaceId: string | null;
  readonly threadRef: ScopedThreadRef;
  readonly environmentId: EnvironmentId;
  readonly visible: boolean;
  readonly composerDraftTarget: ScopedThreadRef | DraftId;
  readonly keybindings: ResolvedKeybindingsConfig;
  readonly previewScripts: ReadonlyArray<ProjectScript> | undefined;
  readonly workspaceMutationId: string | null;
  /** What the diff is read under, as the Changes totals are; see `useWorkspaceRevision`. */
  readonly workspaceRevision: string | null;
  readonly getShortcutContext: () => ShortcutMatchContext;
  readonly onSendAnnotation: (
    annotation: PreviewAnnotationPayload,
    image: ComposerImageAttachment | null,
  ) => void;
  readonly onCloseSurface: (surface: RightPanelSurface) => void;
  readonly terminal: RightPanelTerminalProps;
  readonly pullRequest: RightPanelPullRequestProps;
  readonly issuesSupported: boolean;
  readonly files: RightPanelFileProps;
  readonly sideChatParentPanel: SideChatParentPanel;
}) {
  const { surface, threadRef, visible, onCloseSurface } = props;
  const gt = useGT();
  if (surface === null) return null;
  switch (surface.kind) {
    case "preview":
      return (
        <Suspense fallback={null}>
          <PreviewPanel
            mode="embedded"
            threadRef={
              (surface.resourceId
                ? findPreviewTabThreadRef(threadRef.environmentId, surface.resourceId)
                : null) ?? threadRef
            }
            tabId={surface.resourceId}
            configuredUrls={getConfiguredPreviewUrls(props.previewScripts)}
            visible={visible}
            onSendAnnotation={props.onSendAnnotation}
          />
        </Suspense>
      );
    case "terminal":
      return (
        <PersistentThreadTerminalPanel
          {...props.terminal}
          visible={visible}
          threadRef={threadRef}
          surface={surface}
        />
      );
    case "diff":
      return (
        <Suspense fallback={null}>
          <DiffPanel
            key={scopedThreadKey(threadRef)}
            mode="embedded"
            composerDraftTarget={props.composerDraftTarget}
            workspaceMutationId={props.workspaceRevision}
            visible={visible}
          />
        </Suspense>
      );
    case "pull-request": {
      const pullRequest = props.pullRequest;
      if (!pullRequest.capabilityKnown) return <PullRequestDetailGhost />;
      if (!pullRequest.supported) {
        return (
          <PullRequestsUnavailableState
            title={gt`Pull requests unavailable`}
            error={gt`Update this environment's Trima server to browse pull requests.`}
          />
        );
      }
      return (
        <PullRequestDetailPanel
          getShortcutContext={props.getShortcutContext}
          shortcutsEnabled={visible && props.activeSurfaceId === surface.id}
          key={`${scopedThreadKey(threadRef)}:${surface.id}`}
          environmentId={
            (surface.environmentId as EnvironmentId | undefined) ?? props.environmentId
          }
          onSelectPullRequest={(reference) => {
            useRightPanelStore.getState().openPullRequest(threadRef, {
              ...(surface.environmentId === undefined
                ? {}
                : { environmentId: surface.environmentId }),
              projectId: reference.projectId,
              repository: reference.repository,
              number: reference.number,
              ...(reference.host ? { host: reference.host } : {}),
            });
          }}
          threadRef={threadRef}
          reference={{
            projectId: surface.projectId as ProjectId,
            ...(surface.host ? { host: surface.host } : {}),
            repository: surface.repository,
            number: surface.number,
          }}
          initialTab={surface.detailTab ?? "summary"}
          revealUrl={surface.revealUrl}
          onRevealSettled={(revealUrl) => {
            useRightPanelStore.getState().settlePullRequestReveal(threadRef, surface.id, revealUrl);
          }}
          onTabChange={(tab) => {
            useRightPanelStore.getState().setPullRequestDetailTab(threadRef, surface.id, tab);
          }}
          context={pullRequestPanelContext(
            {
              projectId: pullRequest.projectId,
              pullRequests: pullRequest.pullRequests,
              linkedPullRequest: pullRequest.linkedPullRequest,
              branchPullRequest: pullRequest.branchPullRequest,
            },
            surface,
          )}
          composerDraftTarget={props.composerDraftTarget}
          onBack={pullRequest.onBack}
        />
      );
    }
    case "issue":
      if (!props.pullRequest.capabilityKnown) return <PullRequestDetailGhost />;
      if (!props.issuesSupported) {
        return (
          <PullRequestsUnavailableState
            title={gt`Issues unavailable`}
            error={gt`Update this environment's Trima server to browse issues.`}
          />
        );
      }
      return (
        <IssueDetailPanel
          key={`${surface.environmentId ?? props.environmentId}:${surface.id}`}
          environmentId={
            (surface.environmentId as EnvironmentId | undefined) ?? props.environmentId
          }
          reference={{
            projectId: surface.projectId as ProjectId,
            tracker: surface.tracker as IssueTrackerKind,
            ...(surface.host ? { host: surface.host } : {}),
            scope: surface.scope,
            key: surface.key,
          }}
          threadRef={threadRef}
          onSelectPullRequest={(reference) => {
            useRightPanelStore.getState().openPullRequest(threadRef, {
              ...(surface.environmentId === undefined
                ? {}
                : { environmentId: surface.environmentId }),
              projectId: reference.projectId,
              repository: reference.repository,
              number: reference.number,
              ...(reference.host ? { host: reference.host } : {}),
            });
          }}
          onSelectIssue={({ host, ...reference }) => {
            useRightPanelStore.getState().openIssue(threadRef, {
              ...(surface.environmentId === undefined
                ? {}
                : { environmentId: surface.environmentId }),
              ...reference,
              ...(host ? { host } : {}),
            });
          }}
        />
      );
    case "pull-requests":
      return <ThreadPullRequestsPanel threadRef={threadRef} />;
    case "thread":
      // Not lazy: revealing a suspended tiptap editor tears down its view and crashes the composer.
      return (
        <SideThreadPane
          key={surface.id}
          parentRef={threadRef}
          surface={surface}
          parentPanel={props.sideChatParentPanel}
          onClose={() => onCloseSurface(surface)}
        />
      );
    case "linked-thread":
      return (
        <LinkedThreadPane
          key={surface.id}
          panelRef={threadRef}
          surface={surface}
          visible={visible && props.activeSurfaceId === surface.id}
        />
      );
    case "device":
      return (
        <Suspense fallback={null}>
          <DevicePanel
            mode="embedded"
            threadRef={threadRef}
            key={surface.id}
            surface={surface}
            visible={visible}
            onDismissSetup={() => {
              props.onCloseSurface(surface);
              useRightPanelStore.getState().show(threadRef);
            }}
          />
        </Suspense>
      );
    case "library-doc":
      return (
        <Suspense fallback={null}>
          <LibraryDocRightPanel
            key={surface.id}
            environmentId={props.environmentId}
            threadRef={threadRef}
            surfaceId={surface.id}
            docId={surface.docId}
          />
        </Suspense>
      );
    case "files":
    case "file": {
      const files = props.files;
      const attachment = surface.kind === "file" ? surface.attachment : undefined;
      const isAbsoluteFile =
        surface.kind === "file" && !attachment && isHostPath(surface.relativePath);
      const workspaceRoot =
        surface.workspaceRoot ??
        files.workspaceRoot ??
        (isAbsoluteFile ? parentDirectoryOf(surface.relativePath) : undefined);
      const handleChangeRoot = (workspace: FileSurfaceWorkspace) => {
        useRightPanelStore.getState().open(threadRef, "files", workspace);
        files.onChangeRoot?.(workspace);
      };
      if (surface.kind === "files" && !workspaceRoot) {
        if (!files.onChangeRoot) return null;
        return (
          <FileRootEmptyState environmentId={props.environmentId} onChangeRoot={handleChangeRoot} />
        );
      }
      if (!attachment && !workspaceRoot) return null;
      const usesSurfaceRoot = surface.workspaceRoot !== undefined;
      const projectName = usesSurfaceRoot
        ? (surface.projectName ?? resolveFilesRootDisplayName(surface.workspaceRoot!))
        : (files.projectName ??
          (workspaceRoot ? resolveFilesRootDisplayName(workspaceRoot) : null));
      const projectId = usesSurfaceRoot
        ? (surface.projectId as ProjectId | undefined)
        : files.projectId;
      const surfaceOriginWorkspace: FileSurfaceWorkspace | undefined = workspaceRoot
        ? {
            workspaceRoot,
            ...(projectName ? { projectName } : {}),
            ...(projectId ? { projectId } : {}),
            ...(surface.threadRef ? { threadRef: surface.threadRef } : {}),
          }
        : undefined;
      const fileThreadRef = surfaceOriginWorkspace?.threadRef ?? files.threadRef;
      return (
        <Suspense fallback={null}>
          {fileThreadRef && surfaceOriginWorkspace ? (
            <FileSurfaceThreadHost
              threadRef={fileThreadRef}
              hostRef={threadRef}
              workspaceRoot={surfaceOriginWorkspace.workspaceRoot}
              projectName={projectName ?? ""}
              projectId={projectId}
            />
          ) : null}
          <FilePreviewPanel
            key={`${props.environmentId}:${
              attachment ? `attachment:${attachment.id}` : workspaceRoot
            }`}
            environmentId={props.environmentId}
            cwd={workspaceRoot ?? ""}
            projectName={projectName ?? ""}
            projectId={projectId}
            threadRef={fileThreadRef ?? threadRef}
            composerDraftTarget={props.composerDraftTarget}
            keybindings={props.keybindings}
            availableEditors={files.availableEditors}
            openInShortcutEnabled={visible}
            relativePath={surface.kind === "file" ? surface.relativePath : null}
            {...(attachment ? { attachment } : {})}
            revealLine={surface.kind === "file" ? (surface.revealLine ?? null) : null}
            revealRequestId={surface.kind === "file" ? surface.revealRequestId : 0}
            onOpenFile={(relativePath) => files.onOpenFile(relativePath, surfaceOriginWorkspace)}
            onAttachFile={files.onAttachFile}
            onNavigateFolder={(relativePath, folderTrail, keepSource) =>
              useRightPanelStore
                .getState()
                .navigateFolder(threadRef, surface.id, relativePath, folderTrail, keepSource)
            }
            onChangeRoot={files.onChangeRoot ? handleChangeRoot : undefined}
            folderTrail={surface.folderTrail}
            onPendingChange={files.onPendingChange}
            selectedFilePending={surface.kind === "file" && files.pendingSurfaceIds.has(surface.id)}
            workspaceMutationId={props.workspaceMutationId}
          />
        </Suspense>
      );
    }
  }
}
