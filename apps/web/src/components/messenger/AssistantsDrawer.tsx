import type {
  BotAssistant,
  BotChannel,
  BotMemoryTidySchedule,
  BotModelSelection,
  BotRoutine,
  RuntimeMode,
  ServerProvider,
} from "@t3tools/contracts";
import {
  isReasoningControl,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import { useGT } from "gt-react";
import {
  ArrowLeftRightIcon,
  BotIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsUpDownIcon,
  PlusIcon,
  SaveIcon,
  SettingsIcon,
  Trash2Icon,
  TrashIcon,
  XIcon,
} from "lucide-react";
import { type CSSProperties, useEffect, useEffectEvent, useId, useRef, useState } from "react";

import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { Button } from "../ui/button";
import {
  type AssistantSubpage,
  JobSubpage,
  MemorySubpage,
  ProfileSubpage,
  RulesSubpage,
  WorkspaceDispatchSubpage,
} from "./AssistantSubpages";
import {
  BotRoutinesTab,
  MatterTriageSubpage,
  matterTriageSummary,
  ProactiveSubpage,
  proactiveSummary,
  RoutineEditorSubpage,
} from "./BotProactiveSubpages";
import { ClearHistoryDialog } from "./ClearHistoryDialog";
import { type ArcTabItem, CurvedTabBar } from "./CurvedTabBar";
import { AssistantFace, BotFace, botLook } from "./Faces";
import { FeishuBotPanel, feishuStateOf, feishuStatusSummary } from "./FeishuBotPanel";
import { usePrimarySettings } from "~/hooks/useSettings";
import { useFlash } from "./messengerContext";
import { assistantOf, type MxSpace } from "./messengerModel";
import type { BotSpaceConnection } from "./useBotSpace";

const RUNTIME_MODES: ReadonlyArray<RuntimeMode> = [
  "approval-required",
  "auto-accept-edits",
  "auto",
  "full-access",
];
const RUNTIME_MODE_WORD: Record<RuntimeMode, string> = {
  "approval-required": "每步需确认",
  "auto-accept-edits": "自动接受改动",
  auto: "自动执行",
  "full-access": "完全访问",
};
const FOLLOW_DEFAULT = "__default__";
const AUTO_SAVE_DEBOUNCE_MS = 400;

type RootTab = "general" | "routines" | "collab";

function blankAssistant(): BotAssistant {
  return {
    id: `a-${Math.random().toString(36).slice(2, 8)}`,
    name: "",
    tagline: "",
    job: "",
    canDispatch: false,
    workspaceRoot: "",
    modelSelection: null,
    runtimeMode: "full-access",
  };
}

function useDispatchSummary(draft: BotAssistant): string {
  const gt = useGT();
  const conc =
    draft.maxConcurrency !== undefined && draft.maxConcurrency > 0
      ? gt`Task limit: ${{ count: draft.maxConcurrency }}`
      : gt`Unlimited parallel tasks`;
  if (!draft.canDispatch) return conc;
  return `可派活 · ${conc}`;
}

function MovingBoxAndGoodbye() {
  const gt = useGT();
  return (
    <>
      <svg
        className="mx-botset-box absolute -right-4 bottom-0"
        width="36"
        height="36"
        viewBox="0 0 36 36"
      >
        <path d="M18 15Q15 5 6 5Q7 12 18 15" className="fill-success" />
        <path d="M18 15Q18 4 29 1Q28 11 18 15" className="fill-success-foreground" />
        <rect
          x="4"
          y="12"
          width="28"
          height="21"
          rx="3"
          className="fill-warning stroke-warning-foreground"
        />
        <path d="M4 18H32" className="stroke-warning-foreground" />
        <path d="M15 12H21V22L18 20L15 22Z" className="fill-zinc-25/75" />
        <g fill="var(--mx-badge-ink)" stroke="var(--mx-panel)">
          <circle cx="4" cy="23" r="3.5" />
          <circle cx="32" cy="23" r="3.5" />
        </g>
      </svg>
      <span className="mx-botset-goodbye absolute right-5 bottom-full mb-1 rounded-xl rounded-br-sm bg-(--mx-fg) px-2 py-1 text-2xs font-medium whitespace-nowrap text-(--mx-panel)">
        {gt`See you!`}
      </span>
    </>
  );
}

function AssistantEditor(props: {
  readonly space: MxSpace;
  readonly botSpace: BotSpaceConnection;
  readonly assistant: BotAssistant | null;
  readonly assistants: ReadonlyArray<BotAssistant>;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly channels: ReadonlyArray<BotChannel>;
  readonly initialRoutineId?: string | undefined;
  readonly onShowList: () => void;
  readonly onCreatedAssistant?: ((assistantId: string) => void) | undefined;
  readonly onClearHistory?: ((channelId: string) => void) | undefined;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const flash = useFlash();
  const [draft, setDraft] = useState<BotAssistant>(() => props.assistant ?? blankAssistant());
  const [deletion, setDeletion] = useState<"confirm" | "pending" | "leaving" | null>(null);
  // The server snapshot can drop this assistant before the delete command resolves.
  const base = props.assistant ?? (deletion === "pending" || deletion === "leaving" ? draft : null);
  const isNew = base === null;
  const scrollRef = useRef<HTMLDivElement>(null);
  const rigRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef<BotAssistant>(draft);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const microtaskQueuedRef = useRef(false);
  const inFlightRef = useRef(false);
  const dirtyRef = useRef(false);
  const dispatch = useDispatchSummary(draft);
  const savedNotesRaw = base === null ? "" : (props.botSpace.snapshot?.notes?.[base.id] ?? "");
  const memoryHistory =
    base === null ? [] : (props.botSpace.snapshot?.memoryHistory?.[base.id] ?? []);
  const [editedNotes, setEditedNotes] = useState<string | null>(null);
  const notesRaw = editedNotes ?? savedNotesRaw;
  const initialRoutine =
    !isNew && props.initialRoutineId !== undefined
      ? ((props.botSpace.snapshot?.routines ?? []).find(
          (routine) => routine.id === props.initialRoutineId && routine.assistantId === base.id,
        ) ?? null)
      : null;
  const panelId = useId();
  const [tab, setTab] = useState<RootTab>(() =>
    !isNew && props.initialRoutineId !== undefined ? "routines" : "general",
  );
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [subpage, setSubpage] = useState<AssistantSubpage | null>(() =>
    isNew ? "profile" : initialRoutine !== null ? "routine-edit" : null,
  );
  const [editingRoutine, setEditingRoutine] = useState<BotRoutine | null>(() => initialRoutine);
  const [saving, setSaving] = useState(false);
  const [savingMemorySetting, setSavingMemorySetting] = useState(false);
  const [savingMemoryTidyModel, setSavingMemoryTidyModel] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [tidyingNotes, setTidyingNotes] = useState(false);
  const [undoingHistoryId, setUndoingHistoryId] = useState<string | null>(null);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [badgeSwingTick, setBadgeSwingTick] = useState(0);
  const dmChannel = !isNew
    ? props.channels.find((channel) => channel.kind === "dm" && channel.assistantId === base.id)
    : undefined;
  const look = botLook(draft.id, draft.avatarInk, draft.avatarShape);
  const workspaceShort =
    draft.workspaceRoot.trim() !== ""
      ? (draft.workspaceRoot.trim().split(/[/\\]/).filter(Boolean).pop() ??
        draft.workspaceRoot.trim())
      : "独立工作目录";
  const globalBackgroundModel = usePrimarySettings((settings) => settings.backgroundModelSelection);
  const inheritedBackgroundModel: BotModelSelection | null =
    props.botSpace.snapshot?.proactive?.backgroundModel ??
    (globalBackgroundModel !== null
      ? {
          instanceId: globalBackgroundModel.instanceId,
          model: globalBackgroundModel.model,
          ...(globalBackgroundModel.options === undefined
            ? {}
            : { options: globalBackgroundModel.options }),
        }
      : null);

  const usable = props.providers.filter((provider) => provider.enabled && provider.installed);
  const selection = draft.modelSelection;
  const provider =
    selection === null
      ? undefined
      : usable.find((candidate) => candidate.instanceId === selection.instanceId);
  const selectedModel =
    selection === null
      ? undefined
      : provider?.models.find((model) => model.slug === selection.model);
  const reasoningDescriptor = selectedModel?.capabilities?.optionDescriptors?.find(
    (descriptor): descriptor is Extract<typeof descriptor, { type: "select" }> =>
      descriptor.type === "select" && isReasoningControl(descriptor),
  );
  const reasoningChoices = reasoningDescriptor
    ? selectableProviderOptionChoices(reasoningDescriptor)
    : [];
  const reasoningValue =
    selection !== null && Array.isArray(selection.options)
      ? selection.options.find(
          (option) => option.id === reasoningDescriptor?.id && typeof option.value === "string",
        )?.value
      : undefined;
  const modes = provider?.supportedRuntimeModes ?? RUNTIME_MODES;
  const name = draft.name.trim();
  const idOkay = /^[a-zA-Z0-9_-]{1,64}$/.test(draft.id);
  const canSave = name !== "" && idOkay && (isNew || draft.id === base.id);
  const ownRoutines = (props.botSpace.snapshot?.routines ?? []).filter(
    (routine) => routine.assistantId === draft.id,
  );
  const activeRoutinesCount = ownRoutines.filter((routine) => routine.enabled).length;
  const rulesCount = (draft.ways?.length ?? 0) + (draft.rules?.length ?? 0);
  const feishu = feishuStateOf(props.botSpace.snapshot, draft.id);
  const feishuLabel = feishu?.configured
    ? `飞书 · ${feishuStatusSummary(feishu)}`
    : feishu?.registration?.status === "pending"
      ? "飞书 · 等待扫码"
      : "未接入";

  const updateDraftLocal = <Key extends keyof BotAssistant>(
    key: Key,
    value: BotAssistant[Key],
  ): BotAssistant => {
    const current = draftRef.current;
    let next: BotAssistant;
    if (value === undefined) {
      next = { ...current };
      delete next[key];
    } else {
      next = { ...current, [key]: value };
    }
    draftRef.current = next;
    setDraft(next);
    return next;
  };

  const runAutoSave = async () => {
    if (isNew || inFlightRef.current) return;
    while (dirtyRef.current) {
      dirtyRef.current = false;
      const candidate = draftRef.current;
      const trimmedName = candidate.name.trim();
      if (trimmedName === "" || !/^[a-zA-Z0-9_-]{1,64}$/.test(candidate.id)) {
        return;
      }
      inFlightRef.current = true;
      const failure = await props.botSpace.command({
        type: "saveAssistant",
        assistant: { ...candidate, name: trimmedName },
      });
      inFlightRef.current = false;
      if (failure !== null) {
        flash(`保存失败：${failure}`);
        return;
      }
    }
  };

  const flushPendingAutoSave = () => {
    if (isNew) return;
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      void runAutoSave();
    } else if (dirtyRef.current && !microtaskQueuedRef.current) {
      void runAutoSave();
    }
  };

  const onUnmountFlush = useEffectEvent(() => {
    flushPendingAutoSave();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- flushes pending debounced edits when closing or switching away
  useEffect(() => {
    return () => {
      onUnmountFlush();
    };
  }, []);

  const set = <Key extends keyof BotAssistant>(
    key: Key,
    value: BotAssistant[Key],
    options?: { readonly debounce?: boolean },
  ) => {
    updateDraftLocal(key, value);
    if (isNew) return;
    dirtyRef.current = true;
    if (options?.debounce === true) {
      if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        void runAutoSave();
      }, AUTO_SAVE_DEBOUNCE_MS);
      return;
    }
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (!microtaskQueuedRef.current) {
      microtaskQueuedRef.current = true;
      queueMicrotask(() => {
        microtaskQueuedRef.current = false;
        void runAutoSave();
      });
    }
  };

  const setReasoning = (value: string) => {
    if (selection === null || reasoningDescriptor === undefined) return;
    const currentOptions = Array.isArray(selection.options) ? selection.options : [];
    const options = currentOptions.filter((option) => option.id !== reasoningDescriptor.id);
    if (value !== FOLLOW_DEFAULT) options.push({ id: reasoningDescriptor.id, value });
    if (options.length > 0) {
      set("modelSelection", { ...selection, options });
      return;
    }
    const { options: _removedOptions, ...selectionWithoutOptions } = selection;
    set("modelSelection", selectionWithoutOptions);
  };

  const save = async () => {
    setSaving(true);
    const failure = await props.botSpace.command({
      type: "saveAssistant",
      assistant: { ...draft, name },
    });
    setSaving(false);
    if (failure !== null) {
      flash(`保存失败：${failure}`);
      return;
    }
    flash("已保存助手设置");
    if (isNew) {
      if (props.onCreatedAssistant !== undefined) {
        props.onCreatedAssistant(draft.id);
      } else {
        props.onShowList();
      }
    }
  };

  const finishDeparture = useEffectEvent(() => props.onShowList());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- wait for the badge to retract, including cancellation or disabled animations
  useEffect(() => {
    if (deletion !== "leaving") return;
    let active = true;
    const animations = rigRef.current?.getAnimations() ?? [];
    void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
      if (active) finishDeparture();
    });
    return () => {
      active = false;
    };
  }, [deletion]);

  const remove = async () => {
    if (base === null || deletion !== "confirm") return;
    setDeletion("pending");
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    dirtyRef.current = false;
    const failure = await props.botSpace.command({ type: "deleteAssistant", id: base.id });
    if (failure !== null) {
      setDeletion(null);
      flash(`删除失败：${failure}`);
      return;
    }
    flash(`已删除「${base.name}」`);
    setDeletion("leaving");
  };

  const saveNotes = async (rawOverride?: string) => {
    if (base === null) return;
    setSavingNotes(true);
    const err = await props.botSpace.command({
      type: "saveNotes",
      assistantId: base.id,
      raw: rawOverride ?? notesRaw,
    });
    setSavingNotes(false);
    if (err !== null) {
      flash(`保存笔记失败：${err}`);
      return;
    }
    setEditedNotes(null);
    flash("已保存跨会话笔记");
  };

  const undoHistory = async (historyId: string) => {
    if (base === null) return;
    setUndoingHistoryId(historyId);
    const err = await props.botSpace.command({
      type: "undoMemoryChange",
      assistantId: base.id,
      historyId,
    });
    setUndoingHistoryId(null);
    if (err !== null) {
      flash(`撤销失败：${err}`);
      return;
    }
    setEditedNotes(null);
    flash("已撤销该次记忆变更");
  };

  const toggleMemoryEnabled = async (next: boolean) => {
    const previous = draftRef.current.memoryEnabled;
    const nextDraft = updateDraftLocal("memoryEnabled", next ? undefined : false);
    if (base === null) return;
    setSavingMemorySetting(true);
    const nextAssistant: BotAssistant = {
      ...nextDraft,
      name: nextDraft.name.trim() || base.name,
    };
    const err = await props.botSpace.command({
      type: "saveAssistant",
      assistant: nextAssistant,
    });
    setSavingMemorySetting(false);
    if (err !== null) {
      updateDraftLocal("memoryEnabled", previous);
      flash(`保存失败：${err}`);
      return;
    }
    flash(next ? "已开启跨会话记忆" : "已关闭跨会话记忆");
  };

  const changeMemoryTidyModel = async (next: BotModelSelection | null) => {
    const previous = draftRef.current.memoryTidyModel;
    const nextDraft = updateDraftLocal("memoryTidyModel", next ?? undefined);
    if (base === null) return;
    setSavingMemoryTidyModel(true);
    const nextAssistant: BotAssistant = {
      ...nextDraft,
      name: nextDraft.name.trim() || base.name,
    };
    const err = await props.botSpace.command({
      type: "saveAssistant",
      assistant: nextAssistant,
    });
    setSavingMemoryTidyModel(false);
    if (err !== null) {
      updateDraftLocal("memoryTidyModel", previous);
      flash(`保存失败：${err}`);
      return;
    }
    flash(next === null ? "整理任务已恢复跟随后台模型" : "已更新整理模型");
  };

  const changeMemoryTidySchedule = async (next: BotMemoryTidySchedule) => {
    const previous = draftRef.current.memoryTidySchedule;
    const nextDraft = updateDraftLocal(
      "memoryTidySchedule",
      next === "threshold" ? undefined : next,
    );
    if (base === null) return;
    setSavingMemoryTidyModel(true);
    const nextAssistant: BotAssistant = {
      ...nextDraft,
      name: nextDraft.name.trim() || base.name,
    };
    const err = await props.botSpace.command({
      type: "saveAssistant",
      assistant: nextAssistant,
    });
    setSavingMemoryTidyModel(false);
    if (err !== null) {
      updateDraftLocal("memoryTidySchedule", previous);
      flash(`保存失败：${err}`);
      return;
    }
    flash("已更新自动整理策略");
  };

  const changeMemoryTidyThreshold = async (next: number) => {
    const previous = draftRef.current.memoryTidyThreshold;
    const nextDraft = updateDraftLocal("memoryTidyThreshold", next === 60 ? undefined : next);
    if (base === null) return;
    setSavingMemoryTidyModel(true);
    const nextAssistant: BotAssistant = {
      ...nextDraft,
      name: nextDraft.name.trim() || base.name,
    };
    const err = await props.botSpace.command({
      type: "saveAssistant",
      assistant: nextAssistant,
    });
    setSavingMemoryTidyModel(false);
    if (err !== null) {
      updateDraftLocal("memoryTidyThreshold", previous);
      flash(`保存失败：${err}`);
      return;
    }
    flash(`已将整理阈值设为 ${next} 条`);
  };

  const tidyNotes = async () => {
    if (base === null) return;
    setTidyingNotes(true);
    const err = await props.botSpace.command({
      type: "tidyMemory",
      assistantId: base.id,
    });
    setTidyingNotes(false);
    if (err !== null) {
      flash(`整理失败：${err}`);
      return;
    }
    setEditedNotes(null);
    flash("已开始在后台整理跨会话记忆，完成后将自动更新");
  };

  const cycleRuntimeMode = () => {
    if (modes.length <= 1) return;
    const idx = modes.indexOf(draft.runtimeMode);
    const nextMode = modes[(idx + 1) % modes.length] ?? modes[0]!;
    set("runtimeMode", nextMode);
    setBadgeSwingTick((tick) => tick + 1);
  };

  const tabItems: ReadonlyArray<ArcTabItem<RootTab>> = isNew
    ? [
        { id: "general", label: "常规" },
        { id: "collab", label: "协作" },
      ]
    : [
        { id: "general", label: "常规" },
        { id: "routines", label: "例行", dot: activeRoutinesCount > 0 },
        { id: "collab", label: "协作" },
      ];

  const backTabLabel =
    subpage === "routine-edit" || subpage === "proactive"
      ? "例行"
      : subpage === "workspace" || subpage === "connect"
        ? "协作"
        : "常规";

  const activeModeIndex = Math.max(0, modes.indexOf(draft.runtimeMode));
  const serialId = `MIRA · ${draft.id.toUpperCase()}`;

  return (
    <>
      <div className="mx-botset-top" data-memory={subpage === "memory" || undefined}>
        {subpage !== null ? (
          <button
            type="button"
            className="mx-botset-back"
            onClick={() => {
              setSubpage(null);
              setEditingRoutine(null);
            }}
          >
            <ChevronLeftIcon style={{ width: 16, height: 16 }} />
            <span>{backTabLabel}</span>
          </button>
        ) : (
          <div className="mx-botset-title-wrap mx-mobile-only-flex">
            <button
              type="button"
              className="mx-icon-btn mx-mobile-only-btn mx-mobile-back-btn"
              aria-label="返回"
              onClick={props.onClose}
            >
              <ChevronLeftIcon />
            </button>
            <span className="mx-botset-nav-title">{isNew ? "新建助手" : "助手设置"}</span>
          </div>
        )}
        <div className="mx-botset-circles">
          <button
            type="button"
            className="mx-botset-circle"
            aria-label="全部助手"
            data-tip="切换助手"
            onClick={props.onShowList}
          >
            <ArrowLeftRightIcon />
          </button>
          <button
            type="button"
            className="mx-botset-circle"
            data-on={subpage === "profile"}
            aria-label="外观与身份"
            disabled={deletion !== null}
            data-tip="外观与身份"
            onClick={() => setSubpage(subpage === "profile" ? null : "profile")}
          >
            <SettingsIcon />
          </button>
          <button
            type="button"
            className="mx-botset-circle mx-desktop-only-action"
            aria-label="关闭面板"
            data-tip="关闭"
            onClick={props.onClose}
          >
            <XIcon />
          </button>
        </div>
      </div>

      <div
        className="mx-botset-scroll"
        ref={scrollRef}
        inert={deletion !== null}
        data-root={subpage === null || subpage === "memory" ? "true" : undefined}
        onBlurCapture={() => flushPendingAutoSave()}
      >
        {subpage === null ? (
          <>
            <div className="mx-botset-key-hero">
              <div
                key={badgeSwingTick}
                ref={rigRef}
                data-deletion={deletion}
                className={
                  badgeSwingTick > 0 && deletion === null
                    ? "mx-botset-key-rig mx-botset-badge-swing"
                    : "mx-botset-key-rig"
                }
                style={{ "--mx-badge-ink": look.ink } as CSSProperties}
              >
                <svg className="mx-botset-key-cord" viewBox="0 0 64 74" aria-hidden="true">
                  <defs>
                    <linearGradient id="mx-key-ring-grad" x1="0" y1="0" x2="1" y2="1">
                      <stop stopColor="var(--mx-key-ring-hi)" />
                      <stop offset="0.5" stopColor="var(--mx-key-ring-mid)" />
                      <stop offset="1" stopColor="var(--mx-key-ring-lo)" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M27 -2 C27 14 29 21 32 27 C35 21 37 14 37 -2"
                    fill="none"
                    stroke="var(--mx-key-cord-base)"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                  />
                  <path
                    d="M27 -2 C27 14 29 21 32 27 C35 21 37 14 37 -2"
                    fill="none"
                    stroke="var(--mx-key-cord-stitch)"
                    strokeWidth="1.5"
                    strokeDasharray="2 3"
                  />
                  <circle
                    cx="32"
                    cy="41"
                    r="14.5"
                    fill="none"
                    stroke="var(--mx-key-ring-shadow)"
                    strokeWidth="4.2"
                  />
                  <circle
                    cx="32"
                    cy="41"
                    r="14.5"
                    fill="none"
                    stroke="url(#mx-key-ring-grad)"
                    strokeWidth="2.5"
                  />
                  <circle
                    cx="32"
                    cy="60"
                    r="7"
                    fill="none"
                    stroke="url(#mx-key-ring-grad)"
                    strokeWidth="2.9"
                  />
                </svg>

                <div className="mx-botset-key-tag">
                  <div className="mx-botset-key-eyelet" aria-hidden="true" />
                  <div className="mx-botset-key-body">
                    <button
                      type="button"
                      className="mx-botset-key-coin"
                      aria-label="更换头像与名称"
                      onClick={() => setSubpage("profile")}
                    >
                      <span className="mx-botset-carrier relative grid" aria-hidden="true">
                        <BotFace
                          seed={draft.id}
                          ink={draft.avatarInk}
                          shape={draft.avatarShape}
                          eyes={
                            deletion === "leaving"
                              ? "wink"
                              : deletion === "confirm"
                                ? "bigsmall"
                                : draft.avatarEyes
                          }
                          emoji={draft.avatarEmoji}
                          image={draft.avatarImage}
                          size={50}
                        />
                        {deletion === "leaving" && <MovingBoxAndGoodbye />}
                      </span>
                    </button>

                    <div className="mx-botset-key-info">
                      <div className="mx-botset-key-serial">{serialId}</div>
                      <div className="mx-botset-key-name-row">
                        <span className="mx-botset-key-name">{draft.name || "未命名助手"}</span>
                        {draft.tagline.trim() !== "" && (
                          <span className="mx-botset-key-role">{draft.tagline}</span>
                        )}
                      </div>
                      <div className="mx-botset-key-meta">{workspaceShort}</div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="mx-botset-key-perm"
                    aria-label={`切换运行权限，当前：${RUNTIME_MODE_WORD[draft.runtimeMode]}`}
                    onClick={cycleRuntimeMode}
                  >
                    {deletion === "leaving" ? (
                      <b>{gt`All packed!`}</b>
                    ) : (
                      <span>
                        运行权限 · <b>{RUNTIME_MODE_WORD[draft.runtimeMode]}</b>
                      </span>
                    )}
                    <span className="mx-botset-key-pips" aria-hidden="true">
                      {modes.map((mode, idx) => (
                        <i
                          key={mode}
                          className="mx-botset-key-pip"
                          data-on={idx <= activeModeIndex ? "true" : "false"}
                        />
                      ))}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            <CurvedTabBar
              items={tabItems}
              active={tab}
              ariaLabel="助手设置页签"
              panelId={panelId}
              onSelect={(nextTab) => {
                setTab(nextTab);
                setModelPickerOpen(false);
              }}
            />

            <div
              className="mx-botset-panel"
              role="tabpanel"
              id={panelId}
              aria-labelledby={`${panelId}-${tab}`}
            >
              {tab === "general" && (
                <div className="mx-botset-blocks">
                  <div className="mx-botset-block">
                    <div className="mx-botset-block-head">
                      <span className="mx-botset-block-title">驱动模型</span>
                    </div>
                    <button
                      type="button"
                      className="mx-botset-model-trigger"
                      aria-expanded={modelPickerOpen}
                      aria-label="选择驱动模型"
                      onClick={() => setModelPickerOpen((open) => !open)}
                    >
                      <span className="mx-botset-model-main">
                        {provider !== undefined ? (
                          <ProviderInstanceIcon
                            driverKind={provider.driver}
                            displayName={provider.displayName ?? provider.instanceId}
                            accentColor={provider.accentColor}
                            acpRegistryIconUrl={provider.iconUrl}
                            className="mx-botset-model-ic"
                            iconClassName="size-3.5"
                            indicatorBackground="var(--mx-surface)"
                          />
                        ) : (
                          <span className="mx-botset-model-ic">
                            <BotIcon className="size-3.5" />
                          </span>
                        )}
                        <span className="mx-botset-model-text">
                          <span className="mx-botset-model-name">
                            {selection === null
                              ? "跟随默认"
                              : (selectedModel?.name ?? selection.model)}
                          </span>
                          {provider !== undefined && selection !== null && (
                            <span className="mx-botset-model-prov">
                              {" "}
                              · {provider.displayName ?? provider.instanceId}
                            </span>
                          )}
                        </span>
                      </span>
                      <ChevronsUpDownIcon className="mx-botset-model-chev" aria-hidden="true" />
                    </button>

                    {modelPickerOpen && (
                      <div className="mx-botset-model-pop" role="listbox" aria-label="模型列表">
                        <button
                          type="button"
                          role="option"
                          aria-selected={selection === null}
                          className="mx-botset-model-opt"
                          onClick={() => {
                            set("modelSelection", null);
                            setModelPickerOpen(false);
                          }}
                        >
                          <span className="mx-botset-model-opt-main">
                            <span>跟随默认</span>
                            <small>空间默认模型</small>
                          </span>
                          {selection === null && (
                            <CheckIcon className="mx-botset-model-check" aria-hidden="true" />
                          )}
                        </button>
                        {usable.map((candidate) =>
                          candidate.models.map((model) => {
                            const active =
                              selection?.instanceId === candidate.instanceId &&
                              selection.model === model.slug;
                            return (
                              <button
                                key={`${candidate.instanceId}:${model.slug}`}
                                type="button"
                                role="option"
                                aria-selected={active}
                                className="mx-botset-model-opt"
                                onClick={() => {
                                  set("modelSelection", {
                                    instanceId: candidate.instanceId,
                                    model: model.slug,
                                  });
                                  setModelPickerOpen(false);
                                }}
                              >
                                <span className="mx-botset-model-opt-main">
                                  <span>{model.name}</span>
                                  <small>{candidate.displayName ?? candidate.instanceId}</small>
                                </span>
                                {active && (
                                  <CheckIcon className="mx-botset-model-check" aria-hidden="true" />
                                )}
                              </button>
                            );
                          }),
                        )}
                      </div>
                    )}

                    {provider !== undefined && selection !== null && reasoningDescriptor && (
                      <div className="mx-botset-effort-row">
                        <span className="mx-botset-effort-lbl">思考程度</span>
                        <div className="mx-botset-effort-pills" role="group" aria-label="思考程度">
                          <button
                            type="button"
                            className="mx-botset-effort-pill"
                            aria-pressed={reasoningValue === undefined}
                            onClick={() => setReasoning(FOLLOW_DEFAULT)}
                          >
                            默认
                          </button>
                          {reasoningChoices.map((choice) => (
                            <button
                              key={choice.id}
                              type="button"
                              className="mx-botset-effort-pill"
                              aria-pressed={reasoningValue === choice.id}
                              onClick={() => setReasoning(choice.id)}
                            >
                              {choice.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="mx-botset-block">
                    <div className="mx-botset-block-head">
                      <span className="mx-botset-block-title">职责说明</span>
                      <button
                        type="button"
                        className="mx-botset-text-btn"
                        onClick={() => setSubpage("job")}
                      >
                        编辑
                      </button>
                    </div>
                    <button
                      type="button"
                      className="mx-botset-duty-preview"
                      data-empty={draft.job.trim() === "" ? "true" : "false"}
                      onClick={() => setSubpage("job")}
                    >
                      {draft.job.trim() !== ""
                        ? draft.job.trim()
                        : "描述助手的核心职责、风格与交付边界…"}
                    </button>
                  </div>

                  <div className="mx-botset-block">
                    <div className="mx-botset-block-head">
                      <span className="mx-botset-block-title">习惯与记忆</span>
                    </div>
                    <div className="mx-botset-clean-list">
                      <button
                        type="button"
                        className="mx-botset-clean-row"
                        onClick={() => setSubpage("rules")}
                      >
                        <span className="mx-botset-clean-lbl">做法与规矩</span>
                        <span className="mx-botset-clean-right">
                          <span className="mx-botset-clean-val">
                            {rulesCount > 0 ? `${rulesCount} 条` : "还没有"}
                          </span>
                          <ChevronRightIcon className="mx-botset-chev" />
                        </span>
                      </button>

                      {!isNew && (
                        <button
                          type="button"
                          className="mx-botset-clean-row"
                          onClick={() => setSubpage("memory")}
                        >
                          <span className="mx-botset-clean-lbl">长期记忆</span>
                          <span className="mx-botset-clean-right">
                            <span className="mx-botset-clean-val">
                              {draft.memoryEnabled === false
                                ? "已关闭"
                                : notesRaw.trim() !== ""
                                  ? "已记录"
                                  : "还没有"}
                            </span>
                            <ChevronRightIcon className="mx-botset-chev" />
                          </span>
                        </button>
                      )}

                      {!isNew && (
                        <button
                          type="button"
                          className="mx-botset-clean-row"
                          onClick={() => setSubpage("triage")}
                        >
                          <span className="mx-botset-clean-lbl">自动收尾与人工判定</span>
                          <span className="mx-botset-clean-right">
                            <span className="mx-botset-clean-val">
                              {matterTriageSummary(props.botSpace.snapshot?.proactive)}
                            </span>
                            <ChevronRightIcon className="mx-botset-chev" />
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {!isNew && dmChannel !== undefined && (
                    <div className="mx-botset-block">
                      <button
                        type="button"
                        className="mx-chset-danger-btn"
                        onClick={() => setConfirmClearHistory(true)}
                      >
                        <Trash2Icon className="size-3.5" />
                        <span>清空聊天记录</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {tab === "routines" && !isNew && (
                <div className="mx-botset-blocks">
                  <div className="mx-botset-block">
                    <div className="mx-botset-block-head">
                      <span className="mx-botset-block-title">主动提醒与续跑</span>
                    </div>
                    <div className="mx-botset-clean-list">
                      <button
                        type="button"
                        className="mx-botset-clean-row"
                        onClick={() => setSubpage("proactive")}
                      >
                        <span className="mx-botset-clean-lbl">早报与自动续跑</span>
                        <span className="mx-botset-clean-right">
                          <span className="mx-botset-clean-val">
                            {proactiveSummary(props.botSpace.snapshot?.proactive)}
                          </span>
                          <ChevronRightIcon className="mx-botset-chev" />
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="mx-botset-block">
                    <BotRoutinesTab
                      assistantId={base.id}
                      botSpace={props.botSpace}
                      channels={props.channels}
                      onCreate={() => {
                        setEditingRoutine(null);
                        setSubpage("routine-edit");
                      }}
                      onEdit={(routine) => {
                        setEditingRoutine(routine);
                        setSubpage("routine-edit");
                      }}
                    />
                  </div>
                </div>
              )}

              {tab === "collab" && (
                <div className="mx-botset-blocks">
                  <div className="mx-botset-block">
                    <div className="mx-botset-block-head">
                      <span className="mx-botset-block-title">工作目录与派发</span>
                    </div>
                    <div className="mx-botset-clean-list">
                      <button
                        type="button"
                        className="mx-botset-clean-row"
                        onClick={() => setSubpage("workspace")}
                      >
                        <span className="mx-botset-clean-lbl">目录与调度范围</span>
                        <span className="mx-botset-clean-right">
                          <span className="mx-botset-clean-val">{dispatch}</span>
                          <ChevronRightIcon className="mx-botset-chev" />
                        </span>
                      </button>
                    </div>
                  </div>

                  {!isNew && (
                    <div className="mx-botset-block">
                      <div className="mx-botset-block-head">
                        <span className="mx-botset-block-title">外部接入</span>
                      </div>
                      <div className="mx-botset-clean-list">
                        <button
                          type="button"
                          className="mx-botset-clean-row"
                          onClick={() => setSubpage("connect")}
                        >
                          <span className="mx-botset-clean-lbl">飞书机器人</span>
                          <span className="mx-botset-clean-right">
                            <span className="mx-botset-clean-val">{feishuLabel}</span>
                            <ChevronRightIcon className="mx-botset-chev" />
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        ) : subpage === "profile" ? (
          <ProfileSubpage draft={draft} isNew={isNew} set={set} onError={flash} />
        ) : subpage === "job" ? (
          <JobSubpage draft={draft} set={set} />
        ) : subpage === "rules" ? (
          <RulesSubpage draft={draft} set={set} />
        ) : subpage === "memory" ? (
          <MemorySubpage
            memoryEnabled={draft.memoryEnabled !== false}
            savingMemorySetting={savingMemorySetting}
            providers={props.providers}
            memoryTidyModel={draft.memoryTidyModel ?? null}
            memoryTidySchedule={draft.memoryTidySchedule ?? "threshold"}
            memoryTidyThreshold={draft.memoryTidyThreshold ?? 60}
            memoryTidyStatus={
              base === null ? null : (props.botSpace.snapshot?.memoryTidyStatus?.[base.id] ?? null)
            }
            inheritedBackgroundModel={inheritedBackgroundModel}
            savingMemoryTidyModel={savingMemoryTidyModel}
            tidyingNotes={tidyingNotes}
            notesRaw={notesRaw}
            savingNotes={savingNotes}
            memoryHistory={memoryHistory}
            undoingHistoryId={undoingHistoryId}
            onToggleMemory={(next) => void toggleMemoryEnabled(next)}
            onChangeMemoryTidyModel={(next) => void changeMemoryTidyModel(next)}
            onChangeMemoryTidySchedule={(next) => void changeMemoryTidySchedule(next)}
            onChangeMemoryTidyThreshold={(next) => void changeMemoryTidyThreshold(next)}
            onTidyNotes={() => void tidyNotes()}
            onChange={setEditedNotes}
            onSaveNotes={(rawOverride) => void saveNotes(rawOverride)}
            onUndoHistory={(historyId) => void undoHistory(historyId)}
          />
        ) : subpage === "triage" ? (
          <MatterTriageSubpage botSpace={props.botSpace} />
        ) : subpage === "proactive" ? (
          <ProactiveSubpage botSpace={props.botSpace} providers={props.providers} />
        ) : subpage === "connect" && !isNew ? (
          <FeishuBotPanel
            key={base.id}
            botSpace={props.botSpace}
            assistantId={base.id}
            feishu={feishuStateOf(props.botSpace.snapshot, base.id)}
          />
        ) : subpage === "routine-edit" && !isNew ? (
          <RoutineEditorSubpage
            assistantId={base.id}
            routine={editingRoutine}
            channels={props.channels}
            botSpace={props.botSpace}
            onDone={() => {
              setEditingRoutine(null);
              setSubpage(null);
              setTab("routines");
            }}
          />
        ) : (
          <WorkspaceDispatchSubpage draft={draft} set={set} />
        )}
      </div>

      {subpage !== "memory" &&
        subpage !== "proactive" &&
        subpage !== "connect" &&
        subpage !== "routine-edit" &&
        (isNew || base.builtin !== true) && (
          <div className="mx-botset-foot">
            {isNew ? (
              <div className="ml-auto">
                <button
                  type="button"
                  className="mx-head-btn"
                  data-on
                  disabled={!canSave || saving}
                  onClick={() => void save()}
                >
                  <SaveIcon style={{ width: 13, height: 13 }} />
                  {saving ? "保存中…" : "保存"}
                </button>
              </div>
            ) : deletion === "confirm" ? (
              <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs">
                <span>{gt`Delete assistant?`}</span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setDeletion(null);
                      setBadgeSwingTick((tick) => tick + 1);
                    }}
                  >
                    {gt`Keep assistant`}
                  </Button>
                  <Button variant="destructive" size="sm" onClick={() => void remove()}>
                    {gt`Confirm deletion`}
                  </Button>
                </div>
              </div>
            ) : deletion !== null ? (
              <span className="flex h-8 items-center text-xs" role="status">
                {deletion === "pending" ? (
                  gt`Deleting…`
                ) : (
                  <span className="sr-only">{gt`See you!`}</span>
                )}
              </span>
            ) : (
              <button
                type="button"
                className="mx-head-btn mx-botset-del-btn"
                onClick={() => {
                  setSubpage(null);
                  setModelPickerOpen(false);
                  scrollRef.current?.scrollTo({ top: 0 });
                  setDeletion("confirm");
                }}
              >
                <TrashIcon style={{ width: 13, height: 13 }} />
                删除
              </button>
            )}
          </div>
        )}
      <ClearHistoryDialog
        open={confirmClearHistory && dmChannel !== undefined}
        targetLabel={draft.name.trim() || base?.name || ""}
        isDm
        onClose={() => setConfirmClearHistory(false)}
        onConfirm={() => {
          if (dmChannel === undefined) return;
          if (props.onClearHistory !== undefined) {
            props.onClearHistory(dmChannel.id);
            return;
          }
          void props.botSpace
            .command({ type: "clearChannelHistory", channelId: dmChannel.id })
            .then((err) => {
              if (err !== null) flash(err);
              else flash("已清空聊天记录，下次发消息将开启新会话");
            });
        }}
      />
    </>
  );
}

/** Right drawer for listing and editing space assistants (model, workspace, permissions). */
export function AssistantsDrawer(props: {
  readonly space: MxSpace;
  readonly botSpace: BotSpaceConnection;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly activeAssistantId?: string | undefined;
  readonly initialRoutineId?: string | undefined;
  /** The address asks for the blank assistant form, whichever view the drawer was on. */
  readonly createAssistant?: boolean | undefined;
  /** Leave the create address so closing the form does not re-open it. */
  readonly onLeaveCreate: () => void;
  readonly onCreatedAssistant?: ((assistantId: string) => void) | undefined;
  readonly onClearHistory?: ((channelId: string) => void) | undefined;
  readonly onClose: () => void;
}) {
  const snapshot = props.botSpace.snapshot;
  const [editing, setEditing] = useState<string | "new" | null>(props.activeAssistantId ?? null);
  const shown = props.createAssistant === true ? "new" : editing;
  const assistants = snapshot?.assistants ?? [];
  const selected =
    shown === null || shown === "new"
      ? null
      : (assistants.find((assistant) => assistant.id === shown) ?? null);
  const leaveEditor = () => {
    setEditing(null);
    if (props.createAssistant === true) props.onLeaveCreate();
  };

  return (
    <aside className="mx-drawer" data-kind="tasks" aria-label="助手设置">
      {snapshot === null ? (
        <>
          <div className="mx-botset-top">
            <div className="mx-botset-title-wrap">
              <button
                type="button"
                className="mx-icon-btn mx-mobile-only-btn mx-mobile-back-btn"
                aria-label="返回"
                onClick={props.onClose}
              >
                <ChevronLeftIcon />
              </button>
              <span className="mx-botset-nav-title">助手设置</span>
            </div>
            <div className="mx-botset-circles">
              <button
                type="button"
                className="mx-botset-circle mx-desktop-only-action"
                aria-label="关闭面板"
                onClick={props.onClose}
              >
                <XIcon />
              </button>
            </div>
          </div>
          <div className="mx-tasks-body">
            <div className="mx-section">演示模式下不能修改助手</div>
          </div>
        </>
      ) : shown !== null ? (
        <AssistantEditor
          key={`${shown}:${props.initialRoutineId ?? ""}`}
          space={props.space}
          botSpace={props.botSpace}
          assistant={selected}
          assistants={assistants}
          providers={props.providers}
          channels={snapshot.channels}
          initialRoutineId={props.initialRoutineId}
          onShowList={leaveEditor}
          onCreatedAssistant={props.onCreatedAssistant}
          onClearHistory={props.onClearHistory}
          onClose={props.onClose}
        />
      ) : (
        <>
          <div className="mx-botset-top">
            <div className="mx-botset-title-wrap">
              <button
                type="button"
                className="mx-icon-btn mx-mobile-only-btn mx-mobile-back-btn"
                aria-label="返回"
                onClick={props.onClose}
              >
                <ChevronLeftIcon />
              </button>
              <span className="mx-botset-nav-title">助手 {assistants.length}</span>
            </div>
            <div className="mx-botset-circles">
              <button type="button" className="mx-head-btn" onClick={() => setEditing("new")}>
                <PlusIcon style={{ width: 13, height: 13 }} />
                新建
              </button>
              <button
                type="button"
                className="mx-botset-circle mx-desktop-only-action"
                aria-label="关闭面板"
                onClick={props.onClose}
              >
                <XIcon />
              </button>
            </div>
          </div>
          <div className="mx-tasks-body mx-botset-list-body">
            <div className="mx-botset-group">
              {assistants.map((assistant) => {
                const assistantFeishu = feishuStateOf(snapshot, assistant.id);
                return (
                  <button
                    type="button"
                    key={assistant.id}
                    className="mx-task-row mx-botset-list-row"
                    onClick={() => setEditing(assistant.id)}
                  >
                    <AssistantFace assistant={assistantOf(props.space, assistant.id)} size={32} />
                    <span className="mx-task-row-main">
                      <span className="mx-task-row-top">
                        <span>{assistant.name}</span>
                        <time>{assistant.canDispatch ? "可派活" : "执行"}</time>
                      </span>
                      <span className="mx-task-row-sub">
                        <span>
                          {assistant.modelSelection === null
                            ? "默认模型"
                            : `${assistant.modelSelection.instanceId} / ${assistant.modelSelection.model}`}
                          {assistantFeishu?.configured
                            ? ` · 飞书（${feishuStatusSummary(assistantFeishu)}）`
                            : ""}
                        </span>
                      </span>
                    </span>
                    <ChevronRightIcon className="mx-botset-chev mx-mobile-only-inline" />
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </aside>
  );
}
