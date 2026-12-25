import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { MessagesSquareIcon, TerminalIcon } from "lucide-react";
import {
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { cn } from "~/lib/utils";
import { useMobileDockStatus, type MobileDockTab } from "./mobileNavStore";

export type MobilePrimaryTab = MobileDockTab;
type VisibleDockTab = "space" | "sessions";

const TAB_ORDER: ReadonlyArray<VisibleDockTab> = ["space", "sessions"];
const DRAG_THRESHOLD_PX = 8;

function normalizeTab(tab: MobilePrimaryTab): VisibleDockTab {
  return tab === "sessions" ? "sessions" : "space";
}

function tabIndexOf(tab: MobilePrimaryTab): number {
  const index = TAB_ORDER.indexOf(normalizeTab(tab));
  return index >= 0 ? index : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function MobileTabDock(props: {
  readonly activeTab: MobilePrimaryTab;
  readonly spaceBadge?: number;
  readonly tasksBadge?: number;
  readonly sessionsWorking?: boolean;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const dockStatus = useMobileDockStatus();
  const navRef = useRef<HTMLElement>(null);
  const dragSessionRef = useRef<{
    readonly pointerId: number;
    readonly startX: number;
    readonly slotWidth: number;
    readonly basePercent: number;
    dragging: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef(false);
  const effectiveActiveTab = normalizeTab(props.activeTab);
  const spaceBadge = props.spaceBadge ?? dockStatus.spaceBadge;
  const sessionsWorking = props.sessionsWorking ?? dockStatus.sessionsWorking;

  const [dragState, setDragState] = useState<{
    readonly percent: number;
    readonly hoverTab: VisibleDockTab;
  } | null>(null);

  const selectTab = (tab: VisibleDockTab) => {
    if (tab === effectiveActiveTab && props.activeTab !== "tasks") return;
    if (tab === "space") {
      void navigate({ to: "/space", search: {} });
      return;
    }
    void navigate({ to: "/", search: { mode: "sessions" } });
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    suppressNextClickRef.current = false;
    if (event.button !== 0 && event.pointerType === "mouse") return;
    const nav = navRef.current;
    if (nav === null) return;
    const rect = nav.getBoundingClientRect();
    const innerWidth = rect.width - 10;
    if (innerWidth <= 0) return;
    dragSessionRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      slotWidth: innerWidth / TAB_ORDER.length,
      basePercent: tabIndexOf(effectiveActiveTab) * 100,
      dragging: false,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const session = dragSessionRef.current;
    if (session === null || session.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - session.startX;
    if (!session.dragging) {
      if (Math.abs(deltaX) < DRAG_THRESHOLD_PX) return;
      session.dragging = true;
      suppressNextClickRef.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const maxPercent = (TAB_ORDER.length - 1) * 100;
    const percent = clamp(session.basePercent + (deltaX / session.slotWidth) * 100, 0, maxPercent);
    const nearestIndex = clamp(Math.round(percent / 100), 0, TAB_ORDER.length - 1);
    const hoverTab = TAB_ORDER[nearestIndex] ?? effectiveActiveTab;
    setDragState({ percent, hoverTab });
  };

  const finishDrag = (event: ReactPointerEvent<HTMLElement>, commit: boolean) => {
    const session = dragSessionRef.current;
    if (session === null || session.pointerId !== event.pointerId) return;
    dragSessionRef.current = null;
    if (!session.dragging) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const targetTab = dragState?.hoverTab ?? effectiveActiveTab;
    setDragState(null);
    if (!commit) {
      suppressNextClickRef.current = false;
      return;
    }
    if (targetTab !== effectiveActiveTab) {
      selectTab(targetTab);
    }
  };

  const tabs: ReadonlyArray<{
    readonly id: VisibleDockTab;
    readonly label: string;
    readonly icon: typeof MessagesSquareIcon;
    readonly dotTone?: "primary" | "warning";
    readonly badge?: number;
  }> = [
    {
      id: "space",
      label: gt({ context: "mobile bottom navigation tab for Trima Space" })`Messages`,
      icon: MessagesSquareIcon,
      ...(spaceBadge > 0 ? { badge: spaceBadge, dotTone: "primary" as const } : {}),
    },
    {
      id: "sessions",
      label: gt({ context: "mobile bottom navigation tab for coding sessions" })`Chats`,
      icon: TerminalIcon,
      ...(sessionsWorking ? { dotTone: "primary" as const } : {}),
    },
  ];

  const activeIndex = tabIndexOf(effectiveActiveTab);
  const visualActiveTab = dragState?.hoverTab ?? effectiveActiveTab;

  const indicatorStyle: CSSProperties =
    dragState !== null
      ? { transform: `translateX(${dragState.percent}%) scaleX(1.04) scaleY(0.96)` }
      : { transform: `translateX(${activeIndex * 100}%)` };

  return (
    <>
      <div
        aria-hidden="true"
        className="mobile-floating-bottom-fade pointer-events-none fixed inset-x-0 bottom-0 z-40 h-24 md:hidden"
      />
      <div
        data-mobile-tab-dock=""
        className="mobile-dock-bar pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center px-6 md:hidden"
      >
        <nav
          ref={navRef}
          aria-label={gt`Primary navigation`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(event) => finishDrag(event, true)}
          onPointerCancel={(event) => finishDrag(event, false)}
          className="mobile-glass-dock-pill pointer-events-auto relative grid h-[58px] w-full max-w-[236px] touch-none grid-cols-2 items-stretch rounded-full p-1.25 select-none"
        >
          <span
            aria-hidden="true"
            style={indicatorStyle}
            className={cn(
              "mobile-glass-active-pill pointer-events-none absolute top-1.25 bottom-1.25 left-1.25 z-0 w-[calc((100%-10px)/2)] rounded-full",
              dragState === null ? "transition-transform duration-300 ease-out" : undefined,
            )}
          />
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = visualActiveTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={effectiveActiveTab === tab.id ? "page" : undefined}
                aria-label={tab.label}
                onClick={() => {
                  if (suppressNextClickRef.current) {
                    suppressNextClickRef.current = false;
                    return;
                  }
                  selectTab(tab.id);
                }}
                className={cn(
                  "relative z-10 flex flex-col items-center justify-center gap-0.5 rounded-full transition-colors active:scale-[0.95]",
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span className="relative flex items-center justify-center">
                  <Icon className="size-[21px]" strokeWidth={active ? 2.1 : 1.8} />
                  {tab.badge !== undefined && tab.badge > 0 ? (
                    <span
                      className={cn(
                        "absolute -top-1 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-3xs font-semibold leading-none tabular-nums",
                        tab.dotTone === "warning"
                          ? "bg-warning-foreground text-background"
                          : "bg-primary text-primary-foreground",
                      )}
                    >
                      {tab.badge > 99 ? "99+" : tab.badge}
                    </span>
                  ) : tab.dotTone !== undefined ? (
                    <span className="absolute -top-0.5 -right-1.5 size-2 rounded-full bg-primary" />
                  ) : null}
                </span>
                <span
                  className={cn("text-3xs leading-none", active ? "font-semibold" : "font-medium")}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>
    </>
  );
}
