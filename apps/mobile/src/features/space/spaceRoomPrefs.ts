import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";

export interface SpaceRoomPreferenceEntry {
  readonly pinned: boolean;
  readonly flagged?: boolean;
  readonly muted?: boolean;
  readonly markedUnread?: boolean;
  readonly solved?: boolean;
  readonly dismissedAt?: number;
}

const DEFAULT_ENTRY: SpaceRoomPreferenceEntry = { pinned: false };

export function useSpaceRoomPrefs(environmentId: string | null) {
  const preferences = useAtomValue(mobilePreferencesAtom);
  const save = useAtomCommand(saveMobilePreferences);
  const resolved = AsyncResult.isSuccess(preferences) ? preferences.value : undefined;
  const entries = resolved?.spaceRoomPreferences ?? {};
  const hiddenGroupsList = resolved?.spaceHiddenGroupTabs ?? [];
  const hiddenGroups = new Set(hiddenGroupsList);

  const key = (roomId: string) => JSON.stringify([environmentId, roomId]);
  const entryOf = (roomId: string): SpaceRoomPreferenceEntry =>
    entries[key(roomId)] ?? DEFAULT_ENTRY;

  const update = (
    roomId: string,
    change: (current: SpaceRoomPreferenceEntry) => SpaceRoomPreferenceEntry,
  ) => {
    if (environmentId === null) return;
    void save({
      transform: (current) => {
        const rooms = current.spaceRoomPreferences ?? {};
        const roomKey = key(roomId);
        return {
          spaceRoomPreferences: {
            ...rooms,
            [roomKey]: change(rooms[roomKey] ?? DEFAULT_ENTRY),
          },
        };
      },
    });
  };

  const toggleGroupVisibility = (groupKey: string) => {
    void save({
      transform: (current) => {
        const existing = current.spaceHiddenGroupTabs ?? [];
        const next = existing.includes(groupKey)
          ? existing.filter((item) => item !== groupKey)
          : [...existing, groupKey];
        return { spaceHiddenGroupTabs: next };
      },
    });
  };

  return {
    isPinned: (roomId: string) => entryOf(roomId).pinned === true,
    isFlagged: (roomId: string) => entryOf(roomId).flagged === true,
    isMuted: (roomId: string) => entryOf(roomId).muted === true,
    isMarkedUnread: (roomId: string) => entryOf(roomId).markedUnread === true,
    isSolved: (roomId: string) => entryOf(roomId).solved === true,
    dismissedAt: (roomId: string) => entryOf(roomId).dismissedAt,
    hiddenGroups,
    toggleGroupVisibility,
    togglePinned: (roomId: string) =>
      update(roomId, (current) => ({ ...current, pinned: !current.pinned })),
    toggleFlagged: (roomId: string) =>
      update(roomId, (current) => ({ ...current, flagged: !current.flagged })),
    toggleMuted: (roomId: string) =>
      update(roomId, (current) => ({ ...current, muted: !current.muted })),
    toggleMarkedUnread: (roomId: string) =>
      update(roomId, (current) => ({ ...current, markedUnread: !current.markedUnread })),
    clearMarkedUnread: (roomId: string) => {
      if (entryOf(roomId).markedUnread !== true) return;
      update(roomId, (current) => ({ ...current, markedUnread: false }));
    },
    toggleSolved: (roomId: string) =>
      update(roomId, (current) => ({ ...current, solved: !current.solved })),
    dismiss: (roomId: string, atMs: number) =>
      update(roomId, (current) => ({ ...current, dismissedAt: atMs })),
    restore: (roomId: string) =>
      update(roomId, ({ dismissedAt: _removed, ...rest }) => ({ ...rest })),
  };
}
