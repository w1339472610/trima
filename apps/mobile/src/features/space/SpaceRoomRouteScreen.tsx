import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { isRemoteAssistantId, type EnvironmentId } from "@t3tools/contracts";
import * as Haptics from "expo-haptics";
import { part, plural, useGT } from "gt-react-native";
import { useEffect } from "react";
import { Pressable, View } from "react-native";

import { AppBar } from "../../components/ui/AppBar";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { GlassSurface } from "../../components/ui/GlassSurface";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { useContentTopInset } from "../../components/ui/useBarInset";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { BotFaceIcon, SpaceRoomAvatarView } from "./BotFaceIcon";
import { SpaceMessageList } from "./SpaceMessageList";
import type { SpaceRoomSheetSection } from "./SpaceRoomInspectorSheet";
import {
  buildSpaceAssistantLookup,
  deriveSpaceMessages,
  deriveSpaceRoomFocus,
  latestChannelSeq,
  resolveChannelKind,
  resolveSpaceRoomAvatar,
  type SpaceResolvedAssistant,
  type SpaceRoomFocus,
} from "./spaceModel";
import { useSpaceRoomPrefs } from "./spaceRoomPrefs";
import { useBotSpace } from "./useBotSpace";

export type SpaceRoomParams = {
  readonly environmentId: string;
  readonly channelId: string;
};

function SpaceRoomFocusBanner(props: {
  readonly focus: SpaceRoomFocus;
  readonly onOpenSheet: (section: SpaceRoomSheetSection) => void;
  readonly onOpenTopic: (rootSeq: number) => void;
}) {
  const gt = useGT();
  const { colors } = useControlTheme();
  const { focus } = props;

  const urgent = focus.needsYou[0];
  const running = focus.active[0];
  const totalOpen = focus.needsYou.length + focus.active.length;

  if (!urgent && !running && !focus.notice) return null;

  if (urgent || running) {
    const primary = urgent ?? running!;
    const isUrgent = Boolean(urgent);

    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          void Haptics.selectionAsync();
          if (totalOpen === 1) {
            props.onOpenTopic(primary.rootSeq);
          } else {
            props.onOpenSheet("focus");
          }
        }}
        className={
          isUrgent
            ? "flex-row items-center gap-2.5 rounded-[16px] border border-warning-border bg-warning/40 px-3 py-2.5 active:opacity-80"
            : "flex-row items-center gap-2.5 rounded-[16px] border border-border bg-grouped-card px-3 py-2.5 active:opacity-80"
        }
      >
        <BotFaceIcon
          seed={primary.face.id}
          shape={primary.face.avatarShape}
          color={primary.face.avatarInk}
          eyes={primary.face.avatarEyes}
          image={primary.face.avatarImage}
          emoji={primary.face.avatarEmoji}
          size={24}
        />
        <View className="min-w-0 flex-1 gap-0.5">
          <View className="flex-row items-center gap-1.5">
            <View
              className={
                isUrgent
                  ? "h-1.5 w-1.5 rounded-full bg-warning-foreground"
                  : "h-1.5 w-1.5 rounded-full bg-primary"
              }
            />
            <Text className="shrink text-[12.5px] font-t3-bold text-foreground" numberOfLines={1}>
              {primary.title}
            </Text>
          </View>
          {primary.subtitle ? (
            <Text className="text-[11.5px] text-foreground-muted" numberOfLines={1}>
              {primary.subtitle}
            </Text>
          ) : null}
        </View>
        {totalOpen > 1 ? (
          <View className="rounded-full bg-card px-2 py-0.5">
            <Text className="text-[11px] font-t3-bold text-foreground-secondary">
              {gt`${plural(
                { count: totalOpen },
                {
                  one: part`${{ count: totalOpen }} active`,
                  other: part`${{ count: totalOpen }} active`,
                },
              )}`}
            </Text>
          </View>
        ) : null}
        <SymbolView
          name="chevron.right"
          size={12}
          tintColor={colors["--color-foreground-tertiary"]}
        />
      </Pressable>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        void Haptics.selectionAsync();
        props.onOpenSheet("info");
      }}
      className="flex-row items-center gap-2 rounded-[14px] bg-grouped-card px-3 py-2 active:opacity-80"
    >
      <SymbolView name="info.circle" size={14} tintColor={colors["--color-foreground-muted"]} />
      <Text className="flex-1 text-[12px] text-foreground-muted" numberOfLines={1}>
        {focus.notice}
      </Text>
      <SymbolView
        name="chevron.right"
        size={11}
        tintColor={colors["--color-foreground-tertiary"]}
      />
    </Pressable>
  );
}

export function SpaceRoomRouteScreen({ route }: StaticScreenProps<SpaceRoomParams>) {
  const gt = useGT();
  const navigation = useNavigation();
  const topInset = useContentTopInset();

  const environmentId = route.params.environmentId as EnvironmentId;
  const channelId = route.params.channelId;
  const space = useBotSpace(environmentId);
  const prefs = useSpaceRoomPrefs(environmentId);

  const channel = space.snapshot?.channels.find((item) => item.id === channelId) ?? null;
  const isDm = channel ? resolveChannelKind(channel) === "dm" : false;
  const assistantById = space.snapshot
    ? buildSpaceAssistantLookup(space.snapshot)
    : new Map<string, SpaceResolvedAssistant>();
  const dmAssistant =
    isDm && channel?.assistantId ? assistantById.get(channel.assistantId) : undefined;
  const dmDeparted =
    isDm &&
    channel?.assistantId !== undefined &&
    (dmAssistant?.departed === true ||
      (dmAssistant === undefined && !isRemoteAssistantId(channel.assistantId)));
  const roomAvatar = channel
    ? resolveSpaceRoomAvatar(channel, assistantById)
    : { kind: "hash" as const };
  const title = dmAssistant?.name ?? channel?.name ?? gt`Space`;
  const messages = space.snapshot ? deriveSpaceMessages(space.snapshot, channelId) : [];
  const focus = space.snapshot ? deriveSpaceRoomFocus(space.snapshot, channelId) : null;
  const olderCount = space.snapshot?.olderMessageCounts?.[channelId] ?? 0;
  const latestSeq = space.snapshot ? latestChannelSeq(space.snapshot, channelId) : 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- marks the opened channel read on the server and clears local unread flag whenever newer messages arrive
  useEffect(() => {
    prefs.clearMarkedUnread(channelId);
    if (!channel || latestSeq <= (channel.readSeq ?? 0)) return;
    void space.command({ type: "markRead", channelId, seq: latestSeq });
  }, [channel, channelId, latestSeq, prefs, space]);

  const openInspector = (initialSection: SpaceRoomSheetSection) => {
    void Haptics.selectionAsync();
    navigation.dispatch(
      StackActions.push("SpaceRoomSheet", {
        environmentId: String(environmentId),
        channelId,
        initialSection,
      }),
    );
  };

  const openTopic = (rootSeq: number) => {
    navigation.dispatch(
      StackActions.push("SpaceTopic", {
        environmentId: String(environmentId),
        channelId,
        rootSeq,
      }),
    );
  };

  return (
    <ScreenContent surface="screen">
      <View className="flex-1 bg-screen">
        <AppBar
          title={title}
          titleContent={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Room details`}
              onPress={() =>
                openInspector(
                  focus && (focus.needsYou.length > 0 || focus.active.length > 0)
                    ? "focus"
                    : "info",
                )
              }
            >
              <GlassSurface className="max-w-[216px] flex-row items-center gap-2 rounded-full px-3 py-1.5">
                <SpaceRoomAvatarView avatar={roomAvatar} size={22} />
                <Text
                  className="shrink text-[13.5px] font-t3-bold text-foreground"
                  numberOfLines={1}
                >
                  {title}
                </Text>
                {dmDeparted ? (
                  <View className="rounded-[5px] bg-grouped-card px-1.5 py-0.5">
                    <Text className="text-[10px] font-t3-medium text-foreground-tertiary">
                      {gt({ context: "short badge for offboarded assistant" })`Departed`}
                    </Text>
                  </View>
                ) : null}
              </GlassSurface>
            </Pressable>
          }
          onBack={() => navigation.goBack()}
          hideBottomBorder
          actions={[
            {
              accessibilityLabel: gt`Search in room`,
              icon: "magnifyingglass",
              onPress: () => openInspector("search"),
            },
            {
              accessibilityLabel: gt`Room inspector`,
              icon: "ellipsis",
              onPress: () =>
                openInspector(
                  focus && (focus.needsYou.length > 0 || focus.active.length > 0)
                    ? "focus"
                    : "info",
                ),
            },
          ]}
        />

        <SpaceMessageList
          environmentId={environmentId}
          channelId={channelId}
          space={space}
          messages={messages}
          isDm={isDm}
          memberIds={channel?.memberIds}
          olderCount={olderCount}
          topInset={topInset}
          topBanner={
            focus ? (
              <SpaceRoomFocusBanner
                focus={focus}
                onOpenSheet={openInspector}
                onOpenTopic={openTopic}
              />
            ) : undefined
          }
          emptyTitle={title}
          emptyDetail={
            dmAssistant?.tagline || gt`Send a message or mention an assistant to get started.`
          }
          placeholder={isDm ? gt`Message ${{ name: title }}…` : gt`Message #${{ name: title }}…`}
        />
      </View>
    </ScreenContent>
  );
}
