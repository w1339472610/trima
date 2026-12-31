import { StackActions, useNavigation } from "@react-navigation/native";
import type {
  BotCommand,
  BotDigestCard,
  BotDigestItemAction,
  BotFileRef,
  BotMessageDeliveryMode,
  BotProcessItem,
  EnvironmentId,
} from "@t3tools/contracts";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { part, plural, useGT } from "gt-react-native";
import { useRef, useState, type ReactNode } from "react";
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
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { EmptyState } from "../../components/ui/EmptyState";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { GlassSurface } from "../../components/ui/GlassSurface";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { copyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import { uuidv4 } from "../../lib/uuid";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { SelectableMarkdownText } from "../../native/SelectableMarkdownText";
import { useMarkdownPreviewStyles } from "../files/FileMarkdownPreview";
import { basename, fileRoutePathSegments } from "../files/filePath";
import { BotFaceIcon } from "./BotFaceIcon";
import { SpaceForwardedBundleCard } from "./SpaceForwardedBundleCard";
import {
  buildSpaceAssistantLookup,
  deriveSpaceMentionTopics,
  formatSpaceRelativeTime,
  formatSpaceWorkStep,
  spaceMentionQueryAtEnd,
  type SpaceMessageItem,
  type SpaceResolvedAssistant,
} from "./spaceModel";
import type { MobileBotSpace } from "./useBotSpace";

function formatDurationCompact(tookMs: number): string {
  const sec = Math.max(1, Math.round(tookMs / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem > 0 ? `${min}m ${rem}s` : `${min}m`;
}

function SpaceProcessFold(props: {
  readonly process: readonly BotProcessItem[];
  readonly working: boolean;
  readonly statusText: string | null;
  readonly tookMs: number | null;
}) {
  const gt = useGT();
  const { colors } = useControlTheme();
  const [expanded, setExpanded] = useState(false);

  if (props.process.length === 0 && !props.statusText) return null;

  const stepCount = props.process.filter((item) => item.kind === "step").length;
  const lastItem = props.process[props.process.length - 1];
  const latestLabel =
    props.statusText ||
    (lastItem?.kind === "step"
      ? formatSpaceWorkStep(lastItem.step)
      : lastItem?.kind === "thought"
        ? lastItem.text.replace(/\s+/g, " ").trim()
        : "");

  const summaryLabel = props.working
    ? latestLabel || gt`Working…`
    : stepCount > 0
      ? gt`${plural(
          { count: stepCount },
          {
            one: part`${{ count: stepCount }} step`,
            other: part`${{ count: stepCount }} steps`,
          },
        )}`
      : gt`Reasoning`;

  return (
    <View className="gap-1.5">
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          if (props.process.length === 0) return;
          void Haptics.selectionAsync();
          setExpanded((open) => !open);
        }}
        className="flex-row items-center gap-1.5 self-start py-0.5 active:opacity-70"
      >
        {props.working ? (
          <View className="h-2 w-2 rounded-full bg-primary" />
        ) : (
          <SymbolView
            name={expanded ? "chevron.down" : "chevron.right"}
            size={11}
            tintColor={colors["--color-foreground-tertiary"]}
          />
        )}
        <Text
          className="max-w-[240px] text-[12px] font-t3-medium text-foreground-muted"
          numberOfLines={1}
        >
          {summaryLabel}
        </Text>
        {!props.working && props.tookMs !== null ? (
          <Text className="text-[11px] text-foreground-tertiary">
            {`· ${formatDurationCompact(props.tookMs)}`}
          </Text>
        ) : null}
      </Pressable>

      {expanded && props.process.length > 0 ? (
        <View className="ml-1.5 gap-1.5 border-l-[1.5px] border-border pl-2.5">
          {(() => {
            const seen = new Map<string, number>();
            return props.process.slice(-14).map((entry) => {
              const sig =
                entry.kind === "step"
                  ? `step:${entry.step.k}:${entry.step.target ?? ""}:${entry.step.driver ?? ""}`
                  : `${entry.kind}:${entry.text.slice(0, 48)}`;
              const occurrence = (seen.get(sig) ?? 0) + 1;
              seen.set(sig, occurrence);
              const stableKey = `${sig}#${occurrence}`;

              if (entry.kind === "step") {
                const label = formatSpaceWorkStep(entry.step);
                return (
                  <View key={stableKey} className="flex-row items-center gap-1.5">
                    <View
                      className={
                        entry.step.failed
                          ? "h-1.5 w-1.5 rounded-full bg-danger-foreground"
                          : entry.active
                            ? "h-1.5 w-1.5 rounded-full bg-primary"
                            : "h-1.5 w-1.5 rounded-full bg-foreground-tertiary"
                      }
                    />
                    <Text
                      className={
                        entry.step.failed
                          ? "flex-1 font-mono text-[11px] text-danger-foreground"
                          : "flex-1 font-mono text-[11px] text-foreground-muted"
                      }
                      numberOfLines={1}
                    >
                      {label}
                    </Text>
                  </View>
                );
              }
              const snippet = entry.text.replace(/\s+/g, " ").trim();
              if (!snippet) return null;
              return (
                <Text
                  key={stableKey}
                  className="text-[11.5px] leading-[16px] text-foreground-tertiary"
                  numberOfLines={2}
                >
                  {snippet}
                </Text>
              );
            });
          })()}
        </View>
      ) : null}
    </View>
  );
}

function SpaceDigestCardView(props: {
  readonly digest: BotDigestCard;
  readonly onActItem: (itemId: string, action: BotDigestItemAction) => void;
  readonly onOpenTarget: (channelId: string, seq?: number) => void;
}) {
  const gt = useGT();
  const { digest } = props;

  return (
    <View className="gap-2.5 rounded-[16px] border border-border bg-card px-3.5 py-3">
      <View className="gap-0.5">
        <Text className="text-[14px] font-t3-bold text-foreground">{digest.title}</Text>
        {digest.summary ? (
          <Text className="text-[12.5px] leading-[18px] text-foreground-muted">
            {digest.summary}
          </Text>
        ) : null}
      </View>

      <View className="gap-2">
        {digest.items.map((entry, idx) => {
          const settled = entry.status === "done" || entry.status === "auto_closed";
          return (
            <View
              key={entry.id ?? `${entry.title}:${idx}`}
              className="gap-1 rounded-[12px] bg-grouped-card px-3 py-2.5"
              style={settled ? { opacity: 0.65 } : undefined}
            >
              <Pressable
                disabled={!entry.channelId}
                onPress={() => {
                  if (entry.channelId) props.onOpenTarget(entry.channelId, entry.seq);
                }}
                className="flex-row items-center justify-between gap-2"
              >
                <Text className="flex-1 text-[13px] font-t3-bold text-foreground" numberOfLines={1}>
                  {entry.title}
                </Text>
                {entry.meta ? (
                  <Text className="text-[11px] font-t3-medium text-warning-foreground">
                    {entry.meta}
                  </Text>
                ) : null}
              </Pressable>
              {entry.detail ? (
                <Text className="text-[12px] text-foreground-muted" numberOfLines={2}>
                  {entry.detail}
                </Text>
              ) : null}
              {entry.id ? (
                <View className="flex-row items-center justify-end gap-2 pt-1">
                  {settled ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        props.onActItem(
                          entry.id!,
                          entry.status === "auto_closed" ? "reopen_auto" : "restore",
                        )
                      }
                      className="rounded-full bg-card px-2.5 py-1 active:opacity-75"
                    >
                      <Text className="text-[11px] font-t3-medium text-primary">{gt`Reopen`}</Text>
                    </Pressable>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => props.onActItem(entry.id!, "done")}
                      className="rounded-full bg-card px-2.5 py-1 active:opacity-75"
                    >
                      <Text className="text-[11px] font-t3-medium text-foreground-secondary">
                        {gt`Settle`}
                      </Text>
                    </Pressable>
                  )}
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

function SpaceMessageRow(props: {
  readonly item: SpaceMessageItem;
  readonly environmentId: EnvironmentId;
  readonly space: MobileBotSpace;
  readonly assistantById: ReadonlyMap<string, SpaceResolvedAssistant>;
  readonly inTopicView: boolean;
  readonly selecting: boolean;
  readonly selected: boolean;
  readonly fallbackThreadId: string | null;
  readonly onToggleSelect: (seq: number) => void;
  readonly onOpenTopic: (channelId: string, rootSeq: number) => void;
  readonly onOpenRoom: (channelId: string) => void;
  readonly onOpenThread: (threadId: string) => void;
  readonly onOpenFile: (file: BotFileRef, threadId: string | null) => void;
  readonly onAnswerChoice: (seq: number, answer: string) => void;
  readonly onResolveAssistantProposal: (
    seq: number,
    action: "confirm" | "cancel" | "reopen",
  ) => void;
  readonly onOpenAssistant: (assistantId: string) => void;
  readonly onStopTurn: (seq: number) => void;
  readonly onSteerTurn: (seq: number) => void;
  readonly onRetryTurn: (seq: number) => void;
  readonly onActDigestItem: (seq: number, itemId: string, action: BotDigestItemAction) => void;
  readonly onToggleReaction: (seq: number, word: string) => void;
  readonly onLongPress: (item: SpaceMessageItem) => void;
}) {
  const gt = useGT();
  const { colors } = useControlTheme();
  const markdownStyles = useMarkdownPreviewStyles();
  const { item } = props;
  const timeLabel = formatSpaceRelativeTime(item.createdAtMs);

  const selectionIndicator = props.selecting ? (
    <View className="pt-1.5 pr-1">
      <SymbolView
        name={props.selected ? "checkmark.circle.fill" : "circle"}
        size={20}
        tintColor={
          props.selected ? colors["--color-primary"] : colors["--color-foreground-tertiary"]
        }
      />
    </View>
  ) : null;

  const quotePill = item.replyTo ? (
    <View className="flex-row items-center gap-1.5 rounded-[10px] bg-grouped-card/80 px-2.5 py-1.5">
      <View className="h-3 w-0.5 rounded-full bg-foreground-tertiary" />
      <Text className="shrink text-[12px] text-foreground-muted" numberOfLines={1}>
        <Text className="font-t3-bold text-foreground-secondary">{`${item.replyTo.senderName}: `}</Text>
        {item.replyTo.excerpt}
      </Text>
    </View>
  ) : null;

  const topicReplyPill =
    !props.inTopicView && item.topic ? (
      <Pressable
        accessibilityRole="button"
        disabled={props.selecting}
        onPress={() => props.onOpenTopic(item.channelId, item.topic!.rootSeq)}
        className="mt-0.5 flex-row items-center gap-2 self-start rounded-full bg-grouped-card py-1.5 pl-2 pr-3 active:opacity-75"
      >
        {item.topic.participants.length > 0 ? (
          <View className="flex-row items-center">
            {item.topic.participants.slice(0, 3).map((face, idx) => (
              <View
                key={face.id}
                className="rounded-full border-[1.5px] border-screen"
                style={idx > 0 ? { marginLeft: -5 } : undefined}
              >
                <BotFaceIcon
                  seed={face.id}
                  shape={face.avatarShape}
                  color={face.avatarInk}
                  eyes={face.avatarEyes}
                  image={face.avatarImage}
                  emoji={face.avatarEmoji}
                  size={17}
                />
              </View>
            ))}
          </View>
        ) : null}
        <Text className="max-w-[200px] text-[12px] font-t3-bold text-foreground" numberOfLines={1}>
          {item.topic.replyCount > 0
            ? gt`${plural(
                { count: item.topic.replyCount },
                {
                  one: part`${{ count: item.topic.replyCount }} reply`,
                  other: part`${{ count: item.topic.replyCount }} replies`,
                },
              )}`
            : item.topic.title}
        </Text>
        {item.topic.forked ? (
          <SymbolView
            name="bolt.circle"
            size={12}
            tintColor={colors["--color-foreground-secondary"]}
          />
        ) : null}
        <SymbolView
          name="chevron.right"
          size={10}
          tintColor={colors["--color-foreground-tertiary"]}
        />
      </Pressable>
    ) : null;

  const reactionsRow =
    item.reactions.length > 0 ? (
      <View className="flex-row flex-wrap gap-1.5 pt-0.5">
        {item.reactions.map((reaction) => (
          <Pressable
            key={reaction.word}
            accessibilityRole="button"
            disabled={props.selecting}
            onPress={() => props.onToggleReaction(item.seq, reaction.word)}
            className="flex-row items-center gap-1 rounded-full border border-border bg-grouped-card px-2.5 py-0.5 active:opacity-75"
          >
            <Text className="text-[12px] text-foreground-secondary">
              {`${reaction.word} ${reaction.who.length}`}
            </Text>
          </Pressable>
        ))}
      </View>
    ) : null;

  if (item.isUser) {
    return (
      <Pressable
        onPress={props.selecting ? () => props.onToggleSelect(item.seq) : undefined}
        onLongPress={() => {
          if (props.selecting) return;
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          props.onLongPress(item);
        }}
        className="flex-row items-start"
      >
        {selectionIndicator}
        <View className="min-w-0 flex-1 items-end gap-1.5">
          {quotePill}
          {item.forwardedBundle ? (
            <SpaceForwardedBundleCard
              environmentId={props.environmentId}
              channelId={item.channelId}
              seq={item.seq}
              bundle={item.forwardedBundle}
              snapshot={props.space.snapshot}
              assistantById={props.assistantById}
              disabled={props.selecting}
            />
          ) : null}
          {item.text.trim().length > 0 ? (
            <View className="max-w-[84%] rounded-[20px] rounded-br-[6px] bg-foreground px-3.5 py-2.5">
              <Text className="text-[14.5px] leading-[21px] text-screen">{item.text}</Text>
            </View>
          ) : null}
          {item.attachments.length > 0 ? (
            <View className="flex-row flex-wrap justify-end gap-1.5">
              {item.attachments.map((att) => (
                <View
                  key={att.id}
                  className="flex-row items-center gap-1.5 rounded-[10px] border border-border bg-grouped-card px-2.5 py-1.5"
                >
                  <SymbolView
                    name="photo"
                    size={13}
                    tintColor={colors["--color-foreground-muted"]}
                  />
                  <Text className="max-w-[160px] text-[12px] text-foreground" numberOfLines={1}>
                    {att.name}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
          {reactionsRow}
          {topicReplyPill}
        </View>
      </Pressable>
    );
  }

  const effectiveThreadId = item.task?.threadId ?? props.fallbackThreadId;

  return (
    <Pressable
      onPress={props.selecting ? () => props.onToggleSelect(item.seq) : undefined}
      onLongPress={() => {
        if (props.selecting) return;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        props.onLongPress(item);
      }}
      className="flex-row items-start gap-2.5"
    >
      {selectionIndicator}
      <View className="pt-0.5">
        <BotFaceIcon
          seed={item.senderId}
          shape={item.senderShape}
          color={item.senderColor}
          eyes={item.senderEyes}
          image={item.senderImage}
          emoji={item.senderEmoji}
          size={30}
        />
      </View>

      <View className="min-w-0 flex-1 gap-1.5">
        <View className="flex-row items-center justify-between gap-2">
          <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
            <Text
              className="shrink text-[12.5px] font-t3-bold text-foreground-secondary"
              numberOfLines={1}
            >
              {item.senderName}
            </Text>
            {item.senderDeparted ? (
              <View className="rounded-[5px] bg-grouped-card px-1.5 py-0.5">
                <Text className="text-[10px] font-t3-medium text-foreground-tertiary">
                  {gt({ context: "short badge for offboarded assistant" })`Departed`}
                </Text>
              </View>
            ) : null}
            {item.senderPeerLabel ? (
              <View className="rounded-[5px] bg-warning/15 px-1.5 py-0.5">
                <Text className="text-[10px] font-t3-medium text-warning-foreground">
                  {item.senderPeerLabel}
                </Text>
              </View>
            ) : null}
            {item.mentionsUser ? (
              <View className="rounded-[5px] bg-warning/15 px-1.5 py-0.5">
                <Text className="text-[10px] font-t3-bold text-warning-foreground">{gt`@me`}</Text>
              </View>
            ) : null}
            {item.fromSession ? (
              <View className="rounded-[5px] bg-grouped-card px-1.5 py-0.5">
                <Text className="text-[10px] text-foreground-tertiary">{gt`Session`}</Text>
              </View>
            ) : null}
            {item.working ? <AppActivityIndicator size="small" /> : null}
          </View>
          {timeLabel ? (
            <Text className="text-[11px] text-foreground-tertiary">{timeLabel}</Text>
          ) : null}
        </View>

        {quotePill}

        <SpaceProcessFold
          process={item.process}
          working={item.working}
          statusText={item.statusText}
          tookMs={item.tookMs}
        />

        {item.forwardedBundle ? (
          <SpaceForwardedBundleCard
            environmentId={props.environmentId}
            channelId={item.channelId}
            seq={item.seq}
            bundle={item.forwardedBundle}
            snapshot={props.space.snapshot}
            assistantById={props.assistantById}
            disabled={props.selecting}
          />
        ) : null}

        {item.digest ? (
          <SpaceDigestCardView
            digest={item.digest}
            onActItem={(itemId, action) => props.onActDigestItem(item.seq, itemId, action)}
            onOpenTarget={(targetChannelId, targetSeq) => {
              if (targetSeq !== undefined) {
                props.onOpenTopic(targetChannelId, targetSeq);
              } else {
                props.onOpenRoom(targetChannelId);
              }
            }}
          />
        ) : null}

        {item.text.trim().length > 0 ? (
          <View pointerEvents={props.selecting ? "none" : "auto"}>
            <SelectableMarkdownText
              markdown={item.text}
              textStyle={markdownStyles.nativeTextStyle}
            />
          </View>
        ) : null}

        {item.files.length > 0 ? (
          <View className="flex-row flex-wrap gap-1.5 pt-0.5">
            {item.files.map((file) => (
              <Pressable
                key={file.path}
                accessibilityRole="button"
                disabled={props.selecting}
                onPress={() => props.onOpenFile(file, effectiveThreadId)}
                className="flex-row items-center gap-1 rounded-[8px] border border-border bg-grouped-card px-2 py-1 active:opacity-75"
              >
                <SymbolView name="doc" size={11} tintColor={colors["--color-foreground-muted"]} />
                <Text
                  className="max-w-[190px] font-mono text-[11px] text-foreground-secondary"
                  numberOfLines={1}
                >
                  {file.name ?? basename(file.path)}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {item.working || item.failed ? (
          <View className="flex-row items-center gap-2 pt-0.5">
            {item.working && item.queued ? (
              <Pressable
                accessibilityRole="button"
                disabled={props.selecting}
                onPress={() => props.onSteerTurn(item.seq)}
                className="flex-row items-center gap-1 rounded-full bg-primary/15 px-3 py-1 active:opacity-75"
              >
                <SymbolView name="bolt.circle" size={12} tintColor={colors["--color-primary"]} />
                <Text className="text-[11.5px] font-t3-bold text-primary">{gt`Steer now`}</Text>
              </Pressable>
            ) : null}
            {item.working ? (
              <Pressable
                accessibilityRole="button"
                disabled={props.selecting}
                onPress={() => props.onStopTurn(item.seq)}
                className="rounded-full bg-grouped-card px-3 py-1 active:opacity-75"
              >
                <Text className="text-[11.5px] font-t3-medium text-danger-foreground">
                  {gt`Stop`}
                </Text>
              </Pressable>
            ) : null}
            {item.failed ? (
              <Pressable
                accessibilityRole="button"
                disabled={props.selecting}
                onPress={() => props.onRetryTurn(item.seq)}
                className="flex-row items-center gap-1 rounded-full bg-warning/15 px-3 py-1 active:opacity-75"
              >
                <SymbolView
                  name="arrow.clockwise"
                  size={11}
                  tintColor={colors["--color-warning-foreground"]}
                />
                <Text className="text-[11.5px] font-t3-bold text-warning-foreground">
                  {gt`Retry`}
                </Text>
              </Pressable>
            ) : null}
            {item.task?.threadId ? (
              <Pressable
                accessibilityRole="button"
                disabled={props.selecting}
                onPress={() => props.onOpenThread(item.task!.threadId!)}
                className="rounded-full bg-grouped-card px-3 py-1 active:opacity-75"
              >
                <Text className="text-[11.5px] font-t3-medium text-foreground-secondary">
                  {gt`Session ›`}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {item.topicRefs.length > 0 ? (
          <View className="flex-row flex-wrap gap-1.5 pt-0.5">
            {item.topicRefs.map((ref) => (
              <Pressable
                key={`${ref.channelId}:${ref.recordSeq}`}
                accessibilityRole="button"
                disabled={props.selecting}
                onPress={() => props.onOpenTopic(ref.channelId, ref.recordSeq)}
                className="max-w-full flex-row items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 active:opacity-75"
              >
                <Text
                  className="shrink text-[11.5px] font-t3-medium text-primary"
                  numberOfLines={1}
                >
                  {`↳ ${ref.title}`}
                </Text>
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
                disabled={props.selecting}
                onPress={() => props.onResolveAssistantProposal(item.seq, "reopen")}
                className="active:opacity-70"
              >
                <Text className="text-[12.5px] font-t3-medium text-primary">
                  {gt`Review again`}
                </Text>
              </Pressable>
            </View>
          ) : (
            <View className="gap-2 rounded-[16px] border border-border bg-card px-3.5 py-3">
              {item.assistantProposal.assistants.map((assistant) => {
                const confirmed = item.assistantProposal?.state === "confirmed";
                return (
                  <Pressable
                    key={assistant.id}
                    disabled={!confirmed || props.selecting}
                    accessibilityRole={confirmed ? "button" : undefined}
                    onPress={confirmed ? () => props.onOpenAssistant(assistant.id) : undefined}
                    className="flex-row items-start gap-2.5 py-1 active:opacity-75"
                  >
                    <BotFaceIcon
                      seed={assistant.id}
                      shape={assistant.avatarShape ?? null}
                      eyes={confirmed ? "happy" : (assistant.avatarEyes ?? null)}
                      image={assistant.avatarImage}
                      emoji={assistant.avatarEmoji}
                      color={assistant.avatarInk ?? null}
                      size={32}
                    />
                    <View className="min-w-0 flex-1">
                      <View className="flex-row items-center gap-2">
                        <Text className="text-[14px] font-t3-bold text-foreground">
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
                    disabled={props.selecting}
                    onPress={() => props.onResolveAssistantProposal(item.seq, "confirm")}
                    className="rounded-full bg-foreground px-3.5 py-2 active:opacity-80"
                  >
                    <Text className="text-[12.5px] font-t3-bold text-screen">
                      {item.assistantProposal.assistants.length > 1
                        ? gt`Add ${{ count: item.assistantProposal.assistants.length }} assistants`
                        : gt`Confirm & add`}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={props.selecting}
                    onPress={() => props.onResolveAssistantProposal(item.seq, "cancel")}
                    className="rounded-full bg-grouped-card px-3.5 py-2 active:opacity-75"
                  >
                    <Text className="text-[12.5px] font-t3-medium text-foreground">
                      {gt`Cancel`}
                    </Text>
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
            <View className="gap-2 rounded-[16px] border border-border bg-card px-3.5 py-3">
              {item.choice.title ? (
                <Text className="text-[13.5px] font-t3-bold text-foreground">
                  {item.choice.title}
                </Text>
              ) : null}
              <View className="gap-2">
                {item.choice.options.map((option, index) => {
                  const answerValue = option.value ?? option.label;
                  const prominent = option.recommended === true || index === 0;
                  return (
                    <Pressable
                      key={option.value ?? option.label}
                      accessibilityRole="button"
                      disabled={props.selecting}
                      onPress={() => props.onAnswerChoice(item.seq, answerValue)}
                      className={
                        prominent
                          ? "min-h-[44px] w-full flex-row items-center justify-between rounded-[12px] bg-foreground px-3.5 py-2.5 active:opacity-80"
                          : "min-h-[44px] w-full flex-row items-center justify-between rounded-[12px] border border-border bg-grouped-card px-3.5 py-2.5 active:opacity-75"
                      }
                    >
                      <Text
                        className={
                          prominent
                            ? "flex-1 text-[13.5px] font-t3-bold text-screen"
                            : "flex-1 text-[13.5px] font-t3-medium text-foreground"
                        }
                      >
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )
        ) : null}

        {reactionsRow}
        {topicReplyPill}
      </View>
    </Pressable>
  );
}

export function SpaceMessageList(props: {
  readonly environmentId: EnvironmentId;
  readonly channelId: string;
  readonly threadRootSeq?: number;
  readonly space: MobileBotSpace;
  readonly messages: readonly SpaceMessageItem[];
  readonly isDm: boolean;
  readonly memberIds?: readonly string[];
  readonly olderCount: number;
  readonly topBanner?: ReactNode;
  readonly emptyTitle: string;
  readonly emptyDetail: string;
  readonly placeholder: string;
  readonly topInset: number;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { colors } = useControlTheme();
  const scrollRef = useRef<ScrollViewInstance>(null);

  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [deliveryMode, setDeliveryMode] = useState<BotMessageDeliveryMode>("steer");
  const [replyToTarget, setReplyToTarget] = useState<{
    readonly seq: number;
    readonly senderName: string;
    readonly excerpt: string;
  } | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selectedSeqs, setSelectedSeqs] = useState<Set<number>>(() => new Set());
  const [actionError, setActionError] = useState<string | null>(null);
  const [mentionsOpen, setMentionsOpen] = useState(false);

  const { environmentId, channelId, threadRootSeq, space, messages } = props;
  const assistantById = space.snapshot
    ? buildSpaceAssistantLookup(space.snapshot)
    : new Map<string, SpaceResolvedAssistant>();

  const primaryBinding = space.snapshot?.bindings.find(
    (binding) =>
      binding.channelId === channelId && binding.thread === threadRootSeq && !binding.environmentId,
  );
  const fallbackThreadId =
    primaryBinding?.threadId ??
    space.snapshot?.bindings.find(
      (binding) => binding.channelId === channelId && !binding.environmentId,
    )?.threadId ??
    null;

  const isBusy = messages.some((item) => item.working);
  const loadingKey =
    threadRootSeq !== undefined ? `${channelId}:topic:${threadRootSeq}` : channelId;

  const runCommand = async (input: BotCommand) => {
    setActionError(null);
    const err = await space.command(input);
    if (err !== null) setActionError(err);
    return err;
  };

  const handleSend = async () => {
    const trimmed = draft.trim();
    if (!trimmed || sending) return;
    const savedReplyTo = replyToTarget;
    setDraft("");
    setReplyToTarget(null);
    setActionError(null);
    setMentionsOpen(false);
    setSending(true);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 40);
    const err = await space.command({
      type: "postMessage",
      channelId,
      text: trimmed,
      ...(savedReplyTo ? { replyTo: savedReplyTo.seq } : {}),
      ...(threadRootSeq !== undefined ? { thread: threadRootSeq } : {}),
      ...(isBusy ? { delivery: deliveryMode } : {}),
      clientRef: uuidv4(),
    });
    setSending(false);
    if (err !== null) {
      setActionError(err);
      setDraft((current) => (current.length === 0 ? trimmed : current));
      setReplyToTarget((current) => current ?? savedReplyTo);
      return;
    }
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
  };

  const handleLoadEarlier = async () => {
    const oldestSeq = messages[0]?.seq;
    if (oldestSeq === undefined) return;
    await space.loadEarlierMessages({
      channelId,
      beforeSeq: oldestSeq,
      ...(threadRootSeq !== undefined ? { thread: threadRootSeq } : {}),
      limit: 40,
    });
  };

  const toggleSelectSeq = (seq: number) => {
    void Haptics.selectionAsync();
    setSelectedSeqs((prev) => {
      const next = new Set(prev);
      if (next.has(seq)) next.delete(seq);
      else next.add(seq);
      return next;
    });
  };

  const exitSelecting = () => {
    setSelecting(false);
    setSelectedSeqs(new Set());
  };

  const openTopic = (targetChannelId: string, rootSeq: number) => {
    void Haptics.selectionAsync();
    navigation.dispatch(
      StackActions.push("SpaceTopic", {
        environmentId: String(environmentId),
        channelId: targetChannelId,
        rootSeq,
      }),
    );
  };

  const openRoom = (targetChannelId: string) => {
    navigation.dispatch(
      StackActions.push("SpaceRoom", {
        environmentId: String(environmentId),
        channelId: targetChannelId,
      }),
    );
  };

  const openThread = (threadId: string) => {
    navigation.dispatch(
      StackActions.push("Thread", { environmentId: String(environmentId), threadId }),
    );
  };

  const openFile = (file: BotFileRef, threadId: string | null) => {
    if (threadId) {
      navigation.dispatch(
        StackActions.push("ThreadFile", {
          environmentId: String(environmentId),
          threadId,
          path: fileRoutePathSegments(file.path),
        }),
      );
      return;
    }
    copyTextWithHaptic(file.path);
  };

  const handleOpenAssistant = async (assistantId: string) => {
    const err = await runCommand({ type: "openDm", assistantId });
    if (err !== null) return;
    openRoom(`dm-${assistantId}`);
  };

  const handleMessageLongPress = (item: SpaceMessageItem) => {
    const actions: Array<{
      readonly label: string;
      readonly destructive?: boolean;
      readonly onPress: () => void;
    }> = [];

    for (const word of ["👍", "❤️", "🎉"]) {
      actions.push({
        label: word,
        onPress: () => void runCommand({ type: "toggleReaction", channelId, seq: item.seq, word }),
      });
    }

    if (threadRootSeq === undefined) {
      actions.push({
        label: gt`Reply in topic`,
        onPress: () => openTopic(channelId, item.seq),
      });
    }

    actions.push({
      label: gt`Quote reply`,
      onPress: () => {
        const excerpt =
          item.text.trim().split("\n")[0]?.slice(0, 80) ||
          item.forwardedBundle?.title ||
          `#${item.seq}`;
        setReplyToTarget({ seq: item.seq, senderName: item.senderName, excerpt });
      },
    });

    actions.push({
      label: gt`Select & forward…`,
      onPress: () => {
        setSelecting(true);
        setSelectedSeqs(new Set([item.seq]));
      },
    });

    if (item.text.trim().length > 0) {
      actions.push({
        label: gt`Copy message`,
        onPress: () => void Clipboard.setStringAsync(item.text),
      });
    }

    if (item.task?.threadId) {
      actions.push({
        label: gt`Open coding session`,
        onPress: () => openThread(item.task!.threadId!),
      });
    }

    if (item.working && item.queued) {
      actions.push({
        label: gt`Steer now`,
        onPress: () => void runCommand({ type: "steerTurn", channelId, seq: item.seq }),
      });
    }

    if (item.failed) {
      actions.push({
        label: gt`Retry`,
        onPress: () => void runCommand({ type: "retryTurn", channelId, seq: item.seq }),
      });
    }

    if (item.working) {
      actions.push({
        label: gt`Stop`,
        destructive: true,
        onPress: () => void runCommand({ type: "stopTurn", channelId, seq: item.seq }),
      });
    }

    if (item.isUser) {
      actions.push({
        label: gt`Recall message`,
        destructive: true,
        onPress: () => void runCommand({ type: "recallMessage", channelId, seq: item.seq }),
      });
    }

    actions.push({
      label: gt`Delete message`,
      destructive: true,
      onPress: () => void runCommand({ type: "deleteMessage", channelId, seq: item.seq }),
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
    if (props.isDm) return [];
    const all = [...assistantById.values()];
    if (!props.memberIds || props.memberIds.length === 0) {
      return all.filter((item) => !item.isRemote);
    }
    const memberSet = new Set(props.memberIds);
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
    !selecting &&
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
    <>
      <NativeScrollView
        ref={scrollRef}
        className="flex-1 bg-screen"
        contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "never" : undefined}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: props.topInset + 8,
          paddingBottom: composerBottomGap + 104,
          paddingHorizontal: 16,
          gap: 18,
          flexGrow: 1,
        }}
      >
        {props.topBanner}

        {actionError || space.error ? (
          <ErrorBanner message={actionError ?? space.error ?? ""} />
        ) : null}

        {props.olderCount > 0 ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => void handleLoadEarlier()}
            disabled={space.loadingEarlierChannelId === loadingKey}
            className="self-center rounded-full bg-grouped-card px-3.5 py-1.5 active:opacity-70"
          >
            <Text className="text-[12px] text-foreground-muted">
              {space.loadingEarlierChannelId === loadingKey
                ? gt`Loading earlier messages…`
                : gt`Load earlier (${{ count: props.olderCount }})`}
            </Text>
          </Pressable>
        ) : null}

        {space.snapshot === null && space.isPending ? (
          <View className="flex-1 items-center justify-center py-12">
            <AppActivityIndicator />
          </View>
        ) : messages.length === 0 ? (
          <View className="flex-1 justify-center">
            <EmptyState title={props.emptyTitle} detail={props.emptyDetail} variant="plain" />
          </View>
        ) : (
          messages.map((item) => (
            <SpaceMessageRow
              key={`${item.channelId}:${item.seq}`}
              item={item}
              environmentId={environmentId}
              space={space}
              assistantById={assistantById}
              inTopicView={threadRootSeq !== undefined}
              selecting={selecting}
              selected={selectedSeqs.has(item.seq)}
              fallbackThreadId={fallbackThreadId}
              onToggleSelect={toggleSelectSeq}
              onOpenTopic={openTopic}
              onOpenRoom={openRoom}
              onOpenThread={openThread}
              onOpenFile={openFile}
              onAnswerChoice={(seq, answer) =>
                void runCommand({ type: "answerCard", channelId, seq, answer })
              }
              onResolveAssistantProposal={(seq, action) =>
                void runCommand({ type: "resolveAssistantProposal", channelId, seq, action })
              }
              onOpenAssistant={(assistantId) => void handleOpenAssistant(assistantId)}
              onStopTurn={(seq) => void runCommand({ type: "stopTurn", channelId, seq })}
              onSteerTurn={(seq) => void runCommand({ type: "steerTurn", channelId, seq })}
              onRetryTurn={(seq) => void runCommand({ type: "retryTurn", channelId, seq })}
              onActDigestItem={(seq, itemId, action) =>
                void runCommand({ type: "actDigestItem", channelId, seq, itemId, action })
              }
              onToggleReaction={(seq, word) =>
                void runCommand({ type: "toggleReaction", channelId, seq, word })
              }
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
        {selecting ? (
          <GlassSurface
            className="flex-row items-center justify-between gap-2 rounded-full px-4 py-2"
            style={{ borderRadius: 999 }}
          >
            <View className="flex-row items-center gap-3">
              <Pressable
                accessibilityRole="button"
                onPress={exitSelecting}
                className="py-1 active:opacity-70"
              >
                <Text className="text-[13.5px] font-t3-medium text-foreground-muted">
                  {gt`Cancel`}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  void Haptics.selectionAsync();
                  if (selectedSeqs.size === messages.length) {
                    setSelectedSeqs(new Set());
                  } else {
                    setSelectedSeqs(new Set(messages.map((m) => m.seq)));
                  }
                }}
                className="py-1 active:opacity-70"
              >
                <Text className="text-[13.5px] font-t3-medium text-foreground">
                  {selectedSeqs.size === messages.length ? gt`Clear` : gt`Select all`}
                </Text>
              </Pressable>
            </View>

            <Pressable
              accessibilityRole="button"
              disabled={selectedSeqs.size === 0}
              onPress={() => {
                const seqs = [...selectedSeqs].sort((a, b) => a - b);
                exitSelecting();
                navigation.dispatch(
                  StackActions.push("SpaceForwardPicker", {
                    environmentId: String(environmentId),
                    channelId,
                    ...(threadRootSeq !== undefined ? { threadRootSeq } : {}),
                    messageSeqs: seqs,
                  }),
                );
              }}
              className={
                selectedSeqs.size > 0
                  ? "flex-row items-center gap-1.5 rounded-full bg-primary px-3.5 py-2 active:opacity-80"
                  : "flex-row items-center gap-1.5 rounded-full bg-grouped-card px-3.5 py-2 opacity-50"
              }
            >
              <SymbolView
                name="arrow.up.right"
                size={13}
                tintColor={
                  selectedSeqs.size > 0
                    ? colors["--color-primary-foreground"]
                    : colors["--color-foreground-muted"]
                }
              />
              <Text
                className={
                  selectedSeqs.size > 0
                    ? "text-[13px] font-t3-bold text-primary-foreground"
                    : "text-[13px] font-t3-medium text-foreground-muted"
                }
              >
                {gt`Forward (${{ count: selectedSeqs.size }})`}
              </Text>
            </Pressable>
          </GlassSurface>
        ) : (
          <>
            {showMentionPopup ? (
              <GlassSurface className="mb-2 max-h-[250px] rounded-[18px] p-1.5">
                <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled>
                  {mentionAssistants.length > 0 && mentionTopics.length > 0 ? (
                    <Text className="px-3 pb-1 pt-1 text-[11px] font-t3-bold text-foreground-tertiary">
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
                          image={assistant.avatarImage}
                          emoji={assistant.avatarEmoji}
                          size={22}
                        />
                        <Text className="text-[13.5px] font-t3-medium text-foreground">
                          {`@${assistant.name}`}
                        </Text>
                      </View>
                      {assistant.tagline ? (
                        <Text
                          className="max-w-[52%] text-[11.5px] text-foreground-tertiary"
                          numberOfLines={1}
                        >
                          {assistant.tagline}
                        </Text>
                      ) : null}
                    </Pressable>
                  ))}
                  {mentionTopics.length > 0 ? (
                    <Text className="px-3 pb-1 pt-1.5 text-[11px] font-t3-bold text-foreground-tertiary">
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

            {replyToTarget ? (
              <GlassSurface className="mb-1.5 flex-row items-center justify-between gap-2 rounded-[18px] px-3.5 py-2">
                <View className="min-w-0 flex-1 flex-row items-center gap-2">
                  <View className="h-3.5 w-0.5 rounded-full bg-primary" />
                  <Text className="shrink text-[12px] text-foreground-muted" numberOfLines={1}>
                    <Text className="font-t3-bold text-foreground">
                      {gt`Replying to ${{ speaker: replyToTarget.senderName }}: `}
                    </Text>
                    {replyToTarget.excerpt}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={gt`Cancel quote`}
                  onPress={() => setReplyToTarget(null)}
                  className="p-1 active:opacity-70"
                >
                  <SymbolView
                    name="xmark"
                    size={12}
                    tintColor={colors["--color-foreground-tertiary"]}
                  />
                </Pressable>
              </GlassSurface>
            ) : null}

            <GlassSurface
              className="flex-row items-center gap-1.5 rounded-full py-1.5 pl-2.5 pr-1.5"
              style={{ borderRadius: 999 }}
            >
              {allMentionAssistants.length > 0 || allMentionTopics.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={gt`Mention assistant`}
                  onPress={() => setMentionsOpen((open) => !open)}
                  className="h-8 w-8 items-center justify-center rounded-full bg-grouped-card/80 active:opacity-75"
                >
                  <Text className="text-[15px] font-t3-bold text-foreground-secondary">@</Text>
                </Pressable>
              ) : null}

              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder={props.placeholder}
                placeholderTextColor={colors["--color-placeholder"]}
                multiline
                maxLength={8000}
                className="max-h-[110px] min-h-[34px] flex-1 px-1.5 py-1.5 text-[14.5px] text-foreground"
              />

              {isBusy ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    deliveryMode === "steer" ? gt`Delivery: Steer` : gt`Delivery: Queue`
                  }
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setDeliveryMode((mode) => (mode === "steer" ? "queue" : "steer"));
                  }}
                  className={
                    deliveryMode === "steer"
                      ? "h-8 flex-row items-center gap-1 rounded-full bg-primary/15 px-2.5 active:opacity-75"
                      : "h-8 flex-row items-center gap-1 rounded-full bg-grouped-card px-2.5 active:opacity-75"
                  }
                >
                  <SymbolView
                    name={deliveryMode === "steer" ? "bolt.circle" : "clock"}
                    size={13}
                    tintColor={
                      deliveryMode === "steer"
                        ? colors["--color-primary"]
                        : colors["--color-foreground-muted"]
                    }
                  />
                  <Text
                    className={
                      deliveryMode === "steer"
                        ? "text-[11px] font-t3-bold text-primary"
                        : "text-[11px] font-t3-medium text-foreground-muted"
                    }
                  >
                    {deliveryMode === "steer" ? gt`Steer` : gt`Queue`}
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt`Send message`}
                disabled={draft.trim().length === 0 || sending}
                onPress={() => void handleSend()}
                className={
                  draft.trim().length > 0 && !sending
                    ? "h-8 w-8 items-center justify-center rounded-full bg-foreground active:opacity-80"
                    : "h-8 w-8 items-center justify-center rounded-full bg-grouped-card opacity-50"
                }
              >
                {sending ? (
                  <AppActivityIndicator size="small" />
                ) : (
                  <SymbolView
                    name="arrow.up"
                    size={15}
                    tintColor={
                      draft.trim().length > 0
                        ? colors["--color-screen"]
                        : colors["--color-foreground-tertiary"]
                    }
                  />
                )}
              </Pressable>
            </GlassSurface>
          </>
        )}
      </KeyboardStickyView>
    </>
  );
}
