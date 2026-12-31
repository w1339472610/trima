import { StackActions, useNavigation } from "@react-navigation/native";
import * as Haptics from "expo-haptics";
import { part, plural, useGT, useMessages } from "gt-react-native";
import { useEffect, useRef, useState } from "react";
import { ActionSheetIOS, Alert, Platform, Pressable, View } from "react-native";
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { EmptyState } from "../../components/ui/EmptyState";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { GlassSurface } from "../../components/ui/GlassSurface";
import { RefreshControl } from "../../components/ui/RefreshControl";
import { RowPressable } from "../../components/ui/RowPressable";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import {
  useWorkspaceTabControls,
  useWorkspaceTabsSelector,
} from "../layout/workspace/WorkspaceTabsContext";
import { BotFaceIcon, SpaceRoomAvatarView } from "./BotFaceIcon";
import { resolveSpaceGroupLabel } from "./SpaceGroupDrawer";
import { setSpaceScope, useSpaceFilter } from "./spaceFilterStore";
import {
  deriveSpaceAllTopics,
  deriveSpaceRooms,
  formatSpaceRelativeTime,
  latestChannelSeq,
  type SpaceRoomItem,
  type SpaceTopicSummary,
} from "./spaceModel";
import { useSpaceRoomPrefs } from "./spaceRoomPrefs";
import { useBotSpace } from "./useBotSpace";

const UNDO_TIMEOUT_MS = 4500;

type ListEntry =
  | { readonly kind: "room"; readonly room: SpaceRoomItem; readonly sortAtMs: number }
  | { readonly kind: "topic"; readonly topic: SpaceTopicSummary; readonly sortAtMs: number };

function AvatarUnreadBadge(props: { readonly count: number; readonly muted?: boolean }) {
  if (props.count <= 0) return null;
  return (
    <View
      className={
        props.muted
          ? "absolute -right-1 -top-1 min-w-[18px] items-center justify-center rounded-full border-2 border-screen bg-foreground-tertiary px-1 py-0.5"
          : "absolute -right-1 -top-1 min-w-[18px] items-center justify-center rounded-full border-2 border-screen bg-danger-foreground px-1 py-0.5"
      }
    >
      <Text className="text-[10px] font-t3-bold text-screen">
        {props.count > 99 ? "99+" : props.count}
      </Text>
    </View>
  );
}

function SpaceRoomRow(props: {
  readonly room: SpaceRoomItem;
  readonly effectiveUnread: number;
  readonly pinned: boolean;
  readonly flagged: boolean;
  readonly muted: boolean;
  readonly solved: boolean;
  readonly showSeparator: boolean;
  readonly onPress: () => void;
  readonly onLongPress: () => void;
  readonly onTogglePin: () => void;
  readonly onToggleFlag: () => void;
  readonly onToggleMute: () => void;
  readonly onCollapse: () => void;
  readonly onWillOpen: (methods: SwipeableMethods) => void;
}) {
  const gt = useGT();
  const { colors } = useControlTheme();
  const swipeRef = useRef<SwipeableMethods>(null);
  const { room } = props;
  const timeLabel = formatSpaceRelativeTime(room.lastAtMs);
  const pinLabel = props.pinned ? gt`Unpin` : gt`Pin`;
  const flagLabel = props.flagged ? gt`Unflag` : gt({ context: "verb, flag a conversation" })`Flag`;
  const muteLabel = props.muted ? gt`Unmute` : gt`Mute`;
  const collapseLabel = gt`Collapse`;

  const renderRightActions = () => (
    <View className="flex-row items-center pr-3">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={pinLabel}
        onPress={() => {
          swipeRef.current?.close();
          void Haptics.selectionAsync();
          props.onTogglePin();
        }}
        className="h-14 w-[62px] items-center justify-center gap-1 rounded-l-[14px] bg-grouped-card active:opacity-75"
      >
        <SymbolView
          name={props.pinned ? "pin.slash" : "pin"}
          size={15}
          tintColor={colors["--color-foreground"]}
        />
        <Text className="text-[10.5px] font-t3-bold text-foreground">{pinLabel}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={flagLabel}
        onPress={() => {
          swipeRef.current?.close();
          void Haptics.selectionAsync();
          props.onToggleFlag();
        }}
        className="h-14 w-[62px] items-center justify-center gap-1 bg-warning/20 active:opacity-75"
      >
        <SymbolView
          name={props.flagged ? "star.fill" : "star"}
          size={15}
          tintColor={colors["--color-warning-foreground"]}
        />
        <Text className="text-[10.5px] font-t3-bold text-warning-foreground">{flagLabel}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={muteLabel}
        onPress={() => {
          swipeRef.current?.close();
          void Haptics.selectionAsync();
          props.onToggleMute();
        }}
        className="h-14 w-[62px] items-center justify-center gap-1 bg-grouped-card active:opacity-75"
      >
        <SymbolView name="moon" size={15} tintColor={colors["--color-foreground-secondary"]} />
        <Text className="text-[10.5px] font-t3-bold text-foreground-secondary">{muteLabel}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={collapseLabel}
        onPress={() => {
          swipeRef.current?.close();
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          props.onCollapse();
        }}
        className="h-14 w-[62px] items-center justify-center gap-1 rounded-r-[14px] bg-grouped-card active:opacity-75"
      >
        <SymbolView
          name="chevron.down"
          size={15}
          tintColor={colors["--color-foreground-secondary"]}
        />
        <Text className="text-[10.5px] font-t3-bold text-foreground-secondary">
          {collapseLabel}
        </Text>
      </Pressable>
    </View>
  );

  return (
    <View>
      {props.showSeparator ? <View className="ml-[74px] mr-[16px] h-px bg-separator" /> : null}
      <ReanimatedSwipeable
        ref={swipeRef}
        friction={2}
        rightThreshold={40}
        overshootRight={false}
        onSwipeableWillOpen={() => {
          if (swipeRef.current) props.onWillOpen(swipeRef.current);
        }}
        renderRightActions={renderRightActions}
      >
        <RowPressable
          accessibilityRole="button"
          accessibilityLabel={room.title}
          className="flex-row items-center gap-3 bg-screen px-4 py-3"
          onPress={props.onPress}
          onLongPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            props.onLongPress();
          }}
        >
          <View className="relative h-[46px] w-[46px] items-center justify-center">
            <SpaceRoomAvatarView avatar={room.avatar} size={44} />
            <AvatarUnreadBadge count={props.effectiveUnread} muted={props.muted} />
            {room.status === "working" ? (
              <View className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-screen bg-primary" />
            ) : room.status === "waiting" ? (
              <View className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-screen bg-warning-foreground" />
            ) : null}
          </View>

          <View className="min-w-0 flex-1 gap-1">
            <View className="flex-row items-center justify-between gap-2">
              <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
                <Text
                  className="shrink text-[15.5px] font-t3-bold text-foreground"
                  numberOfLines={1}
                >
                  {room.title}
                </Text>
                {room.assistantDeparted ? (
                  <View className="rounded-[5px] bg-grouped-card px-1.5 py-0.5">
                    <Text className="text-[10px] font-t3-medium text-foreground-tertiary">
                      {gt({ context: "short badge for offboarded assistant" })`Departed`}
                    </Text>
                  </View>
                ) : room.remotePeerLabel ? (
                  <View className="rounded-[5px] bg-warning/15 px-1.5 py-0.5">
                    <Text className="text-[10px] font-t3-medium text-warning-foreground">
                      {room.remotePeerLabel}
                    </Text>
                  </View>
                ) : room.temporary ? (
                  <View className="rounded-[5px] bg-grouped-card px-1.5 py-0.5">
                    <Text className="text-[10px] font-t3-medium text-foreground-secondary">
                      {gt({ context: "short badge for temporary merge-forward channel" })`Temp`}
                    </Text>
                  </View>
                ) : null}
              </View>
              {timeLabel ? (
                <Text className="text-[11.5px] text-foreground-tertiary">{timeLabel}</Text>
              ) : null}
            </View>

            <View className="flex-row items-center justify-between gap-2">
              <Text className="flex-1 text-[13px] text-foreground-muted" numberOfLines={1}>
                {room.unreadMentions > 0 ? (
                  <Text className="font-t3-bold text-warning-foreground">{gt`[@me]`} </Text>
                ) : room.needsYouCount > 0 ? (
                  <Text className="font-t3-bold text-warning-foreground">{gt`[Needs you]`} </Text>
                ) : null}
                {room.preview || gt`No messages yet`}
              </Text>
              <View className="flex-row items-center gap-1.5">
                {props.flagged ? (
                  <SymbolView
                    name="star.fill"
                    size={12}
                    tintColor={colors["--color-warning-foreground"]}
                  />
                ) : null}
                {props.muted ? (
                  <SymbolView
                    name="moon"
                    size={12}
                    tintColor={colors["--color-foreground-tertiary"]}
                  />
                ) : null}
                {props.pinned ? (
                  <SymbolView
                    name="pin"
                    size={11}
                    tintColor={colors["--color-foreground-tertiary"]}
                  />
                ) : null}
              </View>
            </View>
          </View>
        </RowPressable>
      </ReanimatedSwipeable>
    </View>
  );
}

function SpaceTopicRow(props: {
  readonly topic: SpaceTopicSummary;
  readonly showSeparator: boolean;
  readonly onPress: () => void;
}) {
  const gt = useGT();
  const { colors } = useControlTheme();
  const { topic } = props;
  const timeLabel = formatSpaceRelativeTime(topic.latestAtMs);
  const channelPrefix =
    topic.channelKind === "channel" ? `#${topic.channelTitle}` : topic.channelTitle;

  return (
    <View>
      {props.showSeparator ? <View className="ml-[74px] mr-[16px] h-px bg-separator" /> : null}
      <RowPressable
        accessibilityRole="button"
        accessibilityLabel={topic.title}
        className="flex-row items-center gap-3 bg-screen px-4 py-3"
        onPress={props.onPress}
      >
        <View className="relative h-[46px] w-[46px] items-center justify-center">
          <BotFaceIcon
            seed={topic.starterFace.id}
            shape={topic.starterFace.avatarShape}
            color={topic.starterFace.avatarInk}
            eyes={topic.starterFace.avatarEyes}
            image={topic.starterFace.avatarImage}
            emoji={topic.starterFace.avatarEmoji}
            size={42}
          />
          <AvatarUnreadBadge count={topic.unreadCount} />
          {topic.status === "working" ? (
            <View className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-screen bg-primary" />
          ) : topic.needsYou ? (
            <View className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-screen bg-warning-foreground" />
          ) : null}
        </View>

        <View className="min-w-0 flex-1 gap-1">
          <View className="flex-row items-center justify-between gap-2">
            <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
              <Text className="shrink text-[15px] font-t3-bold text-foreground" numberOfLines={1}>
                {topic.title}
              </Text>
              <View className="rounded-[5px] bg-grouped-card px-1.5 py-0.5">
                <Text className="text-[10px] font-t3-medium text-foreground-secondary">
                  {topic.archived ? gt`Settled` : gt`Topic`}
                </Text>
              </View>
            </View>
            {timeLabel ? (
              <Text className="text-[11.5px] text-foreground-tertiary">{timeLabel}</Text>
            ) : null}
          </View>

          <View className="flex-row items-center justify-between gap-2">
            <Text className="flex-1 text-[13px] text-foreground-muted" numberOfLines={1}>
              {topic.needsYou ? (
                <Text className="font-t3-bold text-warning-foreground">{gt`[Needs you]`} </Text>
              ) : null}
              {`${channelPrefix} · ${
                topic.latestPreview ||
                gt`${plural(
                  { count: topic.replyCount },
                  {
                    one: part`${{ count: topic.replyCount }} reply`,
                    other: part`${{ count: topic.replyCount }} replies`,
                  },
                )}`
              }`}
            </Text>
            {topic.forked ? (
              <SymbolView name="bolt.circle" size={14} tintColor={colors["--color-primary"]} />
            ) : null}
          </View>
        </View>
      </RowPressable>
    </View>
  );
}

export function SpaceScreen() {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { colors } = useControlTheme();
  const workspace = useWorkspaceTabControls();
  const selectDetail = useSelectWorkspaceDetail();
  const query = useWorkspaceTabsSelector((state) => state.tabs.space.query) ?? "";
  const { scope, environmentId: selectedEnvironmentId } = useSpaceFilter();
  const space = useBotSpace(selectedEnvironmentId);
  const prefs = useSpaceRoomPrefs(space.environmentId);

  const [pinnedExpanded, setPinnedExpanded] = useState(false);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [undoBanner, setUndoBanner] = useState<{
    readonly roomId: string;
    readonly title: string;
  } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openSwipeRef = useRef<SwipeableMethods | null>(null);

  const bottomPadding = Math.max(workspace?.bottomClearance ?? 0, insets.bottom + 84);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the undo banner timer when the list unmounts
  useEffect(
    () => () => {
      if (undoTimerRef.current !== null) clearTimeout(undoTimerRef.current);
    },
    [],
  );

  const clearUndoTimer = () => {
    if (undoTimerRef.current !== null) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = null;
  };

  const collapseRoom = (room: SpaceRoomItem) => {
    prefs.dismiss(room.id, Math.max(Date.now(), room.lastAtMs));
    setUndoBanner({ roomId: room.id, title: room.title });
    clearUndoTimer();
    undoTimerRef.current = setTimeout(() => {
      undoTimerRef.current = null;
      setUndoBanner(null);
    }, UNDO_TIMEOUT_MS);
  };

  const openRoom = (channelId: string) => {
    openSwipeRef.current?.close();
    if (!space.environmentId) return;
    prefs.clearMarkedUnread(channelId);
    selectDetail({
      name: "SpaceRoom",
      params: { environmentId: String(space.environmentId), channelId },
    });
  };

  const openTopic = (channelId: string, rootSeq: number) => {
    openSwipeRef.current?.close();
    if (!space.environmentId) return;
    navigation.dispatch(
      StackActions.push("SpaceTopic", {
        environmentId: String(space.environmentId),
        channelId,
        rootSeq,
      }),
    );
  };

  const setRoomPrefs = (
    room: SpaceRoomItem,
    patch: { readonly pinned?: boolean; readonly muted?: boolean; readonly flagged?: boolean },
  ) => {
    void space.command({ type: "setChannelPrefs", channelId: room.id, ...patch });
  };

  const openRoomLongPressMenu = (room: SpaceRoomItem, effectiveUnread: number) => {
    const pinned = room.pinned;
    const flagged = room.flagged;
    const muted = room.muted;
    const solved = prefs.isSolved(room.id);

    const actions: Array<{
      readonly label: string;
      readonly destructive?: boolean;
      readonly onPress: () => void;
    }> = [
      {
        label: effectiveUnread > 0 ? gt`Mark as read` : gt`Mark as unread`,
        onPress: () => {
          if (effectiveUnread > 0) {
            prefs.clearMarkedUnread(room.id);
            if (space.snapshot) {
              const seq = latestChannelSeq(space.snapshot, room.id);
              if (seq > 0) void space.command({ type: "markRead", channelId: room.id, seq });
            }
          } else {
            prefs.toggleMarkedUnread(room.id);
          }
        },
      },
      {
        label: pinned ? gt`Unpin` : gt`Pin`,
        onPress: () => setRoomPrefs(room, { pinned: !pinned }),
      },
      {
        label: flagged ? gt`Unflag` : gt({ context: "verb, flag a conversation" })`Flag`,
        onPress: () => setRoomPrefs(room, { flagged: !flagged }),
      },
      {
        label: muted ? gt`Unmute` : gt`Mute`,
        onPress: () => setRoomPrefs(room, { muted: !muted }),
      },
      {
        label: solved ? gt`Reopen conversation` : gt`Mark as completed`,
        onPress: () => prefs.toggleSolved(room.id),
      },
      {
        label: gt`Collapse`,
        onPress: () => collapseRoom(room),
      },
    ];

    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: room.title,
          options: [...actions.map((item) => item.label), gt`Cancel`],
          cancelButtonIndex: actions.length,
        },
        (buttonIndex) => {
          actions[buttonIndex]?.onPress();
        },
      );
      return;
    }

    Alert.alert(room.title, undefined, [
      ...actions.map((item) => ({ text: item.label, onPress: item.onPress })),
      { text: gt`Cancel`, style: "cancel" },
    ]);
  };

  const shelves = space.snapshot ? deriveSpaceRooms(space.snapshot, query) : null;
  const allRooms = shelves ? [...shelves.active, ...shelves.all] : [];
  const allTopics = space.snapshot ? deriveSpaceAllTopics(space.snapshot, query) : [];
  const peers = space.snapshot?.remotePeers ?? [];

  const isDismissed = (room: SpaceRoomItem) => {
    const dismissedAt = prefs.dismissedAt(room.id);
    if (dismissedAt === undefined) return false;
    if (room.lastAtMs > dismissedAt) return false;
    return true;
  };

  const effectiveUnreadOf = (room: SpaceRoomItem) =>
    room.unread > 0 ? room.unread : prefs.isMarkedUnread(room.id) ? 1 : 0;

  const activeRooms = allRooms.filter((room) => !prefs.isSolved(room.id));
  const solvedRooms = allRooms.filter((room) => prefs.isSolved(room.id));
  const openTopics = allTopics.filter((topic) => !topic.archived);
  const settledTopics = allTopics.filter((topic) => topic.archived);

  const baseVisibleRooms =
    query.trim().length > 0 ? activeRooms : activeRooms.filter((room) => !isDismissed(room));

  const entries: ListEntry[] = (() => {
    if (scope === "topic") {
      return openTopics.map((topic) => ({
        kind: "topic",
        topic,
        sortAtMs: topic.latestAtMs,
      }));
    }
    if (scope === "settled") {
      return [
        ...solvedRooms.map((room) => ({
          kind: "room" as const,
          room,
          sortAtMs: room.lastAtMs,
        })),
        ...settledTopics.map((topic) => ({
          kind: "topic" as const,
          topic,
          sortAtMs: topic.latestAtMs,
        })),
      ].sort((a, b) => b.sortAtMs - a.sortAtMs);
    }

    const filteredRooms = baseVisibleRooms.filter((room) => {
      if (scope === "all") return true;
      if (scope === "muted") return room.muted;
      if (scope === "unread") return effectiveUnreadOf(room) > 0;
      if (scope === "waiting") return room.flagged || room.needsYouCount > 0;
      if (scope === "mention") return room.unreadMentions > 0;
      if (scope === "dm") return room.kind === "dm" && !room.assistantDeparted;
      if (scope === "channel") return room.kind === "channel";
      if (scope === "docs") return room.hasDocs;
      if (scope.startsWith("peer:")) {
        return room.remotePeerId === scope.slice("peer:".length);
      }
      return true;
    });

    const surfacedTopics = openTopics.filter((topic) => {
      if (!topic.subscribed) return false;
      if (scope === "unread") return topic.unreadCount > 0;
      if (scope === "waiting") return topic.needsYou;
      if (scope === "mention") return topic.mentionsUser;
      if (scope === "all") return topic.needsYou || topic.unreadCount > 0;
      return false;
    });

    return [
      ...filteredRooms.map((room) => ({
        kind: "room" as const,
        room,
        sortAtMs: room.lastAtMs,
      })),
      ...surfacedTopics.map((topic) => ({
        kind: "topic" as const,
        topic,
        sortAtMs: topic.latestAtMs,
      })),
    ].sort((a, b) => b.sortAtMs - a.sortAtMs);
  })();

  const pinnedRooms =
    query.trim().length > 0 || scope !== "all"
      ? []
      : activeRooms
          .filter((room) => room.pinned)
          .sort((left, right) => left.pinnedAtMs - right.pinnedAtMs);
  const hasMorePinned = pinnedRooms.length > 5;
  const displayedPinnedRooms =
    hasMorePinned && !pinnedExpanded ? pinnedRooms.slice(0, 4) : pinnedRooms;

  const isFilteredScope = scope !== "all";
  const activeScopeLabel = resolveSpaceGroupLabel(scope, peers, m);

  return (
    <ScreenContent surface="screen">
      <View className="flex-1 bg-screen">
        <NativeScrollView
          className="flex-1 bg-screen"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{
            paddingTop: 4,
            paddingBottom: bottomPadding,
            flexGrow: 1,
          }}
          refreshControl={
            <RefreshControl
              refreshing={manualRefreshing}
              onRefresh={() => {
                setManualRefreshing(true);
                space.refresh();
                setTimeout(() => setManualRefreshing(false), 500);
              }}
            />
          }
          onScrollBeginDrag={() => openSwipeRef.current?.close()}
          onScroll={(event) => {
            workspace?.recordScrollOffset("space", event.nativeEvent.contentOffset.y);
          }}
          scrollEventThrottle={16}
        >
          {space.error ? (
            <View className="px-4 pb-2">
              <ErrorBanner message={space.error} />
            </View>
          ) : null}

          {space.environmentId === null ? (
            <View className="flex-1 justify-center px-6">
              <EmptyState
                title={gt`No Trima server connected`}
                detail={gt`Pair with your Mac or desktop Trima server over LAN or Tailscale to view Space.`}
                variant="plain"
              />
            </View>
          ) : space.snapshot === null && space.isPending ? (
            <View className="flex-1 items-center justify-center py-12">
              <AppActivityIndicator />
            </View>
          ) : (
            <View className="flex-1">
              {pinnedRooms.length > 0 ? (
                <View className="flex-row flex-wrap px-3 pb-2.5 pt-0.5">
                  {displayedPinnedRooms.map((room) => (
                    <Pressable
                      key={`pin:${room.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={room.title}
                      onPress={() => openRoom(room.id)}
                      className="w-[20%] items-center gap-1.5 py-1.5 active:opacity-75"
                    >
                      <View className="relative h-[44px] w-[44px] items-center justify-center">
                        <SpaceRoomAvatarView avatar={room.avatar} size={42} />
                        <AvatarUnreadBadge count={effectiveUnreadOf(room)} muted={room.muted} />
                      </View>
                      <Text
                        className="max-w-[60px] text-center text-[11px] text-foreground-muted"
                        numberOfLines={1}
                      >
                        {room.title}
                      </Text>
                    </Pressable>
                  ))}
                  {hasMorePinned ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={pinnedExpanded ? gt`Collapse pinned` : gt`Expand pinned`}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        setPinnedExpanded((open) => !open);
                      }}
                      className="w-[20%] items-center gap-1.5 py-1.5 active:opacity-75"
                    >
                      <View className="h-[42px] w-[42px] items-center justify-center rounded-full bg-grouped-card">
                        <SymbolView
                          name={pinnedExpanded ? "chevron.up" : "chevron.down"}
                          size={15}
                          tintColor={colors["--color-foreground-muted"]}
                        />
                      </View>
                      <Text className="text-[11px] text-foreground-muted" numberOfLines={1}>
                        {pinnedExpanded ? gt`Less` : gt`More`}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}

              <View className="flex-row items-center justify-between gap-2 px-4 pb-2.5 pt-0.5">
                <View className="min-w-0 flex-1 flex-row items-center gap-2">
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={gt`Open groups`}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      navigation.dispatch(StackActions.push("SpaceGroups"));
                    }}
                    className="relative h-8 w-8 items-center justify-center rounded-full bg-grouped-card active:opacity-75"
                  >
                    <SymbolView
                      name="line.3.horizontal"
                      size={15}
                      tintColor={
                        isFilteredScope
                          ? colors["--color-foreground"]
                          : colors["--color-foreground-muted"]
                      }
                    />
                    {isFilteredScope ? (
                      <View className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-foreground" />
                    ) : null}
                  </Pressable>

                  {isFilteredScope ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={gt`Clear group filter`}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        setSpaceScope("all");
                      }}
                      className="h-[29px] shrink flex-row items-center gap-1.5 rounded-full bg-foreground pl-3 pr-2.5 active:opacity-80"
                    >
                      <Text
                        className="shrink text-[12px] font-t3-bold text-screen"
                        numberOfLines={1}
                      >
                        {activeScopeLabel}
                      </Text>
                      <SymbolView name="xmark" size={11} tintColor={colors["--color-screen"]} />
                    </Pressable>
                  ) : space.environmentLabel ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={gt`Switch environment`}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        navigation.dispatch(StackActions.push("SpaceEnvironments"));
                      }}
                      className="shrink flex-row items-center gap-1.5 py-1 active:opacity-75"
                    >
                      <Text
                        className="shrink text-[14px] font-t3-bold text-foreground"
                        numberOfLines={1}
                      >
                        {space.environmentLabel}
                      </Text>
                      <SymbolView
                        name="chevron.down"
                        size={11}
                        tintColor={colors["--color-foreground-tertiary"]}
                      />
                    </Pressable>
                  ) : null}
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={gt`New conversation`}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    navigation.dispatch(StackActions.push("SpaceNewConversation"));
                  }}
                  className="h-8 w-8 items-center justify-center rounded-full bg-grouped-card active:opacity-75"
                >
                  <SymbolView name="plus" size={15} tintColor={colors["--color-foreground"]} />
                </Pressable>
              </View>

              <View className="h-px bg-separator" />

              {entries.length === 0 ? (
                <View className="flex-1 justify-center px-6 py-12">
                  <EmptyState
                    title={
                      query.trim()
                        ? gt`No matching conversations`
                        : scope !== "all"
                          ? gt`Nothing in ${{ group: activeScopeLabel }}`
                          : gt`No channels yet`
                    }
                    detail={
                      query.trim()
                        ? gt`Try another keyword.`
                        : scope !== "all"
                          ? gt`Switch back to Messages to see all conversations.`
                          : gt`Assistants and channels from your Trima Space will appear here.`
                    }
                    variant="plain"
                  />
                </View>
              ) : (
                entries.map((entry, index) =>
                  entry.kind === "room" ? (
                    <SpaceRoomRow
                      key={`room:${entry.room.id}`}
                      room={entry.room}
                      effectiveUnread={effectiveUnreadOf(entry.room)}
                      pinned={entry.room.pinned}
                      flagged={entry.room.flagged}
                      muted={entry.room.muted}
                      solved={prefs.isSolved(entry.room.id)}
                      showSeparator={index > 0}
                      onPress={() => openRoom(entry.room.id)}
                      onLongPress={() =>
                        openRoomLongPressMenu(entry.room, effectiveUnreadOf(entry.room))
                      }
                      onTogglePin={() => setRoomPrefs(entry.room, { pinned: !entry.room.pinned })}
                      onToggleFlag={() =>
                        setRoomPrefs(entry.room, { flagged: !entry.room.flagged })
                      }
                      onToggleMute={() => setRoomPrefs(entry.room, { muted: !entry.room.muted })}
                      onCollapse={() => collapseRoom(entry.room)}
                      onWillOpen={(methods) => {
                        if (openSwipeRef.current && openSwipeRef.current !== methods) {
                          openSwipeRef.current.close();
                        }
                        openSwipeRef.current = methods;
                      }}
                    />
                  ) : (
                    <SpaceTopicRow
                      key={`topic:${entry.topic.key}`}
                      topic={entry.topic}
                      showSeparator={index > 0}
                      onPress={() => openTopic(entry.topic.channelId, entry.topic.rootSeq)}
                    />
                  ),
                )
              )}
            </View>
          )}
        </NativeScrollView>

        {undoBanner ? (
          <View
            pointerEvents="box-none"
            style={{
              position: "absolute",
              left: 16,
              right: 16,
              bottom: Math.max(workspace?.bottomClearance ?? 0, insets.bottom + 76),
            }}
          >
            <GlassSurface className="flex-row items-center justify-between gap-3 rounded-full px-4 py-2.5">
              <Text className="flex-1 text-[13.5px] text-foreground" numberOfLines={1}>
                {gt`Collapsed ${{ room: undoBanner.title }}`}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  clearUndoTimer();
                  prefs.restore(undoBanner.roomId);
                  setUndoBanner(null);
                }}
                className="rounded-full bg-foreground px-3 py-1 active:opacity-80"
              >
                <Text className="text-[13px] font-t3-bold text-screen">{gt`Undo`}</Text>
              </Pressable>
            </GlassSurface>
          </View>
        ) : null}
      </View>
    </ScreenContent>
  );
}
