import { useNavigation } from "@react-navigation/native";
import type { BotRemotePeer } from "@t3tools/contracts";
import * as Haptics from "expo-haptics";
import { msg, useGT, useMessages, type Msg } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { useEnvironments } from "../../state/environments";
import { openSettings } from "../settings/settings-navigation";
import { setSpaceEnvironmentId, setSpaceScope, useSpaceFilter } from "./spaceFilterStore";
import { deriveSpaceAllTopics, deriveSpaceRooms } from "./spaceModel";
import { useSpaceRoomPrefs } from "./spaceRoomPrefs";
import { useBotSpace } from "./useBotSpace";

export type SpaceGroupScope =
  | "all"
  | "muted"
  | "unread"
  | "waiting"
  | "mention"
  | "dm"
  | "channel"
  | "docs"
  | "topic"
  | "settled"
  | `peer:${string}`;

export type CustomizableSpaceGroupKey = Exclude<SpaceGroupScope, "all" | `peer:${string}`>;

interface SpaceGroupDefinition {
  readonly key: CustomizableSpaceGroupKey | "all";
  readonly label: string | Msg;
  readonly icon: AppSymbolName;
  readonly fixed?: boolean;
}

const STATUS_GROUPS: readonly SpaceGroupDefinition[] = [
  {
    key: "all",
    label: msg({ context: "Space group filter: all messages" })`Messages`,
    icon: "bubble.left.and.bubble.right",
    fixed: true,
  },
  {
    key: "muted",
    label: msg({ context: "Space group filter: muted conversations" })`Muted`,
    icon: "moon",
  },
  {
    key: "unread",
    label: msg({ context: "Space group filter: unread conversations" })`Unread`,
    icon: "envelope.badge",
  },
  {
    key: "waiting",
    label: msg({ context: "Space group filter: flagged or needs attention" })`Flagged`,
    icon: "star",
  },
  {
    key: "mention",
    label: msg({ context: "Space group filter: mentions me" })`@Me`,
    icon: "bell.badge",
  },
];

const CATEGORY_GROUPS: readonly SpaceGroupDefinition[] = [
  {
    key: "dm",
    label: msg({ context: "Space group filter: assistant direct messages" })`Assistants`,
    icon: "robot",
  },
  {
    key: "channel",
    label: msg({ context: "Space group filter: group channels" })`Channels`,
    icon: "person.2",
  },
  {
    key: "docs",
    label: msg({ context: "Space group filter: channels with docs" })`Docs`,
    icon: "doc.text",
  },
  {
    key: "topic",
    label: msg({ context: "Space group filter: discussion and task topics" })`Topics`,
    icon: "text.bubble",
  },
  {
    key: "settled",
    label: msg({ context: "Space group filter: completed and settled items" })`Completed`,
    icon: "checkmark.circle",
  },
];

export function resolveSpaceGroupLabel(
  scope: SpaceGroupScope,
  peers: readonly BotRemotePeer[],
  resolve: (message: string | Msg) => string,
): string {
  if (scope.startsWith("peer:")) {
    const envId = scope.slice("peer:".length);
    const found = peers.find((peer) => String(peer.environmentId) === envId);
    return found?.label ?? envId;
  }
  const entry = [...STATUS_GROUPS, ...CATEGORY_GROUPS].find((item) => item.key === scope);
  return entry ? resolve(entry.label) : scope;
}

export function SpaceGroupsSheet() {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { colors } = useControlTheme();
  const { scope, environmentId: selectedEnvironmentId } = useSpaceFilter();
  const space = useBotSpace(selectedEnvironmentId);
  const prefs = useSpaceRoomPrefs(space.environmentId);
  const [peersExpanded, setPeersExpanded] = useState(true);
  const [customizing, setCustomizing] = useState(false);

  const shelves = space.snapshot ? deriveSpaceRooms(space.snapshot) : null;
  const allRooms = shelves ? [...shelves.active, ...shelves.all] : [];
  const allTopics = space.snapshot ? deriveSpaceAllTopics(space.snapshot) : [];
  const peers = space.snapshot?.remotePeers ?? [];

  const activeRooms = allRooms.filter((room) => !prefs.isSolved(room.id));
  const solvedRooms = allRooms.filter((room) => prefs.isSolved(room.id));
  const openTopics = allTopics.filter((topic) => !topic.archived);
  const settledTopics = allTopics.filter((topic) => topic.archived);

  const effectiveUnreadOf = (roomId: string, unread: number) =>
    unread > 0 ? unread : prefs.isMarkedUnread(roomId) ? 1 : 0;

  const counts: Record<string, number> = {
    all: activeRooms.reduce(
      (sum, room) => sum + (room.muted ? 0 : effectiveUnreadOf(room.id, room.unread)),
      0,
    ),
    muted: activeRooms.filter((room) => room.muted).length,
    unread:
      activeRooms.filter((room) => effectiveUnreadOf(room.id, room.unread) > 0).length +
      openTopics.filter((topic) => topic.subscribed && topic.unreadCount > 0).length,
    waiting:
      activeRooms.filter((room) => room.flagged || room.needsYouCount > 0).length +
      openTopics.filter((topic) => topic.needsYou).length,
    mention:
      activeRooms.filter((room) => room.unreadMentions > 0).length +
      openTopics.filter((topic) => topic.mentionsUser).length,
    dm: activeRooms.filter((room) => room.kind === "dm" && !room.assistantDeparted).length,
    channel: activeRooms.filter((room) => room.kind === "channel").length,
    docs: activeRooms.filter((room) => room.hasDocs).length,
    topic: openTopics.length,
    settled: solvedRooms.length + settledTopics.length,
  };
  for (const peer of peers) {
    const peerKey = `peer:${peer.environmentId}`;
    counts[peerKey] = activeRooms.filter(
      (room) => room.remotePeerId === String(peer.environmentId),
    ).length;
  }

  const renderGroupRow = (entry: SpaceGroupDefinition) => {
    const isHidden = !entry.fixed && prefs.hiddenGroups.has(entry.key);
    if (isHidden && !customizing) return null;
    const selected = !customizing && scope === entry.key;
    const count = counts[entry.key] ?? 0;

    return (
      <Pressable
        key={entry.key}
        accessibilityRole="button"
        onPress={() => {
          void Haptics.selectionAsync();
          if (customizing) {
            if (!entry.fixed) prefs.toggleGroupVisibility(entry.key);
            return;
          }
          setSpaceScope(entry.key);
          navigation.goBack();
        }}
        className={
          selected
            ? "min-h-[44px] flex-row items-center gap-3 rounded-[13px] bg-foreground px-3.5"
            : "min-h-[44px] flex-row items-center gap-3 rounded-[13px] px-3.5 active:bg-row-hover"
        }
        style={isHidden ? { opacity: 0.45 } : undefined}
      >
        <SymbolView
          name={entry.icon}
          size={17}
          tintColor={selected ? colors["--color-screen"] : colors["--color-foreground-muted"]}
        />
        <Text
          className={
            selected
              ? "flex-1 text-[14.5px] font-t3-bold text-screen"
              : "flex-1 text-[14.5px] font-t3-medium text-foreground"
          }
          numberOfLines={1}
        >
          {m(entry.label)}
        </Text>
        {customizing ? (
          entry.fixed ? (
            <Text className="text-[11px] text-foreground-tertiary">{gt`Default`}</Text>
          ) : (
            <View
              className={
                isHidden
                  ? "rounded-md bg-grouped-card px-2 py-0.5"
                  : "rounded-md bg-foreground px-2 py-0.5"
              }
            >
              <Text
                className={
                  isHidden
                    ? "text-[11px] text-foreground-muted"
                    : "text-[11px] font-t3-bold text-screen"
                }
              >
                {isHidden ? gt({ context: "group visibility state" })`Hidden` : gt`Shown`}
              </Text>
            </View>
          )
        ) : count > 0 ? (
          <Text
            className={
              selected
                ? "text-[13px] font-t3-bold text-screen/80"
                : "text-[13px] text-foreground-muted"
            }
          >
            {count > 99 ? "99+" : count}
          </Text>
        ) : null}
      </Pressable>
    );
  };

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <SheetHeader
        title={customizing ? gt`Visible groups` : gt`Groups`}
        onClose={() => navigation.goBack()}
        actions={[
          {
            accessibilityLabel: gt`Customize groups`,
            icon: "slider.horizontal.3",
            onPress: () => {
              void Haptics.selectionAsync();
              setCustomizing((current) => !current);
            },
          },
        ]}
      />
      <ScreenContent>
        <ScrollView
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          className="flex-1"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerClassName="gap-1 px-4 pt-2"
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 16 }}
        >
          {STATUS_GROUPS.map(renderGroupRow)}

          <View className="mx-2 my-2 h-px bg-separator" />

          {peers.length > 0 && !customizing ? (
            <View className="mb-1">
              <Pressable
                accessibilityRole="button"
                onPress={() => setPeersExpanded((open) => !open)}
                className="min-h-[40px] flex-row items-center gap-3 rounded-[12px] px-3.5 active:bg-row-hover"
              >
                <SymbolView
                  name={peersExpanded ? "chevron.down" : "chevron.right"}
                  size={13}
                  tintColor={colors["--color-foreground-muted"]}
                />
                <Text className="flex-1 text-[13.5px] font-t3-medium text-foreground-secondary">
                  {gt`Linked machines`}
                </Text>
                <Text className="text-[12px] text-foreground-tertiary">{peers.length}</Text>
              </Pressable>
              {peersExpanded
                ? peers.map((peer) => {
                    const peerScope: SpaceGroupScope = `peer:${peer.environmentId}`;
                    const selected = scope === peerScope;
                    const count = counts[peerScope] ?? 0;
                    const reachable = peer.status === "reachable";
                    return (
                      <Pressable
                        key={peerScope}
                        accessibilityRole="button"
                        onPress={() => {
                          void Haptics.selectionAsync();
                          setSpaceScope(peerScope);
                          navigation.goBack();
                        }}
                        className={
                          selected
                            ? "min-h-[40px] flex-row items-center gap-2.5 rounded-[12px] bg-foreground pl-8 pr-3.5"
                            : "min-h-[40px] flex-row items-center gap-2.5 rounded-[12px] pl-8 pr-3.5 active:bg-row-hover"
                        }
                      >
                        <View
                          className="h-2 w-2 rounded-full"
                          style={{
                            backgroundColor: reachable ? "#30a46c" : "#a1a1aa",
                          }}
                        />
                        <Text
                          className={
                            selected
                              ? "flex-1 text-[14px] font-t3-bold text-screen"
                              : "flex-1 text-[14px] text-foreground"
                          }
                          numberOfLines={1}
                        >
                          {peer.label}
                        </Text>
                        {count > 0 ? (
                          <Text
                            className={
                              selected
                                ? "text-[12.5px] font-t3-bold text-screen/80"
                                : "text-[12.5px] text-foreground-muted"
                            }
                          >
                            {count}
                          </Text>
                        ) : null}
                      </Pressable>
                    );
                  })
                : null}
            </View>
          ) : null}

          {CATEGORY_GROUPS.map(renderGroupRow)}
        </ScrollView>
      </ScreenContent>
    </View>
  );
}

export function SpaceEnvironmentsSheet() {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { colors } = useControlTheme();
  const { environments } = useEnvironments();
  const { environmentId: selectedEnvironmentId } = useSpaceFilter();
  const space = useBotSpace(selectedEnvironmentId);

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <SheetHeader title={gt`Environments`} onClose={() => navigation.goBack()} />
      <ScreenContent>
        <ScrollView
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          className="flex-1"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerClassName="gap-2 px-4 pt-2"
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 16 }}
        >
          {environments.map((env) => {
            const active = env.environmentId === space.environmentId;
            const connected = env.connection.phase === "connected";
            return (
              <Pressable
                key={env.environmentId}
                accessibilityRole="button"
                onPress={() => {
                  void Haptics.selectionAsync();
                  setSpaceEnvironmentId(env.environmentId);
                  navigation.goBack();
                }}
                className={
                  active
                    ? "min-h-[54px] flex-row items-center gap-3 rounded-[14px] bg-foreground px-3.5 py-2.5"
                    : "min-h-[54px] flex-row items-center gap-3 rounded-[14px] bg-grouped-card px-3.5 py-2.5 active:opacity-80"
                }
              >
                <View
                  className="h-2.5 w-2.5 rounded-full"
                  style={{
                    backgroundColor: connected ? "#30a46c" : "#a1a1aa",
                  }}
                />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text
                    className={
                      active
                        ? "text-[14.5px] font-t3-bold text-screen"
                        : "text-[14.5px] font-t3-bold text-foreground"
                    }
                    numberOfLines={1}
                  >
                    {env.label}
                  </Text>
                  {env.displayUrl ? (
                    <Text
                      className={
                        active
                          ? "text-[11.5px] text-screen/75"
                          : "text-[11.5px] text-foreground-muted"
                      }
                      numberOfLines={1}
                    >
                      {env.displayUrl}
                    </Text>
                  ) : null}
                </View>
                {active ? (
                  <SymbolView name="checkmark" size={15} tintColor={colors["--color-screen"]} />
                ) : null}
              </Pressable>
            );
          })}

          <View className="my-1 h-px bg-separator" />

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              void Haptics.selectionAsync();
              navigation.goBack();
              openSettings(navigation, "SettingsEnvironments");
            }}
            className="min-h-[46px] flex-row items-center justify-between rounded-[14px] bg-grouped-card px-3.5 active:opacity-80"
          >
            <View className="flex-row items-center gap-2.5">
              <SymbolView
                name="plus"
                size={16}
                tintColor={colors["--color-foreground-secondary"]}
              />
              <Text className="text-[14px] font-t3-medium text-foreground">
                {gt`Manage environments`}
              </Text>
            </View>
            <SymbolView
              name="chevron.right"
              size={13}
              tintColor={colors["--color-foreground-tertiary"]}
            />
          </Pressable>
        </ScrollView>
      </ScreenContent>
    </View>
  );
}
