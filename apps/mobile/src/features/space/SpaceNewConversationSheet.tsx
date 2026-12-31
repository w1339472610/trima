import { useNavigation } from "@react-navigation/native";
import type { BotParticipantId } from "@t3tools/contracts";
import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { EmptyState } from "../../components/ui/EmptyState";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { BotFaceIcon } from "./BotFaceIcon";
import { buildSpaceAssistantLookup, type SpaceResolvedAssistant } from "./spaceModel";
import { useBotSpace } from "./useBotSpace";

export function SpaceNewConversationSheet() {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { colors } = useControlTheme();
  const selectDetail = useSelectWorkspaceDetail();
  const space = useBotSpace();

  const [mode, setMode] = useState<"dm" | "channel">("dm");
  const [channelName, setChannelName] = useState("");
  const [selectedMembers, setSelectedMembers] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [refreshingPeers, setRefreshingPeers] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const assistants = space.snapshot ? [...buildSpaceAssistantLookup(space.snapshot).values()] : [];
  const localAssistants = assistants.filter((item) => !item.isRemote);
  const remoteAssistants = assistants.filter((item) => item.isRemote);
  const hasRemotePeers =
    (space.snapshot?.remotePeers?.length ?? 0) > 0 || remoteAssistants.length > 0;

  const openAssistantDm = async (assistant: SpaceResolvedAssistant) => {
    if (!space.environmentId || busy) return;
    setBusy(true);
    setError(null);
    const err = await space.command({
      type: "openDm",
      assistantId: assistant.id as BotParticipantId,
    });
    setBusy(false);
    if (err !== null) {
      setError(err);
      return;
    }
    void Haptics.selectionAsync();
    selectDetail({
      name: "SpaceRoom",
      params: {
        environmentId: String(space.environmentId),
        channelId: `dm-${assistant.id}`,
      },
    });
  };

  const toggleMember = (id: string) => {
    void Haptics.selectionAsync();
    setSelectedMembers((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCreateChannel = async () => {
    const trimmed = channelName.trim();
    if (!trimmed || !space.environmentId || busy) return;
    setBusy(true);
    setError(null);
    const memberIds =
      selectedMembers.size > 0 ? ([...selectedMembers] as BotParticipantId[]) : undefined;
    const err = await space.command({
      type: "createChannel",
      name: trimmed,
      ...(memberIds ? { memberIds } : {}),
    });
    setBusy(false);
    if (err !== null) {
      setError(err);
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    navigation.goBack();
  };

  const handleRefreshPeers = async () => {
    if (refreshingPeers) return;
    setRefreshingPeers(true);
    setError(null);
    const err = await space.command({ type: "refreshRemoteAssistants" });
    setRefreshingPeers(false);
    if (err !== null) setError(err);
  };

  const renderAssistantOption = (assistant: SpaceResolvedAssistant, selectable: boolean) => {
    const checked = selectedMembers.has(assistant.id);
    return (
      <Pressable
        key={assistant.id}
        accessibilityRole="button"
        disabled={busy}
        onPress={() => (selectable ? toggleMember(assistant.id) : void openAssistantDm(assistant))}
        className="flex-row items-center gap-3 rounded-[16px] bg-grouped-card px-3.5 py-3 active:opacity-80"
      >
        <BotFaceIcon
          seed={assistant.id}
          shape={assistant.avatarShape}
          color={assistant.avatarInk}
          eyes={assistant.avatarEyes}
          image={assistant.avatarImage}
          emoji={assistant.avatarEmoji}
          size={36}
        />
        <View className="min-w-0 flex-1 gap-0.5">
          <View className="flex-row items-center gap-1.5">
            <Text className="shrink text-[14.5px] font-t3-bold text-foreground" numberOfLines={1}>
              {assistant.name}
            </Text>
            {assistant.environmentLabel ? (
              <View className="rounded-md bg-warning/15 px-1.5 py-0.5">
                <Text className="text-[10.5px] font-t3-medium text-warning-foreground">
                  {assistant.environmentLabel}
                </Text>
              </View>
            ) : null}
          </View>
          {assistant.tagline ? (
            <Text className="text-[12.5px] text-foreground-muted" numberOfLines={1}>
              {assistant.tagline}
            </Text>
          ) : null}
        </View>
        {selectable ? (
          <View
            className={
              checked
                ? "h-5 w-5 items-center justify-center rounded-full bg-primary"
                : "h-5 w-5 items-center justify-center rounded-full border border-border"
            }
          >
            {checked ? (
              <SymbolView
                name="checkmark"
                size={12}
                tintColor={colors["--color-primary-foreground"]}
              />
            ) : null}
          </View>
        ) : (
          <SymbolView
            name="chevron.right"
            size={14}
            tintColor={colors["--color-foreground-tertiary"]}
          />
        )}
      </Pressable>
    );
  };

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <SheetHeader
        title={mode === "dm" ? gt`New conversation` : gt`New channel`}
        onClose={() => navigation.goBack()}
        confirm={
          mode === "channel"
            ? {
                label: gt`Create channel`,
                disabled: channelName.trim().length === 0 || busy,
                loading: busy,
                onPress: () => void handleCreateChannel(),
              }
            : undefined
        }
      />
      <ScreenContent>
        <ScrollView
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          className="flex-1"
          contentInsetAdjustmentBehavior="automatic"
          contentContainerClassName="gap-4 px-4 pt-2"
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 20 }}
        >
          <View className="flex-row rounded-full bg-grouped-card p-1">
            <Pressable
              accessibilityRole="button"
              onPress={() => setMode("dm")}
              className={
                mode === "dm"
                  ? "flex-1 items-center rounded-full bg-card py-2"
                  : "flex-1 items-center rounded-full py-2"
              }
            >
              <Text
                className={
                  mode === "dm"
                    ? "text-[13px] font-t3-bold text-foreground"
                    : "text-[13px] font-t3-medium text-foreground-muted"
                }
              >
                {gt`Chat with assistant`}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => setMode("channel")}
              className={
                mode === "channel"
                  ? "flex-1 items-center rounded-full bg-card py-2"
                  : "flex-1 items-center rounded-full py-2"
              }
            >
              <Text
                className={
                  mode === "channel"
                    ? "text-[13px] font-t3-bold text-foreground"
                    : "text-[13px] font-t3-medium text-foreground-muted"
                }
              >
                {gt`Create channel`}
              </Text>
            </Pressable>
          </View>

          {error ? <ErrorBanner message={error} /> : null}

          {mode === "channel" ? (
            <View className="gap-1.5">
              <Text className="px-1 text-[12px] font-t3-bold text-foreground-tertiary">
                {gt`Channel name`}
              </Text>
              <TextInput
                value={channelName}
                onChangeText={setChannelName}
                placeholder={gt`e.g. Frontend team`}
                placeholderTextColor={colors["--color-placeholder"]}
                autoFocus
                className="rounded-[14px] border border-border bg-grouped-card px-3.5 py-3 text-[15px] text-foreground"
              />
            </View>
          ) : null}

          {assistants.length === 0 ? (
            <EmptyState
              title={gt`No assistants available`}
              detail={gt`Connect to a Trima server with Space assistants configured.`}
              variant="plain"
            />
          ) : (
            <View className="gap-2">
              <Text className="px-1 text-[12px] font-t3-bold text-foreground-tertiary">
                {mode === "channel"
                  ? gt`Members (leave empty for all local assistants)`
                  : gt`Local assistants`}
              </Text>
              {localAssistants.map((assistant) =>
                renderAssistantOption(assistant, mode === "channel"),
              )}

              {hasRemotePeers ? (
                <View className="gap-2 pt-2">
                  <View className="flex-row items-center justify-between px-1">
                    <Text className="text-[12px] font-t3-bold text-foreground-tertiary">
                      {gt`Linked machines`}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void handleRefreshPeers()}
                      disabled={refreshingPeers}
                      className="flex-row items-center gap-1 active:opacity-70"
                    >
                      {refreshingPeers ? (
                        <AppActivityIndicator size="small" />
                      ) : (
                        <SymbolView
                          name="arrow.clockwise"
                          size={12}
                          tintColor={colors["--color-primary"]}
                        />
                      )}
                      <Text className="text-[12px] font-t3-medium text-primary">{gt`Refresh`}</Text>
                    </Pressable>
                  </View>
                  {remoteAssistants.map((assistant) =>
                    renderAssistantOption(assistant, mode === "channel"),
                  )}
                </View>
              ) : null}
            </View>
          )}
        </ScrollView>
      </ScreenContent>
    </View>
  );
}
