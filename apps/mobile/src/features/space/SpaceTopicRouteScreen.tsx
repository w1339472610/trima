import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import type { EnvironmentId } from "@t3tools/contracts";
import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import { useEffect, useState } from "react";
import { Alert, Platform, Pressable, TextInput, View } from "react-native";

import { AppBar } from "../../components/ui/AppBar";
import type { AppBarAction } from "../../components/ui/AppBar.types";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { GlassSurface } from "../../components/ui/GlassSurface";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { useContentTopInset } from "../../components/ui/useBarInset";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { SpaceMessageList } from "./SpaceMessageList";
import {
  buildSpaceAssistantLookup,
  deriveSpaceChannelTopics,
  deriveSpaceMessages,
  latestChannelSeq,
  resolveChannelKind,
} from "./spaceModel";
import { useBotSpace } from "./useBotSpace";

export type SpaceTopicParams = {
  readonly environmentId: string;
  readonly channelId: string;
  readonly rootSeq: number;
};

export function SpaceTopicRouteScreen({ route }: StaticScreenProps<SpaceTopicParams>) {
  const gt = useGT();
  const navigation = useNavigation();
  const topInset = useContentTopInset();
  const { colors } = useControlTheme();

  const environmentId = route.params.environmentId as EnvironmentId;
  const { channelId, rootSeq } = route.params;
  const space = useBotSpace(environmentId);

  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [forking, setForking] = useState(false);

  const channel = space.snapshot?.channels.find((item) => item.id === channelId) ?? null;
  const isDm = channel ? resolveChannelKind(channel) === "dm" : false;
  const assistantById = space.snapshot ? buildSpaceAssistantLookup(space.snapshot) : new Map();
  const dmAssistant =
    isDm && channel?.assistantId ? assistantById.get(channel.assistantId) : undefined;
  const roomName = dmAssistant?.name ?? channel?.name ?? channelId;

  const topic =
    (space.snapshot
      ? deriveSpaceChannelTopics(space.snapshot, channelId).find(
          (candidate) => candidate.rootSeq === rootSeq,
        )
      : undefined) ?? null;

  const messages = space.snapshot ? deriveSpaceMessages(space.snapshot, channelId, rootSeq) : [];
  const topicTitle = topic?.title ?? `#${rootSeq}`;
  const latestSeq = space.snapshot ? latestChannelSeq(space.snapshot, channelId) : 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- marks topic replies read while the user has the topic screen open
  useEffect(() => {
    if (!channel || latestSeq <= (channel.readSeq ?? 0)) return;
    void space.command({ type: "markRead", channelId, seq: latestSeq });
  }, [channel, channelId, latestSeq, space]);

  const toggleSubscription = async () => {
    void Haptics.selectionAsync();
    const next = !(topic?.subscribed ?? true);
    await space.command({
      type: "setTopicSubscription",
      channelId,
      thread: rootSeq,
      subscribed: next,
    });
  };

  const toggleArchived = async () => {
    void Haptics.selectionAsync();
    const next = !(topic?.archived ?? false);
    if (topic?.taskId) {
      await space.command({
        type: "archiveTask",
        taskId: topic.taskId,
        archived: next,
      });
    }
    await space.command({
      type: "archiveTopic",
      channelId,
      thread: rootSeq,
      archived: next,
    });
  };

  const submitRename = async () => {
    const trimmed = titleDraft.trim();
    setRenaming(false);
    if (!trimmed || !topic?.taskId || trimmed === topic.title) return;
    await space.command({
      type: "renameTask",
      taskId: topic.taskId,
      title: trimmed,
    });
  };

  const beginRename = () => {
    if (!topic?.taskId) return;
    if (Platform.OS === "ios" && Alert.prompt) {
      Alert.prompt(
        gt`Rename topic`,
        undefined,
        (next) => {
          const trimmed = next?.trim();
          if (trimmed && topic.taskId) {
            void space.command({ type: "renameTask", taskId: topic.taskId, title: trimmed });
          }
        },
        "plain-text",
        topic.title,
      );
      return;
    }
    setTitleDraft(topic.title);
    setRenaming(true);
  };

  const forkCurrentTopic = async () => {
    if (forking) return;
    setForking(true);
    void Haptics.selectionAsync();
    const err = await space.command({
      type: "forkTopic",
      channelId,
      threadSeq: rootSeq,
    });
    setForking(false);
    if (err !== null) {
      Alert.alert(gt`Could not fork topic`, err);
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    navigation.goBack();
  };

  const actions: AppBarAction[] = [
    {
      accessibilityLabel: gt`Fork topic`,
      icon: "arrow.triangle.branch",
      onPress: () => void forkCurrentTopic(),
    },
    {
      accessibilityLabel:
        topic?.subscribed !== false ? gt`Mute topic notifications` : gt`Subscribe to topic`,
      icon: topic?.subscribed !== false ? "bell.badge" : "moon",
      onPress: () => void toggleSubscription(),
    },
    {
      accessibilityLabel: topic?.archived ? gt`Reopen topic` : gt`Settle topic`,
      icon: topic?.archived ? "arrow.uturn.backward" : "checkmark.circle",
      onPress: () => void toggleArchived(),
    },
    ...(topic?.threadId
      ? [
          {
            accessibilityLabel: gt`Open coding session`,
            icon: "terminal" as const,
            onPress: () => {
              navigation.dispatch(
                StackActions.push("Thread", {
                  environmentId: String(topic.threadEnvironmentId ?? environmentId),
                  threadId: topic.threadId!,
                }),
              );
            },
          },
        ]
      : []),
  ];

  const topBanner = renaming ? (
    <View className="flex-row items-center gap-2 rounded-[14px] border border-border bg-grouped-card px-3 py-2">
      <TextInput
        value={titleDraft}
        onChangeText={setTitleDraft}
        autoFocus
        onSubmitEditing={() => void submitRename()}
        className="flex-1 py-1 text-[14px] text-foreground"
      />
      <Pressable
        accessibilityRole="button"
        onPress={() => void submitRename()}
        className="rounded-full bg-primary px-3 py-1"
      >
        <Text className="text-[12px] font-t3-bold text-primary-foreground">{gt`Save`}</Text>
      </Pressable>
    </View>
  ) : topic?.archived ? (
    <View className="flex-row items-center justify-between rounded-[14px] bg-grouped-card px-3 py-2">
      <View className="flex-row items-center gap-1.5">
        <SymbolView
          name="checkmark.circle.fill"
          size={14}
          tintColor={colors["--color-foreground-muted"]}
        />
        <Text className="text-[12px] text-foreground-muted">{gt`This topic is settled.`}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={() => void toggleArchived()}
        className="active:opacity-70"
      >
        <Text className="text-[12px] font-t3-bold text-primary">{gt`Reopen`}</Text>
      </Pressable>
    </View>
  ) : undefined;

  return (
    <ScreenContent surface="screen">
      <View className="flex-1 bg-screen">
        <AppBar
          title={topicTitle}
          titleContent={
            <Pressable disabled={!topic?.taskId} onPress={beginRename}>
              <GlassSurface className="max-w-[216px] items-center rounded-full px-3.5 py-1">
                <Text className="text-[13px] font-t3-bold text-foreground" numberOfLines={1}>
                  {topicTitle}
                </Text>
                <Text className="text-[10.5px] text-foreground-tertiary" numberOfLines={1}>
                  {isDm ? roomName : `#${roomName}`}
                </Text>
              </GlassSurface>
            </Pressable>
          }
          onBack={() => navigation.goBack()}
          hideBottomBorder
          actions={actions}
        />

        <SpaceMessageList
          environmentId={environmentId}
          channelId={channelId}
          threadRootSeq={rootSeq}
          space={space}
          messages={messages}
          isDm={isDm}
          memberIds={channel?.memberIds}
          olderCount={0}
          topInset={topInset}
          topBanner={topBanner}
          emptyTitle={topicTitle}
          emptyDetail={gt`Reply here to keep this discussion focused inside its own topic.`}
          placeholder={gt`Reply in topic…`}
        />
      </View>
    </ScreenContent>
  );
}
