import type { BotRemotePeer } from "@t3tools/contracts";
import * as Haptics from "expo-haptics";
import { msg, useGT, useMessages, type Msg } from "gt-react-native";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { useControlTheme } from "../../components/ui/useControlTheme";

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

function makePanGesture() {
  return Gesture.Pan();
}

export function SpaceGroupDrawer(props: {
  readonly open: boolean;
  readonly scope: SpaceGroupScope;
  readonly counts: Readonly<Record<string, number>>;
  readonly peers: readonly BotRemotePeer[];
  readonly hiddenGroups: ReadonlySet<string>;
  readonly onOpen: () => void;
  readonly onClose: () => void;
  readonly onSelectScope: (scope: SpaceGroupScope) => void;
  readonly onToggleGroupVisibility: (groupKey: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const insets = useSafeAreaInsets();
  const { colors } = useControlTheme();
  const [containerWidth, setContainerWidth] = useState(360);
  const [peersExpanded, setPeersExpanded] = useState(true);
  const [customizing, setCustomizing] = useState(false);

  const drawerWidth = Math.min(320, Math.round(containerWidth * 0.79));
  const progress = useSharedValue(props.open ? 1 : 0);
  const dragStartProgress = useSharedValue(0);

  const onContainerLayout = (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    if (width > 0 && Math.abs(width - containerWidth) > 1) {
      setContainerWidth(width);
    }
  };

  const finishOpen = () => {
    void Haptics.selectionAsync();
    props.onOpen();
  };

  const finishClose = () => {
    setCustomizing(false);
    props.onClose();
  };

  const edgeOpenGesture = makePanGesture()
    .activeOffsetX([14, 999])
    .failOffsetY([-14, 14])
    .onStart(() => {
      dragStartProgress.set(progress.get());
    })
    .onUpdate((event) => {
      const next = Math.max(
        0,
        Math.min(1, dragStartProgress.get() + event.translationX / drawerWidth),
      );
      progress.set(next);
    })
    .onEnd((event) => {
      const shouldOpen = progress.get() > 0.35 || event.velocityX > 420;
      progress.set(withTiming(shouldOpen ? 1 : 0, { duration: 180 }));
      if (shouldOpen) {
        runOnJS(finishOpen)();
      } else {
        runOnJS(finishClose)();
      }
    });

  const openDragGesture = makePanGesture()
    .enabled(props.open)
    .activeOffsetX([-999, -10])
    .failOffsetY([-18, 18])
    .onStart(() => {
      dragStartProgress.set(progress.get());
    })
    .onUpdate((event) => {
      const next = Math.max(
        0,
        Math.min(1, dragStartProgress.get() + event.translationX / drawerWidth),
      );
      progress.set(next);
    })
    .onEnd((event) => {
      const shouldClose = progress.get() < 0.68 || event.velocityX < -380;
      progress.set(withTiming(shouldClose ? 0 : 1, { duration: 180 }));
      if (shouldClose) {
        runOnJS(finishClose)();
      }
    });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- animates the Reanimated shared value whenever the drawer open state toggles
  useEffect(() => {
    progress.set(withTiming(props.open ? 1 : 0, { duration: 220 }));
  }, [progress, props.open]);

  const isCustomizing = props.open && customizing;

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 1], [0, 1], Extrapolation.CLAMP),
  }));

  const drawerStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateX: interpolate(
          progress.value,
          [0, 1],
          [-drawerWidth - 12, 0],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const renderGroupRow = (entry: SpaceGroupDefinition) => {
    const isHidden = !entry.fixed && props.hiddenGroups.has(entry.key);
    if (isHidden && !isCustomizing) return null;
    const selected = !isCustomizing && props.scope === entry.key;
    const count = props.counts[entry.key] ?? 0;

    return (
      <Pressable
        key={entry.key}
        accessibilityRole="button"
        onPress={() => {
          void Haptics.selectionAsync();
          if (isCustomizing) {
            if (!entry.fixed) props.onToggleGroupVisibility(entry.key);
            return;
          }
          props.onSelectScope(entry.key);
          finishClose();
        }}
        className={
          selected
            ? "min-h-[43px] flex-row items-center gap-3 rounded-[12px] bg-primary/15 px-3"
            : "min-h-[43px] flex-row items-center gap-3 rounded-[12px] px-3 active:bg-row-hover"
        }
        style={isHidden ? { opacity: 0.48 } : undefined}
      >
        <SymbolView
          name={entry.icon}
          size={18}
          tintColor={selected ? colors["--color-primary"] : colors["--color-foreground-muted"]}
        />
        <Text
          className={
            selected
              ? "flex-1 text-[14.5px] font-t3-bold text-primary"
              : "flex-1 text-[14.5px] font-t3-medium text-foreground"
          }
          numberOfLines={1}
        >
          {m(entry.label)}
        </Text>
        {isCustomizing ? (
          entry.fixed ? (
            <Text className="text-[11px] text-foreground-tertiary">{gt`Default`}</Text>
          ) : (
            <View
              className={
                isHidden
                  ? "rounded-md bg-grouped-card px-2 py-0.5"
                  : "rounded-md bg-primary/15 px-2 py-0.5"
              }
            >
              <Text
                className={
                  isHidden
                    ? "text-[11px] text-foreground-muted"
                    : "text-[11px] font-t3-bold text-primary"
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
                ? "text-[13px] font-t3-bold text-primary"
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
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={onContainerLayout}>
      {!props.open ? (
        <GestureDetector gesture={edgeOpenGesture}>
          <View
            style={{
              position: "absolute",
              left: 0,
              top: 56,
              bottom: 88,
              width: 22,
              zIndex: 20,
            }}
          />
        </GestureDetector>
      ) : null}

      <Animated.View
        pointerEvents={props.open ? "auto" : "none"}
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: "rgba(0, 0, 0, 0.48)", zIndex: 30 },
          backdropStyle,
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Close groups`}
          style={StyleSheet.absoluteFill}
          onPress={finishClose}
        />
      </Animated.View>

      <GestureDetector gesture={openDragGesture}>
        <Animated.View
          pointerEvents={props.open ? "auto" : "none"}
          className="border-r border-border bg-drawer"
          style={[
            {
              position: "absolute",
              left: 0,
              top: 0,
              bottom: 0,
              width: drawerWidth,
              paddingTop: Math.max(insets.top + 8, 20),
              paddingBottom: Math.max(insets.bottom + 16, 20),
              paddingHorizontal: 12,
              zIndex: 31,
              shadowColor: "#000000",
              shadowOpacity: 0.25,
              shadowRadius: 24,
              shadowOffset: { width: 10, height: 0 },
              elevation: 16,
            },
            drawerStyle,
          ]}
        >
          <View className="flex-row items-center justify-between px-2 pb-3 pt-1">
            <Text className="text-[19px] font-t3-bold text-foreground">
              {isCustomizing ? gt`Visible groups` : gt`Groups`}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Customize groups`}
              onPress={() => {
                void Haptics.selectionAsync();
                setCustomizing((current) => !current);
              }}
              className={
                isCustomizing
                  ? "h-8 w-8 items-center justify-center rounded-[10px] bg-primary/15"
                  : "h-8 w-8 items-center justify-center rounded-[10px] active:bg-row-hover"
              }
            >
              <SymbolView
                name="slider.horizontal.3"
                size={17}
                tintColor={
                  isCustomizing ? colors["--color-primary"] : colors["--color-foreground-muted"]
                }
              />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerClassName="gap-0.5 pb-6">
            {STATUS_GROUPS.map(renderGroupRow)}

            <View className="mx-2.5 my-2 h-px bg-separator" />

            {props.peers.length > 0 && !isCustomizing ? (
              <View className="mb-1">
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setPeersExpanded((open) => !open)}
                  className="min-h-[40px] flex-row items-center gap-3 rounded-[12px] px-3 active:bg-row-hover"
                >
                  <SymbolView
                    name={peersExpanded ? "chevron.down" : "chevron.right"}
                    size={14}
                    tintColor={colors["--color-foreground-muted"]}
                  />
                  <Text className="flex-1 text-[14px] font-t3-medium text-foreground">
                    {gt`Linked machines`}
                  </Text>
                  <Text className="text-[12.5px] text-foreground-tertiary">
                    {props.peers.length}
                  </Text>
                </Pressable>
                {peersExpanded
                  ? props.peers.map((peer) => {
                      const peerScope: SpaceGroupScope = `peer:${peer.environmentId}`;
                      const selected = props.scope === peerScope;
                      const count = props.counts[peerScope] ?? 0;
                      const reachable = peer.status === "reachable";
                      return (
                        <Pressable
                          key={peerScope}
                          accessibilityRole="button"
                          onPress={() => {
                            void Haptics.selectionAsync();
                            props.onSelectScope(peerScope);
                            props.onClose();
                          }}
                          className={
                            selected
                              ? "min-h-[38px] flex-row items-center gap-2.5 rounded-[11px] bg-primary/15 pl-8 pr-3"
                              : "min-h-[38px] flex-row items-center gap-2.5 rounded-[11px] pl-8 pr-3 active:bg-row-hover"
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
                                ? "flex-1 text-[13.5px] font-t3-bold text-primary"
                                : "flex-1 text-[13.5px] text-foreground"
                            }
                            numberOfLines={1}
                          >
                            {peer.label}
                          </Text>
                          {count > 0 ? (
                            <Text
                              className={
                                selected
                                  ? "text-[12.5px] font-t3-bold text-primary"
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
        </Animated.View>
      </GestureDetector>
    </View>
  );
}
