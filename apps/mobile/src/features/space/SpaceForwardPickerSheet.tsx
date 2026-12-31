import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import type { BotParticipantId, EnvironmentId } from "@t3tools/contracts";
import * as Haptics from "expo-haptics";
import { part, plural, useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { uuidv4 } from "../../lib/uuid";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { BotFaceIcon, SpaceRoomAvatarView } from "./BotFaceIcon";
import {
  buildSpaceAssistantLookup,
  deriveSpaceRooms,
  type SpaceResolvedAssistant,
} from "./spaceModel";
import { useBotSpace } from "./useBotSpace";

export type SpaceForwardPickerParams = {
  readonly environmentId: string;
  readonly channelId: string;
  readonly threadRootSeq?: number;
  readonly messageSeqs: readonly number[];
};

type ForwardMode = "new_topic" | "channel" | "temp_channel";

export function SpaceForwardPickerSheet({ route }: StaticScreenProps<SpaceForwardPickerParams>) {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { colors } = useControlTheme();
  const selectDetail = useSelectWorkspaceDetail();

  const environmentId = route.params.environmentId as EnvironmentId;
  const { channelId, threadRootSeq, messageSeqs } = route.params;
  const space = useBotSpace(environmentId);

  const [mode, setMode] = useState<ForwardMode>("new_topic");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [targetChannelId, setTargetChannelId] = useState<string | null>(null);
  const [selectedMembers, setSelectedMembers] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rooms = space.snapshot
    ? (() => {
        const shelves = deriveSpaceRooms(space.snapshot);
        return [...shelves.active, ...shelves.all];
      })()
    : [];
  const assistants: readonly SpaceResolvedAssistant[] = space.snapshot
    ? [...buildSpaceAssistantLookup(space.snapshot).values()]
    : [];

  const count = messageSeqs.length;
  const canConfirm =
    !busy &&
    count > 0 &&
    (mode === "new_topic" ||
      (mode === "channel" && targetChannelId !== null) ||
      (mode === "temp_channel" && selectedMembers.size > 0));

  const toggleMember = (id: string) => {
    void Haptics.selectionAsync();
    setSelectedMembers((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirm = async () => {
    if (!canConfirm) return;
    setBusy(true);
    setError(null);
    const clientRef = uuidv4();
    const sortedSeqs = [...messageSeqs].sort((a, b) => a - b);
    const trimmedTitle = title.trim();
    const trimmedNote = note.trim();

    const err = await space.command({
      type: "forwardMessages",
      mode,
      sourceChannelId: channelId,
      ...(threadRootSeq !== undefined ? { sourceThread: threadRootSeq } : {}),
      messageSeqs: sortedSeqs,
      ...(mode === "channel" && targetChannelId ? { targetChannelId } : {}),
      ...(mode !== "channel" && trimmedTitle ? { title: trimmedTitle } : {}),
      ...(mode === "temp_channel" ? { memberIds: [...selectedMembers] as BotParticipantId[] } : {}),
      ...(trimmedNote ? { note: trimmedNote } : {}),
      clientRef,
    });
    setBusy(false);
    if (err !== null) {
      setError(err);
      return;
    }

    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (mode === "channel" && targetChannelId) {
      selectDetail({
        name: "SpaceRoom",
        params: {
          environmentId: String(environmentId),
          channelId: targetChannelId,
        },
      });
      return;
    }
    navigation.dispatch(StackActions.pop(1));
  };

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <SheetHeader
        title={gt`Forward ${{
          summary: gt`${plural(
            { count },
            {
              one: part`${{ count }} message`,
              other: part`${{ count }} messages`,
            },
          )}`,
        }}`}
        onClose={() => navigation.goBack()}
        confirm={{
          label: gt`Forward`,
          disabled: !canConfirm,
          loading: busy,
          onPress: () => void handleConfirm(),
        }}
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
                { key: "new_topic", label: gt`New topic` },
                { key: "channel", label: gt`To room` },
                { key: "temp_channel", label: gt`Temp group` },
              ] as const
            ).map((tab) => {
              const active = mode === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  accessibilityRole="button"
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setMode(tab.key);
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

          {mode === "new_topic" ? (
            <View className="gap-2 rounded-[16px] bg-primary/10 px-3.5 py-3">
              <View className="flex-row items-center gap-1.5">
                <SymbolView name="bolt.circle" size={15} tintColor={colors["--color-primary"]} />
                <Text className="text-[13px] font-t3-bold text-primary">
                  {gt`Branch into a clean topic`}
                </Text>
              </View>
              <Text className="text-[12px] leading-[18px] text-foreground-secondary">
                {gt`Bundles the selected history into a new topic in this room. Mentioning the original assistant reuses its session context automatically.`}
              </Text>
            </View>
          ) : null}

          {mode !== "channel" ? (
            <View className="gap-1.5">
              <Text className="px-1 text-[12px] font-t3-bold text-foreground-tertiary">
                {mode === "new_topic" ? gt`Topic title (optional)` : gt`Group title (optional)`}
              </Text>
              <TextInput
                value={title}
                onChangeText={setTitle}
                placeholder={
                  mode === "new_topic" ? gt`Auto-generated if left blank` : gt`Temporary discussion`
                }
                placeholderTextColor={colors["--color-placeholder"]}
                className="rounded-[14px] border border-border bg-grouped-card px-3.5 py-2.5 text-[14.5px] text-foreground"
              />
            </View>
          ) : null}

          <View className="gap-1.5">
            <Text className="px-1 text-[12px] font-t3-bold text-foreground-tertiary">
              {gt`Add a message (optional)`}
            </Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder={gt`Say something or @mention an assistant…`}
              placeholderTextColor={colors["--color-placeholder"]}
              multiline
              className="min-h-[64px] rounded-[14px] border border-border bg-grouped-card px-3.5 py-2.5 text-[14.5px] text-foreground"
            />
          </View>

          {mode === "channel" ? (
            <View className="gap-2">
              <Text className="px-1 text-[12px] font-t3-bold text-foreground-tertiary">
                {gt`Destination`}
              </Text>
              {rooms.map((room) => {
                const selected = targetChannelId === room.id;
                return (
                  <Pressable
                    key={room.id}
                    accessibilityRole="button"
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setTargetChannelId(room.id);
                    }}
                    className={
                      selected
                        ? "flex-row items-center gap-3 rounded-[15px] border border-primary/40 bg-primary/10 px-3.5 py-2.5"
                        : "flex-row items-center gap-3 rounded-[15px] bg-grouped-card px-3.5 py-2.5 active:opacity-80"
                    }
                  >
                    <SpaceRoomAvatarView avatar={room.avatar} size={34} />
                    <View className="min-w-0 flex-1">
                      <Text className="text-[14px] font-t3-bold text-foreground" numberOfLines={1}>
                        {room.title}
                      </Text>
                      {room.preview ? (
                        <Text className="text-[12px] text-foreground-muted" numberOfLines={1}>
                          {room.preview}
                        </Text>
                      ) : null}
                    </View>
                    {selected ? (
                      <SymbolView
                        name="checkmark.circle.fill"
                        size={18}
                        tintColor={colors["--color-primary"]}
                      />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {mode === "temp_channel" ? (
            <View className="gap-2">
              <Text className="px-1 text-[12px] font-t3-bold text-foreground-tertiary">
                {gt`Invite assistants`}
              </Text>
              {assistants.map((assistant) => {
                const checked = selectedMembers.has(assistant.id);
                return (
                  <Pressable
                    key={assistant.id}
                    accessibilityRole="button"
                    onPress={() => toggleMember(assistant.id)}
                    className={
                      checked
                        ? "flex-row items-center gap-3 rounded-[15px] border border-primary/40 bg-primary/10 px-3.5 py-2.5"
                        : "flex-row items-center gap-3 rounded-[15px] bg-grouped-card px-3.5 py-2.5 active:opacity-80"
                    }
                  >
                    <BotFaceIcon
                      seed={assistant.id}
                      shape={assistant.avatarShape}
                      color={assistant.avatarInk}
                      eyes={assistant.avatarEyes}
                      image={assistant.avatarImage}
                      emoji={assistant.avatarEmoji}
                      size={32}
                    />
                    <View className="min-w-0 flex-1">
                      <Text className="text-[14px] font-t3-bold text-foreground" numberOfLines={1}>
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
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </ScrollView>
      </ScreenContent>
    </View>
  );
}
