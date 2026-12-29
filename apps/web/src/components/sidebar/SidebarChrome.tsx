import { ArrowLeftIcon, ArrowRightIcon, ChartNoAxesColumnIcon } from "lucide-react";
import type { ReactNode } from "react";
import { T, useGT } from "gt-react";
import { memo, useRef, useState } from "react";
import { useLocation, useNavigate, useRouter } from "@tanstack/react-router";

import { useAtomValue } from "@effect/atom-react";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { shortcutLabelForCommand } from "../../keybindings";
import {
  navigateHistory,
  useCanNavigateHistory,
  type HistoryDirection,
} from "../../navigationHistory";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { cn } from "../../lib/utils";
import { useIssuesSupported, usePullRequestsSupported } from "../../state/environments";
import {
  getLastSpaceHref,
  getMessengerUiState,
  isSessionPath,
  setLastSessionPath,
  triggerModeSlide,
} from "../messenger/messengerUiStore";
import {
  resolveEnvironmentIdentificationPillLabel,
  useEnvironmentStageLabel,
} from "../SidebarStageBackdrop";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebarMobile,
} from "../ui/sidebar";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import { readIssueListPreferences } from "../issue/issueListPreferences";
import { IssueGlyph } from "../issue/issuePresentation";
import { isSidebarUtilityPage, useIsBotMode, useNavigateToMainApp } from "./mainAppLocation";
import {
  useBotModeIndicator,
  useSessionsModeIndicator,
  type BotModeIndicator,
  type SessionsModeIndicator,
} from "./workspaceModeIndicators";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";
import { SidebarHostPressureWarning } from "./SidebarHostPressureWarning";
import { SidebarProviderUpdatePill } from "./SidebarProviderUpdatePill";
import { SidebarUpdateArchitectureWarning, SidebarUpdatePill } from "./SidebarUpdatePill";
import { SidebarSettingsMenu } from "./SidebarSettingsMenu";
import { SidebarLibraryButton } from "../library/SidebarLibraryButton";
import { SidebarScheduledTasksButton } from "../scheduledTasks/SidebarScheduledTasksButton";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { observeResize } from "~/lib/observeResize";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export const SidebarChromeHeader = memo(function SidebarChromeHeader({
  isElectron,
}: {
  isElectron: boolean;
}) {
  const stageLabel = useEnvironmentStageLabel();
  const environmentIdentificationMode = useEnvironmentIdentificationMode();
  const gt = useGT();
  const pillLabel =
    environmentIdentificationMode === "pill"
      ? resolveEnvironmentIdentificationPillLabel(stageLabel)
      : null;

  return (
    <div
      className={cn(
        "relative flex h-[var(--workspace-topbar-height)] shrink-0 flex-row items-center gap-2 pr-3",
        isElectron && "drag-region",
      )}
    >
      <div className="relative top-[calc(var(--workspace-controls-top)-env(safe-area-inset-top))] z-10 ml-[calc(var(--workspace-controls-left)+1px-env(safe-area-inset-left))] flex shrink-0 items-center md:hidden">
        <SidebarTrigger
          variant="ghost"
          className="relative top-auto translate-y-0"
          aria-label={gt`Toggle main sidebar`}
        />
      </div>
      <div className="relative z-10 flex h-8 min-w-0 flex-1 items-center gap-x-2 overflow-hidden py-0.5">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <SidebarBrand onBackdrop={false} />
          {pillLabel ? (
            <div className="ml-1 flex h-7 shrink-0 items-center">
              <Badge data-environment-identification="pill" size="sm" variant="secondary">
                {pillLabel}
              </Badge>
            </div>
          ) : null}
          <div className="ml-auto hidden shrink-0 items-center md:flex">
            <HistoryNavigationButton direction="back" onBackdrop={false} />
            <HistoryNavigationButton direction="forward" onBackdrop={false} />
          </div>
        </div>
      </div>
    </div>
  );
});

export function SidebarBrandWidthProbe({
  isElectron,
  onWidthChange,
}: {
  isElectron: boolean;
  onWidthChange: (width: number) => void;
}) {
  const observeWidth = (probe: HTMLDivElement) => {
    return observeResize(probe, ([entry]) => {
      if (entry) onWidthChange(entry.borderBoxSize[0]?.inlineSize ?? probe.offsetWidth);
    });
  };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none invisible fixed top-0 left-0 flex w-max border-r border-transparent pr-3"
      ref={observeWidth}
    >
      <div className="ml-[var(--workspace-titlebar-content-left)] flex gap-1">
        <SidebarBrandMark onBackdrop={false} />
        {isElectron ? <div className="w-[calc(2*var(--workspace-titlebar-control-size))]" /> : null}
      </div>
    </div>
  );
}

function HistoryNavigationButton({
  direction,
  onBackdrop,
}: {
  direction: HistoryDirection;
  onBackdrop: boolean;
}) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const enabled = useCanNavigateHistory(direction);
  const gt = useGT();
  const label = direction === "back" ? gt`Go back` : gt`Go forward`;
  const shortcutLabel = shortcutLabelForCommand(
    keybindings,
    direction === "back" ? "navigation.back" : "navigation.forward",
  );
  const Icon = direction === "back" ? ArrowLeftIcon : ArrowRightIcon;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          aria-label={label}
          className={cn(
            "[-webkit-app-region:no-drag]",
            onBackdrop && "relative top-auto translate-y-0",
          )}
          disabled={!enabled}
          onClick={() => navigateHistory(direction)}
          size="icon-sm"
          variant={onBackdrop ? "media-navigation" : "ghost"}
        />
      }
      label={
        <>
          {label}
          {shortcutLabel ? ` (${shortcutLabel})` : ""}
        </>
      }
      side="bottom"
    >
      <Icon className="size-3.5" />
    </SharedTooltipTrigger>
  );
}

function SidebarBrand({ onBackdrop }: { onBackdrop: boolean }) {
  const navigate = useNavigate();
  const router = useRouter();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const routeIsBotMode = useIsBotMode();
  const [optimisticMode, setOptimisticMode] = useState<"bot" | "sessions" | null>(null);
  const routeMode = routeIsBotMode ? "bot" : "sessions";
  const pendingMode = optimisticMode === routeMode ? null : optimisticMode;
  const isBotMode = pendingMode ? pendingMode === "bot" : routeIsBotMode;
  const botIndicator = useBotModeIndicator(!isBotMode);
  const sessionsIndicator = useSessionsModeIndicator(isBotMode);
  const navigationIntentRef = useRef(0);

  const trackNavigation = (navigation: Promise<unknown>, target: "bot" | "sessions") => {
    const intent = ++navigationIntentRef.current;
    void navigation
      .catch(() => undefined)
      .finally(() => {
        if (intent !== navigationIntentRef.current) return;
        const pathname = router.state.location.pathname;
        const didNavigate =
          target === "bot" ? pathname.startsWith("/space") : isSessionPath(pathname);
        setOptimisticMode(didNavigate ? null : routeMode);
      });
  };

  const handleSelectMode = (target: "bot" | "sessions") => {
    if (isMobile) {
      setOpenMobile(false);
    }
    if (target === routeMode) {
      setOptimisticMode(null);
      return;
    }
    setOptimisticMode(target);
    const ui = getMessengerUiState();
    if (target === "sessions") {
      if (!routeIsBotMode) return;
      triggerModeSlide("to-sessions");
      if (isSessionPath(ui.lastSessionPath) && ui.lastSessionPath !== "/") {
        trackNavigation(router.navigate({ href: ui.lastSessionPath }), target);
      } else {
        trackNavigation(navigate({ to: "/", search: { mode: "sessions" } }), target);
      }
      return;
    }
    if (routeIsBotMode) return;
    const lastSpaceHref = getLastSpaceHref();
    setLastSessionPath(router.state.location.href);
    triggerModeSlide("to-bot");
    trackNavigation(
      lastSpaceHref !== null
        ? router.navigate({ href: lastSpaceHref })
        : navigate({
            to: "/space",
            search: ui.lastRoomId ? { channel: ui.lastRoomId } : {},
          }),
      target,
    );
  };

  return (
    <div className="relative z-10 ml-1 flex shrink-0 items-center gap-1.5 [-webkit-app-region:no-drag] md:ml-[var(--workspace-titlebar-content-left)]">
      <WorkspaceModeRoller
        isBotMode={isBotMode}
        onBackdrop={onBackdrop}
        onSelectMode={handleSelectMode}
        botIndicator={botIndicator}
        sessionsIndicator={sessionsIndicator}
      />
    </div>
  );
}

const BOT_INDICATOR_CLASS_NAME = {
  attention: "bg-warning",
  unread: "bg-primary",
} as const;

const SESSIONS_INDICATOR_CLASS_NAME = {
  attention: "bg-warning",
  failed: "bg-error",
  unread: "bg-success",
} as const;

export function WorkspaceModeRoller({
  isBotMode,
  onBackdrop,
  onSelectMode,
  botIndicator = null,
  sessionsIndicator = null,
}: {
  isBotMode: boolean;
  onBackdrop: boolean;
  onSelectMode?: (target: "bot" | "sessions") => void;
  botIndicator?: BotModeIndicator;
  sessionsIndicator?: SessionsModeIndicator;
}) {
  const gt = useGT();
  const activeBotIndicator = isBotMode ? null : botIndicator;
  const activeSessionsIndicator = isBotMode ? sessionsIndicator : null;
  const label = isBotMode
    ? activeSessionsIndicator === "attention"
      ? gt`Switch to Sessions (needs attention)`
      : activeSessionsIndicator === "failed"
        ? gt`Switch to Sessions (failed)`
        : activeSessionsIndicator === "unread"
          ? gt`Switch to Sessions (new updates)`
          : gt`Switch to Sessions`
    : activeBotIndicator === "attention"
      ? gt`Switch to Assistants (needs attention)`
      : activeBotIndicator === "unread"
        ? gt`Switch to Assistants (new messages)`
        : gt`Switch to Assistants`;

  const button = (
    <button
      type="button"
      aria-pressed={isBotMode}
      aria-label={label}
      data-mode={isBotMode ? "bot" : "sessions"}
      onClick={() => onSelectMode?.(isBotMode ? "sessions" : "bot")}
      className={cn(
        "group/switch relative inline-flex h-7 w-14.5 shrink-0 cursor-pointer items-center justify-between rounded-full border p-0.5 transition-[background-color,border-color,transform] duration-200 outline-hidden active:scale-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none",
        onBackdrop
          ? "border-white/20 bg-white/12 text-white"
          : "border-foreground/12 bg-foreground/8 text-foreground shadow-2xs",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute top-0.5 left-0.5 z-0 h-5.5 w-6.5 rounded-full shadow-sm transition-transform duration-300 ease-out motion-reduce:transition-none",
          onBackdrop ? "bg-white" : "bg-foreground",
          isBotMode
            ? "translate-x-0 group-hover/switch:translate-x-0.5"
            : "translate-x-6.5 group-hover/switch:translate-x-6",
        )}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none relative z-10 inline-flex h-5.5 w-6.5 items-center justify-center"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          className={cn(
            "transition-[color,opacity] duration-200 motion-reduce:transition-none",
            onBackdrop
              ? isBotMode
                ? "text-black opacity-100"
                : activeBotIndicator !== null
                  ? "text-white opacity-75 group-hover/switch:opacity-95"
                  : "text-white opacity-50 group-hover/switch:opacity-85"
              : isBotMode
                ? "text-background opacity-100"
                : activeBotIndicator !== null
                  ? "text-foreground opacity-75 group-hover/switch:opacity-95"
                  : "text-foreground opacity-50 group-hover/switch:opacity-85",
          )}
        >
          <rect
            x="1.5"
            y="3.1"
            width="13"
            height="9.8"
            rx="4.9"
            stroke="currentColor"
            strokeWidth="1.4"
            className={cn(
              "transition-opacity duration-200 motion-reduce:transition-none",
              isBotMode ? "opacity-0" : "opacity-100",
            )}
          />
          <g
            className={cn(
              "origin-center transition-transform duration-200 ease-out motion-reduce:transition-none",
              isBotMode
                ? "scale-100 group-hover/switch:translate-x-px"
                : "scale-75 group-hover/switch:scale-85",
            )}
          >
            <ellipse cx="5.7" cy="8" rx="1.45" ry="2.55" fill="currentColor" />
            <ellipse
              cx="10.3"
              cy="8"
              rx="1.45"
              ry="2.55"
              fill="currentColor"
              style={{ transformBox: "fill-box", transformOrigin: "center" }}
              className="transition-transform duration-200 group-hover/switch:scale-y-30 motion-reduce:transition-none"
            />
          </g>
        </svg>
        {activeBotIndicator !== null ? (
          <span
            data-mode-indicator="bot"
            data-indicator-tone={activeBotIndicator}
            className={cn(
              "absolute top-0.5 right-0.5 size-1.75 rounded-full ring-1",
              onBackdrop ? "ring-black/60" : "ring-sidebar",
              BOT_INDICATOR_CLASS_NAME[activeBotIndicator],
            )}
          />
        ) : null}
      </span>
      <span
        aria-hidden="true"
        className="pointer-events-none relative z-10 inline-flex h-5.5 w-6.5 items-center justify-center"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          className={cn(
            "transition-[color,opacity] duration-200 motion-reduce:transition-none",
            onBackdrop
              ? !isBotMode
                ? "text-black opacity-100"
                : activeSessionsIndicator !== null
                  ? "text-white opacity-75 group-hover/switch:opacity-95"
                  : "text-white opacity-45 group-hover/switch:opacity-85"
              : !isBotMode
                ? "text-background opacity-100"
                : activeSessionsIndicator !== null
                  ? "text-foreground opacity-75 group-hover/switch:opacity-95"
                  : "text-foreground opacity-45 group-hover/switch:opacity-85",
          )}
        >
          <circle cx="3.3" cy="4.6" r="1.25" fill="currentColor" />
          <line
            x1="6.3"
            y1="4.6"
            x2="13"
            y2="4.6"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            className="transition-transform duration-200 group-hover/switch:translate-x-px motion-reduce:transition-none"
          />
          <line
            x1="3.2"
            y1="8.3"
            x2="13"
            y2="8.3"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            opacity="0.82"
          />
          <line
            x1="3.2"
            y1="12"
            x2="10.2"
            y2="12"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            opacity="0.68"
            className="transition-transform duration-200 group-hover/switch:-translate-x-px motion-reduce:transition-none"
          />
        </svg>
        {activeSessionsIndicator !== null ? (
          <span
            data-mode-indicator="sessions"
            data-indicator-tone={activeSessionsIndicator}
            className={cn(
              "absolute top-0.5 right-0.5 size-1.75 rounded-full ring-1",
              onBackdrop ? "ring-black/60" : "ring-sidebar",
              SESSIONS_INDICATOR_CLASS_NAME[activeSessionsIndicator],
            )}
          />
        ) : null}
      </span>
    </button>
  );

  if (!onSelectMode) {
    return button;
  }

  return <SharedTooltipTrigger render={button} label={label} side="bottom" />;
}

function SidebarBrandMark({ onBackdrop }: { onBackdrop: boolean }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium">
      <WorkspaceModeRoller isBotMode onBackdrop={onBackdrop} />
    </span>
  );
}

function SidebarUtilityItem({
  icon,
  label,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <SidebarMenuItem className="shrink-0">
      <SharedTooltipTrigger
        render={
          <SidebarMenuButton aria-label={label} onClick={onClick} size="icon">
            {icon}
          </SidebarMenuButton>
        }
        label={label}
      />
    </SidebarMenuItem>
  );
}

const SidebarUtilityMenu = memo(function SidebarUtilityMenu({
  extraUtility,
}: {
  extraUtility?: ReactNode;
}) {
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const pathname = useLocation({ select: (location) => location.pathname });
  const isBotMode = useIsBotMode();
  const isOnUtilityPage = isSidebarUtilityPage(pathname);
  const pullRequestsSupported = usePullRequestsSupported();
  const issuesSupported = useIssuesSupported();
  const [hiddenEntries] = useHiddenNavigationEntries();
  const closeMobileSidebar = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };
  const handlePullRequestsClick = () => {
    closeMobileSidebar();
    void navigate({
      to: "/pull-requests",
      search: readPullRequestListPreferences(),
    });
  };
  const handleIssuesClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/issues", search: readIssueListPreferences() });
  };

  const handleUsageClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
    void navigate({ to: "/usage" });
  };

  const handleBackClick = () => {
    closeMobileSidebar();
    void navigateToMainApp();
  };

  return (
    <SidebarMenu className="flex-row items-center @container/sidebar-utility">
      {isOnUtilityPage ? (
        <SidebarMenuItem className="min-w-0 flex-1">
          <SidebarMenuButton onClick={handleBackClick}>
            <ArrowLeftIcon />
            <span>
              <T>Back</T>
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ) : (
        <>
          <SidebarSettingsMenu />
          {!isBotMode && pullRequestsSupported && !hiddenEntries.includes("pullRequests") ? (
            <SidebarUtilityItem
              icon={<PullRequestGlyph.pullRequest />}
              label={gt`Pull requests`}
              onClick={handlePullRequestsClick}
            />
          ) : null}
          {!isBotMode && issuesSupported && !hiddenEntries.includes("issues") ? (
            <SidebarUtilityItem
              icon={<IssueGlyph.issue />}
              label={gt({ context: "sidebar link to the list of issues" })`Issues`}
              onClick={handleIssuesClick}
            />
          ) : null}
          {!hiddenEntries.includes("usage") ? (
            <SidebarUtilityItem
              icon={<ChartNoAxesColumnIcon />}
              label={gt`Usage`}
              onClick={handleUsageClick}
            />
          ) : null}
        </>
      )}
      {extraUtility}
      <SidebarThreadUndoNotice />
      <div className="ml-auto flex min-w-0 items-center gap-1">
        <SidebarLibraryButton />
        <SidebarScheduledTasksButton />
        <SidebarUpdatePill />
      </div>
    </SidebarMenu>
  );
});

export const SidebarChromeFooter = memo(function SidebarChromeFooter({
  extraUtility,
}: {
  extraUtility?: ReactNode;
}) {
  return (
    <SidebarFooter>
      {/* Half the footer's gap: the icon buttons below already have space above their icons. */}
      <div className="-mb-1 flex flex-col gap-2 empty:hidden">
        <SidebarHostPressureWarning />
        <SidebarProviderUpdatePill />
        <SidebarUpdateArchitectureWarning />
      </div>
      <SidebarUtilityMenu extraUtility={extraUtility} />
    </SidebarFooter>
  );
});
