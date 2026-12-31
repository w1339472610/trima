import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { launchImageLibraryAsync } from "expo-image-picker";
import { useIsFocused } from "@react-navigation/native";
import { AvatarMotion } from "./PreviewEyes";
import { mobileStyleGroupOf } from "./BotAvatarStyles";
import type { StaticScreenProps } from "@react-navigation/native";
import type { BotAvatarEyes, BotRoutine } from "@t3tools/contracts";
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
import { ALL_MOBILE_BOT_SHAPES, resolveBotLook, BLOUB_PALETTE } from "./botLook";
import { formatSpaceRelativeTime } from "./spaceModel";
import { useBotSpace } from "./useBotSpace";

export type SettingsSpaceAssistantParams = {
  readonly assistantId: string;
};

const QUICK_EYES: readonly BotAvatarEyes[] = [
  "trima",
  "dots",
  "glossy",
  "happy",
  "wink",
  "calm",
  "side",
  "googly",
  "bigsmall",
  "starry",
  "cool",
  "sleepy",
];

async function readAvatarImage() {
  const result = await launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: true,
    aspect: [1, 1],
  });
  if (result.canceled) return;
  const asset = result.assets[0];
  if (!asset) return;
  const edge = Math.min(asset.width, asset.height);
  const image = await ImageManipulator.manipulate(asset.uri)
    .crop({
      originX: Math.floor((asset.width - edge) / 2),
      originY: Math.floor((asset.height - edge) / 2),
      width: edge,
      height: edge,
    })
    .resize({ width: 192, height: 192 })
    .renderAsync();
  const { base64 } = await image.saveAsync({
    format: SaveFormat.JPEG,
    compress: 0.82,
    base64: true,
  });
  return base64 ?? "";
}

export function SettingsSpaceAssistantRouteScreen({
  route,
}: StaticScreenProps<SettingsSpaceAssistantParams>) {
  const gt = useGT();
  const focused = useIsFocused();
  const [group, setGroup] = useState<string>();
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

  const look = resolveBotLook(assistant.id, assistant.avatarInk, assistant.avatarShape);
  const groups = [
    ["classic", gt`Classic`],
    ["keycap", gt`Soft gel`],
    ["pop", gt`Blocks`],
    ["sticker", gt`Stickers`],
    ["pixel", gt`Pixel`],
  ] as const;
  const currentGroup =
    group ?? groups.find(([id]) => id === mobileStyleGroupOf(look.variant))?.[0] ?? "classic";
  const shapes = ALL_MOBILE_BOT_SHAPES.filter(
    (shape) => mobileStyleGroupOf(shape) === currentGroup,
  );
  const saveGraphic = (patch: Partial<typeof assistant>) =>
    savePatch({ ...patch, avatarImage: "", avatarEmoji: "" });
  const pickImage = async () => {
    try {
      const base64 = await readAvatarImage();
      if (base64 === undefined) return;
      if (base64.length === 0) {
        setError(gt`Unable to read the image. Choose another image.`);
        return;
      }
      if (base64.length > 99970) {
        setError(gt`Image too large. Choose another image.`);
        return;
      }
      await savePatch({ avatarImage: `data:image/jpeg;base64,${base64}`, avatarEmoji: "" });
    } catch {
      setError(gt`Unable to read the image. Choose another image.`);
    }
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
          <AvatarMotion.Provider value={focused}>
            <BotFaceIcon
              image={assistant.avatarImage}
              emoji={assistant.avatarEmoji}
              seed={assistant.id}
              shape={assistant.avatarShape}
              color={assistant.avatarInk}
              eyes={assistant.avatarEyes}
              size={76}
            />
          </AvatarMotion.Provider>
          <View className="flex-row gap-2">
            {[gt`Graphic`, gt`Custom image`].map((label, i) => (
              <Pressable
                key={label}
                accessibilityRole="button"
                accessibilityState={{
                  selected: i === 1 ? !!assistant.avatarImage : !assistant.avatarImage,
                }}
                className={
                  (i === 1 ? !!assistant.avatarImage : !assistant.avatarImage)
                    ? "rounded-xl bg-primary/15 px-4 py-2"
                    : "rounded-xl bg-grouped-card px-4 py-2"
                }
                onPress={() => {
                  if (i === 1) void pickImage();
                  else if (assistant.avatarImage || assistant.avatarEmoji) void saveGraphic({});
                }}
              >
                <Text className="text-foreground">{label}</Text>
              </Pressable>
            ))}
          </View>
          {!assistant.avatarImage && (
            <>
              <HorizontalScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerClassName="gap-2 px-2"
              >
                {BLOUB_PALETTE.map((ink) => {
                  const selected = look.ink === ink;
                  return (
                    <Pressable
                      key={ink}
                      accessibilityRole="button"
                      onPress={() => {
                        void Haptics.selectionAsync();
                        void saveGraphic({ avatarInk: ink });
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

              <View className="flex-row flex-wrap justify-center gap-1">
                {groups.map(([id, label]) => (
                  <Pressable
                    key={id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: currentGroup === id }}
                    onPress={() => setGroup(id)}
                    className={
                      id === currentGroup
                        ? "rounded-lg bg-primary/15 px-2 py-2"
                        : "rounded-lg px-2 py-2"
                    }
                  >
                    <Text className="text-foreground">{label}</Text>
                  </Pressable>
                ))}
              </View>
              <HorizontalScrollView
                key={currentGroup}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerClassName="gap-2 px-2"
              >
                {shapes.map((shape) => {
                  const selected = look.variant === shape;
                  return (
                    <Pressable
                      key={shape}
                      accessibilityRole="button"
                      onPress={() => {
                        void Haptics.selectionAsync();
                        void saveGraphic({ avatarShape: shape });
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
                  const selected =
                    (assistant.avatarEyes ?? (look.variant === "trima" ? "trima" : "dots")) ===
                    eyes;
                  return (
                    <Pressable
                      key={eyes}
                      accessibilityRole="button"
                      onPress={() => {
                        void Haptics.selectionAsync();
                        void saveGraphic({ avatarEyes: eyes });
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
                        size={32}
                      />
                    </Pressable>
                  );
                })}
              </HorizontalScrollView>
            </>
          )}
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
