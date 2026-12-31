import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  type BotAssistant,
  type BotChannel,
  type BotRoutine,
  type BotRoutineScheduleKind,
  type BotSnapshot,
  type EnvironmentId,
  MIN_SCHEDULED_TASK_INTERVAL_MS,
  type ProjectId,
  resolveEnvironmentMachineKind,
  type ScheduledTask,
  type ScheduledTaskDelivery,
  type ScheduledTaskDeliveryMode,
  type ScheduledTaskUpsertInput,
  type ScheduledTaskUpsertSchedule,
} from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { T, useGT } from "gt-react";
import {
  BotIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  Clock3Icon,
  HashIcon,
  InboxIcon,
  ListFilterIcon,
  MessageSquareIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  TerminalIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { requestConfirmDialog } from "~/confirmDialog";
import { useEnvironmentSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { providerInstanceEntriesFor } from "~/providerInstances";
import { useProjects } from "~/state/entities";
import { environmentAtomList, environmentIdsKey } from "~/state/environmentAtomList";
import {
  useEnvironments,
  usePrimaryEnvironmentId,
  type EnvironmentPresentation,
} from "~/state/environments";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { formatRelativeTimeLabel } from "~/timestampFormat";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { useOptionalSettingsScope } from "../settings/SettingsScopeContext";
import { SettingsGroup } from "../settings/SettingsGroup";
import {
  matchesScheduledTaskScope,
  scheduledTaskDefaultModel,
} from "../settings/scheduledTasksSettings.logic";
import { SettingsPageContainer, SettingsSection } from "../settings/settingsLayout";
import { settingsScopeEnvironmentLabel } from "../settings/settingsScopeAxis";
import { useSearchableSetting } from "../settings/settingsSearch";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { Input } from "../ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Label } from "../ui/label";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Sheet, SheetDescription, SheetHeader, SheetPopup, SheetTitle } from "../ui/sheet";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";

type EntityFilter =
  | {
      readonly kind: "assistant";
      readonly name: string;
    }
  | {
      readonly kind: "channel";
      readonly name: string;
    }
  | null;

type CategoryFilter = "all" | "bot" | "normal";
type StatusFilter = "all" | "enabled" | "paused";

type TaskKind = "bot" | "normal";

type UnifiedTaskItem =
  | {
      readonly kind: "bot";
      readonly environmentId: EnvironmentId;
      readonly enabled: boolean;
      readonly routine: BotRoutine;
    }
  | {
      readonly kind: "normal";
      readonly environmentId: EnvironmentId;
      readonly enabled: boolean;
      readonly task: ScheduledTask;
    };

interface ScopedAssistantEntry {
  readonly environmentId: EnvironmentId;
  readonly assistant: BotAssistant;
}

interface ScopedChannelEntry {
  readonly environmentId: EnvironmentId;
  readonly channel: BotChannel;
}

interface UnifiedEditorDraft {
  readonly environmentId: EnvironmentId;
  readonly kind: TaskKind;
  readonly existingBotRoutine: BotRoutine | null;
  readonly existingNormalTask: ScheduledTask | null;
  readonly name: string;
  readonly prompt: string;
  readonly assistantId: string;
  readonly projectId: string;
  readonly botScheduleKind: BotRoutineScheduleKind;
  readonly normalScheduleKind: "fixed_time" | "interval" | "once" | "webhook";
  readonly timeOfDay: string;
  readonly weekday: number;
  readonly intervalMinutes: string;
  readonly runAtLocal: string;
  readonly deliveryMode: ScheduledTaskDeliveryMode;
  readonly deliveryAssistantId: string;
  readonly deliveryChannelId: string;
  readonly quiet: boolean;
  readonly syncFeishu: boolean;
}

const scheduledTasksListAtom = environmentAtomList(
  "scheduled-tasks-center-tasks",
  (environmentId) => serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
);

const botSnapshotsListAtom = environmentAtomList("scheduled-tasks-center-bot", (environmentId) =>
  serverEnvironment.botLive({ environmentId, input: {} }),
);

function taskItemKey(item: UnifiedTaskItem): string {
  return item.kind === "bot"
    ? `bot:${item.environmentId}:${item.routine.id}`
    : `normal:${item.environmentId}:${item.task.id}`;
}

let routineIdSeq = 0;

function createRoutineId(): string {
  routineIdSeq += 1;
  return `routine-${Date.now().toString(36)}-${routineIdSeq.toString(36)}`;
}

function toLocalDateTimeInput(iso: string | undefined): string {
  const date = iso ? new Date(iso) : new Date(Date.now() + 60 * 60 * 1000);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toIsoWithLocalOffset(localValue: string): string {
  const date = new Date(localValue);
  if (Number.isNaN(date.getTime())) {
    return new Date(Date.now() + 60 * 60 * 1000).toISOString();
  }
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

export function ScheduledTasksCenterPage() {
  const settingsScope = useOptionalSettingsScope();
  const { environments: allEnvironments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const setting = useSearchableSetting();

  const scopedEnvironments: ReadonlyArray<EnvironmentPresentation> =
    settingsScope !== null ? settingsScope.environments : allEnvironments;
  const connectedEnvironments: ReadonlyArray<EnvironmentPresentation> =
    settingsScope !== null
      ? settingsScope.connectedEnvironments
      : allEnvironments.filter((env) => env.connection.phase === "connected");
  const defaultEnvironmentId =
    settingsScope?.environment?.environmentId ??
    connectedEnvironments.find((env) => env.environmentId === primaryEnvironmentId)
      ?.environmentId ??
    connectedEnvironments[0]?.environmentId ??
    primaryEnvironmentId;

  if (settingsScope?.scope.kind === "unavailable") {
    return (
      <SettingsPageContainer>
        <SettingsSection {...setting("scheduled-tasks")} variant="plain">
          <SettingsGroup>
            <p className="px-4 py-6 text-sm text-muted-foreground">{settingsScope.scope.message}</p>
          </SettingsGroup>
        </SettingsSection>
      </SettingsPageContainer>
    );
  }

  if (defaultEnvironmentId === null || scopedEnvironments.length === 0) {
    return (
      <SettingsPageContainer>
        <SettingsSection {...setting("scheduled-tasks")} variant="plain">
          <SettingsGroup>
            <div className="py-10" data-testid="scheduled-tasks-page">
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Clock3Icon />
                  </EmptyMedia>
                  <EmptyTitle>
                    <T>No connected environment</T>
                  </EmptyTitle>
                  <EmptyDescription>
                    <T>Connect an environment to manage scheduled tasks.</T>
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            </div>
          </SettingsGroup>
        </SettingsSection>
      </SettingsPageContainer>
    );
  }

  return (
    <ScheduledTasksCenterContent
      allEnvironments={allEnvironments}
      scopedEnvironments={scopedEnvironments}
      connectedEnvironments={connectedEnvironments}
      defaultEnvironmentId={defaultEnvironmentId}
    />
  );
}

function ScheduledTasksCenterContent(props: {
  readonly allEnvironments: ReadonlyArray<EnvironmentPresentation>;
  readonly scopedEnvironments: ReadonlyArray<EnvironmentPresentation>;
  readonly connectedEnvironments: ReadonlyArray<EnvironmentPresentation>;
  readonly defaultEnvironmentId: EnvironmentId;
}) {
  const gt = useGT();
  const setting = useSearchableSetting();
  const settingsScope = useOptionalSettingsScope();
  const { allEnvironments, scopedEnvironments, connectedEnvironments, defaultEnvironmentId } =
    props;

  const connectedEnvironmentIds = connectedEnvironments.map((env) => env.environmentId);
  const connectedIdsKey = environmentIdsKey(connectedEnvironmentIds);
  const normalTasksResults = useAtomValue(scheduledTasksListAtom(connectedIdsKey));
  const botSnapshotsResults = useAtomValue(botSnapshotsListAtom(connectedIdsKey));

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [entityFilter, setEntityFilter] = useState<EntityFilter>(null);
  const [showZeroEntities, setShowZeroEntities] = useState(false);
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);
  const [selectedTaskKey, setSelectedTaskKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<UnifiedEditorDraft | null>(null);
  const [saving, setSaving] = useState(false);

  const editorEnvironmentId = draft?.environmentId ?? defaultEnvironmentId;
  const settings = useEnvironmentSettings(editorEnvironmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(editorEnvironmentId)) ??
    EMPTY_SERVER_PROVIDERS;

  const allProjects = useProjects();
  const botCommand = useAtomCommand(serverEnvironment.botCommand, {
    label: "bot space change",
    reportFailure: false,
  });
  const upsertNormal = useAtomCommand(serverEnvironment.upsertScheduledTask, {
    label: "scheduled task upsert",
  });
  const setEnabledNormal = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "scheduled task enabled",
  });
  const runNormal = useAtomCommand(serverEnvironment.runScheduledTaskNow, {
    label: "scheduled task run now",
  });
  const deleteNormal = useAtomCommand(serverEnvironment.deleteScheduledTask, {
    label: "scheduled task delete",
  });

  const botSnapshotsByEnv = new Map<EnvironmentId, BotSnapshot>();
  const allBotItems: Array<{
    readonly environmentId: EnvironmentId;
    readonly routine: BotRoutine;
  }> = [];
  const allNormalItems: Array<{
    readonly environmentId: EnvironmentId;
    readonly task: ScheduledTask;
  }> = [];
  const allAssistants: Array<ScopedAssistantEntry> = [];
  const allChannels: Array<ScopedChannelEntry> = [];

  for (let index = 0; index < connectedEnvironmentIds.length; index += 1) {
    const envId = connectedEnvironmentIds[index]!;
    const botResult = botSnapshotsResults[index];
    if (botResult && AsyncResult.isSuccess(botResult)) {
      const snapshot = botResult.value;
      botSnapshotsByEnv.set(envId, snapshot);
      for (const assistant of snapshot.assistants) {
        allAssistants.push({ environmentId: envId, assistant });
      }
      for (const channel of snapshot.channels) {
        if (channel.kind !== "dm") {
          allChannels.push({ environmentId: envId, channel });
        }
      }
      for (const routine of snapshot.routines ?? []) {
        allBotItems.push({ environmentId: envId, routine });
      }
    }
    const taskResult = normalTasksResults[index];
    if (taskResult && AsyncResult.isSuccess(taskResult)) {
      for (const task of taskResult.value.tasks) {
        if (
          settingsScope === null ||
          matchesScheduledTaskScope(settingsScope.scope, envId, task.projectId)
        ) {
          allNormalItems.push({ environmentId: envId, task });
        }
      }
    }
  }

  const showEnvironmentBadges = scopedEnvironments.length > 1;
  const environmentById = (envId: EnvironmentId) =>
    allEnvironments.find((env) => env.environmentId === envId);
  const environmentLabel = (envId: EnvironmentId) => {
    const env = environmentById(envId);
    return env ? settingsScopeEnvironmentLabel(env, allEnvironments) : envId;
  };

  const assistantsForEnv = (envId: EnvironmentId): ReadonlyArray<BotAssistant> =>
    botSnapshotsByEnv.get(envId)?.assistants ?? [];
  const channelsForEnv = (envId: EnvironmentId): ReadonlyArray<BotChannel> =>
    (botSnapshotsByEnv.get(envId)?.channels ?? []).filter((channel) => channel.kind !== "dm");
  const projectsForEnv = (envId: EnvironmentId) =>
    allProjects.filter((project) => project.environmentId === envId && project.archivedAt == null);

  const editorAssistants = assistantsForEnv(editorEnvironmentId);
  const editorChannels = channelsForEnv(editorEnvironmentId);
  const editorProjects = projectsForEnv(editorEnvironmentId);

  const weekdayLabels = [gt`Sun`, gt`Mon`, gt`Tue`, gt`Wed`, gt`Thu`, gt`Fri`, gt`Sat`] as const;

  const activeCount =
    allBotItems.filter((item) => item.routine.enabled).length +
    allNormalItems.filter((item) => item.task.enabled).length;
  const totalCount = allBotItems.length + allNormalItems.length;
  const pausedCount = totalCount - activeCount;

  const assistantName = (envId: EnvironmentId, id: string | undefined) =>
    assistantsForEnv(envId).find((a) => a.id === id)?.name ?? id ?? gt`Assistant`;
  const channelName = (envId: EnvironmentId, id: string | undefined) =>
    channelsForEnv(envId).find((c) => c.id === id)?.name ?? id ?? gt`Channel`;
  const projectName = (envId: EnvironmentId, id: ProjectId) =>
    allProjects.find((p) => p.environmentId === envId && p.id === id)?.title ??
    allProjects.find((p) => p.id === id)?.title ??
    gt`Workspace`;

  const formatBotSchedule = (routine: BotRoutine): string => {
    if (routine.scheduleKind === "once") {
      const when = routine.runAt ? routine.runAt.slice(0, 16).replace("T", " ") : gt`Scheduled`;
      return gt`Once ${{ when }}`;
    }
    if (routine.scheduleKind === "interval") {
      const mins = routine.intervalMinutes ?? 60;
      return mins >= 60 && mins % 60 === 0
        ? gt`Every ${{ hours: mins / 60 }}h`
        : gt`Every ${{ mins }}m`;
    }
    const time = routine.time ?? "09:00";
    if (routine.scheduleKind === "daily") return gt`Daily ${{ time }}`;
    if (routine.scheduleKind === "weekdays") return gt`Weekdays ${{ time }}`;
    const day = weekdayLabels[routine.weekday ?? 1] ?? gt`Mon`;
    return gt`${{ day }} ${{ time }}`;
  };

  const formatNormalSchedule = (task: ScheduledTask): string => {
    const s = task.schedule;
    if (s.type === "webhook") return gt`Webhook`;
    if (s.type === "interval") {
      const mins = Math.max(1, Math.round(s.everyMs / 60_000));
      return mins >= 60 && mins % 60 === 0
        ? gt`Every ${{ hours: mins / 60 }}h`
        : gt`Every ${{ mins }}m`;
    }
    if (s.type === "once") {
      const when = s.runAt.slice(0, 16).replace("T", " ");
      return gt`Once ${{ when }}`;
    }
    if (!s.weekdays || s.weekdays.length === 0 || s.weekdays.length === 7) {
      return gt`Daily ${{ time: s.timeOfDay }}`;
    }
    if (s.weekdays.length === 5 && [1, 2, 3, 4, 5].every((day) => s.weekdays?.includes(day))) {
      return gt`Weekdays ${{ time: s.timeOfDay }}`;
    }
    const days = s.weekdays.map((day) => weekdayLabels[day] ?? "").join(", ");
    return gt`${{ days }} ${{ time: s.timeOfDay }}`;
  };

  const createEmptyDraft = (kind: TaskKind, targetEnvId: EnvironmentId): UnifiedEditorDraft => {
    const envAssistants = assistantsForEnv(targetEnvId);
    const envChannels = channelsForEnv(targetEnvId);
    const envProjects = projectsForEnv(targetEnvId);
    const matchedAssistant =
      entityFilter?.kind === "assistant"
        ? envAssistants.find((a) => a.name === entityFilter.name)
        : undefined;
    const matchedChannel =
      entityFilter?.kind === "channel"
        ? envChannels.find((c) => c.name === entityFilter.name)
        : undefined;
    const defaultAssistantId = matchedAssistant?.id ?? envAssistants[0]?.id ?? "";
    const defaultChannelId = matchedChannel?.id ?? envChannels[0]?.id ?? "";
    const defaultProjectId = envProjects[0]?.id ?? "";
    const defaultDeliveryMode: ScheduledTaskDeliveryMode = matchedChannel
      ? "channel"
      : kind === "bot"
        ? "assistant"
        : "thread";
    return {
      environmentId: targetEnvId,
      kind,
      existingBotRoutine: null,
      existingNormalTask: null,
      name: "",
      prompt: "",
      assistantId: defaultAssistantId,
      projectId: defaultProjectId,
      botScheduleKind: "weekdays",
      normalScheduleKind: "fixed_time",
      timeOfDay: "09:00",
      weekday: 1,
      intervalMinutes: "30",
      runAtLocal: toLocalDateTimeInput(undefined),
      deliveryMode: defaultDeliveryMode,
      deliveryAssistantId: defaultAssistantId,
      deliveryChannelId: defaultChannelId,
      quiet: kind === "bot",
      syncFeishu: false,
    };
  };

  const openEditBot = (envId: EnvironmentId, routine: BotRoutine) => {
    const envProjects = projectsForEnv(envId);
    const envChannels = channelsForEnv(envId);
    setDraft({
      environmentId: envId,
      kind: "bot",
      existingBotRoutine: routine,
      existingNormalTask: null,
      name: routine.name,
      prompt: routine.prompt,
      assistantId: routine.assistantId,
      projectId: envProjects[0]?.id ?? "",
      botScheduleKind: routine.scheduleKind,
      normalScheduleKind: "fixed_time",
      timeOfDay: routine.time ?? "09:00",
      weekday: routine.weekday ?? 1,
      intervalMinutes: String(routine.intervalMinutes ?? 30),
      runAtLocal: toLocalDateTimeInput(routine.runAt),
      deliveryMode: routine.delivery === "channel" ? "channel" : "assistant",
      deliveryAssistantId: routine.assistantId,
      deliveryChannelId: routine.deliveryChannelId ?? envChannels[0]?.id ?? "",
      quiet: routine.quiet,
      syncFeishu: routine.syncFeishu,
    });
  };

  const openEditNormal = (envId: EnvironmentId, task: ScheduledTask) => {
    const envAssistants = assistantsForEnv(envId);
    const envChannels = channelsForEnv(envId);
    const schedule = task.schedule;
    const delivery = task.delivery ?? null;
    setDraft({
      environmentId: envId,
      kind: "normal",
      existingBotRoutine: null,
      existingNormalTask: task,
      name: task.title,
      prompt: task.prompt,
      assistantId: envAssistants[0]?.id ?? "",
      projectId: task.projectId,
      botScheduleKind: "weekdays",
      normalScheduleKind: schedule.type,
      timeOfDay: schedule.type === "fixed_time" ? schedule.timeOfDay : "09:00",
      weekday:
        schedule.type === "fixed_time" && schedule.weekdays && schedule.weekdays.length === 1
          ? (schedule.weekdays[0] ?? 1)
          : 1,
      intervalMinutes:
        schedule.type === "interval"
          ? String(Math.max(1, Math.round(schedule.everyMs / 60_000)))
          : "30",
      runAtLocal:
        schedule.type === "once"
          ? toLocalDateTimeInput(schedule.runAt)
          : toLocalDateTimeInput(undefined),
      deliveryMode: delivery?.mode ?? "thread",
      deliveryAssistantId: delivery?.assistantId ?? envAssistants[0]?.id ?? "",
      deliveryChannelId: delivery?.channelId ?? envChannels[0]?.id ?? "",
      quiet: false,
      syncFeishu: delivery?.syncFeishu ?? false,
    });
  };

  const runBotMutation = async (
    envId: EnvironmentId,
    input: Parameters<typeof botCommand>[0]["input"],
  ): Promise<string | null> => {
    const result = await botCommand({ environmentId: envId, input });
    if (result._tag === "Success" || isAtomCommandInterrupted(result)) return null;
    const failure = squashAtomCommandFailure(result);
    return failure instanceof Error ? failure.message : String(failure);
  };

  const handleToggleBot = async (envId: EnvironmentId, routine: BotRoutine) => {
    const err = await runBotMutation(envId, {
      type: "saveRoutine",
      routine: { ...routine, enabled: !routine.enabled },
    });
    if (err !== null) {
      toastManager.add({ type: "error", title: gt`Failed to update: ${{ err }}` });
    }
  };

  const handleRunBot = async (envId: EnvironmentId, routine: BotRoutine) => {
    const err = await runBotMutation(envId, { type: "runRoutineNow", id: routine.id });
    if (err !== null) {
      toastManager.add({ type: "error", title: gt`Failed to run: ${{ err }}` });
    } else {
      toastManager.add({ type: "success", title: gt`Started "${{ name: routine.name }}"` });
    }
  };

  const handleDeleteBot = async (envId: EnvironmentId, routine: BotRoutine) => {
    const message = `${gt`Delete "${{ name: routine.name }}"?`}\n${gt`This task will stop running on its schedule.`}`;
    const confirmed =
      (await requestConfirmDialog(message, { variant: "destructive" })) ?? window.confirm(message);
    if (!confirmed) return;
    const err = await runBotMutation(envId, { type: "deleteRoutine", id: routine.id });
    if (err !== null) {
      toastManager.add({ type: "error", title: gt`Failed to delete: ${{ err }}` });
    }
  };

  const handleToggleNormal = async (envId: EnvironmentId, task: ScheduledTask) => {
    const result = await setEnabledNormal({
      environmentId: envId,
      input: { id: task.id, enabled: !task.enabled },
    });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add({
        type: "error",
        title: gt`Failed to update: ${{ err: String(squashAtomCommandFailure(result)) }}`,
      });
    }
  };

  const handleRunNormal = async (envId: EnvironmentId, task: ScheduledTask) => {
    const result = await runNormal({ environmentId: envId, input: { id: task.id } });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add({
        type: "error",
        title: gt`Failed to run: ${{ err: String(squashAtomCommandFailure(result)) }}`,
      });
      return;
    }
    toastManager.add({ type: "success", title: gt`Triggered "${{ title: task.title }}"` });
  };

  const handleDeleteNormal = async (envId: EnvironmentId, task: ScheduledTask) => {
    const message = `${gt`Delete "${{ title: task.title }}"?`}\n${gt`This task will stop running. Past run threads will be kept.`}`;
    const confirmed =
      (await requestConfirmDialog(message, { variant: "destructive" })) ?? window.confirm(message);
    if (!confirmed) return;
    const result = await deleteNormal({ environmentId: envId, input: { id: task.id } });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add({
        type: "error",
        title: gt`Failed to delete: ${{ err: String(squashAtomCommandFailure(result)) }}`,
      });
    }
  };

  const handleSave = async () => {
    if (!draft || saving) return;
    const targetEnvId = draft.environmentId;
    const trimmedName = draft.name.trim();
    const trimmedPrompt = draft.prompt.trim();
    if (!trimmedName || !trimmedPrompt) {
      toastManager.add({ type: "error", title: gt`Please enter a task name and prompt` });
      return;
    }

    if (draft.kind === "bot") {
      const targetAssistantId =
        draft.deliveryMode === "assistant" && draft.deliveryAssistantId
          ? draft.deliveryAssistantId
          : draft.assistantId || editorAssistants[0]?.id;
      if (!targetAssistantId) {
        toastManager.add({ type: "error", title: gt`Create an assistant in Space first` });
        return;
      }
      const nowIso = new Date().toISOString();
      const mins = Math.max(5, Number.parseInt(draft.intervalMinutes, 10) || 30);
      const existing = draft.existingBotRoutine;
      const nextRoutine: BotRoutine = {
        id: existing?.id ?? createRoutineId(),
        assistantId: targetAssistantId as BotRoutine["assistantId"],
        name: trimmedName,
        prompt: trimmedPrompt,
        scheduleKind: draft.botScheduleKind,
        ...(draft.botScheduleKind === "daily" ||
        draft.botScheduleKind === "weekdays" ||
        draft.botScheduleKind === "weekly"
          ? { time: draft.timeOfDay || "09:00" }
          : {}),
        ...(draft.botScheduleKind === "weekly" ? { weekday: draft.weekday } : {}),
        ...(draft.botScheduleKind === "interval" ? { intervalMinutes: mins } : {}),
        ...(draft.botScheduleKind === "once"
          ? { runAt: toIsoWithLocalOffset(draft.runAtLocal), deleteAfterRun: true }
          : {}),
        quiet: draft.quiet,
        delivery: draft.deliveryMode === "channel" ? "channel" : "dm",
        ...(draft.deliveryMode === "channel" && draft.deliveryChannelId
          ? { deliveryChannelId: draft.deliveryChannelId }
          : {}),
        syncFeishu: draft.syncFeishu,
        enabled: existing?.enabled ?? true,
        ...(existing?.lastRunAt ? { lastRunAt: existing.lastRunAt } : {}),
        ...(existing?.lastStatus ? { lastStatus: existing.lastStatus } : {}),
        ...(existing?.lastSummary ? { lastSummary: existing.lastSummary } : {}),
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      setSaving(true);
      const err = await runBotMutation(targetEnvId, { type: "saveRoutine", routine: nextRoutine });
      setSaving(false);
      if (err !== null) {
        toastManager.add({ type: "error", title: gt`Failed to save: ${{ err }}` });
        return;
      }
      toastManager.add({ type: "success", title: gt`Saved "${{ name: trimmedName }}"` });
      setDraft(null);
      return;
    }

    const selectedProject =
      editorProjects.find((p) => p.id === draft.projectId) ?? editorProjects[0] ?? null;
    if (!selectedProject) {
      toastManager.add({ type: "error", title: gt`Add a workspace project first` });
      return;
    }
    const existing = draft.existingNormalTask;
    const instanceEntries = providerInstanceEntriesFor(providers, settings, selectedProject.id);
    const modelSelection =
      existing?.modelSelection ??
      scheduledTaskDefaultModel(settings, selectedProject, instanceEntries);
    if (!modelSelection) {
      toastManager.add({
        type: "error",
        title: gt`No available model found. Configure a provider in Settings first.`,
      });
      return;
    }

    let schedule: ScheduledTaskUpsertSchedule;
    if (draft.normalScheduleKind === "interval") {
      const mins = Math.max(1, Number.parseInt(draft.intervalMinutes, 10) || 30);
      schedule = {
        type: "interval",
        everyMs: Math.max(MIN_SCHEDULED_TASK_INTERVAL_MS, mins * 60_000),
      };
    } else if (draft.normalScheduleKind === "once") {
      schedule = {
        type: "once",
        runAt: toIsoWithLocalOffset(draft.runAtLocal),
      };
    } else if (draft.normalScheduleKind === "webhook") {
      schedule = { type: "webhook" };
    } else {
      schedule = {
        type: "fixed_time",
        timeOfDay: draft.timeOfDay || "09:00",
      };
    }

    const delivery: ScheduledTaskDelivery | null =
      draft.deliveryMode === "thread"
        ? null
        : {
            mode: draft.deliveryMode,
            ...(draft.deliveryMode === "assistant" && draft.deliveryAssistantId
              ? { assistantId: draft.deliveryAssistantId }
              : {}),
            ...(draft.deliveryMode === "channel" && draft.deliveryChannelId
              ? { channelId: draft.deliveryChannelId }
              : {}),
            syncFeishu: draft.syncFeishu,
          };

    const input: ScheduledTaskUpsertInput = {
      ...(existing ? { id: existing.id, requireExisting: true } : {}),
      title: trimmedName,
      prompt: trimmedPrompt,
      enabled: existing?.enabled ?? true,
      schedule,
      projectId: selectedProject.id,
      workspaceStrategy: existing?.workspaceStrategy ?? { type: "root" },
      modelSelection,
      runtimeMode: existing?.runtimeMode ?? "auto",
      interactionMode: existing?.interactionMode ?? "default",
      delivery,
    };
    setSaving(true);
    const result = await upsertNormal({ environmentId: targetEnvId, input });
    setSaving(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add({
        type: "error",
        title: gt`Failed to save: ${{ err: String(squashAtomCommandFailure(result)) }}`,
      });
      return;
    }
    toastManager.add({ type: "success", title: gt`Saved "${{ name: trimmedName }}"` });
    setDraft(null);
  };

  const needle = query.trim().toLowerCase();

  const matchesBotFilters = (envId: EnvironmentId, r: BotRoutine): boolean => {
    if (categoryFilter === "normal") return false;
    if (statusFilter === "enabled" && !r.enabled) return false;
    if (statusFilter === "paused" && r.enabled) return false;
    if (entityFilter?.kind === "assistant") {
      if (assistantName(envId, r.assistantId) !== entityFilter.name) return false;
    }
    if (entityFilter?.kind === "channel") {
      if (r.delivery !== "channel" || !r.deliveryChannelId) return false;
      if (channelName(envId, r.deliveryChannelId) !== entityFilter.name) return false;
    }
    return true;
  };

  const matchesNormalFilters = (envId: EnvironmentId, t: ScheduledTask): boolean => {
    if (categoryFilter === "bot") return false;
    if (statusFilter === "enabled" && !t.enabled) return false;
    if (statusFilter === "paused" && t.enabled) return false;
    if (entityFilter?.kind === "assistant") {
      if (t.delivery?.mode !== "assistant" || !t.delivery.assistantId) return false;
      if (assistantName(envId, t.delivery.assistantId) !== entityFilter.name) return false;
    }
    if (entityFilter?.kind === "channel") {
      if (t.delivery?.mode !== "channel" || !t.delivery.channelId) return false;
      if (channelName(envId, t.delivery.channelId) !== entityFilter.name) return false;
    }
    return true;
  };

  const visibleBot = allBotItems.filter(({ environmentId: envId, routine: r }) => {
    if (!matchesBotFilters(envId, r)) return false;
    if (!needle) return true;
    return (
      r.name.toLowerCase().includes(needle) ||
      r.prompt.toLowerCase().includes(needle) ||
      assistantName(envId, r.assistantId).toLowerCase().includes(needle) ||
      channelName(envId, r.deliveryChannelId).toLowerCase().includes(needle) ||
      environmentLabel(envId).toLowerCase().includes(needle)
    );
  });

  const visibleNormal = allNormalItems.filter(({ environmentId: envId, task: t }) => {
    if (!matchesNormalFilters(envId, t)) return false;
    if (!needle) return true;
    return (
      t.title.toLowerCase().includes(needle) ||
      t.prompt.toLowerCase().includes(needle) ||
      projectName(envId, t.projectId).toLowerCase().includes(needle) ||
      assistantName(envId, t.delivery?.assistantId).toLowerCase().includes(needle) ||
      channelName(envId, t.delivery?.channelId).toLowerCase().includes(needle) ||
      environmentLabel(envId).toLowerCase().includes(needle)
    );
  });

  const allUnifiedItems: ReadonlyArray<UnifiedTaskItem> = [
    ...allBotItems.map(({ environmentId: envId, routine }): UnifiedTaskItem => ({
      kind: "bot",
      environmentId: envId,
      enabled: routine.enabled,
      routine,
    })),
    ...allNormalItems.map(({ environmentId: envId, task }): UnifiedTaskItem => ({
      kind: "normal",
      environmentId: envId,
      enabled: task.enabled,
      task,
    })),
  ];

  const visibleItems: ReadonlyArray<UnifiedTaskItem> = [
    ...visibleBot.map(({ environmentId: envId, routine }): UnifiedTaskItem => ({
      kind: "bot",
      environmentId: envId,
      enabled: routine.enabled,
      routine,
    })),
    ...visibleNormal.map(({ environmentId: envId, task }): UnifiedTaskItem => ({
      kind: "normal",
      environmentId: envId,
      enabled: task.enabled,
      task,
    })),
  ];

  const selectedItem =
    selectedTaskKey === null
      ? null
      : (allUnifiedItems.find((item) => taskItemKey(item) === selectedTaskKey) ?? null);

  const populatedEnvironmentIds = new Set(allUnifiedItems.map((item) => item.environmentId));
  const showEnvInMeta = showEnvironmentBadges && populatedEnvironmentIds.size > 1;

  // Deduplicate assistants & channels by display name across environments so multi-machine setups
  // never repeat identical entries (e.g. multiple "# general" rows).
  const assistantCounts = new Map<string, number>();
  for (const { environmentId: envId, assistant } of allAssistants) {
    if (!assistantCounts.has(assistant.name)) {
      assistantCounts.set(assistant.name, 0);
    }
    const count =
      allBotItems.filter(
        (item) => item.environmentId === envId && item.routine.assistantId === assistant.id,
      ).length +
      allNormalItems.filter(
        (item) =>
          item.environmentId === envId &&
          item.task.delivery?.mode === "assistant" &&
          item.task.delivery.assistantId === assistant.id,
      ).length;
    assistantCounts.set(assistant.name, (assistantCounts.get(assistant.name) ?? 0) + count);
  }
  const uniqueAssistants = [...assistantCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .toSorted((a, b) => b.count - a.count);

  const channelCounts = new Map<string, number>();
  for (const { environmentId: envId, channel } of allChannels) {
    if (!channelCounts.has(channel.name)) {
      channelCounts.set(channel.name, 0);
    }
    const count =
      allBotItems.filter(
        (item) =>
          item.environmentId === envId &&
          item.routine.delivery === "channel" &&
          item.routine.deliveryChannelId === channel.id,
      ).length +
      allNormalItems.filter(
        (item) =>
          item.environmentId === envId &&
          item.task.delivery?.mode === "channel" &&
          item.task.delivery.channelId === channel.id,
      ).length;
    channelCounts.set(channel.name, (channelCounts.get(channel.name) ?? 0) + count);
  }
  const uniqueChannels = [...channelCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .toSorted((a, b) => b.count - a.count);

  const hiddenEmptyEntityCount =
    uniqueAssistants.filter((entry) => entry.count === 0).length +
    uniqueChannels.filter((entry) => entry.count === 0).length;
  const visibleFilterAssistants = uniqueAssistants.filter(
    (entry) => showZeroEntities || entry.count > 0,
  );
  const visibleFilterChannels = uniqueChannels.filter(
    (entry) => showZeroEntities || entry.count > 0,
  );

  const hasActiveFilterOrQuery =
    categoryFilter !== "all" ||
    statusFilter !== "all" ||
    entityFilter !== null ||
    needle.length > 0;

  const openNewTask = () => {
    const targetEnvId = defaultEnvironmentId;
    const targetAssistants = assistantsForEnv(targetEnvId);
    const defaultKind: TaskKind =
      categoryFilter === "normal"
        ? "normal"
        : categoryFilter === "bot" || entityFilter?.kind === "assistant"
          ? "bot"
          : targetAssistants.length > 0
            ? "bot"
            : "normal";
    setSelectedTaskKey(null);
    setDraft(createEmptyDraft(defaultKind, targetEnvId));
  };

  const resetAllFilters = () => {
    setCategoryFilter("all");
    setStatusFilter("all");
    setEntityFilter(null);
    setQuery("");
  };

  const changeDraftEnvironment = (nextEnvId: EnvironmentId) => {
    if (!draft || draft.environmentId === nextEnvId) return;
    const nextAssistants = assistantsForEnv(nextEnvId);
    const nextChannels = channelsForEnv(nextEnvId);
    const nextProjects = projectsForEnv(nextEnvId);
    setDraft({
      ...draft,
      environmentId: nextEnvId,
      assistantId: nextAssistants[0]?.id ?? "",
      deliveryAssistantId: nextAssistants[0]?.id ?? "",
      deliveryChannelId: nextChannels[0]?.id ?? "",
      projectId: nextProjects[0]?.id ?? "",
    });
  };

  const renderTaskRow = (item: UnifiedTaskItem) => {
    const key = taskItemKey(item);
    const isSelected = selectedTaskKey === key;

    if (item.kind === "bot") {
      const { environmentId: envId, routine } = item;
      const targetLabel =
        routine.delivery === "channel" && routine.deliveryChannelId
          ? `#${channelName(envId, routine.deliveryChannelId)}`
          : `@${assistantName(envId, routine.assistantId)}`;
      const statusTone =
        routine.lastStatus === "delivered"
          ? "bg-success"
          : routine.lastStatus === "running"
            ? "bg-info"
            : routine.lastStatus === "failed"
              ? "bg-destructive"
              : routine.enabled
                ? "bg-primary/70"
                : "bg-muted-foreground/50";
      const statusLabel =
        routine.lastStatus === "delivered"
          ? gt`Delivered`
          : routine.lastStatus === "running"
            ? gt`Running`
            : routine.lastStatus === "failed"
              ? gt`Failed`
              : routine.lastStatus === "silent"
                ? gt`Quiet`
                : routine.enabled
                  ? gt`Scheduled`
                  : gt`Paused`;

      return (
        <div
          key={key}
          role="button"
          tabIndex={0}
          onClick={() => setSelectedTaskKey(key)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setSelectedTaskKey(key);
            }
          }}
          className={cn(
            "group grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/25 focus-visible:bg-muted/25 focus-visible:outline-none md:grid-cols-[minmax(0,1fr)_8.5rem_9.5rem_6rem]",
            isSelected && "bg-accent/35 hover:bg-accent/40",
            !routine.enabled && "text-muted-foreground",
          )}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={cn(
                "flex size-7.5 shrink-0 items-center justify-center rounded-lg border",
                routine.enabled
                  ? "border-primary/20 bg-primary/10 text-primary"
                  : "border-border/60 bg-muted/40 text-muted-foreground opacity-65",
              )}
            >
              <BotIcon className="size-3.5" />
            </div>
            <div className="min-w-0 flex-1">
              <div
                className={cn(
                  "truncate text-sm font-medium",
                  routine.enabled ? "text-foreground" : "text-foreground/75",
                )}
              >
                {routine.name}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                <span className="truncate">{assistantName(envId, routine.assistantId)}</span>
                <span className="opacity-45">·</span>
                <span className="truncate text-foreground/75">{targetLabel}</span>
                {showEnvInMeta ? (
                  <>
                    <span className="opacity-45">·</span>
                    <span className="inline-flex shrink-0 items-center gap-1">
                      <EnvironmentMachineIcon
                        aria-hidden
                        kind={resolveEnvironmentMachineKind(
                          environmentById(envId)?.serverConfig ?? null,
                        )}
                        className="size-3 shrink-0"
                      />
                      <span>{environmentLabel(envId)}</span>
                    </span>
                  </>
                ) : null}
                {routine.quiet ? (
                  <span className="shrink-0 rounded bg-muted/70 px-1.5 py-0 text-2xs font-medium text-muted-foreground">
                    <T>Quiet if empty</T>
                  </span>
                ) : null}
                {routine.syncFeishu ? (
                  <span className="shrink-0 rounded bg-muted/70 px-1.5 py-0 text-2xs font-medium text-muted-foreground">
                    <T>Feishu sync</T>
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="hidden truncate text-xs tabular-nums text-foreground/80 md:block">
            {formatBotSchedule(routine)}
          </div>

          <div className="hidden items-center gap-1.5 truncate text-xs tabular-nums text-muted-foreground md:inline-flex">
            <span className={cn("size-1.5 shrink-0 rounded-full", statusTone)} />
            <span className="truncate">
              {statusLabel}
              {routine.lastRunAt ? ` · ${formatRelativeTimeLabel(routine.lastRunAt)}` : ""}
            </span>
          </div>

          <div
            className="flex shrink-0 items-center justify-end gap-0.5"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <span className="opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Run now`}
                onClick={() => void handleRunBot(envId, routine)}
              >
                <PlayIcon />
              </Button>
            </span>
            <span className="opacity-45 transition-opacity hover:opacity-100 group-hover:opacity-100 focus-within:opacity-100">
              <Menu>
                <MenuTrigger
                  render={
                    <Button size="icon-xs" variant="ghost-muted" aria-label={gt`More actions`} />
                  }
                >
                  <MoreHorizontalIcon />
                </MenuTrigger>
                <MenuPopup align="end">
                  <MenuItem onClick={() => void handleRunBot(envId, routine)}>
                    <PlayIcon />
                    <T>Run now</T>
                  </MenuItem>
                  <MenuItem
                    onClick={() => {
                      setSelectedTaskKey(null);
                      openEditBot(envId, routine);
                    }}
                  >
                    <PencilIcon />
                    <T>Edit</T>
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem
                    variant="destructive"
                    onClick={() => void handleDeleteBot(envId, routine)}
                  >
                    <Trash2Icon />
                    <T>Delete</T>
                  </MenuItem>
                </MenuPopup>
              </Menu>
            </span>
            <div className="ms-1 flex items-center">
              <Switch
                size="sm"
                checked={routine.enabled}
                aria-label={gt`Toggle ${{ name: routine.name }}`}
                onCheckedChange={() => void handleToggleBot(envId, routine)}
              />
            </div>
          </div>
        </div>
      );
    }

    const { environmentId: envId, task } = item;
    const delivery = task.delivery ?? null;
    const deliveryLabel =
      delivery?.mode === "channel" && delivery.channelId
        ? `#${channelName(envId, delivery.channelId)}`
        : delivery?.mode === "assistant"
          ? `@${assistantName(envId, delivery.assistantId)}`
          : gt`Thread only`;
    const statusTone =
      task.lastRunStatus === "succeeded"
        ? "bg-success"
        : task.lastRunStatus === "running"
          ? "bg-info"
          : task.lastRunStatus === "failed"
            ? "bg-destructive"
            : task.enabled
              ? "bg-primary/70"
              : "bg-muted-foreground/50";
    const statusLabel =
      task.lastRunStatus === "succeeded"
        ? gt`Succeeded`
        : task.lastRunStatus === "running"
          ? gt`Running`
          : task.lastRunStatus === "failed"
            ? gt`Failed`
            : task.lastRunStatus === "never"
              ? gt`Never run`
              : task.enabled
                ? gt`Scheduled`
                : gt`Paused`;

    return (
      <div
        key={key}
        role="button"
        tabIndex={0}
        onClick={() => setSelectedTaskKey(key)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setSelectedTaskKey(key);
          }
        }}
        className={cn(
          "group grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/25 focus-visible:bg-muted/25 focus-visible:outline-none md:grid-cols-[minmax(0,1fr)_8.5rem_9.5rem_6rem]",
          isSelected && "bg-accent/35 hover:bg-accent/40",
          !task.enabled && "text-muted-foreground",
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={cn(
              "flex size-7.5 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/40 text-muted-foreground",
              !task.enabled && "opacity-65",
            )}
          >
            <TerminalIcon className="size-3.5" />
          </div>
          <div className="min-w-0 flex-1">
            <div
              className={cn(
                "truncate text-sm font-medium",
                task.enabled ? "text-foreground" : "text-foreground/75",
              )}
            >
              {task.title}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
              <span className="truncate">{projectName(envId, task.projectId)}</span>
              <span className="opacity-45">·</span>
              <span className="truncate text-foreground/75">{deliveryLabel}</span>
              {showEnvInMeta ? (
                <>
                  <span className="opacity-45">·</span>
                  <span className="inline-flex shrink-0 items-center gap-1">
                    <EnvironmentMachineIcon
                      aria-hidden
                      kind={resolveEnvironmentMachineKind(
                        environmentById(envId)?.serverConfig ?? null,
                      )}
                      className="size-3 shrink-0"
                    />
                    <span>{environmentLabel(envId)}</span>
                  </span>
                </>
              ) : null}
              {delivery?.syncFeishu ? (
                <span className="shrink-0 rounded bg-muted/70 px-1.5 py-0 text-2xs font-medium text-muted-foreground">
                  <T>Feishu sync</T>
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="hidden truncate text-xs tabular-nums text-foreground/80 md:block">
          {formatNormalSchedule(task)}
        </div>

        <div className="hidden items-center gap-1.5 truncate text-xs tabular-nums text-muted-foreground md:inline-flex">
          <span className={cn("size-1.5 shrink-0 rounded-full", statusTone)} />
          <span className="truncate">
            {statusLabel}
            {task.lastRunAt ? ` · ${formatRelativeTimeLabel(task.lastRunAt)}` : ""}
          </span>
        </div>

        <div
          className="flex shrink-0 items-center justify-end gap-0.5"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <span className="opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Run now`}
              onClick={() => void handleRunNormal(envId, task)}
            >
              <PlayIcon />
            </Button>
          </span>
          <span className="opacity-45 transition-opacity hover:opacity-100 group-hover:opacity-100 focus-within:opacity-100">
            <Menu>
              <MenuTrigger
                render={
                  <Button size="icon-xs" variant="ghost-muted" aria-label={gt`More actions`} />
                }
              >
                <MoreHorizontalIcon />
              </MenuTrigger>
              <MenuPopup align="end">
                <MenuItem onClick={() => void handleRunNormal(envId, task)}>
                  <PlayIcon />
                  <T>Run now</T>
                </MenuItem>
                <MenuItem
                  onClick={() => {
                    setSelectedTaskKey(null);
                    openEditNormal(envId, task);
                  }}
                >
                  <PencilIcon />
                  <T>Edit</T>
                </MenuItem>
                <MenuSeparator />
                <MenuItem
                  variant="destructive"
                  onClick={() => void handleDeleteNormal(envId, task)}
                >
                  <Trash2Icon />
                  <T>Delete</T>
                </MenuItem>
              </MenuPopup>
            </Menu>
          </span>
          <div className="ms-1 flex items-center">
            <Switch
              size="sm"
              checked={task.enabled}
              aria-label={gt`Toggle ${{ title: task.title }}`}
              onCheckedChange={() => void handleToggleNormal(envId, task)}
            />
          </div>
        </div>
      </div>
    );
  };

  const renderDetailSheet = () => {
    if (!selectedItem) return null;
    const isBot = selectedItem.kind === "bot";
    const envId = selectedItem.environmentId;
    const title = isBot ? selectedItem.routine.name : selectedItem.task.title;
    const prompt = isBot ? selectedItem.routine.prompt : selectedItem.task.prompt;
    const enabled = isBot ? selectedItem.routine.enabled : selectedItem.task.enabled;
    const schedule = isBot
      ? formatBotSchedule(selectedItem.routine)
      : formatNormalSchedule(selectedItem.task);
    const ownerLabel = isBot
      ? assistantName(envId, selectedItem.routine.assistantId)
      : projectName(envId, selectedItem.task.projectId);
    const targetLabel = isBot
      ? selectedItem.routine.delivery === "channel" && selectedItem.routine.deliveryChannelId
        ? `#${channelName(envId, selectedItem.routine.deliveryChannelId)}`
        : `@${assistantName(envId, selectedItem.routine.assistantId)}`
      : selectedItem.task.delivery?.mode === "channel" && selectedItem.task.delivery.channelId
        ? `#${channelName(envId, selectedItem.task.delivery.channelId)}`
        : selectedItem.task.delivery?.mode === "assistant"
          ? `@${assistantName(envId, selectedItem.task.delivery.assistantId)}`
          : gt`Thread only`;
    const lastRunAt = isBot ? selectedItem.routine.lastRunAt : selectedItem.task.lastRunAt;
    const syncFeishu = isBot
      ? selectedItem.routine.syncFeishu
      : Boolean(selectedItem.task.delivery?.syncFeishu);
    const quiet = isBot ? selectedItem.routine.quiet : false;

    const statusTone = isBot
      ? selectedItem.routine.lastStatus === "delivered"
        ? "bg-success"
        : selectedItem.routine.lastStatus === "running"
          ? "bg-info"
          : selectedItem.routine.lastStatus === "failed"
            ? "bg-destructive"
            : enabled
              ? "bg-primary/70"
              : "bg-muted-foreground/50"
      : selectedItem.task.lastRunStatus === "succeeded"
        ? "bg-success"
        : selectedItem.task.lastRunStatus === "running"
          ? "bg-info"
          : selectedItem.task.lastRunStatus === "failed"
            ? "bg-destructive"
            : enabled
              ? "bg-primary/70"
              : "bg-muted-foreground/50";
    const statusLabel = isBot
      ? selectedItem.routine.lastStatus === "delivered"
        ? gt`Delivered`
        : selectedItem.routine.lastStatus === "running"
          ? gt`Running`
          : selectedItem.routine.lastStatus === "failed"
            ? gt`Failed`
            : selectedItem.routine.lastStatus === "silent"
              ? gt`Quiet`
              : enabled
                ? gt`Scheduled`
                : gt`Paused`
      : selectedItem.task.lastRunStatus === "succeeded"
        ? gt`Succeeded`
        : selectedItem.task.lastRunStatus === "running"
          ? gt`Running`
          : selectedItem.task.lastRunStatus === "failed"
            ? gt`Failed`
            : selectedItem.task.lastRunStatus === "never"
              ? gt`Never run`
              : enabled
                ? gt`Scheduled`
                : gt`Paused`;

    return (
      <Sheet
        open={selectedItem !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedTaskKey(null);
        }}
      >
        <SheetPopup side="right" layerClassName="z-[60]">
          <div className="flex h-full flex-col">
            <SheetHeader>
              <SheetTitle>{title}</SheetTitle>
              <SheetDescription>
                {isBot ? gt`Assistant` : gt`Standard`} · {environmentLabel(envId)}
              </SheetDescription>
            </SheetHeader>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="text-2xs font-medium text-muted-foreground">
                    <T>Status</T>
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs">
                    <span>{enabled ? gt`Active` : gt`Paused`}</span>
                    <Switch
                      size="sm"
                      checked={enabled}
                      aria-label={gt`Toggle ${{ title }}`}
                      onCheckedChange={() => {
                        if (isBot) void handleToggleBot(envId, selectedItem.routine);
                        else void handleToggleNormal(envId, selectedItem.task);
                      }}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="text-2xs font-medium text-muted-foreground">
                    <T>Schedule</T>
                  </div>
                  <div className="flex h-[34px] items-center rounded-lg border border-border/60 bg-muted/20 px-3 text-xs tabular-nums">
                    {schedule}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="text-2xs font-medium text-muted-foreground">
                    {isBot ? <T>Assistant</T> : <T>Project</T>}
                  </div>
                  <div className="truncate rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs">
                    {ownerLabel}
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="text-2xs font-medium text-muted-foreground">
                    <T>Last run</T>
                  </div>
                  <div className="flex items-center gap-1.5 truncate rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs tabular-nums">
                    <span className={cn("size-1.5 shrink-0 rounded-full", statusTone)} />
                    <span className="truncate">
                      {statusLabel}
                      {lastRunAt ? ` · ${formatRelativeTimeLabel(lastRunAt)}` : ""}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-2xs font-medium text-muted-foreground">
                  <T>Send result to</T>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs">
                  <span>{targetLabel}</span>
                  {quiet ? (
                    <Badge size="sm" variant="secondary">
                      <T>Quiet if empty</T>
                    </Badge>
                  ) : null}
                  {syncFeishu ? (
                    <Badge size="sm" variant="secondary">
                      <T>Feishu sync</T>
                    </Badge>
                  ) : null}
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-2xs font-medium text-muted-foreground">
                  <T>Prompt</T>
                </div>
                <div className="whitespace-pre-wrap break-words rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5 text-xs leading-relaxed text-foreground/85">
                  {prompt}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border/50 px-5 py-3">
              <Button
                size="sm"
                variant="ghost-destructive"
                onClick={() => {
                  setSelectedTaskKey(null);
                  if (isBot) void handleDeleteBot(envId, selectedItem.routine);
                  else void handleDeleteNormal(envId, selectedItem.task);
                }}
              >
                <Trash2Icon className="size-3.5" />
                <T>Delete</T>
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (isBot) void handleRunBot(envId, selectedItem.routine);
                    else void handleRunNormal(envId, selectedItem.task);
                  }}
                >
                  <PlayIcon className="size-3.5" />
                  <T>Run now</T>
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setSelectedTaskKey(null);
                    if (isBot) openEditBot(envId, selectedItem.routine);
                    else openEditNormal(envId, selectedItem.task);
                  }}
                >
                  <PencilIcon className="size-3.5" />
                  <T>Edit</T>
                </Button>
              </div>
            </div>
          </div>
        </SheetPopup>
      </Sheet>
    );
  };

  const categoryItems: ReadonlyArray<{
    readonly key: CategoryFilter;
    readonly label: string;
    readonly count: number;
  }> = [
    { key: "all", label: gt`All tasks`, count: totalCount },
    { key: "bot", label: gt`Assistant`, count: allBotItems.length },
    { key: "normal", label: gt`Standard`, count: allNormalItems.length },
  ];

  const statusItems: ReadonlyArray<{
    readonly key: StatusFilter;
    readonly label: string;
    readonly count?: number;
  }> = [
    { key: "all", label: gt`All` },
    { key: "enabled", label: gt`Active`, count: activeCount },
    { key: "paused", label: gt`Paused`, count: pausedCount },
  ];

  const hasConnectedEnvironment = connectedEnvironments.length > 0;
  const botScheduleLabels: Record<BotRoutineScheduleKind, string> = {
    weekdays: gt`Weekdays`,
    daily: gt`Every day`,
    weekly: gt`Weekly`,
    interval: gt`Interval`,
    once: gt`One-time`,
  };
  const normalScheduleLabels: Record<UnifiedEditorDraft["normalScheduleKind"], string> = {
    fixed_time: gt`Daily fixed time`,
    interval: gt`Interval`,
    once: gt`One-time`,
    webhook: gt`Webhook`,
  };

  return (
    <SettingsPageContainer width="wide">
      <SettingsSection
        {...setting("scheduled-tasks")}
        variant="plain"
        headerAction={
          <div className="-me-2 flex items-center gap-2">
            <span className="hidden text-xs text-muted-foreground tabular-nums sm:inline">
              {gt`${{ count: activeCount }} active`}
            </span>
            <Button
              size="xs"
              variant="default"
              disabled={!hasConnectedEnvironment}
              onClick={openNewTask}
            >
              <PlusIcon className="size-3.5" />
              <T>New task</T>
            </Button>
          </div>
        }
      >
        {draft === null ? (
          <div className="space-y-3" data-testid="scheduled-tasks-page">
            {/* Top Filter Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="tablist"
                  aria-label={gt`Filter by category`}
                  className="inline-flex items-center gap-0.5 rounded-lg bg-muted/50 p-0.5"
                >
                  {categoryItems.map((item) => {
                    const selected = categoryFilter === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setCategoryFilter(item.key)}
                        className={cn(
                          "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                          selected
                            ? "bg-background text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <span>{item.label}</span>
                        <span className="text-2xs tabular-nums opacity-70">{item.count}</span>
                      </button>
                    );
                  })}
                </div>

                <div
                  role="tablist"
                  aria-label={gt`Filter by status`}
                  className="inline-flex items-center gap-0.5 rounded-lg bg-muted/50 p-0.5"
                >
                  {statusItems.map((item) => {
                    const selected = statusFilter === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setStatusFilter(item.key)}
                        className={cn(
                          "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                          selected
                            ? "bg-background text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <span>{item.label}</span>
                        {item.count !== undefined ? (
                          <span className="text-2xs tabular-nums opacity-70">{item.count}</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {uniqueAssistants.length > 0 || uniqueChannels.length > 0 ? (
                  <Popover open={filterPopoverOpen} onOpenChange={setFilterPopoverOpen}>
                    <PopoverTrigger
                      render={
                        <Button
                          size="sm"
                          variant={entityFilter ? "secondary" : "outline"}
                          aria-label={gt`Filter by assistant or channel`}
                        />
                      }
                    >
                      <ListFilterIcon className="size-3.5" />
                      <span className="max-w-32 truncate">
                        {entityFilter
                          ? `${entityFilter.kind === "channel" ? "#" : ""}${entityFilter.name}`
                          : gt`Assistant / Channel`}
                      </span>
                      <ChevronDownIcon className="size-3 opacity-60" />
                    </PopoverTrigger>
                    <PopoverPopup align="end" padding="compact" width="sm">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between px-2 py-1 text-2xs font-medium text-muted-foreground">
                          <T>By assistant</T>
                        </div>
                        {visibleFilterAssistants.length > 0 ? (
                          visibleFilterAssistants.map((entry) => {
                            const selected =
                              entityFilter?.kind === "assistant" &&
                              entityFilter.name === entry.name;
                            return (
                              <button
                                key={`assistant:${entry.name}`}
                                type="button"
                                onClick={() => {
                                  setEntityFilter(
                                    selected ? null : { kind: "assistant", name: entry.name },
                                  );
                                  setFilterPopoverOpen(false);
                                }}
                                className={cn(
                                  "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                                  selected
                                    ? "bg-accent text-foreground font-medium"
                                    : "text-foreground/85 hover:bg-muted/50",
                                )}
                              >
                                <span className="flex min-w-0 items-center gap-2">
                                  <BotIcon className="size-3.5 shrink-0 text-muted-foreground" />
                                  <span className="truncate">{entry.name}</span>
                                </span>
                                <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
                                  {entry.count}
                                </span>
                              </button>
                            );
                          })
                        ) : (
                          <p className="px-2 py-1 text-2xs text-muted-foreground">
                            <T>No matching assistants</T>
                          </p>
                        )}

                        <div className="my-1 border-t border-border/50" />

                        <div className="flex items-center justify-between px-2 py-1 text-2xs font-medium text-muted-foreground">
                          <T>By channel</T>
                        </div>
                        {visibleFilterChannels.length > 0 ? (
                          visibleFilterChannels.map((entry) => {
                            const selected =
                              entityFilter?.kind === "channel" && entityFilter.name === entry.name;
                            return (
                              <button
                                key={`channel:${entry.name}`}
                                type="button"
                                onClick={() => {
                                  setEntityFilter(
                                    selected ? null : { kind: "channel", name: entry.name },
                                  );
                                  setFilterPopoverOpen(false);
                                }}
                                className={cn(
                                  "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                                  selected
                                    ? "bg-accent text-foreground font-medium"
                                    : "text-foreground/85 hover:bg-muted/50",
                                )}
                              >
                                <span className="flex min-w-0 items-center gap-2">
                                  <HashIcon className="size-3.5 shrink-0 text-muted-foreground" />
                                  <span className="truncate">{entry.name}</span>
                                </span>
                                <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
                                  {entry.count}
                                </span>
                              </button>
                            );
                          })
                        ) : (
                          <p className="px-2 py-1 text-2xs text-muted-foreground">
                            <T>No matching channels</T>
                          </p>
                        )}

                        {hiddenEmptyEntityCount > 0 ? (
                          <>
                            <div className="my-1 border-t border-border/50" />
                            <label className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-2xs text-muted-foreground hover:bg-muted/40">
                              <span>
                                {gt`Show empty items (${{ count: hiddenEmptyEntityCount }})`}
                              </span>
                              <Checkbox
                                checked={showZeroEntities}
                                onCheckedChange={(checked) => setShowZeroEntities(checked === true)}
                              />
                            </label>
                          </>
                        ) : null}
                      </div>
                    </PopoverPopup>
                  </Popover>
                ) : null}

                <div className="w-48 shrink-0 sm:w-56">
                  <InputGroup>
                    <InputGroupAddon align="inline-start">
                      <SearchIcon className="size-3.5 text-muted-foreground" />
                    </InputGroupAddon>
                    <InputGroupInput
                      size="sm"
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={gt`Search tasks, assistants, channels...`}
                    />
                    {query ? (
                      <InputGroupAddon align="inline-end">
                        <Button
                          size="icon-micro"
                          variant="ghost-muted"
                          aria-label={gt`Clear search`}
                          onClick={() => setQuery("")}
                        >
                          <XIcon />
                        </Button>
                      </InputGroupAddon>
                    ) : null}
                  </InputGroup>
                </div>
              </div>
            </div>

            {entityFilter ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setEntityFilter(null)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-accent/60 px-2.5 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
                >
                  {entityFilter.kind === "channel" ? (
                    <HashIcon className="size-3" />
                  ) : (
                    <BotIcon className="size-3" />
                  )}
                  <span>{entityFilter.name}</span>
                  <XIcon className="size-3 opacity-70" />
                </button>
              </div>
            ) : null}

            {/* Task Table Card */}
            <SettingsGroup divided={false} className="overflow-hidden">
              {!hasConnectedEnvironment ? (
                <div className="flex min-h-56 items-center justify-center p-6 text-center text-sm text-muted-foreground">
                  <T>Connecting to environment…</T>
                </div>
              ) : visibleItems.length === 0 ? (
                <div className="flex min-h-64 items-center justify-center p-6">
                  <Empty>
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <Clock3Icon />
                      </EmptyMedia>
                      <EmptyTitle>
                        {hasActiveFilterOrQuery ? (
                          <T>No matching tasks</T>
                        ) : (
                          <T>No scheduled tasks yet</T>
                        )}
                      </EmptyTitle>
                      <EmptyDescription>
                        {hasActiveFilterOrQuery ? (
                          <T>Try adjusting your search or selected filter.</T>
                        ) : (
                          <T>
                            Create a standard or assistant scheduled task and route its results to
                            any assistant or channel.
                          </T>
                        )}
                      </EmptyDescription>
                    </EmptyHeader>
                    {hasActiveFilterOrQuery ? (
                      <Button size="sm" variant="outline" onClick={resetAllFilters}>
                        <T>Clear filters</T>
                      </Button>
                    ) : null}
                  </Empty>
                </div>
              ) : (
                <div>
                  <div className="hidden grid-cols-[minmax(0,1fr)_8.5rem_9.5rem_6rem] items-center gap-3 border-b border-border/50 bg-muted/15 px-4 py-2 text-2xs font-medium text-muted-foreground md:grid">
                    <div>
                      <T>Task</T>
                    </div>
                    <div>
                      <T>Schedule</T>
                    </div>
                    <div>
                      <T>Last run</T>
                    </div>
                    <div className="text-right">
                      <T>Actions</T>
                    </div>
                  </div>
                  <div className="divide-y divide-border/50">{visibleItems.map(renderTaskRow)}</div>
                </div>
              )}
            </SettingsGroup>

            {renderDetailSheet()}
          </div>
        ) : (
          <SettingsGroup
            divided={false}
            data-testid="scheduled-tasks-page"
            className="overflow-hidden"
          >
            <div className="flex min-h-12 shrink-0 items-center justify-between gap-3 border-b border-border/50 px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <Button size="xs" variant="ghost-muted" onClick={() => setDraft(null)}>
                  <ChevronLeftIcon className="size-3.5" />
                  <T>Back</T>
                </Button>
                <span className="truncate text-sm font-medium text-foreground">
                  {draft.existingBotRoutine || draft.existingNormalTask ? (
                    <T>Edit scheduled task</T>
                  ) : (
                    <T>New scheduled task</T>
                  )}
                </span>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
              {!draft.existingBotRoutine && !draft.existingNormalTask ? (
                <div className="space-y-1.5">
                  <Label>
                    <T>Task type</T>
                  </Label>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          kind: "bot",
                          deliveryMode:
                            draft.deliveryMode === "thread" ? "assistant" : draft.deliveryMode,
                          quiet: true,
                        })
                      }
                      className={cn(
                        "flex cursor-pointer flex-col gap-1 rounded-lg border p-3 text-left transition-colors",
                        draft.kind === "bot"
                          ? "border-ring bg-accent/50"
                          : "border-border/60 bg-background/40 hover:bg-muted/25",
                      )}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                        <BotIcon className="size-4 text-primary" />
                        <span>
                          <T>Assistant scheduled task</T>
                        </span>
                      </div>
                      <div className="text-2xs text-muted-foreground">
                        <T>Runs with an assistant, memory, and proactive reporting</T>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          kind: "normal",
                          quiet: false,
                        })
                      }
                      className={cn(
                        "flex cursor-pointer flex-col gap-1 rounded-lg border p-3 text-left transition-colors",
                        draft.kind === "normal"
                          ? "border-ring bg-accent/50"
                          : "border-border/60 bg-background/40 hover:bg-muted/25",
                      )}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                        <TerminalIcon className="size-4 text-muted-foreground" />
                        <span>
                          <T>Standard scheduled task</T>
                        </span>
                      </div>
                      <div className="text-2xs text-muted-foreground">
                        <T>Runs a coding thread in a workspace project or via webhook</T>
                      </div>
                    </button>
                  </div>
                </div>
              ) : null}

              {connectedEnvironments.length > 1 ? (
                <div className="space-y-1.5">
                  <Label htmlFor="st-environment">
                    <T>Environment</T>
                  </Label>
                  {draft.existingBotRoutine || draft.existingNormalTask ? (
                    <div className="flex h-8 items-center gap-2 rounded-lg border border-border/60 bg-muted/20 px-3 text-xs text-muted-foreground">
                      <EnvironmentMachineIcon
                        aria-hidden
                        kind={resolveEnvironmentMachineKind(
                          environmentById(draft.environmentId)?.serverConfig ?? null,
                        )}
                        className="size-3.5 shrink-0"
                      />
                      <span>{environmentLabel(draft.environmentId)}</span>
                    </div>
                  ) : (
                    <Select
                      value={draft.environmentId}
                      onValueChange={(value) => {
                        if (value) changeDraftEnvironment(value as EnvironmentId);
                      }}
                    >
                      <div className="grid grid-cols-1">
                        <SelectTrigger id="st-environment" size="sm">
                          <SelectValue>{environmentLabel(draft.environmentId)}</SelectValue>
                        </SelectTrigger>
                      </div>
                      <SelectPopup>
                        {connectedEnvironments.map((env) => (
                          <SelectItem key={env.environmentId} value={env.environmentId}>
                            {environmentLabel(env.environmentId)}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  )}
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="st-name">
                    <T>Task name</T>
                  </Label>
                  <Input
                    id="st-name"
                    size="sm"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    placeholder={gt`e.g. Morning project briefing`}
                  />
                </div>

                {draft.kind === "bot" ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="st-assistant">
                      <T>Assistant</T>
                    </Label>
                    <Select
                      value={draft.assistantId}
                      disabled={editorAssistants.length === 0}
                      onValueChange={(value) => {
                        if (typeof value === "string") {
                          setDraft({
                            ...draft,
                            assistantId: value,
                            deliveryAssistantId: value,
                          });
                        }
                      }}
                    >
                      <div className="grid grid-cols-1">
                        <SelectTrigger id="st-assistant" size="sm">
                          <SelectValue>
                            {editorAssistants.length === 0
                              ? gt`No assistants available`
                              : assistantName(draft.environmentId, draft.assistantId)}
                          </SelectValue>
                        </SelectTrigger>
                      </div>
                      <SelectPopup>
                        {editorAssistants.map((assistant) => (
                          <SelectItem key={assistant.id} value={assistant.id}>
                            {assistant.name}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label htmlFor="st-project">
                      <T>Project</T>
                    </Label>
                    <Select
                      value={draft.projectId}
                      disabled={editorProjects.length === 0}
                      onValueChange={(value) => {
                        if (typeof value === "string") {
                          setDraft({ ...draft, projectId: value });
                        }
                      }}
                    >
                      <div className="grid grid-cols-1">
                        <SelectTrigger id="st-project" size="sm">
                          <SelectValue>
                            {editorProjects.length === 0
                              ? gt`No projects available`
                              : (editorProjects.find((p) => p.id === draft.projectId)?.title ??
                                gt`Workspace`)}
                          </SelectValue>
                        </SelectTrigger>
                      </div>
                      <SelectPopup>
                        {editorProjects.map((project) => (
                          <SelectItem key={project.id} value={project.id}>
                            {project.title}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="st-freq">
                    <T>Schedule</T>
                  </Label>
                  {draft.kind === "bot" ? (
                    <Select
                      value={draft.botScheduleKind}
                      onValueChange={(value) => {
                        if (value) {
                          setDraft({
                            ...draft,
                            botScheduleKind: value as BotRoutineScheduleKind,
                          });
                        }
                      }}
                    >
                      <div className="grid grid-cols-1">
                        <SelectTrigger id="st-freq" size="sm">
                          <SelectValue>{botScheduleLabels[draft.botScheduleKind]}</SelectValue>
                        </SelectTrigger>
                      </div>
                      <SelectPopup>
                        {(["weekdays", "daily", "weekly", "interval", "once"] as const).map(
                          (kind) => (
                            <SelectItem key={kind} value={kind}>
                              {botScheduleLabels[kind]}
                            </SelectItem>
                          ),
                        )}
                      </SelectPopup>
                    </Select>
                  ) : (
                    <Select
                      value={draft.normalScheduleKind}
                      onValueChange={(value) => {
                        if (value) {
                          setDraft({
                            ...draft,
                            normalScheduleKind: value as UnifiedEditorDraft["normalScheduleKind"],
                          });
                        }
                      }}
                    >
                      <div className="grid grid-cols-1">
                        <SelectTrigger id="st-freq" size="sm">
                          <SelectValue>
                            {normalScheduleLabels[draft.normalScheduleKind]}
                          </SelectValue>
                        </SelectTrigger>
                      </div>
                      <SelectPopup>
                        {(["fixed_time", "interval", "once", "webhook"] as const).map((kind) => (
                          <SelectItem key={kind} value={kind}>
                            {normalScheduleLabels[kind]}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  )}
                </div>

                <div className="space-y-1.5">
                  {(draft.kind === "bot" && draft.botScheduleKind === "interval") ||
                  (draft.kind === "normal" && draft.normalScheduleKind === "interval") ? (
                    <>
                      <Label htmlFor="st-interval">
                        <T>Interval (minutes)</T>
                      </Label>
                      <Input
                        id="st-interval"
                        size="sm"
                        type="number"
                        min={1}
                        value={draft.intervalMinutes}
                        onChange={(e) => setDraft({ ...draft, intervalMinutes: e.target.value })}
                      />
                    </>
                  ) : (draft.kind === "bot" && draft.botScheduleKind === "once") ||
                    (draft.kind === "normal" && draft.normalScheduleKind === "once") ? (
                    <>
                      <Label htmlFor="st-runat">
                        <T>Run at</T>
                      </Label>
                      <Input
                        id="st-runat"
                        size="sm"
                        type="datetime-local"
                        value={draft.runAtLocal}
                        onChange={(e) => setDraft({ ...draft, runAtLocal: e.target.value })}
                      />
                    </>
                  ) : draft.kind === "normal" && draft.normalScheduleKind === "webhook" ? (
                    <>
                      <Label>
                        <T>Trigger</T>
                      </Label>
                      <div className="flex h-7.5 items-center rounded-lg border border-border/60 bg-muted/20 px-3 text-xs text-muted-foreground">
                        <T>Webhook URL is generated after saving</T>
                      </div>
                    </>
                  ) : (
                    <>
                      <Label htmlFor="st-time">
                        <T>Time</T>
                      </Label>
                      <div className="flex gap-2">
                        {draft.kind === "bot" && draft.botScheduleKind === "weekly" ? (
                          <Select
                            value={String(draft.weekday)}
                            onValueChange={(value) => {
                              if (value !== null) {
                                setDraft({ ...draft, weekday: Number(value) });
                              }
                            }}
                          >
                            <div className="grid w-24 shrink-0 grid-cols-1">
                              <SelectTrigger aria-label={gt`Weekday`} size="sm">
                                <SelectValue>
                                  {weekdayLabels[draft.weekday] ?? weekdayLabels[1]}
                                </SelectValue>
                              </SelectTrigger>
                            </div>
                            <SelectPopup>
                              {weekdayLabels.map((label, idx) => (
                                <SelectItem key={label} value={String(idx)}>
                                  {label}
                                </SelectItem>
                              ))}
                            </SelectPopup>
                          </Select>
                        ) : null}
                        <div className="min-w-0 flex-1">
                          <Input
                            id="st-time"
                            size="sm"
                            type="time"
                            value={draft.timeOfDay}
                            onChange={(e) => setDraft({ ...draft, timeOfDay: e.target.value })}
                          />
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="st-prompt">
                  <T>Prompt</T>
                </Label>
                <Textarea
                  id="st-prompt"
                  size="sm"
                  value={draft.prompt}
                  onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
                  rows={4}
                  placeholder={gt`Describe what to check, summarize, or run when triggered...`}
                />
              </div>

              <div className="space-y-3 rounded-lg border border-border/60 bg-muted/15 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">
                    <T>Send result to</T>
                  </span>
                  <span className="text-2xs text-muted-foreground">
                    <T>Route output to an assistant or channel</T>
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, deliveryMode: "assistant" })}
                    className={cn(
                      "inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                      draft.deliveryMode === "assistant"
                        ? "border-ring bg-accent/60 text-foreground"
                        : "border-border/60 bg-background/50 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <MessageSquareIcon className="size-3.5" />
                    <span>
                      <T>Assistant DM</T>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, deliveryMode: "channel" })}
                    className={cn(
                      "inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                      draft.deliveryMode === "channel"
                        ? "border-ring bg-accent/60 text-foreground"
                        : "border-border/60 bg-background/50 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <HashIcon className="size-3.5" />
                    <span>
                      <T>Channel</T>
                    </span>
                  </button>
                  {draft.kind === "normal" ? (
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, deliveryMode: "thread" })}
                      className={cn(
                        "inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                        draft.deliveryMode === "thread"
                          ? "border-ring bg-accent/60 text-foreground"
                          : "border-border/60 bg-background/50 text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <InboxIcon className="size-3.5" />
                      <span>
                        <T>Thread only</T>
                      </span>
                    </button>
                  ) : null}
                </div>

                {draft.deliveryMode === "assistant" ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="st-delivery-assistant">
                      <T>Target assistant</T>
                    </Label>
                    <Select
                      value={draft.deliveryAssistantId}
                      disabled={editorAssistants.length === 0}
                      onValueChange={(value) => {
                        if (typeof value === "string") {
                          setDraft({
                            ...draft,
                            deliveryAssistantId: value,
                            ...(draft.kind === "bot" ? { assistantId: value } : {}),
                          });
                        }
                      }}
                    >
                      <div className="grid grid-cols-1">
                        <SelectTrigger id="st-delivery-assistant" size="sm">
                          <SelectValue>
                            {editorAssistants.length === 0
                              ? gt`No assistants available`
                              : `@${assistantName(draft.environmentId, draft.deliveryAssistantId)}`}
                          </SelectValue>
                        </SelectTrigger>
                      </div>
                      <SelectPopup>
                        {editorAssistants.map((assistant) => (
                          <SelectItem key={assistant.id} value={assistant.id}>
                            @{assistant.name}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>
                ) : null}

                {draft.deliveryMode === "channel" ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="st-delivery-channel">
                      <T>Target channel</T>
                    </Label>
                    <Select
                      value={draft.deliveryChannelId}
                      disabled={editorChannels.length === 0}
                      onValueChange={(value) => {
                        if (typeof value === "string") {
                          setDraft({ ...draft, deliveryChannelId: value });
                        }
                      }}
                    >
                      <div className="grid grid-cols-1">
                        <SelectTrigger id="st-delivery-channel" size="sm">
                          <SelectValue>
                            {editorChannels.length === 0
                              ? gt`No channels available`
                              : `#${channelName(draft.environmentId, draft.deliveryChannelId)}`}
                          </SelectValue>
                        </SelectTrigger>
                      </div>
                      <SelectPopup>
                        {editorChannels.map((channel) => (
                          <SelectItem key={channel.id} value={channel.id}>
                            #{channel.name}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>
                ) : null}

                {draft.kind === "bot" ? (
                  <div className="flex items-center justify-between gap-3 border-t border-border/50 pt-2.5">
                    <div>
                      <div className="text-xs font-medium text-foreground">
                        <T>Stay quiet when there is nothing new</T>
                      </div>
                      <div className="text-2xs text-muted-foreground">
                        <T>Skip sending a message when no updates or issues are found</T>
                      </div>
                    </div>
                    <Switch
                      size="sm"
                      checked={draft.quiet}
                      aria-label={gt`Stay quiet when there is nothing new`}
                      onCheckedChange={() => setDraft({ ...draft, quiet: !draft.quiet })}
                    />
                  </div>
                ) : null}

                {draft.deliveryMode !== "thread" ? (
                  <div className="flex items-center justify-between gap-3 border-t border-border/50 pt-2.5">
                    <div>
                      <div className="text-xs font-medium text-foreground">
                        <T>Also send to Feishu</T>
                      </div>
                      <div className="text-2xs text-muted-foreground">
                        <T>Forward the result to the bound Feishu conversation</T>
                      </div>
                    </div>
                    <Switch
                      size="sm"
                      checked={draft.syncFeishu}
                      aria-label={gt`Also send to Feishu`}
                      onCheckedChange={() => setDraft({ ...draft, syncFeishu: !draft.syncFeishu })}
                    />
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border/50 px-4 py-3">
              <Button size="sm" variant="outline" onClick={() => setDraft(null)}>
                <T>Cancel</T>
              </Button>
              <Button size="sm" disabled={saving} onClick={() => void handleSave()}>
                {saving ? <T>Saving…</T> : <T>Save task</T>}
              </Button>
            </div>
          </SettingsGroup>
        )}
      </SettingsSection>
    </SettingsPageContainer>
  );
}
