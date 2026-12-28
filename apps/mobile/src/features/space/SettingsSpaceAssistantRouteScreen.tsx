import type { StaticScreenProps } from "@react-navigation/native";
import type { BotAvatarEyes, BotAvatarShape, BotRoutine } from "@t3tools/contracts";
import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Pressable, ScrollView as HorizontalScrollView, TextInput, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { EmptyState } from "../../components/ui/EmptyState";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { SettingsRow } from "../settings/components/SettingsRow";
import { SettingsScreen } from "../settings/components/SettingsScreen";
import { SettingsSection } from "../settings/components/SettingsSection";
import { SettingsSwitchRow } from "../settings/components/SettingsSwitchRow";
import { BotFaceIcon } from "./BotFaceIcon";
import { BLOUB_PALETTE } from "./botLook";
import { formatSpaceRelativeTime } from "./spaceModel";
import { useBotSpace } from "./useBotSpace";

export type SettingsSpaceAssistantParams = {
  readonly assistantId: string;
};

const QUICK_SHAPES: readonly BotAvatarShape[] = [
  "blob",
  "squircle",
  "cat",
  "ghost",
  "bot",
  "star",
  "pop-sq",
  "keycap-cloud",
  "snack-onigiri",
  "pixel-cat",
];

const QUICK_EYES: readonly BotAvatarEyes[] = ["dots", "happy", "starry", "cool", "wink", "sleepy"];

export function SettingsSpaceAssistantRouteScreen({
  route,
}: StaticScreenProps<SettingsSpaceAssistantParams>) {
  const gt = useGT();
  const { colors } = useControlTheme();
  const space = useBotSpace();
  const { assistantId } = route.params;

  const assistant = space.snapshot?.assistants.find((item) => item.id === assistantId) ?? null;
  const history = space.snapshot?.memoryHistory?.[assistantId] ?? [];
  const routines = (space.snapshot?.routines ?? []).filter(
    (item) => item.assistantId === assistantId,
  );
  const feishu = space.snapshot?.feishuByAssistant?.[assistantId];

  const [personaDraft, setPersonaDraft] = useState<{
    readonly assistantId: string;
    readonly name?: string;
    readonly tagline?: string;
    readonly job?: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [tidying, setTidying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!assistant) {
    return (
      <SettingsScreen title={gt`Assistant`}>
        <View className="px-6 py-12">
          <EmptyState
            title={gt`Assistant not found`}
            detail={gt`This assistant may have been removed on the server.`}
            variant="plain"
          />
        </View>
      </SettingsScreen>
    );
  }

  const activeDraft = personaDraft?.assistantId === assistant.id ? personaDraft : null;
  const nameDraft = activeDraft?.name ?? assistant.name;
  const taglineDraft = activeDraft?.tagline ?? assistant.tagline;
  const jobDraft = activeDraft?.job ?? assistant.job;

  const updateDraft = (patch: { name?: string; tagline?: string; job?: string }) => {
    setPersonaDraft((current) => ({
      ...(current?.assistantId === assistant.id ? current : { assistantId: assistant.id }),
      ...patch,
    }));
  };

  const isDirty =
    nameDraft.trim() !== assistant.name ||
    taglineDraft.trim() !== assistant.tagline ||
    jobDraft.trim() !== assistant.job;

  const savePatch = async (patch: Partial<typeof assistant>) => {
    setError(null);
    const err = await space.command({
      type: "saveAssistant",
      assistant: { ...assistant, ...patch },
    });
    if (err !== null) setError(err);
  };

  const handleSavePersona = async () => {
    const trimmedName = nameDraft.trim();
    if (!trimmedName || saving) return;
    setSaving(true);
    setError(null);
    const err = await space.command({
      type: "saveAssistant",
      assistant: {
        ...assistant,
        name: trimmedName,
        tagline: taglineDraft.trim(),
        job: jobDraft.trim(),
      },
    });
    setSaving(false);
    if (err !== null) {
      setError(err);
      return;
    }
    setPersonaDraft(null);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handleUndoMemory = async (historyId: string) => {
    setError(null);
    void Haptics.selectionAsync();
    const err = await space.command({
      type: "undoMemoryChange",
      assistantId: assistant.id,
      historyId,
    });
    if (err !== null) setError(err);
  };

  const handleTidyAssistantMemory = async () => {
    if (tidying) return;
    setTidying(true);
    setError(null);
    const err = await space.command({
      type: "tidyMemory",
      assistantId: assistant.id,
    });
    setTidying(false);
    if (err !== null) setError(err);
  };

  const toggleRoutine = async (routine: BotRoutine, enabled: boolean) => {
    setError(null);
    const err = await space.command({
      type: "saveRoutine",
      routine: { ...routine, enabled },
    });
    if (err !== null) setError(err);
  };

  const runRoutineNow = async (id: string) => {
    setError(null);
    void Haptics.selectionAsync();
    const err = await space.command({ type: "runRoutineNow", id });
    if (err !== null) setError(err);
  };

  return (
    <SettingsScreen title={assistant.name}>
      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 36 }}>
        {error ? (
          <View className="px-4 pb-3">
            <ErrorBanner message={error} />
          </View>
        ) : null}

        <View className="items-center gap-3 px-4 pb-4 pt-2">
          <BotFaceIcon
            seed={assistant.id}
            shape={assistant.avatarShape}
            color={assistant.avatarInk}
            eyes={assistant.avatarEyes}
            size={68}
          />
          <HorizontalScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="gap-2 px-2"
          >
            {BLOUB_PALETTE.map((ink) => {
              const selected = assistant.avatarInk === ink;
              return (
                <Pressable
                  key={ink}
                  accessibilityRole="button"
                  onPress={() => {
                    void Haptics.selectionAsync();
                    void savePatch({ avatarInk: ink });
                  }}
                  className="h-7 w-7 items-center justify-center rounded-full"
                  style={{
                    backgroundColor: ink,
                    borderWidth: selected ? 2.5 : 0,
                    borderColor: colors["--color-foreground"],
                  }}
                />
              );
            })}
          </HorizontalScrollView>

          <HorizontalScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="gap-2 px-2"
          >
            {QUICK_SHAPES.map((shape) => {
              const selected = (assistant.avatarShape ?? "blob") === shape;
              return (
                <Pressable
                  key={shape}
                  accessibilityRole="button"
                  onPress={() => {
                    void Haptics.selectionAsync();
                    void savePatch({ avatarShape: shape });
                  }}
                  className={
                    selected
                      ? "rounded-[12px] border border-primary bg-primary/15 p-1.5"
                      : "rounded-[12px] bg-grouped-card p-1.5"
                  }
                >
                  <BotFaceIcon
                    seed={assistant.id}
                    shape={shape}
                    color={assistant.avatarInk}
                    eyes={assistant.avatarEyes}
                    size={26}
                  />
                </Pressable>
              );
            })}
          </HorizontalScrollView>

          <HorizontalScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="gap-1.5 px-2"
          >
            {QUICK_EYES.map((eyes) => {
              const selected = (assistant.avatarEyes ?? "dots") === eyes;
              return (
                <Pressable
                  key={eyes}
                  accessibilityRole="button"
                  onPress={() => {
                    void Haptics.selectionAsync();
                    void savePatch({ avatarEyes: eyes });
                  }}
                  className={
                    selected
                      ? "rounded-full border border-primary bg-primary/15 p-1.5"
                      : "rounded-full bg-grouped-card p-1.5"
                  }
                >
                  <BotFaceIcon
                    seed={assistant.id}
                    shape={assistant.avatarShape}
                    color={assistant.avatarInk}
                    eyes={eyes}
                    size={22}
                  />
                </Pressable>
              );
            })}
          </HorizontalScrollView>
        </View>

        <SettingsSection title={gt`Persona`}>
          <View className="gap-3 px-4 py-3">
            <View className="gap-1">
              <Text className="text-[12px] font-t3-medium text-foreground-tertiary">
                {gt`Name`}
              </Text>
              <TextInput
                value={nameDraft}
                onChangeText={(name) => updateDraft({ name })}
                className="rounded-[12px] border border-border bg-screen px-3 py-2 text-[14.5px] text-foreground"
              />
            </View>
            <View className="gap-1">
              <Text className="text-[12px] font-t3-medium text-foreground-tertiary">
                {gt`Tagline`}
              </Text>
              <TextInput
                value={taglineDraft}
                onChangeText={(tagline) => updateDraft({ tagline })}
                placeholder={gt`Short one-line description`}
                placeholderTextColor={colors["--color-placeholder"]}
                className="rounded-[12px] border border-border bg-screen px-3 py-2 text-[14.5px] text-foreground"
              />
            </View>
            <View className="gap-1">
              <Text className="text-[12px] font-t3-medium text-foreground-tertiary">
                {gt`Role & instructions`}
              </Text>
              <TextInput
                value={jobDraft}
                onChangeText={(job) => updateDraft({ job })}
                multiline
                placeholder={gt`Who this assistant is and how it works…`}
                placeholderTextColor={colors["--color-placeholder"]}
                className="min-h-[84px] rounded-[12px] border border-border bg-screen px-3 py-2 text-[14px] text-foreground"
              />
            </View>
            {isDirty ? (
              <Pressable
                accessibilityRole="button"
                disabled={saving || nameDraft.trim().length === 0}
                onPress={() => void handleSavePersona()}
                className="items-center rounded-full bg-primary py-2.5 active:opacity-80"
              >
                <Text className="text-[13.5px] font-t3-bold text-primary-foreground">
                  {saving ? gt`Saving…` : gt`Save changes`}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </SettingsSection>

        <SettingsSection title={gt`Capabilities`}>
          <SettingsSwitchRow
            label={gt`Task dispatch`}
            subtitle={gt`Allow handing work to other assistants in Space`}
            value={assistant.canDispatch}
            onValueChange={(canDispatch) => void savePatch({ canDispatch })}
          />
          <SettingsSwitchRow
            label={gt`Cross-session memory`}
            subtitle={gt`Remember facts and preferences across threads`}
            value={assistant.memoryEnabled !== false}
            onValueChange={(memoryEnabled) => void savePatch({ memoryEnabled })}
          />
          <SettingsRow
            icon="brain"
            label={tidying ? gt`Tidying memory…` : gt`Tidy memory now`}
            onPress={() => void handleTidyAssistantMemory()}
          />
        </SettingsSection>

        {history.length > 0 ? (
          <SettingsSection title={gt`Recent memory changes`}>
            {history.slice(0, 8).map((entry) => (
              <View
                key={entry.id}
                className="flex-row items-center justify-between gap-3 px-4 py-3"
              >
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text className="text-[13.5px] text-foreground" numberOfLines={2}>
                    {entry.summary}
                  </Text>
                  <Text className="text-[11.5px] text-foreground-tertiary">
                    {formatSpaceRelativeTime(Date.parse(entry.at))}
                  </Text>
                </View>
                {entry.undoneAt ? (
                  <Text className="text-[12px] text-foreground-tertiary">{gt`Undone`}</Text>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void handleUndoMemory(entry.id)}
                    className="rounded-full bg-primary/15 px-3 py-1 active:opacity-75"
                  >
                    <Text className="text-[12px] font-t3-bold text-primary">{gt`Undo`}</Text>
                  </Pressable>
                )}
              </View>
            ))}
          </SettingsSection>
        ) : null}

        {routines.length > 0 ? (
          <SettingsSection title={gt`Routines`}>
            {routines.map((routine) => (
              <View key={routine.id} className="gap-1 px-4 py-3">
                <View className="flex-row items-center justify-between gap-2">
                  <Text className="flex-1 text-[14.5px] font-t3-bold text-foreground">
                    {routine.name}
                  </Text>
                  <View className="flex-row items-center gap-2">
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void runRoutineNow(routine.id)}
                      className="flex-row items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 active:opacity-75"
                    >
                      <SymbolView name="play" size={11} tintColor={colors["--color-primary"]} />
                      <Text className="text-[11.5px] font-t3-bold text-primary">{gt`Run now`}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void toggleRoutine(routine, !routine.enabled)}
                      className="rounded-full bg-grouped-card px-2.5 py-1 active:opacity-75"
                    >
                      <Text className="text-[11.5px] text-foreground-secondary">
                        {routine.enabled ? gt`Enabled` : gt`Paused`}
                      </Text>
                    </Pressable>
                  </View>
                </View>
                <Text className="text-[12px] text-foreground-muted" numberOfLines={2}>
                  {routine.prompt}
                </Text>
              </View>
            ))}
          </SettingsSection>
        ) : null}

        {feishu?.configured ? (
          <SettingsSection title={gt`Feishu bot`}>
            <View className="flex-row items-center justify-between px-4 py-3">
              <View className="gap-0.5">
                <Text className="text-[14px] font-t3-bold text-foreground">
                  {feishu.appId ?? gt`Feishu`}
                </Text>
                <Text className="text-[12px] text-foreground-muted">{feishu.status}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  void space.command({ type: "feishuReconnect", assistantId: assistant.id })
                }
                className="rounded-full bg-grouped-card px-3 py-1.5 active:opacity-75"
              >
                <Text className="text-[12px] font-t3-medium text-foreground">{gt`Reconnect`}</Text>
              </Pressable>
            </View>
          </SettingsSection>
        ) : null}
      </ScrollView>
    </SettingsScreen>
  );
}
