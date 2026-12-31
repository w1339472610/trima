import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import type {
  BotAssistantId,
  BotMessage,
  BotParticipantId,
  EnvironmentId,
} from "@t3tools/contracts";
import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Alert, Pressable, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { EmptyState } from "../../components/ui/EmptyState";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { copyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import { fileRoutePathSegments } from "../files/filePath";
import { openSettings } from "../settings/settings-navigation";
import { BotFaceIcon } from "./BotFaceIcon";
import {
  buildSpaceAssistantLookup,
  deriveSpaceRoomFocus,
  formatSpaceRelativeTime,
  isLobbySpaceChannel,
  resolveChannelKind,
  type SpaceFocusEntry,
  type SpaceResolvedAssistant,
} from "./spaceModel";
import { useBotSpace } from "./useBotSpace";

export type SpaceRoomSheetSection = "focus" | "info" | "docs" | "search";

export type SpaceRoomInspectorParams = {
  readonly environmentId: string;
  readonly channelId: string;
  readonly initialSection?: SpaceRoomSheetSection;
};

export function SpaceRoomInspectorSheet({ route }: StaticScreenProps<SpaceRoomInspectorParams>) {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { colors } = useControlTheme();

  const environmentId = route.params.environmentId as EnvironmentId;
  const { channelId } = route.params;
  const space = useBotSpace(environmentId);

  const [section, setSection] = useState<SpaceRoomSheetSection>(
    route.params.initialSection ?? "focus",
  );
  const [error, setError] = useState<string | null>(null);
  const [savingNotice, setSavingNotice] = useState(false);

  const channel = space.snapshot?.channels.find((item) => item.id === channelId) ?? null;
  const isDm = channel ? resolveChannelKind(channel) === "dm" : false;
  const assistantById = space.snapshot
    ? buildSpaceAssistantLookup(space.snapshot)
    : new Map<string, SpaceResolvedAssistant>();
  const dmAssistant =
    isDm && channel?.assistantId ? assistantById.get(channel.assistantId) : undefined;
  const roomTitle = dmAssistant?.name ?? channel?.name ?? gt`Room`;

  const [noticeOverride, setNoticeOverride] = useState<string | null>(null);
  const noticeDraft = noticeOverride ?? channel?.notice ?? "";

  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchHits, setSearchHits] = useState<readonly BotMessage[]>([]);

  const focus = space.snapshot
    ? deriveSpaceRoomFocus(space.snapshot, channelId)
    : { needsYou: [], active: [], completed: [], settledCount: 0, notice: null, docs: [] };

  const primaryBinding = space.snapshot?.bindings.find(
    (binding) => binding.channelId === channelId && !binding.environmentId,
  );

  const openTopic = (rootSeq: number) => {
    void Haptics.selectionAsync();
    navigation.dispatch(
      StackActions.replace("SpaceTopic", {
        environmentId: String(environmentId),
        channelId,
        rootSeq,
      }),
    );
  };

  const settleFocusEntry = async (entry: SpaceFocusEntry) => {
    setError(null);
    void Haptics.selectionAsync();
    if (entry.taskId) {
      const err = await space.command({
        type: "archiveTask",
        taskId: entry.taskId,
        archived: true,
      });
      if (err !== null) setError(err);
      return;
    }
    const err = await space.command({
      type: "archiveTopic",
      channelId,
      thread: entry.rootSeq,
      archived: true,
    });
    if (err !== null) setError(err);
  };

  const handleSaveNotice = async () => {
    if (!channel || savingNotice) return;
    setSavingNotice(true);
    setError(null);
    const trimmed = noticeDraft.trim();
    const err = await space.command({
      type: "updateChannel",
      channelId,
      notice: trimmed.length > 0 ? trimmed : null,
    });
    setSavingNotice(false);
    if (err !== null) {
      setError(err);
      return;
    }
    setNoticeOverride(null);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const toggleChannelMember = async (assistantId: string) => {
    if (!channel || isDm) return;
    setError(null);
    const allLocalIds = (space.snapshot?.assistants ?? []).map((item) => item.id);
    const currentIds =
      channel.memberIds && channel.memberIds.length > 0 ? [...channel.memberIds] : allLocalIds;
    const exists = currentIds.includes(assistantId as BotParticipantId);
    const nextIds = exists
      ? currentIds.filter((id) => id !== assistantId)
      : [...currentIds, assistantId as BotParticipantId];
    if (nextIds.length === 0) return;
    void Haptics.selectionAsync();
    const err = await space.command({
      type: "updateChannel",
      channelId,
      memberIds: nextIds,
    });
    if (err !== null) setError(err);
  };

  const setAutoReplyAssistant = async (assistantId: BotAssistantId | null) => {
    if (!channel || isDm) return;
    setError(null);
    void Haptics.selectionAsync();
    const err = await space.command({
      type: "updateChannel",
      channelId,
      autoReplyAssistantId: assistantId,
    });
    if (err !== null) setError(err);
  };

  const confirmClearHistory = () => {
    Alert.alert(
      gt`Clear chat history`,
      gt`Remove all messages in this conversation? Underlying coding sessions stay intact.`,
      [
        { text: gt`Cancel`, style: "cancel" },
        {
          text: gt`Clear`,
          style: "destructive",
          onPress: () => {
            void space.command({ type: "clearChannelHistory", channelId }).then((err) => {
              if (err !== null) setError(err);
              else navigation.goBack();
            });
          },
        },
      ],
    );
  };

  const confirmDeleteChannel = () => {
    if (!channel || isDm || isLobbySpaceChannel(channel)) return;
    Alert.alert(gt`Delete channel`, gt`Delete #${{ name: channel.name }} permanently?`, [
      { text: gt`Cancel`, style: "cancel" },
      {
        text: gt`Delete`,
        style: "destructive",
        onPress: () => {
          void space.command({ type: "deleteChannel", channelId }).then((err) => {
            if (err !== null) setError(err);
            else navigation.dispatch(StackActions.popTo("Home"));
          });
        },
      },
    ]);
  };

  const runSearch = async (text: string) => {
    setSearchQuery(text);
    const trimmed = text.trim();
    if (!trimmed) {
      setSearchHits([]);
      return;
    }
    setSearching(true);
    const result = await space.searchMessages({ channelId, query: trimmed, limit: 30 });
    setSearching(false);
    if (result) {
      setSearchHits(result.messages);
    }
  };

  const renderFocusCard = (entry: SpaceFocusEntry, allowSettle: boolean) => (
    <Pressable
      key={entry.id}
      accessibilityRole="button"
      onPress={() => openTopic(entry.rootSeq)}
      className="gap-2 rounded-[16px] bg-grouped-card px-3.5 py-3 active:opacity-80"
    >
      <View className="flex-row items-center gap-2.5">
        <BotFaceIcon
          seed={entry.face.id}
          shape={entry.face.avatarShape}
          color={entry.face.avatarInk}
          eyes={entry.face.avatarEyes}
          image={entry.face.avatarImage}
          emoji={entry.face.avatarEmoji}
          size={26}
        />
        <View className="min-w-0 flex-1">
          <Text className="text-[14px] font-t3-bold text-foreground" numberOfLines={1}>
            {entry.title}
          </Text>
          {entry.subtitle ? (
            <Text className="text-[12px] text-foreground-muted" numberOfLines={1}>
              {entry.subtitle}
            </Text>
          ) : null}
        </View>
        {allowSettle ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => void settleFocusEntry(entry)}
            className="rounded-full bg-card px-2.5 py-1 active:opacity-70"
          >
            <Text className="text-[11.5px] font-t3-medium text-foreground-secondary">
              {gt`Settle`}
            </Text>
          </Pressable>
        ) : (
          <SymbolView
            name="chevron.right"
            size={13}
            tintColor={colors["--color-foreground-tertiary"]}
          />
        )}
      </View>
      {entry.progressRatio !== null && entry.status === "running" ? (
        <View className="h-1 overflow-hidden rounded-full bg-border">
          <View
            className="h-full rounded-full bg-primary"
            style={{ width: `${Math.round(entry.progressRatio * 100)}%` }}
          />
        </View>
      ) : null}
    </Pressable>
  );

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <SheetHeader
        title={roomTitle}
        onClose={() => navigation.goBack()}
        actions={[
          {
            accessibilityLabel: gt`Space settings`,
            icon: "gearshape",
            onPress: () => {
              navigation.goBack();
              openSettings(navigation, "SettingsSpace");
            },
          },
        ]}
      />
      <ScreenContent>
        <ScrollView
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          className="flex-1"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerClassName="gap-4 px-4 pt-2"
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 24 }}
        >
          <View className="flex-row rounded-full bg-grouped-card p-1">
            {(
              [
                { key: "focus", label: gt`Focus` },
                { key: "info", label: isDm ? gt`Assistant` : gt`Channel` },
                { key: "docs", label: gt`Docs` },
                { key: "search", label: gt({ context: "verb/noun tab" })`Search` },
              ] as const
            ).map((tab) => {
              const active = section === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  accessibilityRole="button"
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setSection(tab.key);
                  }}
                  className={
                    active
                      ? "flex-1 items-center rounded-full bg-card py-2"
                      : "flex-1 items-center rounded-full py-2"
                  }
                >
                  <Text
                    className={
                      active
                        ? "text-[12.5px] font-t3-bold text-foreground"
                        : "text-[12.5px] font-t3-medium text-foreground-muted"
                    }
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {error ? <ErrorBanner message={error} /> : null}

          {section === "focus" ? (
            focus.needsYou.length === 0 &&
            focus.active.length === 0 &&
            focus.completed.length === 0 ? (
              <EmptyState
                title={gt`All clear`}
                detail={gt`Running tasks, pending approvals, and recent deliverables for this room appear here.`}
                variant="plain"
              />
            ) : (
              <View className="gap-4">
                {focus.needsYou.length > 0 ? (
                  <View className="gap-2">
                    <Text className="px-1 text-[12px] font-t3-bold text-warning-foreground">
                      {gt`Needs you (${{ count: focus.needsYou.length }})`}
                    </Text>
                    {focus.needsYou.map((entry) => renderFocusCard(entry, true))}
                  </View>
                ) : null}

                {focus.active.length > 0 ? (
                  <View className="gap-2">
                    <Text className="px-1 text-[12px] font-t3-bold text-primary">
                      {gt`In progress (${{ count: focus.active.length }})`}
                    </Text>
                    {focus.active.map((entry) => renderFocusCard(entry, false))}
                  </View>
                ) : null}

                {focus.completed.length > 0 ? (
                  <View className="gap-2">
                    <Text className="px-1 text-[12px] font-t3-bold text-foreground-tertiary">
                      {gt`Completed (${{ count: focus.completed.length }})`}
                    </Text>
                    {focus.completed.map((entry) => renderFocusCard(entry, true))}
                  </View>
                ) : null}
              </View>
            )
          ) : null}

          {section === "info" ? (
            <View className="gap-4">
              <View className="gap-2">
                <View className="flex-row items-center justify-between px-1">
                  <Text className="text-[12px] font-t3-bold text-foreground-tertiary">
                    {gt`Room notice & guidelines`}
                  </Text>
                  {noticeDraft.trim() !== (channel?.notice ?? "").trim() ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void handleSaveNotice()}
                      disabled={savingNotice}
                      className="rounded-full bg-primary px-3 py-1 active:opacity-75"
                    >
                      <Text className="text-[11.5px] font-t3-bold text-primary-foreground">
                        {gt`Save`}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
                <TextInput
                  value={noticeDraft}
                  onChangeText={setNoticeOverride}
                  placeholder={gt`Shared Markdown instructions injected into assistants in this room…`}
                  placeholderTextColor={colors["--color-placeholder"]}
                  multiline
                  className="min-h-[84px] rounded-[15px] border border-border bg-grouped-card px-3.5 py-3 text-[14px] text-foreground"
                />
              </View>

              {!isDm && channel ? (
                <>
                  <View className="gap-2">
                    <Text className="px-1 text-[12px] font-t3-bold text-foreground-tertiary">
                      {gt`Auto-reply assistant (unmentioned messages)`}
                    </Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerClassName="gap-2"
                    >
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => void setAutoReplyAssistant(null)}
                        className={
                          !channel.autoReplyAssistantId
                            ? "rounded-full border border-primary/40 bg-primary/15 px-3.5 py-1.5"
                            : "rounded-full bg-grouped-card px-3.5 py-1.5"
                        }
                      >
                        <Text
                          className={
                            !channel.autoReplyAssistantId
                              ? "text-[12.5px] font-t3-bold text-primary"
                              : "text-[12.5px] text-foreground-muted"
                          }
                        >
                          {gt`Off`}
                        </Text>
                      </Pressable>
                      {(space.snapshot?.assistants ?? []).map((assistant) => {
                        const selected = channel.autoReplyAssistantId === assistant.id;
                        return (
                          <Pressable
                            key={assistant.id}
                            accessibilityRole="button"
                            onPress={() => void setAutoReplyAssistant(assistant.id)}
                            className={
                              selected
                                ? "flex-row items-center gap-1.5 rounded-full border border-primary/40 bg-primary/15 px-3 py-1.5"
                                : "flex-row items-center gap-1.5 rounded-full bg-grouped-card px-3 py-1.5"
                            }
                          >
                            <BotFaceIcon
                              seed={assistant.id}
                              shape={assistant.avatarShape}
                              color={assistant.avatarInk}
                              eyes={assistant.avatarEyes}
                              image={assistant.avatarImage}
                              emoji={assistant.avatarEmoji}
                              size={18}
                            />
                            <Text
                              className={
                                selected
                                  ? "text-[12.5px] font-t3-bold text-primary"
                                  : "text-[12.5px] text-foreground"
                              }
                            >
                              {assistant.name}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  </View>

                  <View className="gap-2">
                    <Text className="px-1 text-[12px] font-t3-bold text-foreground-tertiary">
                      {gt`Channel members`}
                    </Text>
                    {[...assistantById.values()].map((assistant) => {
                      const activeIds =
                        channel.memberIds && channel.memberIds.length > 0
                          ? channel.memberIds
                          : (space.snapshot?.assistants ?? []).map((item) => item.id);
                      const included = activeIds.includes(assistant.id as BotParticipantId);
                      return (
                        <Pressable
                          key={assistant.id}
                          accessibilityRole="button"
                          onPress={() => void toggleChannelMember(assistant.id)}
                          className="flex-row items-center gap-3 rounded-[15px] bg-grouped-card px-3.5 py-2.5 active:opacity-80"
                        >
                          <BotFaceIcon
                            seed={assistant.id}
                            shape={assistant.avatarShape}
                            color={assistant.avatarInk}
                            eyes={assistant.avatarEyes}
                            image={assistant.avatarImage}
                            emoji={assistant.avatarEmoji}
                            size={30}
                          />
                          <View className="min-w-0 flex-1">
                            <Text
                              className="text-[14px] font-t3-bold text-foreground"
                              numberOfLines={1}
                            >
                              {assistant.name}
                            </Text>
                            {assistant.tagline ? (
                              <Text className="text-[12px] text-foreground-muted" numberOfLines={1}>
                                {assistant.tagline}
                              </Text>
                            ) : null}
                          </View>
                          <View
                            className={
                              included
                                ? "h-5 w-5 items-center justify-center rounded-full bg-primary"
                                : "h-5 w-5 items-center justify-center rounded-full border border-border"
                            }
                          >
                            {included ? (
                              <SymbolView
                                name="checkmark"
                                size={12}
                                tintColor={colors["--color-primary-foreground"]}
                              />
                            ) : null}
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              ) : dmAssistant && !dmAssistant.isRemote ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    navigation.dispatch(
                      StackActions.replace("SettingsSpaceAssistant", {
                        assistantId: dmAssistant.id,
                      }),
                    );
                  }}
                  className="flex-row items-center justify-between rounded-[16px] bg-grouped-card px-4 py-3.5 active:opacity-80"
                >
                  <View className="flex-row items-center gap-3">
                    <BotFaceIcon
                      seed={dmAssistant.id}
                      shape={dmAssistant.avatarShape}
                      color={dmAssistant.avatarInk}
                      eyes={dmAssistant.avatarEyes}
                      image={dmAssistant.avatarImage}
                      emoji={dmAssistant.avatarEmoji}
                      size={32}
                    />
                    <View>
                      <Text className="text-[14.5px] font-t3-bold text-foreground">
                        {gt`Configure ${{ name: dmAssistant.name }}`}
                      </Text>
                      <Text className="text-[12px] text-foreground-muted">
                        {gt`Persona, memory history, and routines`}
                      </Text>
                    </View>
                  </View>
                  <SymbolView
                    name="chevron.right"
                    size={14}
                    tintColor={colors["--color-foreground-tertiary"]}
                  />
                </Pressable>
              ) : null}

              <View className="gap-2 pt-2">
                <Pressable
                  accessibilityRole="button"
                  onPress={confirmClearHistory}
                  className="items-center rounded-[15px] bg-grouped-card py-3 active:opacity-75"
                >
                  <Text className="text-[14px] font-t3-bold text-danger-foreground">
                    {gt`Clear chat history`}
                  </Text>
                </Pressable>
                {channel && !isDm && !isLobbySpaceChannel(channel) ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={confirmDeleteChannel}
                    className="items-center rounded-[15px] bg-danger/15 py-3 active:opacity-75"
                  >
                    <Text className="text-[14px] font-t3-bold text-danger-foreground">
                      {gt`Delete channel`}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : null}

          {section === "docs" ? (
            focus.docs.length === 0 ? (
              <EmptyState
                title={gt`No curated docs yet`}
                detail={gt`Markdown documents written by assistants for this room appear here.`}
                variant="plain"
              />
            ) : (
              <View className="gap-2">
                {focus.docs.map((doc) => (
                  <Pressable
                    key={doc.relativePath}
                    accessibilityRole="button"
                    onPress={() => {
                      if (primaryBinding) {
                        navigation.dispatch(
                          StackActions.replace("ThreadFile", {
                            environmentId: String(environmentId),
                            threadId: primaryBinding.threadId,
                            path: fileRoutePathSegments(doc.path),
                          }),
                        );
                      } else {
                        copyTextWithHaptic(doc.path);
                      }
                    }}
                    className="flex-row items-center gap-3 rounded-[15px] bg-grouped-card px-3.5 py-3 active:opacity-80"
                  >
                    <SymbolView name="doc.text" size={20} tintColor={colors["--color-primary"]} />
                    <View className="min-w-0 flex-1">
                      <Text className="text-[14px] font-t3-bold text-foreground" numberOfLines={1}>
                        {doc.name}
                      </Text>
                      <Text
                        className="font-mono text-[11.5px] text-foreground-tertiary"
                        numberOfLines={1}
                      >
                        {doc.relativePath}
                      </Text>
                    </View>
                    <SymbolView
                      name="chevron.right"
                      size={13}
                      tintColor={colors["--color-foreground-tertiary"]}
                    />
                  </Pressable>
                ))}
              </View>
            )
          ) : null}

          {section === "search" ? (
            <View className="gap-3">
              <TextInput
                value={searchQuery}
                onChangeText={(text) => void runSearch(text)}
                placeholder={gt`Search messages in this room…`}
                placeholderTextColor={colors["--color-placeholder"]}
                autoFocus
                className="rounded-[14px] border border-border bg-grouped-card px-3.5 py-2.5 text-[14.5px] text-foreground"
              />
              {searching ? (
                <View className="items-center py-6">
                  <AppActivityIndicator />
                </View>
              ) : searchQuery.trim().length > 0 && searchHits.length === 0 ? (
                <EmptyState
                  title={gt`No matches`}
                  detail={gt`Try another search keyword.`}
                  variant="plain"
                />
              ) : (
                searchHits.map((hit) => {
                  const isUser = hit.by === "user" || hit.by === "host";
                  const sender = isUser ? gt`You` : (assistantById.get(hit.by)?.name ?? hit.by);
                  const rootSeq = hit.thread ?? hit.seq;
                  return (
                    <Pressable
                      key={hit.seq}
                      accessibilityRole="button"
                      onPress={() => openTopic(rootSeq)}
                      className="gap-1 rounded-[15px] bg-grouped-card px-3.5 py-2.5 active:opacity-80"
                    >
                      <View className="flex-row items-center justify-between">
                        <Text className="text-[12.5px] font-t3-bold text-foreground-secondary">
                          {sender}
                        </Text>
                        <Text className="text-[11px] text-foreground-tertiary">
                          {formatSpaceRelativeTime(Date.parse(hit.createdAt))}
                        </Text>
                      </View>
                      <Text className="text-[13.5px] text-foreground" numberOfLines={2}>
                        {hit.text}
                      </Text>
                    </Pressable>
                  );
                })
              )}
            </View>
          ) : null}
        </ScrollView>
      </ScreenContent>
    </View>
  );
}
