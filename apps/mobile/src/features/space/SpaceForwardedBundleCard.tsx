import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import type { BotForwardedBundle, BotSnapshot, EnvironmentId } from "@t3tools/contracts";
import * as Haptics from "expo-haptics";
import { part, plural, useGT } from "gt-react-native";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { EmptyState } from "../../components/ui/EmptyState";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { SelectableMarkdownText } from "../../native/SelectableMarkdownText";
import { useMarkdownPreviewStyles } from "../files/FileMarkdownPreview";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import { BotFaceIcon } from "./BotFaceIcon";
import {
  buildSpaceAssistantLookup,
  formatSpaceRelativeTime,
  resolveChannelKind,
  type SpaceResolvedAssistant,
} from "./spaceModel";
import { useBotSpace } from "./useBotSpace";

const AUTO_BUNDLE_TITLE_RE = /^来自「(.+)」的聊天记录$/;

function cleanPreviewLine(raw: string): string {
  return raw
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}\s+|[-*+]\s+|>\s+)/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveBundleTitleParts(
  snapshot: BotSnapshot | null,
  bundle: BotForwardedBundle,
  topicLabel: string,
  chatHistoryLabel: string,
): { readonly heading: string; readonly origin: string } {
  const matched = AUTO_BUNDLE_TITLE_RE.exec(bundle.title);
  const heading = matched?.[1]?.trim() || bundle.title;
  const sourceChannel = snapshot?.channels.find((ch) => ch.id === bundle.sourceChannelId);
  const sourceName = sourceChannel
    ? resolveChannelKind(sourceChannel) === "channel"
      ? `#${sourceChannel.name}`
      : sourceChannel.name
    : "";
  const originParts: string[] = [];
  if (sourceName) originParts.push(sourceName);
  originParts.push(bundle.sourceThread !== undefined ? topicLabel : chatHistoryLabel);
  return { heading, origin: originParts.join(" · ") };
}

function uniqueParticipantIds(bundle: BotForwardedBundle): readonly string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const item of bundle.items) {
    if (!item.by || seen.has(item.by)) continue;
    seen.add(item.by);
    ids.push(item.by);
  }
  return ids;
}

export function SpaceForwardedBundleCard(props: {
  readonly environmentId: EnvironmentId;
  readonly channelId: string;
  readonly seq: number;
  readonly bundle: BotForwardedBundle;
  readonly snapshot: BotSnapshot | null;
  readonly assistantById: ReadonlyMap<string, SpaceResolvedAssistant>;
  readonly disabled?: boolean;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const { colors } = useControlTheme();

  const { heading, origin } = resolveBundleTitleParts(
    props.snapshot,
    props.bundle,
    props.bundle.kind === "fork" ? gt`Forked topic` : gt`Topic transcript`,
    gt`Chat transcript`,
  );
  const participantIds = uniqueParticipantIds(props.bundle);
  const previewItems = props.bundle.items.slice(0, 3);
  const count = props.bundle.items.length;

  return (
    <Pressable
      accessibilityRole="button"
      disabled={props.disabled}
      onPress={() => {
        void Haptics.selectionAsync();
        navigation.dispatch(
          StackActions.push("SpaceForwardedBundle", {
            environmentId: String(props.environmentId),
            channelId: props.channelId,
            seq: props.seq,
          }),
        );
      }}
      className="max-w-[300px] overflow-hidden rounded-[16px] border border-border bg-card active:opacity-85"
    >
      <View className="flex-row items-start justify-between gap-2.5 px-3.5 pb-2 pt-3">
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-[14px] font-t3-bold text-foreground" numberOfLines={1}>
            {heading}
          </Text>
          <Text className="text-[11px] text-foreground-tertiary" numberOfLines={1}>
            {origin}
          </Text>
        </View>
        {participantIds.length > 0 ? (
          <View className="flex-row items-center pt-0.5">
            {participantIds.slice(0, 3).map((id, index) => {
              const assistant = props.assistantById.get(id);
              return (
                <View
                  key={id}
                  className="rounded-full border border-card"
                  style={index > 0 ? { marginLeft: -5 } : undefined}
                >
                  <BotFaceIcon
                    seed={id}
                    shape={id === "user" ? "orb" : (assistant?.avatarShape ?? null)}
                    color={id === "user" ? "#6366f1" : (assistant?.avatarInk ?? null)}
                    eyes={id === "user" ? "happy" : (assistant?.avatarEyes ?? null)}
                    image={id === "user" ? null : assistant?.avatarImage}
                    emoji={id === "user" ? null : assistant?.avatarEmoji}
                    size={18}
                  />
                </View>
              );
            })}
          </View>
        ) : null}
      </View>

      <View className="gap-1 px-3.5 pb-2.5">
        {previewItems.map((line) => {
          const speaker =
            line.by === "user" ? gt`You` : (props.assistantById.get(line.by)?.name ?? line.by);
          const cleaned = cleanPreviewLine(line.text) || gt`(Empty message)`;
          return (
            <Text key={line.seq} className="text-[12.5px] text-foreground-muted" numberOfLines={1}>
              <Text className="font-t3-bold text-foreground-secondary">{`${speaker}: `}</Text>
              {cleaned}
            </Text>
          );
        })}
      </View>

      <View className="flex-row items-center justify-between border-t border-separator bg-grouped-card/50 px-3.5 py-2">
        <Text className="text-[11px] text-foreground-tertiary">
          {gt`${plural(
            { count },
            {
              one: part`${{ count }} message`,
              other: part`${{ count }} messages`,
            },
          )}`}
        </Text>
        {props.bundle.forked ? (
          <View className="flex-row items-center gap-1">
            <SymbolView name="bolt.circle" size={12} tintColor={colors["--color-primary"]} />
            <Text className="text-[11px] font-t3-bold text-primary">{gt`Session reused`}</Text>
          </View>
        ) : (
          <View className="flex-row items-center gap-0.5">
            <Text className="text-[11px] font-t3-medium text-primary">{gt`View details`}</Text>
            <SymbolView name="chevron.right" size={10} tintColor={colors["--color-primary"]} />
          </View>
        )}
      </View>
    </Pressable>
  );
}

export type SpaceForwardedBundleParams = {
  readonly environmentId: string;
  readonly channelId: string;
  readonly seq: number;
};

export function SpaceForwardedBundleSheet({
  route,
}: StaticScreenProps<SpaceForwardedBundleParams>) {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const selectDetail = useSelectWorkspaceDetail();
  const markdownStyles = useMarkdownPreviewStyles();

  const environmentId = route.params.environmentId as EnvironmentId;
  const { channelId, seq } = route.params;
  const space = useBotSpace(environmentId);

  const message =
    space.snapshot?.messages.find((item) => item.channelId === channelId && item.seq === seq) ??
    null;
  const bundle = message?.forwardedBundle ?? null;
  const assistantById = space.snapshot
    ? buildSpaceAssistantLookup(space.snapshot)
    : new Map<string, SpaceResolvedAssistant>();

  const titleParts = bundle
    ? resolveBundleTitleParts(space.snapshot, bundle, gt`Topic transcript`, gt`Chat transcript`)
    : { heading: gt`Chat transcript`, origin: "" };

  const jumpToSource = () => {
    if (!bundle) return;
    void Haptics.selectionAsync();
    if (bundle.sourceThread !== undefined) {
      navigation.dispatch(
        StackActions.replace("SpaceTopic", {
          environmentId: String(environmentId),
          channelId: bundle.sourceChannelId,
          rootSeq: bundle.sourceThread,
        }),
      );
      return;
    }
    selectDetail({
      name: "SpaceRoom",
      params: {
        environmentId: String(environmentId),
        channelId: bundle.sourceChannelId,
      },
    });
  };

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <SheetHeader
        title={titleParts.heading}
        subtitle={titleParts.origin || undefined}
        onClose={() => navigation.goBack()}
        actions={
          bundle
            ? [
                {
                  accessibilityLabel: gt`Open source conversation`,
                  icon: "arrow.up.right",
                  onPress: jumpToSource,
                },
              ]
            : undefined
        }
      />
      <ScreenContent>
        {!bundle ? (
          <View className="flex-1 justify-center px-6">
            <EmptyState
              title={gt`Transcript unavailable`}
              detail={gt`This forwarded message could not be found in the current channel snapshot.`}
              variant="plain"
            />
          </View>
        ) : (
          <ScrollView
            nestedScrollEnabled
            className="flex-1"
            contentInsetAdjustmentBehavior="automatic"
            contentContainerClassName="gap-4 px-4 pt-3"
            contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 20 }}
          >
            {bundle.items.map((item) => {
              const isUser = item.by === "user" || item.by === "host";
              const assistant = isUser ? undefined : assistantById.get(item.by);
              const speakerName = isUser ? gt`You` : (assistant?.name ?? item.by);
              const parsedAt = Date.parse(item.createdAt);
              const timeLabel = Number.isFinite(parsedAt) ? formatSpaceRelativeTime(parsedAt) : "";

              return (
                <View key={item.seq} className="flex-row items-start gap-2.5">
                  <View className="pt-0.5">
                    <BotFaceIcon
                      seed={item.by}
                      shape={isUser ? "orb" : (assistant?.avatarShape ?? null)}
                      color={isUser ? "#6366f1" : (assistant?.avatarInk ?? null)}
                      eyes={isUser ? "happy" : (assistant?.avatarEyes ?? null)}
                      image={isUser ? null : assistant?.avatarImage}
                      emoji={isUser ? null : assistant?.avatarEmoji}
                      size={28}
                    />
                  </View>
                  <View className="min-w-0 flex-1 gap-1">
                    <View className="flex-row items-baseline justify-between gap-2">
                      <Text className="text-[13px] font-t3-bold text-foreground-secondary">
                        {speakerName}
                      </Text>
                      {timeLabel ? (
                        <Text className="text-[11px] text-foreground-tertiary">{timeLabel}</Text>
                      ) : null}
                    </View>
                    {item.text.trim().length > 0 ? (
                      <SelectableMarkdownText
                        markdown={item.text}
                        textStyle={markdownStyles.nativeTextStyle}
                      />
                    ) : (
                      <Text className="text-[13px] text-foreground-tertiary">
                        {gt`(Empty message)`}
                      </Text>
                    )}
                  </View>
                </View>
              );
            })}
          </ScrollView>
        )}
      </ScreenContent>
    </View>
  );
}
