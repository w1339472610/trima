import { useSyncExternalStore } from "react";

import type { MxSpace } from "./messengerModel";
import { messengerMock } from "./messengerMock";

export type BotSidebarTabKey =
  | "unread"
  | "waiting"
  | "mention"
  | "dm"
  | "channel"
  | "topic"
  | "settled"
  | "solved";

export type ModeSlideDirection = "to-bot" | "to-sessions";

export interface ModeTransitionState {
  readonly dir: ModeSlideDirection;
  readonly at: number;
}

export interface SnoozedTaskEntry {
  readonly until: number;
  readonly label: string;
}

export interface BotReturnTarget {
  readonly roomId: string;
  readonly roomTitle: string;
  readonly threadSeq?: number;
  readonly solo?: "1";
}

export interface UndoToastState {
  readonly text: string;
  readonly at: number;
  readonly onUndo?: () => void;
}

export interface MessengerUiPersisted {
  readonly pinnedRoomIds: ReadonlyArray<string>;
  /** Multi-environment pin keys formatted as `${environmentId}::${roomId}`. */
  readonly pinnedRoomKeys: ReadonlyArray<string>;
  readonly solvedRoomIds: ReadonlyArray<string>;
  readonly mutedRoomIds: ReadonlyArray<string>;
  readonly markedUnreadRoomIds: ReadonlyArray<string>;
  readonly flaggedRoomIds: ReadonlyArray<string>;
  readonly markedUnreadTopicKeys: ReadonlyArray<string>;
  readonly flaggedTopicKeys: ReadonlyArray<string>;
  readonly mutedTopicKeys: ReadonlyArray<string>;
  readonly snoozedTasks: Readonly<Record<string, SnoozedTaskEntry>>;
  readonly visibleTabs: Readonly<Record<BotSidebarTabKey, boolean>>;
  readonly pinnedMessageSeqs: Readonly<Record<string, ReadonlyArray<number>>>;
  readonly focusRailOpen: boolean;
  readonly collapsedMachineIds: ReadonlyArray<string>;
  readonly lastRoomId: string | null;
  readonly lastSessionPath: string | null;
}

export interface MessengerUiState extends MessengerUiPersisted {
  readonly groupRailOpen: boolean;
  readonly lastBotReturn: BotReturnTarget | null;
  readonly undoToast: UndoToastState | null;
  readonly modeTransition: ModeTransitionState | null;
  readonly mockSpace: MxSpace;
}

const STORAGE_KEY = "t3code:messenger:ui-state:v1";
const LEGACY_LAST_ROOM_KEY = "t3code:messenger:last-room";

const DEFAULT_VISIBLE_TABS: Record<BotSidebarTabKey, boolean> = {
  unread: true,
  waiting: true,
  mention: true,
  dm: true,
  channel: true,
  topic: true,
  settled: true,
  solved: true,
};

function defaultPersisted(): MessengerUiPersisted {
  let legacyLastRoom: string | null = null;
  try {
    legacyLastRoom = window.localStorage.getItem(LEGACY_LAST_ROOM_KEY);
  } catch {
    // Storage may be unavailable.
  }
  return {
    pinnedRoomIds: [],
    pinnedRoomKeys: [],
    solvedRoomIds: [],
    mutedRoomIds: [],
    markedUnreadRoomIds: [],
    flaggedRoomIds: [],
    markedUnreadTopicKeys: [],
    flaggedTopicKeys: [],
    mutedTopicKeys: [],
    snoozedTasks: {},
    visibleTabs: { ...DEFAULT_VISIBLE_TABS },
    pinnedMessageSeqs: {},
    focusRailOpen: true,
    collapsedMachineIds: [],
    lastRoomId: legacyLastRoom,
    lastSessionPath: null,
  };
}

const NON_SESSION_ROUTE_PREFIXES = [
  "/space",
  "/issues",
  "/pull-requests",
  "/workflows",
  "/settings",
  "/usage",
  "/library",
  "/pair",
  "/welcome",
  "/connect",
  "/approve-agent",
  "/guest",
] as const;

export function isSessionPath(path: string | null | undefined): path is string {
  if (!path || !path.startsWith("/")) return false;
  return !NON_SESSION_ROUTE_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`),
  );
}

function readPersisted(): MessengerUiPersisted {
  const fallback = defaultPersisted();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<MessengerUiPersisted>;
    return {
      pinnedRoomIds: Array.isArray(parsed.pinnedRoomIds) ? parsed.pinnedRoomIds : [],
      pinnedRoomKeys: Array.isArray(parsed.pinnedRoomKeys)
        ? parsed.pinnedRoomKeys.filter((k): k is string => typeof k === "string")
        : [],
      solvedRoomIds: Array.isArray(parsed.solvedRoomIds) ? parsed.solvedRoomIds : [],
      mutedRoomIds: Array.isArray(parsed.mutedRoomIds) ? parsed.mutedRoomIds : [],
      markedUnreadRoomIds: Array.isArray(parsed.markedUnreadRoomIds)
        ? parsed.markedUnreadRoomIds
        : [],
      flaggedRoomIds: Array.isArray(parsed.flaggedRoomIds) ? parsed.flaggedRoomIds : [],
      markedUnreadTopicKeys: Array.isArray(parsed.markedUnreadTopicKeys)
        ? parsed.markedUnreadTopicKeys
        : [],
      flaggedTopicKeys: Array.isArray(parsed.flaggedTopicKeys) ? parsed.flaggedTopicKeys : [],
      mutedTopicKeys: Array.isArray(parsed.mutedTopicKeys) ? parsed.mutedTopicKeys : [],
      snoozedTasks:
        parsed.snoozedTasks && typeof parsed.snoozedTasks === "object" ? parsed.snoozedTasks : {},
      visibleTabs: {
        unread:
          typeof parsed.visibleTabs?.unread === "boolean"
            ? parsed.visibleTabs.unread
            : DEFAULT_VISIBLE_TABS.unread,
        waiting:
          typeof parsed.visibleTabs?.waiting === "boolean"
            ? parsed.visibleTabs.waiting
            : DEFAULT_VISIBLE_TABS.waiting,
        mention:
          typeof parsed.visibleTabs?.mention === "boolean"
            ? parsed.visibleTabs.mention
            : DEFAULT_VISIBLE_TABS.mention,
        dm:
          typeof parsed.visibleTabs?.dm === "boolean"
            ? parsed.visibleTabs.dm
            : DEFAULT_VISIBLE_TABS.dm,
        channel:
          typeof parsed.visibleTabs?.channel === "boolean"
            ? parsed.visibleTabs.channel
            : DEFAULT_VISIBLE_TABS.channel,
        topic:
          typeof parsed.visibleTabs?.topic === "boolean"
            ? parsed.visibleTabs.topic
            : DEFAULT_VISIBLE_TABS.topic,
        settled:
          typeof parsed.visibleTabs?.settled === "boolean"
            ? parsed.visibleTabs.settled
            : DEFAULT_VISIBLE_TABS.settled,
        solved:
          typeof parsed.visibleTabs?.solved === "boolean"
            ? parsed.visibleTabs.solved
            : DEFAULT_VISIBLE_TABS.solved,
      },
      pinnedMessageSeqs:
        parsed.pinnedMessageSeqs && typeof parsed.pinnedMessageSeqs === "object"
          ? parsed.pinnedMessageSeqs
          : {},
      focusRailOpen: typeof parsed.focusRailOpen === "boolean" ? parsed.focusRailOpen : true,
      collapsedMachineIds: Array.isArray(parsed.collapsedMachineIds)
        ? parsed.collapsedMachineIds.filter((id): id is string => typeof id === "string")
        : [],
      lastRoomId: typeof parsed.lastRoomId === "string" ? parsed.lastRoomId : fallback.lastRoomId,
      lastSessionPath:
        typeof parsed.lastSessionPath === "string" && isSessionPath(parsed.lastSessionPath)
          ? parsed.lastSessionPath
          : null,
    };
  } catch {
    return fallback;
  }
}

function persistState(state: MessengerUiPersisted): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (state.lastRoomId) {
      window.localStorage.setItem(LEGACY_LAST_ROOM_KEY, state.lastRoomId);
    }
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
}

const LOADED_AT = Date.now();

let currentState: MessengerUiState = {
  ...readPersisted(),
  groupRailOpen: false,
  lastBotReturn: null,
  undoToast: null,
  modeTransition: null,
  mockSpace: messengerMock(LOADED_AT),
};

let toastTimer: number | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function updatePersisted(updater: (prev: MessengerUiPersisted) => MessengerUiPersisted): void {
  const next = updater(currentState);
  currentState = {
    ...currentState,
    ...next,
  };
  persistState(next);
  emit();
}

function subscribeMessengerUi(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getMessengerUiState(): MessengerUiState {
  return currentState;
}

export function useMessengerUiState(): MessengerUiState {
  return useSyncExternalStore(subscribeMessengerUi, getMessengerUiState, getMessengerUiState);
}

export function setLastRoomId(roomId: string): void {
  if (currentState.lastRoomId === roomId) return;
  updatePersisted((prev) => ({ ...prev, lastRoomId: roomId }));
}

export function setLastSessionPath(path: string): void {
  if (!isSessionPath(path) || currentState.lastSessionPath === path) return;
  updatePersisted((prev) => ({ ...prev, lastSessionPath: path }));
}

// In memory only: an open topic or drawer is worth restoring when switching modes, not after a reload.
let lastSpaceHref: string | null = null;

export function setLastSpaceHref(href: string): void {
  if (href === "/space" || href.startsWith("/space?")) lastSpaceHref = href;
}

/** The Bot view as last left, with its topic or drawer, so switching back from Sessions restores it. */
export function getLastSpaceHref(): string | null {
  return lastSpaceHref;
}

export function setLastBotReturn(target: BotReturnTarget | null): void {
  currentState = { ...currentState, lastBotReturn: target };
  emit();
}

export function triggerModeSlide(_dir: ModeSlideDirection): void {
  // Mode switches swap kept-alive views directly without a slide animation.
}

export function updateMockSpace(updater: (prev: MxSpace) => MxSpace): void {
  currentState = {
    ...currentState,
    mockSpace: updater(currentState.mockSpace),
  };
  emit();
}

export function getLoadedAt(): number {
  return LOADED_AT;
}

export function showUndoToast(text: string, onUndo?: () => void): void {
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
    toastTimer = null;
  }
  const at = Date.now();
  currentState = {
    ...currentState,
    undoToast: { text, at, ...(onUndo ? { onUndo } : {}) },
  };
  emit();
  toastTimer = window.setTimeout(() => {
    if (currentState.undoToast?.at === at) {
      currentState = { ...currentState, undoToast: null };
      emit();
    }
    toastTimer = null;
  }, 3600);
}

export function dismissUndoToast(): void {
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
    toastTimer = null;
  }
  if (currentState.undoToast === null) return;
  currentState = { ...currentState, undoToast: null };
  emit();
}

export function roomPinKey(environmentId: string, roomId: string): string {
  return `${environmentId}::${roomId}`;
}

export function isRoomPinnedInState(
  state: Pick<MessengerUiState, "pinnedRoomIds" | "pinnedRoomKeys">,
  roomId: string,
  environmentId?: string | null,
  options?: { readonly legacyFallback?: boolean },
): boolean {
  if (environmentId) {
    if (state.pinnedRoomKeys.includes(roomPinKey(environmentId, roomId))) return true;
    return options?.legacyFallback === true && state.pinnedRoomIds.includes(roomId);
  }
  return state.pinnedRoomIds.includes(roomId);
}

export function togglePinRoom(
  roomId: string,
  environmentId?: string | null,
  options?: { readonly legacyFallback?: boolean },
): boolean {
  if (environmentId) {
    const key = roomPinKey(environmentId, roomId);
    const hasScoped = currentState.pinnedRoomKeys.includes(key);
    const hasLegacy =
      options?.legacyFallback === true && currentState.pinnedRoomIds.includes(roomId);
    if (hasScoped || hasLegacy) {
      updatePersisted((prev) => ({
        ...prev,
        pinnedRoomKeys: prev.pinnedRoomKeys.filter((k) => k !== key),
        pinnedRoomIds: hasLegacy
          ? prev.pinnedRoomIds.filter((id) => id !== roomId)
          : prev.pinnedRoomIds,
      }));
      return false;
    }
    updatePersisted((prev) => ({
      ...prev,
      pinnedRoomKeys: [...prev.pinnedRoomKeys, key],
    }));
    return true;
  }
  const exists = currentState.pinnedRoomIds.includes(roomId);
  updatePersisted((prev) => ({
    ...prev,
    pinnedRoomIds: exists
      ? prev.pinnedRoomIds.filter((id) => id !== roomId)
      : [...prev.pinnedRoomIds, roomId],
  }));
  return !exists;
}

export function solveRoom(roomId: string): void {
  updatePersisted((prev) => ({
    ...prev,
    solvedRoomIds: prev.solvedRoomIds.includes(roomId)
      ? prev.solvedRoomIds
      : [...prev.solvedRoomIds, roomId],
    markedUnreadRoomIds: prev.markedUnreadRoomIds.filter((id) => id !== roomId),
  }));
}

export function unsolveRoom(roomId: string): void {
  if (!currentState.solvedRoomIds.includes(roomId)) return;
  updatePersisted((prev) => ({
    ...prev,
    solvedRoomIds: prev.solvedRoomIds.filter((id) => id !== roomId),
  }));
}

export function toggleMuteRoom(roomId: string): boolean {
  const exists = currentState.mutedRoomIds.includes(roomId);
  updatePersisted((prev) => ({
    ...prev,
    mutedRoomIds: exists
      ? prev.mutedRoomIds.filter((id) => id !== roomId)
      : [...prev.mutedRoomIds, roomId],
  }));
  return !exists;
}

export function toggleMarkUnreadRoom(roomId: string, forceUnread?: boolean): boolean {
  const exists = currentState.markedUnreadRoomIds.includes(roomId);
  const next = forceUnread ?? !exists;
  if (next === exists) return next;
  updatePersisted((prev) => ({
    ...prev,
    markedUnreadRoomIds: next
      ? [...prev.markedUnreadRoomIds, roomId]
      : prev.markedUnreadRoomIds.filter((id) => id !== roomId),
  }));
  return next;
}

export function clearMarkUnreadRoom(roomId: string): void {
  if (!currentState.markedUnreadRoomIds.includes(roomId)) return;
  updatePersisted((prev) => ({
    ...prev,
    markedUnreadRoomIds: prev.markedUnreadRoomIds.filter((id) => id !== roomId),
  }));
}

export function toggleFlagRoom(roomId: string): boolean {
  const exists = currentState.flaggedRoomIds.includes(roomId);
  updatePersisted((prev) => ({
    ...prev,
    flaggedRoomIds: exists
      ? prev.flaggedRoomIds.filter((id) => id !== roomId)
      : [...prev.flaggedRoomIds, roomId],
  }));
  return !exists;
}

export function toggleMarkUnreadTopic(topicKey: string, forceUnread?: boolean): boolean {
  const exists = currentState.markedUnreadTopicKeys.includes(topicKey);
  const next = forceUnread ?? !exists;
  if (next === exists) return next;
  updatePersisted((prev) => ({
    ...prev,
    markedUnreadTopicKeys: next
      ? [...prev.markedUnreadTopicKeys, topicKey]
      : prev.markedUnreadTopicKeys.filter((key) => key !== topicKey),
  }));
  return next;
}

export function clearMarkUnreadTopic(topicKey: string): void {
  if (!currentState.markedUnreadTopicKeys.includes(topicKey)) return;
  updatePersisted((prev) => ({
    ...prev,
    markedUnreadTopicKeys: prev.markedUnreadTopicKeys.filter((key) => key !== topicKey),
  }));
}

export function toggleFlagTopic(topicKey: string): boolean {
  const exists = currentState.flaggedTopicKeys.includes(topicKey);
  updatePersisted((prev) => ({
    ...prev,
    flaggedTopicKeys: exists
      ? prev.flaggedTopicKeys.filter((key) => key !== topicKey)
      : [...prev.flaggedTopicKeys, topicKey],
  }));
  return !exists;
}

export function toggleMuteTopic(topicKey: string): boolean {
  const exists = currentState.mutedTopicKeys.includes(topicKey);
  updatePersisted((prev) => ({
    ...prev,
    mutedTopicKeys: exists
      ? prev.mutedTopicKeys.filter((key) => key !== topicKey)
      : [...prev.mutedTopicKeys, topicKey],
  }));
  return !exists;
}

export function snoozeTask(taskId: string, entry: SnoozedTaskEntry): void {
  const prevEntry = currentState.snoozedTasks[taskId];
  updatePersisted((prev) => ({
    ...prev,
    snoozedTasks: { ...prev.snoozedTasks, [taskId]: entry },
  }));
  showUndoToast(`已暂缓至 ${entry.label}`, () => {
    updatePersisted((prev) => {
      const next = { ...prev.snoozedTasks };
      if (prevEntry) next[taskId] = prevEntry;
      else delete next[taskId];
      return { ...prev, snoozedTasks: next };
    });
  });
}

export function unsnoozeTask(taskId: string): void {
  if (!(taskId in currentState.snoozedTasks)) return;
  updatePersisted((prev) => {
    const next = { ...prev.snoozedTasks };
    delete next[taskId];
    return { ...prev, snoozedTasks: next };
  });
}

export function setGroupRailOpen(open: boolean): void {
  if (currentState.groupRailOpen === open) return;
  currentState = { ...currentState, groupRailOpen: open };
  emit();
}

export function toggleVisibleTab(tab: BotSidebarTabKey): void {
  updatePersisted((prev) => ({
    ...prev,
    visibleTabs: {
      ...prev.visibleTabs,
      [tab]: !prev.visibleTabs[tab],
    },
  }));
}

export function toggleFocusRailOpen(): boolean {
  const next = !currentState.focusRailOpen;
  updatePersisted((prev) => ({
    ...prev,
    focusRailOpen: next,
  }));
  return next;
}

export function toggleCollapsedMachine(environmentId: string): void {
  const exists = currentState.collapsedMachineIds.includes(environmentId);
  updatePersisted((prev) => ({
    ...prev,
    collapsedMachineIds: exists
      ? prev.collapsedMachineIds.filter((id) => id !== environmentId)
      : [...prev.collapsedMachineIds, environmentId],
  }));
}

export function computeSnoozePresets(now: number): ReadonlyArray<{
  readonly id: string;
  readonly label: string;
  readonly tag: string;
  readonly until: number;
}> {
  const in1h = now + 60 * 60_000;

  const tomorrowAm = new Date(now);
  tomorrowAm.setDate(tomorrowAm.getDate() + 1);
  tomorrowAm.setHours(9, 0, 0, 0);

  const tomorrowPm = new Date(now);
  tomorrowPm.setDate(tomorrowPm.getDate() + 1);
  tomorrowPm.setHours(14, 0, 0, 0);

  const nextMon = new Date(now);
  const day = nextMon.getDay();
  const daysToMon = day === 0 ? 1 : 8 - day;
  nextMon.setDate(nextMon.getDate() + daysToMon);
  nextMon.setHours(9, 0, 0, 0);

  const in1hDate = new Date(in1h);
  const in1hClock = `${String(in1hDate.getHours()).padStart(2, "0")}:${String(in1hDate.getMinutes()).padStart(2, "0")}`;

  return [
    { id: "1h", label: "1 小时后", tag: in1hClock, until: in1h },
    { id: "tomorrow-am", label: "明天上午", tag: "09:00", until: tomorrowAm.getTime() },
    { id: "tomorrow-pm", label: "明天下午", tag: "14:00", until: tomorrowPm.getTime() },
    { id: "next-week", label: "下周一", tag: "09:00", until: nextMon.getTime() },
  ];
}
