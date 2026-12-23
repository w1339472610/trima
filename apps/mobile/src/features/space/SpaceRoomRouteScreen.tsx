import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import type { BotCommand, EnvironmentId } from "@t3tools/contracts";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import { useEffect, useRef, useState } from "react";
import {
  ActionSheetIOS,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
  type ScrollViewInstance,
} from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppBar } from "../../components/ui/AppBar";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { EmptyState } from "../../components/ui/EmptyState";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { GlassSurface } from "../../components/ui/GlassSurface";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { useContentTopInset } from "../../components/ui/useBarInset";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { uuidv4 } from "../../lib/uuid";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { openSettings } from "../settings/settings-navigation";
import { BotFaceIcon, SpaceRoomAvatarView } from "./BotFaceIcon";
import {
  deriveSpaceMentionTopics,
  deriveSpaceMessages,
  resolveSpaceRoomAvatar,
  latestChannelSeq,
  resolveChannelKind,
  spaceMentionQueryAtEnd,
  type SpaceMessageItem,
} from "./spaceModel";
import { useBotSpace } from "./useBotSpace";

export type SpaceRoomParams = {
  readonly environmentId: string;
  readonly channelId: string;
};

function SpaceMessageRow(props: {
  readonly item: SpaceMessageItem;
  readonly environmentId: EnvironmentId;
  readonly onAnswerChoice: (seq: number, answer: string) => void;
  readonly onResolveAssistantProposal: (
    seq: number,
    action: "confirm" | "cancel" | "reopen",
  ) => void;
  readonly onOpenAssistant: (assistantId: string) => void;
  readonly onStopTurn: (seq: number) => void;
  readonly onOpenThread: (threadId: string) => void;
  readonly onLongPress: (item: SpaceMessageItem) => void;
}) {
  const gt = useGT();
  const { item } = props;

  if (item.isUser) {
    return (
      <Pressable
        onLongPress={() => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          props.onLongPress(item);
        }}
        className="max-w-[82%] self-end rounded-[18px] rounded-br-[6px] bg-user-bubble px-3.5 py-2.5 active:opacity-85"
      >
        <Text className="text-[14.5px] leading-[21px] text-user-bubble-foreground">
          {item.text}
        </Text>
        {item.reactions.length > 0 ? (
          <View className="mt-1 flex-row flex-wrap gap-2">
            {item.reactions.map((reaction) => (
              <Text key={reaction.word} className="text-xs text-user-bubble-foreground">
                {reaction.word} {reaction.who.length}
              </Text>
            ))}
          </View>
        ) : null}
      </Pressable>
    );
  }

  const progressRatio =
    item.task && item.task.stepIndex !== null && item.task.stepTotal && item.task.stepTotal > 0
      ? Math.max(0.08, Math.min(1, item.task.stepIndex / item.task.stepTotal))
      : item.task?.status === "done"
        ? 1
        : 0.35;

  return (
    <Pressable
      onLongPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        props.onLongPress(item);
      }}
      className="max-w-[96%] gap-2 active:opacity-90"
    >
      <View className="flex-row items-center gap-2">
        <BotFaceIcon
          seed={item.senderId}
          shape={item.senderShape}
          color={item.senderColor}
          eyes={item.senderEyes}
          size={22}
        />
        <Text className="text-[12.5px] font-t3-medium text-foreground-muted">
          {item.senderName}
        </Text>
        {item.mentionsUser ? (
          <View className="rounded-md bg-warning/15 px-1.5 py-0.5">
            <Text className="text-[11px] font-t3-semibold text-warning-foreground">@我</Text>
          </View>
        ) : null}
        {item.working ? <AppActivityIndicator size="small" /> : null}
      </View>

      {item.text.trim().length > 0 ? (
        <Text className="pl-0.5 text-[14.5px] leading-[22px] text-foreground">
          {item.mentionsUser
            ? (() => {
                const nodes: Array<string | React.ReactElement> = [];
                let cursor = 0;
                for (const match of item.text.matchAll(/(?<![A-Za-z0-9_])@我(?![A-Za-z0-9_们])/g)) {
                  const start = match.index;
                  if (start > cursor) nodes.push(item.text.slice(cursor, start));
                  nodes.push(
                    <Text
                      key={`${item.seq}-um-${start}`}
                      className="font-t3-semibold text-warning-foreground"
                    >
                      @我
                    </Text>,
                  );
                  cursor = start + match[0].length;
                }
                if (nodes.length === 0) return item.text;
                if (cursor < item.text.length) nodes.push(item.text.slice(cursor));
                return nodes;
              })()
            : item.text}
        </Text>
      ) : item.statusText ? (
        <Text className="pl-0.5 text-[13px] text-foreground-muted">{item.statusText}</Text>
      ) : null}

      {item.reactions.length > 0 ? (
        <View className="flex-row flex-wrap gap-1.5">
          {item.reactions.map((reaction) => (
            <View key={reaction.word} className="rounded-full bg-primary/10 px-2.5 py-1">
              <Text className="text-xs text-primary">
                {reaction.word} {reaction.who.length}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {item.task ? (
        <View className="gap-1.5 rounded-[16px] border border-border bg-grouped-card px-3.5 py-3">
          <View className="flex-row items-center justify-between gap-2">
            <Text className="flex-1 text-[11.5px] text-foreground-muted" numberOfLines={1}>
              {item.task.routeLabel}
            </Text>
            <Text className="text-[11.5px] text-foreground-muted">
              {item.task.stepIndex !== null && item.task.stepTotal !== null
                ? `${item.task.stepIndex}/${item.task.stepTotal}`
                : item.task.status}
            </Text>
          </View>
          <Text className="text-[14px] font-t3-semibold text-foreground">{item.task.title}</Text>
          {item.task.status === "running" ? (
            <View className="h-[2.5px] overflow-hidden rounded-full bg-border">
              <View
                className="h-full rounded-full bg-primary"
                style={{ width: `${Math.round(progressRatio * 100)}%` }}
              />
            </View>
          ) : null}
          <View className="flex-row items-center justify-between gap-2 pt-0.5">
            <Text
              className="flex-1 font-t3-mono text-[11px] text-foreground-tertiary"
              numberOfLines={1}
            >
              {item.task.stepLabel ?? item.task.lastTrailText ?? ""}
            </Text>
            <View className="flex-row items-center gap-3">
              {item.working ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => props.onStopTurn(item.seq)}
                  className="active:opacity-60"
                >
                  <Text className="text-[12px] font-t3-medium text-danger-foreground">
                    {gt`Stop`}
                  </Text>
                </Pressable>
              ) : null}
              {item.task.threadId ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => props.onOpenThread(item.task!.threadId!)}
                  className="active:opacity-60"
                >
                  <Text className="text-[12px] font-t3-semibold text-primary">
                    {gt`View thread ›`}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>
      ) : item.working ? (
        <View className="flex-row">
          <Pressable
            accessibilityRole="button"
            onPress={() => props.onStopTurn(item.seq)}
            className="rounded-full border border-border bg-grouped-card px-3 py-1 active:opacity-70"
          >
            <Text className="text-[12px] text-foreground-muted">{gt`Stop`}</Text>
          </Pressable>
        </View>
      ) : null}

      {item.topicRefs.length > 0 ? (
        <View className="flex-row flex-wrap gap-1.5 pt-0.5">
          {item.topicRefs.map((ref) => (
            <Pressable
              key={`${ref.channelId}:${ref.recordSeq}`}
              accessibilityRole="button"
              disabled={ref.threadId === null}
              onPress={() => {
                if (ref.threadId !== null) props.onOpenThread(ref.threadId);
              }}
              className="max-w-full flex-row items-center gap-1 rounded-lg border border-border bg-grouped-card px-2.5 py-1 active:opacity-70"
            >
              <Text
                className="shrink text-[12px] font-t3-medium text-foreground-muted"
                numberOfLines={1}
              >
                ↳ {ref.title}
              </Text>
              {ref.threadId !== null ? (
                <Text className="text-[12px] text-foreground-tertiary">›</Text>
              ) : null}
            </Pressable>
          ))}
        </View>
      ) : null}

      {item.assistantProposal ? (
        item.assistantProposal.state === "cancelled" ? (
          <View className="flex-row items-center gap-2 pt-0.5">
            <Text className="text-[12.5px] text-foreground-tertiary">
              {gt`Cancelled, no assistant was added.`}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => props.onResolveAssistantProposal(item.seq, "reopen")}
              className="active:opacity-70"
            >
              <Text className="text-[12.5px] font-t3-medium text-primary">{gt`Review again`}</Text>
            </Pressable>
          </View>
        ) : (
          <View className="gap-2 pt-1">
            {item.assistantProposal.assistants.map((assistant) => {
              const confirmed = item.assistantProposal?.state === "confirmed";
              return (
                <Pressable
                  key={assistant.id}
                  disabled={!confirmed}
                  accessibilityRole={confirmed ? "button" : undefined}
                  onPress={confirmed ? () => props.onOpenAssistant(assistant.id) : undefined}
                  className="flex-row items-start gap-2.5 rounded-xl px-1 py-1 active:opacity-75"
                >
                  <BotFaceIcon
                    seed={assistant.id}
                    shape={assistant.avatarShape ?? null}
                    eyes={confirmed ? "happy" : (assistant.avatarEyes ?? null)}
                    color={assistant.avatarInk ?? null}
                    size={34}
                  />
                  <View className="min-w-0 flex-1">
                    <View className="flex-row items-center gap-2">
                      <Text className="text-[14px] font-t3-semibold text-foreground">
                        {assistant.name}
                      </Text>
                      {confirmed ? (
                        <Text className="text-[12px] font-t3-medium text-primary">
                          {gt`Chat →`}
                        </Text>
                      ) : null}
                    </View>
                    {assistant.job || assistant.tagline ? (
                      <Text className="text-[12.5px] leading-[18px] text-foreground-secondary">
                        {assistant.job || assistant.tagline}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
            {item.assistantProposal.state === "pending" ? (
              <View className="flex-row items-center gap-2 pt-0.5">
                <Pressable
                  accessibilityRole="button"
                  onPress={() => props.onResolveAssistantProposal(item.seq, "confirm")}
                  className="rounded-full bg-primary px-3.5 py-2 active:opacity-75"
                >
                  <Text className="text-[13px] font-t3-semibold text-primary-foreground">
                    {item.assistantProposal.assistants.length > 1
                      ? gt`Add ${{ count: item.assistantProposal.assistants.length }} assistants`
                      : gt`Confirm & add`}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => props.onResolveAssistantProposal(item.seq, "cancel")}
                  className="rounded-full border border-border bg-grouped-card px-3.5 py-2 active:opacity-75"
                >
                  <Text className="text-[13px] font-t3-medium text-foreground">{gt`Cancel`}</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        )
      ) : null}

      {item.choice ? (
        item.choice.answer ? (
          <Text className="text-[12px] text-foreground-tertiary">
            {gt`Selected: ${{ answer: item.choice.answer }}`}
          </Text>
        ) : (
          <View className="flex-row flex-wrap gap-2 pt-0.5">
            {item.choice.options.map((option, index) => {
              const answerValue = option.value ?? option.label;
              const prominent = option.recommended === true || index === 0;
              return (
                <Pressable
                  key={option.value ?? option.label}
                  accessibilityRole="button"
                  onPress={() => props.onAnswerChoice(item.seq, answerValue)}
                  className={
                    prominent
                      ? "rounded-full border border-primary/30 bg-primary/15 px-3.5 py-2 active:opacity-75"
                      : "rounded-full border border-border bg-grouped-card px-3.5 py-2 active:opacity-75"
                  }
                >
                  <Text
                    className={
                      prominent
                        ? "text-[13px] font-t3-semibold text-primary"
                        : "text-[13px] font-t3-medium text-foreground"
                    }
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )
      ) : null}
    </Pressable>
  );
}

export function SpaceRoomRouteScreen({ route }: StaticScreenProps<SpaceRoomParams>) {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const topInset = useContentTopInset();
  const { colors } = useControlTheme();
  const scrollRef = useRef<ScrollViewInstance>(null);

  const environmentId = route.params.environmentId as EnvironmentId;
  const channelId = route.params.channelId;
  const space = useBotSpace(environmentId);

  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [mentionsOpen, setMentionsOpen] = useState(false);

  const channel = space.snapshot?.channels.find((item) => item.id === channelId) ?? null;
  const isDm = channel ? resolveChannelKind(channel) === "dm" : false;
  const dmAssistant =
    isDm && channel?.assistantId
      ? space.snapshot?.assistants.find((item) => item.id === channel.assistantId)
      : undefined;
  const assistantById = new Map(
    (space.snapshot?.assistants ?? []).map((assistant) => [assistant.id, assistant]),
  );
  const roomAvatar = channel
    ? resolveSpaceRoomAvatar(channel, assistantById)
    : { kind: "hash" as const };
  const title = dmAssistant?.name ?? channel?.name ?? gt`Space`;
  const messages = space.snapshot ? deriveSpaceMessages(space.snapshot, channelId) : [];
  const olderCount = space.snapshot?.olderMessageCounts?.[channelId] ?? 0;
  const latestSeq = space.snapshot ? latestChannelSeq(space.snapshot, channelId) : 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- marks the opened channel read on the server whenever newer messages arrive
  useEffect(() => {
    if (!channel || latestSeq <= (channel.readSeq ?? 0)) return;
    void space.command({ type: "markRead", channelId, seq: latestSeq });
  }, [channel, channelId, latestSeq, space]);

  const handleSend = async () => {
    const trimmed = draft.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setActionError(null);
    setMentionsOpen(false);
    const err = await space.command({
      type: "postMessage",
      channelId,
      text: trimmed,
      clientRef: uuidv4(),
    });
    setSending(false);
    if (err !== null) {
      setActionError(err);
      return;
    }
    setDraft("");
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
  };

  const handleLoadEarlier = async () => {
    const oldestSeq = messages[0]?.seq;
    if (oldestSeq === undefined) return;
    await space.loadEarlierMessages({ channelId, beforeSeq: oldestSeq, limit: 40 });
  };

  const handleAnswerChoice = async (seq: number, answer: string) => {
    setActionError(null);
    const err = await space.command({ type: "answerCard", channelId, seq, answer });
    if (err !== null) setActionError(err);
  };

  const handleResolveAssistantProposal = async (
    seq: number,
    action: "confirm" | "cancel" | "reopen",
  ) => {
    setActionError(null);
    const err = await space.command({
      type: "resolveAssistantProposal",
      channelId,
      seq,
      action,
    });
    if (err !== null) setActionError(err);
  };

  const handleOpenAssistant = async (assistantId: string) => {
    setActionError(null);
    const err = await space.command({ type: "openDm", assistantId });
    if (err !== null) {
      setActionError(err);
      return;
    }
    navigation.dispatch(
      StackActions.push("SpaceRoom", {
        environmentId: String(environmentId),
        channelId: `dm-${assistantId}`,
      }),
    );
  };

  const handleStopTurn = async (seq: number) => {
    setActionError(null);
    const err = await space.command({ type: "stopTurn", channelId, seq });
    if (err !== null) setActionError(err);
  };

  const handleOpenThread = (threadId: string) => {
    navigation.dispatch(
      StackActions.push("Thread", { environmentId: String(environmentId), threadId }),
    );
  };

  const handleMessageLongPress = (item: SpaceMessageItem) => {
    const actions: Array<{
      readonly label: string;
      readonly destructive?: boolean;
      readonly onPress: () => void;
    }> = [];

    const runAction = async (input: BotCommand) => {
      const error = await space.command(input);
      if (error) setActionError(error);
    };
    for (const word of ["👍", "❤️", "🎉"]) {
      actions.push({
        label: word,
        onPress: () => void runAction({ type: "toggleReaction", channelId, seq: item.seq, word }),
      });
    }
    if (item.text.trim().length > 0) {
      actions.push({
        label: gt`Copy message`,
        onPress: () => void Clipboard.setStringAsync(item.text),
      });
      actions.push({
        label: gt`Quote reply`,
        onPress: () => {
          const excerpt = item.text.trim().split("\n")[0]?.slice(0, 80) ?? "";
          setDraft((current) => `${current ? `${current}\n` : ""}> ${excerpt}\n`);
        },
      });
    }
    if (item.task?.threadId) {
      actions.push({
        label: gt`View thread`,
        onPress: () => handleOpenThread(item.task!.threadId!),
      });
    }
    if (item.working) {
      actions.push({
        label: gt`Stop`,
        destructive: true,
        onPress: () => void handleStopTurn(item.seq),
      });
    }
    if (item.isUser) {
      actions.push({
        label: gt`Recall message`,
        destructive: true,
        onPress: () => void runAction({ type: "recallMessage", channelId, seq: item.seq }),
      });
    }
    actions.push({
      label: gt`Delete message`,
      destructive: true,
      onPress: () => void runAction({ type: "deleteMessage", channelId, seq: item.seq }),
    });

    const destructiveIndices = actions.flatMap((action, index) =>
      action.destructive ? [index] : [],
    );
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: item.senderName,
          options: [...actions.map((action) => action.label), gt`Cancel`],
          cancelButtonIndex: actions.length,
          destructiveButtonIndex: destructiveIndices,
        },
        (buttonIndex) => {
          actions[buttonIndex]?.onPress();
        },
      );
      return;
    }

    Alert.alert(item.senderName, undefined, [
      ...actions.map((action) => ({
        text: action.label,
        ...(action.destructive ? { style: "destructive" as const } : {}),
        onPress: action.onPress,
      })),
      { text: gt`Cancel`, style: "cancel" },
    ]);
  };

  const allMentionAssistants = (() => {
    if (isDm) return [];
    const all = space.snapshot?.assistants ?? [];
    const memberIds = channel?.memberIds;
    if (memberIds === undefined || memberIds.length === 0) return all;
    const memberSet = new Set(memberIds);
    return all.filter((assistant) => memberSet.has(assistant.id));
  })();
  const allMentionTopics = space.snapshot
    ? deriveSpaceMentionTopics(space.snapshot, channelId)
    : [];
  const activeMention = spaceMentionQueryAtEnd(draft);
  const mentionNeedle = activeMention?.query.trim().toLowerCase() ?? "";
  const mentionAssistants =
    mentionNeedle === ""
      ? allMentionAssistants
      : allMentionAssistants.filter((assistant) =>
          assistant.name.toLowerCase().includes(mentionNeedle),
        );
  const mentionTopics =
    mentionNeedle === ""
      ? allMentionTopics.slice(0, 8)
      : allMentionTopics.filter(
          (topic) =>
            topic.title.toLowerCase().includes(mentionNeedle) ||
            topic.note.toLowerCase().includes(mentionNeedle),
        );
  const showMentionPopup =
    (mentionsOpen || activeMention !== null) &&
    (mentionAssistants.length > 0 || mentionTopics.length > 0);
  const insertMentionToken = (token: string) => {
    setDraft((current) => {
      const trailing = spaceMentionQueryAtEnd(current);
      if (trailing !== null) {
        return `${current.slice(0, trailing.from)}${token} `;
      }
      const sep = current.length > 0 && !/\s$/.test(current) ? " " : "";
      return `${current}${sep}${token} `;
    });
    setMentionsOpen(false);
  };
  const composerBottomGap = Math.max(insets.bottom, 12);

  return (
    <ScreenContent surface="screen">
      <View className="flex-1 bg-screen">
        <AppBar
          title={title}
          titleContent={
            <GlassSurface className="max-w-[220px] flex-row items-center gap-2 rounded-full px-3 py-1.5">
              <SpaceRoomAvatarView avatar={roomAvatar} size={24} />
              <Text
                className="shrink text-[13.5px] font-t3-semibold text-foreground"
                numberOfLines={1}
              >
                {title}
              </Text>
            </GlassSurface>
          }
          onBack={() => navigation.goBack()}
          hideBottomBorder
          actions={[
            {
              accessibilityLabel: gt`Space settings`,
              icon: "ellipsis",
              onPress: () => openSettings(navigation, "SettingsSpace"),
            },
          ]}
        />

        <NativeScrollView
          ref={scrollRef}
          className="flex-1 bg-screen"
          contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "never" : undefined}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingTop: topInset + 10,
            paddingBottom: composerBottomGap + 92,
            paddingHorizontal: 16,
            gap: 18,
            flexGrow: 1,
          }}
        >
          {actionError || space.error ? (
            <ErrorBanner message={actionError ?? space.error ?? ""} />
          ) : null}

          {olderCount > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleLoadEarlier()}
              disabled={space.loadingEarlierChannelId === channelId}
              className="self-center rounded-full border border-border bg-grouped-card px-3.5 py-1.5 active:opacity-70"
            >
              <Text className="text-[12px] text-foreground-muted">
                {space.loadingEarlierChannelId === channelId
                  ? gt`Loading earlier messages…`
                  : gt`Load earlier (${{ count: olderCount }})`}
              </Text>
            </Pressable>
          ) : null}

          {space.snapshot === null && space.isPending ? (
            <View className="flex-1 items-center justify-center py-12">
              <AppActivityIndicator />
            </View>
          ) : messages.length === 0 ? (
            <View className="flex-1 justify-center">
              <EmptyState
                title={title}
                detail={
                  dmAssistant?.tagline || gt`Send a message or mention an assistant to get started.`
                }
                variant="plain"
              />
            </View>
          ) : (
            messages.map((item) => (
              <SpaceMessageRow
                key={`${item.channelId}:${item.seq}`}
                item={item}
                environmentId={environmentId}
                onAnswerChoice={(seq, answer) => void handleAnswerChoice(seq, answer)}
                onResolveAssistantProposal={(seq, action) =>
                  void handleResolveAssistantProposal(seq, action)
                }
                onOpenAssistant={(assistantId) => void handleOpenAssistant(assistantId)}
                onStopTurn={(seq) => void handleStopTurn(seq)}
                onOpenThread={handleOpenThread}
                onLongPress={handleMessageLongPress}
              />
            ))
          )}
        </NativeScrollView>

        <KeyboardStickyView
          offset={{ closed: 0, opened: Platform.OS === "ios" ? Math.max(0, insets.bottom - 8) : 0 }}
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            paddingHorizontal: 14,
            paddingBottom: composerBottomGap,
          }}
        >
          {showMentionPopup ? (
            <GlassSurface className="mb-2 max-h-[260px] rounded-[18px] p-1.5">
              <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled>
                {mentionAssistants.length > 0 && mentionTopics.length > 0 ? (
                  <Text className="px-3 pb-1 pt-1 text-[11px] font-t3-medium text-foreground-tertiary">
                    {gt`Assistants`}
                  </Text>
                ) : null}
                {mentionAssistants.map((assistant) => (
                  <Pressable
                    key={assistant.id}
                    accessibilityRole="button"
                    onPress={() => insertMentionToken(`@${assistant.name}`)}
                    className="flex-row items-center justify-between rounded-[12px] px-3 py-2.5 active:bg-row-hover"
                  >
                    <View className="flex-row items-center gap-2.5">
                      <BotFaceIcon
                        seed={assistant.id}
                        shape={assistant.avatarShape}
                        color={assistant.avatarInk}
                        eyes={assistant.avatarEyes}
                        size={22}
                      />
                      <Text className="text-[13.5px] font-t3-medium text-foreground">
                        @{assistant.name}
                      </Text>
                    </View>
                    {assistant.tagline ? (
                      <Text
                        className="max-w-[55%] text-[11.5px] text-foreground-tertiary"
                        numberOfLines={1}
                      >
                        {assistant.tagline}
                      </Text>
                    ) : null}
                  </Pressable>
                ))}
                {mentionTopics.length > 0 ? (
                  <Text className="px-3 pb-1 pt-1.5 text-[11px] font-t3-medium text-foreground-tertiary">
                    {gt`Recent topics`}
                  </Text>
                ) : null}
                {mentionTopics.map((topic) => (
                  <Pressable
                    key={topic.id}
                    accessibilityRole="button"
                    onPress={() => insertMentionToken(topic.insert)}
                    className="flex-row items-center justify-between gap-2 rounded-[12px] px-3 py-2.5 active:bg-row-hover"
                  >
                    <View className="min-w-0 flex-1 flex-row items-center gap-2">
                      <SymbolView
                        name="text.bubble"
                        size={14}
                        tintColor={colors["--color-foreground-muted"]}
                      />
                      <Text
                        className="shrink text-[13.5px] font-t3-medium text-foreground"
                        numberOfLines={1}
                      >
                        {topic.title}
                      </Text>
                    </View>
                    <Text className="text-[11.5px] text-foreground-tertiary" numberOfLines={1}>
                      {topic.note}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </GlassSurface>
          ) : null}

          <GlassSurface
            className="flex-row items-center gap-1.5 rounded-full py-1.5 pl-2.5 pr-1.5"
            style={{ borderRadius: 999 }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Mention assistant`}
              onPress={() => setMentionsOpen((open) => !open)}
              className="h-9 w-9 items-center justify-center rounded-full active:bg-row-hover"
            >
              <Text className="text-[16px] font-t3-medium text-foreground-muted">@</Text>
            </Pressable>

            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder={gt`Message or @mention…`}
              placeholderTextColor={colors["--color-placeholder"]}
              multiline
              className="max-h-24 min-h-[36px] flex-1 py-1.5 text-[15px] text-foreground"
            />

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Send`}
              disabled={!draft.trim() || sending}
              onPress={() => void handleSend()}
              className="h-9 w-9 items-center justify-center rounded-full bg-primary active:opacity-75"
              style={{ opacity: !draft.trim() || sending ? 0.35 : 1 }}
            >
              <SymbolView
                name="arrow.up"
                size={15}
                tintColor={colors["--color-primary-foreground"]}
              />
            </Pressable>
          </GlassSurface>
        </KeyboardStickyView>
      </View>
    </ScreenContent>
  );
}
