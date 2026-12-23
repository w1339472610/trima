import {
  DEFAULT_BRIEFING_AUTO_CLOSE_PROMPT,
  DEFAULT_NEEDS_YOU_PROMPT,
  type BotAssistantId,
  type BotChannel,
  type BotProactiveBriefingDays,
  type BotProactiveConfig,
  type BotProactiveInterruptedAction,
  type BotProactiveStallAction,
  type BotRoutine,
  type BotRoutineDelivery,
  type BotRoutineScheduleKind,
  type ServerProvider,
} from "@t3tools/contracts";
import { PencilIcon, PlayIcon, PlusIcon, SaveIcon, TrashIcon } from "lucide-react";
import { useState } from "react";

import { useFlash } from "./messengerContext";
import type { BotSpaceConnection } from "./useBotSpace";

const FOLLOW_DEFAULT = "__default__";

const WEEKDAY_LABELS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;

const DEFAULT_PROACTIVE_CONFIG: BotProactiveConfig = {
  enabled: true,
  briefingEnabled: true,
  briefingTime: "09:00",
  briefingDays: "weekdays",
  briefingAutoClose: false,
  onInterrupted: "auto_resume",
  onStall: "notify",
  stallMinutes: 60,
  systemAlerts: true,
  quietEnabled: true,
  quietStart: "22:00",
  quietEnd: "09:00",
  syncFeishu: true,
  autoTidyMemory: true,
  backgroundModel: null,
  dailyRunLimit: 20,
};

export function proactiveSummary(config: BotProactiveConfig | undefined): string {
  const cfg = config ?? DEFAULT_PROACTIVE_CONFIG;
  if (!cfg.enabled) return "已关闭";
  const parts: Array<string> = [];
  if (cfg.onInterrupted === "auto_resume") parts.push("自动续跑");
  else if (cfg.onInterrupted === "notify") parts.push("中断提醒");
  if (cfg.briefingEnabled) parts.push("早报开");
  return parts.length > 0 ? parts.join(" · ") : "已开启";
}

export function formatRoutineSchedule(routine: BotRoutine): string {
  if (routine.scheduleKind === "once") {
    const when =
      routine.runAt !== undefined ? routine.runAt.slice(0, 16).replace("T", " ") : "指定时间";
    return routine.waitForTaskId !== undefined
      ? `一次性等待 ${when}（任务 ${routine.waitForTaskId}）`
      : `一次性 ${when}`;
  }
  if (routine.scheduleKind === "interval") {
    const mins = routine.intervalMinutes ?? 60;
    return mins >= 60 && mins % 60 === 0 ? `每 ${mins / 60} 小时` : `每 ${mins} 分钟`;
  }
  const time = routine.time ?? "09:00";
  if (routine.scheduleKind === "daily") return `每天 ${time}`;
  if (routine.scheduleKind === "weekdays") return `工作日 ${time}`;
  const day = WEEKDAY_LABELS[routine.weekday ?? 1] ?? "周一";
  return `每${day} ${time}`;
}

export function matterTriageSummary(config: BotProactiveConfig | undefined): string {
  const cfg = config ?? DEFAULT_PROACTIVE_CONFIG;
  return cfg.briefingAutoClose === true ? "自动收尾开" : "手动收尾";
}

export function MatterTriageSubpage(props: { readonly botSpace: BotSpaceConnection }) {
  const flash = useFlash();
  const cfg = props.botSpace.snapshot?.proactive ?? DEFAULT_PROACTIVE_CONFIG;
  const [promptDraft, setPromptDraft] = useState<string | null>(null);
  const [savingPrompt, setSavingPrompt] = useState(false);
  const [needsYouDraft, setNeedsYouDraft] = useState<string | null>(null);
  const [savingNeedsYou, setSavingNeedsYou] = useState(false);

  const update = async (patch: Partial<BotProactiveConfig>) => {
    const next: BotProactiveConfig = { ...cfg, ...patch };
    const err = await props.botSpace.command({ type: "saveProactive", config: next });
    if (err !== null) flash(`保存失败：${err}`);
  };

  const autoCloseEnabled = cfg.briefingAutoClose === true;
  const savedAutoClosePrompt =
    cfg.briefingAutoClosePrompt?.trim() || DEFAULT_BRIEFING_AUTO_CLOSE_PROMPT;
  const activeAutoClosePrompt = promptDraft ?? savedAutoClosePrompt;
  const isPromptDirty = promptDraft !== null && promptDraft.trim() !== savedAutoClosePrompt;
  const isCustomPrompt =
    (cfg.briefingAutoClosePrompt?.trim() ?? "") !== "" &&
    cfg.briefingAutoClosePrompt?.trim() !== DEFAULT_BRIEFING_AUTO_CLOSE_PROMPT;

  const savedNeedsYouPrompt = cfg.needsYouPrompt?.trim() || DEFAULT_NEEDS_YOU_PROMPT;
  const activeNeedsYouPrompt = needsYouDraft ?? savedNeedsYouPrompt;
  const isNeedsYouDirty = needsYouDraft !== null && needsYouDraft.trim() !== savedNeedsYouPrompt;
  const isCustomNeedsYou =
    (cfg.needsYouPrompt?.trim() ?? "") !== "" &&
    cfg.needsYouPrompt?.trim() !== DEFAULT_NEEDS_YOU_PROMPT;

  const saveAutoClosePrompt = async () => {
    if (promptDraft === null) return;
    const trimmed = promptDraft.trim();
    const { briefingAutoClosePrompt: _prev, ...rest } = cfg;
    const next: BotProactiveConfig =
      trimmed !== "" && trimmed !== DEFAULT_BRIEFING_AUTO_CLOSE_PROMPT
        ? { ...rest, briefingAutoClosePrompt: trimmed }
        : rest;
    setSavingPrompt(true);
    const err = await props.botSpace.command({ type: "saveProactive", config: next });
    setSavingPrompt(false);
    if (err !== null) {
      flash(`保存失败：${err}`);
      return;
    }
    setPromptDraft(null);
    flash("已保存自动收尾提词");
  };

  const resetAutoClosePrompt = async () => {
    const { briefingAutoClosePrompt: _prev, ...rest } = cfg;
    setSavingPrompt(true);
    const err = await props.botSpace.command({ type: "saveProactive", config: rest });
    setSavingPrompt(false);
    if (err !== null) {
      flash(`恢复默认失败：${err}`);
      return;
    }
    setPromptDraft(null);
    flash("已恢复默认自动收尾提词");
  };

  const saveNeedsYouPrompt = async () => {
    if (needsYouDraft === null) return;
    const trimmed = needsYouDraft.trim();
    const { needsYouPrompt: _prev, ...rest } = cfg;
    const next: BotProactiveConfig =
      trimmed !== "" && trimmed !== DEFAULT_NEEDS_YOU_PROMPT
        ? { ...rest, needsYouPrompt: trimmed }
        : rest;
    setSavingNeedsYou(true);
    const err = await props.botSpace.command({ type: "saveProactive", config: next });
    setSavingNeedsYou(false);
    if (err !== null) {
      flash(`保存失败：${err}`);
      return;
    }
    setNeedsYouDraft(null);
    flash("已保存需要人工处理提词");
  };

  const resetNeedsYouPrompt = async () => {
    const { needsYouPrompt: _prev, ...rest } = cfg;
    setSavingNeedsYou(true);
    const err = await props.botSpace.command({ type: "saveProactive", config: rest });
    setSavingNeedsYou(false);
    if (err !== null) {
      flash(`恢复默认失败：${err}`);
      return;
    }
    setNeedsYouDraft(null);
    flash("已恢复默认需要人工处理提词");
  };

  return (
    <div className="mx-pro-page">
      <div className="mx-botset-subtitle">自动收尾与人工判定</div>

      <section className="mx-pro-section">
        <div className="mx-pro-section-label">空间级事项规则</div>
        <div className="mx-pro-group">
          <div className="mx-pro-item">
            <div className="mx-botset-pro-row">
              <div className="mx-botset-pro-info">
                <div className="mx-botset-pro-title">Agent 自动收尾</div>
                <div className="mx-botset-pro-desc">
                  移交完成、协作结束与每日简报时，允许 Agent
                  自动归档收尾；关闭后已完成事项留待你手动收尾
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-label="Agent 自动收尾"
                aria-checked={autoCloseEnabled}
                className="mx-botset-switch"
                data-on={autoCloseEnabled}
                onClick={() => void update({ briefingAutoClose: !autoCloseEnabled })}
              />
            </div>
            {autoCloseEnabled && (
              <div className="mx-pro-prompt-box">
                <div className="mx-pro-prompt-head">
                  <span className="mx-pro-subbar-label">自动收尾提词</span>
                  <div className="mx-pro-prompt-actions">
                    {(isCustomPrompt ||
                      (promptDraft !== null &&
                        promptDraft.trim() !== DEFAULT_BRIEFING_AUTO_CLOSE_PROMPT)) && (
                      <button
                        type="button"
                        aria-label="恢复默认自动收尾提词"
                        className="mx-botset-mini-btn"
                        disabled={savingPrompt}
                        onClick={() => void resetAutoClosePrompt()}
                      >
                        恢复默认
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="保存自动收尾提词"
                      className="mx-botset-mini-btn"
                      data-on={isPromptDirty || undefined}
                      disabled={!isPromptDirty || savingPrompt}
                      onClick={() => void saveAutoClosePrompt()}
                    >
                      <SaveIcon style={{ width: 11, height: 11 }} />
                      {savingPrompt ? "保存中…" : "保存"}
                    </button>
                  </div>
                </div>
                <textarea
                  aria-label="自动收尾提词"
                  className="mx-pro-prompt-textarea"
                  rows={3}
                  value={activeAutoClosePrompt}
                  placeholder={DEFAULT_BRIEFING_AUTO_CLOSE_PROMPT}
                  onChange={(event) => setPromptDraft(event.target.value)}
                />
                <div className="mx-pro-prompt-hint">
                  审批、授权、失败报错与运行中任务始终不会自动收尾；留空保存可恢复默认提词
                </div>
              </div>
            )}
          </div>

          <div className="mx-pro-item">
            <div className="mx-botset-pro-row">
              <div className="mx-botset-pro-info">
                <div className="mx-botset-pro-title">需要人工处理判定</div>
                <div className="mx-botset-pro-desc">
                  协作任务结束与每日简报时，Agent 据此判断是否标为「需要你 / 去处理」
                </div>
              </div>
            </div>
            <div className="mx-pro-prompt-box">
              <div className="mx-pro-prompt-head">
                <span className="mx-pro-subbar-label">需要人工处理提词</span>
                <div className="mx-pro-prompt-actions">
                  {(isCustomNeedsYou ||
                    (needsYouDraft !== null &&
                      needsYouDraft.trim() !== DEFAULT_NEEDS_YOU_PROMPT)) && (
                    <button
                      type="button"
                      aria-label="恢复默认需要人工处理提词"
                      className="mx-botset-mini-btn"
                      disabled={savingNeedsYou}
                      onClick={() => void resetNeedsYouPrompt()}
                    >
                      恢复默认
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="保存需要人工处理提词"
                    className="mx-botset-mini-btn"
                    data-on={isNeedsYouDirty || undefined}
                    disabled={!isNeedsYouDirty || savingNeedsYou}
                    onClick={() => void saveNeedsYouPrompt()}
                  >
                    <SaveIcon style={{ width: 11, height: 11 }} />
                    {savingNeedsYou ? "保存中…" : "保存"}
                  </button>
                </div>
              </div>
              <textarea
                aria-label="需要人工处理提词"
                className="mx-pro-prompt-textarea"
                rows={3}
                value={activeNeedsYouPrompt}
                placeholder={DEFAULT_NEEDS_YOU_PROMPT}
                onChange={(event) => setNeedsYouDraft(event.target.value)}
              />
              <div className="mx-pro-prompt-hint">
                任务失败、等待审批或授权始终标为「需要你」；留空保存可恢复默认提词
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export function ProactiveSubpage(props: {
  readonly botSpace: BotSpaceConnection;
  readonly providers: ReadonlyArray<ServerProvider>;
}) {
  const flash = useFlash();
  const cfg = props.botSpace.snapshot?.proactive ?? DEFAULT_PROACTIVE_CONFIG;
  const usable = props.providers.filter((p) => p.enabled && p.installed);
  const [sendingBriefing, setSendingBriefing] = useState(false);

  const update = async (patch: Partial<BotProactiveConfig>) => {
    const next: BotProactiveConfig = { ...cfg, ...patch };
    const err = await props.botSpace.command({ type: "saveProactive", config: next });
    if (err !== null) flash(`保存失败：${err}`);
  };

  const triggerBriefing = async () => {
    setSendingBriefing(true);
    const err = await props.botSpace.command({ type: "triggerBriefingNow" });
    setSendingBriefing(false);
    if (err !== null) flash(`发送失败：${err}`);
    else flash("已触发每日简报（结果将发至主管私信）");
  };

  const bgSelection = cfg.backgroundModel;
  const bgProvider =
    bgSelection === null
      ? undefined
      : usable.find((candidate) => candidate.instanceId === bgSelection.instanceId);
  const used = cfg.todayRuns ?? 0;
  const autoTidyEnabled = cfg.autoTidyMemory !== false;

  return (
    <div className="mx-pro-page">
      <div className="mx-botset-subtitle">主动提醒与任务接管</div>

      <div className="mx-pro-group">
        <div className="mx-pro-item">
          <div className="mx-botset-pro-row">
            <div className="mx-botset-pro-info">
              <div className="mx-botset-pro-title">开启主动提醒</div>
              <div className="mx-botset-pro-desc">实时监听任务中断与停顿，按需私信提醒</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={cfg.enabled}
              className="mx-botset-switch"
              data-on={cfg.enabled}
              onClick={() => void update({ enabled: !cfg.enabled })}
            />
          </div>
        </div>
      </div>

      <div className="mx-pro-sections" data-disabled={!cfg.enabled || undefined}>
        <section className="mx-pro-section">
          <div className="mx-pro-section-label">简报与监控</div>
          <div className="mx-pro-group">
            <div className="mx-pro-item">
              <div className="mx-botset-pro-row">
                <div className="mx-botset-pro-info">
                  <div className="mx-botset-pro-title">每日简报</div>
                  <div className="mx-botset-pro-desc">汇总待拍板与停顿事项，无事不发</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={cfg.briefingEnabled}
                  className="mx-botset-switch"
                  data-on={cfg.briefingEnabled}
                  onClick={() => void update({ briefingEnabled: !cfg.briefingEnabled })}
                />
              </div>
              {cfg.briefingEnabled && (
                <div className="mx-pro-subbar">
                  <div className="mx-pro-subbar-controls">
                    <input
                      type="time"
                      aria-label="每日简报时间"
                      className="mx-pro-ctrl mx-pro-time"
                      value={cfg.briefingTime}
                      onChange={(event) => void update({ briefingTime: event.target.value })}
                    />
                    <select
                      aria-label="每日简报频率"
                      className="mx-pro-ctrl"
                      value={cfg.briefingDays}
                      onChange={(event) =>
                        void update({
                          briefingDays: event.target.value as BotProactiveBriefingDays,
                        })
                      }
                    >
                      <option value="weekdays">工作日</option>
                      <option value="daily">每天</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    className="mx-botset-mini-btn"
                    disabled={sendingBriefing}
                    onClick={() => void triggerBriefing()}
                  >
                    <PlayIcon style={{ width: 11, height: 11 }} />
                    {sendingBriefing ? "发送中…" : "立即发一次"}
                  </button>
                </div>
              )}
            </div>

            <div className="mx-pro-item">
              <div className="mx-botset-pro-row">
                <div className="mx-botset-pro-info">
                  <div className="mx-botset-pro-title">任务被打断时</div>
                  <div className="mx-botset-pro-desc">
                    断网、重启、额度中断时，选「直接接着做」会静默续跑一次
                  </div>
                </div>
                <select
                  aria-label="任务被打断时处理方式"
                  className="mx-pro-ctrl"
                  value={cfg.onInterrupted}
                  onChange={(event) =>
                    void update({
                      onInterrupted: event.target.value as BotProactiveInterruptedAction,
                    })
                  }
                >
                  <option value="auto_resume">直接接着做</option>
                  <option value="notify">提醒我</option>
                  <option value="ignore">不处理</option>
                </select>
              </div>
            </div>

            <div className="mx-pro-item">
              <div className="mx-botset-pro-row">
                <div className="mx-botset-pro-info">
                  <div className="mx-botset-pro-title">停顿提醒</div>
                  <div className="mx-botset-pro-desc">待拍板太久、派出去没开工、确认卡无人回复</div>
                </div>
                <select
                  aria-label="停顿处理方式"
                  className="mx-pro-ctrl"
                  value={cfg.onStall}
                  onChange={(event) =>
                    void update({ onStall: event.target.value as BotProactiveStallAction })
                  }
                >
                  <option value="notify">提醒我</option>
                  <option value="briefing">攒到早报</option>
                  <option value="ignore">不处理</option>
                </select>
              </div>
              {cfg.onStall !== "ignore" && (
                <div className="mx-pro-subbar">
                  <span className="mx-pro-subbar-label">等待超过</span>
                  <div className="mx-pro-seg" role="group" aria-label="停顿判定时长">
                    {[
                      { value: 30, label: "30 分钟" },
                      { value: 60, label: "60 分钟" },
                      { value: 120, label: "2 小时" },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className="mx-pro-seg-btn"
                        data-active={cfg.stallMinutes === opt.value || undefined}
                        onClick={() => void update({ stallMinutes: opt.value })}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="mx-pro-item">
              <div className="mx-botset-pro-row">
                <div className="mx-botset-pro-info">
                  <div className="mx-botset-pro-title">定时任务异常通知</div>
                  <div className="mx-botset-pro-desc">例行任务失败时直接告警，不耗模型额度</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={cfg.systemAlerts}
                  className="mx-botset-switch"
                  data-on={cfg.systemAlerts}
                  onClick={() => void update({ systemAlerts: !cfg.systemAlerts })}
                />
              </div>
            </div>
          </div>
        </section>

        <section className="mx-pro-section">
          <div className="mx-pro-section-label">免打扰与通知</div>
          <div className="mx-pro-group">
            <div className="mx-pro-item">
              <div className="mx-botset-pro-row">
                <div className="mx-botset-pro-info">
                  <div className="mx-botset-pro-title">免打扰时段</div>
                  <div className="mx-botset-pro-desc">期间不发私信，提醒攒到次日早报</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={cfg.quietEnabled}
                  className="mx-botset-switch"
                  data-on={cfg.quietEnabled}
                  onClick={() => void update({ quietEnabled: !cfg.quietEnabled })}
                />
              </div>
              {cfg.quietEnabled && (
                <div className="mx-pro-subbar">
                  <span className="mx-pro-subbar-label">安静时段</span>
                  <div className="mx-pro-subbar-controls">
                    <input
                      type="time"
                      aria-label="免打扰开始时间"
                      className="mx-pro-ctrl mx-pro-time"
                      value={cfg.quietStart}
                      onChange={(event) => void update({ quietStart: event.target.value })}
                    />
                    <span className="mx-pro-subbar-sep">至</span>
                    <input
                      type="time"
                      aria-label="免打扰结束时间"
                      className="mx-pro-ctrl mx-pro-time"
                      value={cfg.quietEnd}
                      onChange={(event) => void update({ quietEnd: event.target.value })}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="mx-pro-item">
              <div className="mx-botset-pro-row">
                <div className="mx-botset-pro-info">
                  <div className="mx-botset-pro-title">同步推送到飞书</div>
                  <div className="mx-botset-pro-desc">飞书在线时，把主动提醒与早报同步发至私信</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={cfg.syncFeishu}
                  className="mx-botset-switch"
                  data-on={cfg.syncFeishu}
                  onClick={() => void update({ syncFeishu: !cfg.syncFeishu })}
                />
              </div>
            </div>
          </div>
        </section>

        <section className="mx-pro-section">
          <div className="mx-pro-section-label">后台执行</div>
          <div className="mx-pro-group">
            <div className="mx-pro-item">
              <div className="mx-botset-pro-row">
                <div className="mx-botset-pro-info">
                  <div className="mx-botset-pro-title">后台默认模型</div>
                  <div className="mx-botset-pro-desc">
                    覆盖全局设置中的「后台模型」，未设置时跟随全局后台模型
                  </div>
                </div>
                <select
                  aria-label="后台默认模型提供商"
                  className="mx-pro-ctrl"
                  value={bgSelection?.instanceId ?? FOLLOW_DEFAULT}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value === FOLLOW_DEFAULT) {
                      void update({ backgroundModel: null });
                      return;
                    }
                    const nextProvider = usable.find((p) => p.instanceId === value);
                    const defaultModel =
                      nextProvider?.models.find((m) => m.isDefault)?.slug ??
                      nextProvider?.models[0]?.slug ??
                      "";
                    if (defaultModel !== "") {
                      void update({
                        backgroundModel: { instanceId: value, model: defaultModel },
                      });
                    }
                  }}
                >
                  <option value={FOLLOW_DEFAULT}>跟随默认</option>
                  {usable.map((candidate) => (
                    <option key={candidate.instanceId} value={candidate.instanceId}>
                      {candidate.displayName ?? candidate.instanceId}
                    </option>
                  ))}
                </select>
              </div>
              {bgProvider !== undefined && bgSelection !== null && (
                <div className="mx-pro-subbar">
                  <span className="mx-pro-subbar-label">具体模型</span>
                  <select
                    aria-label="后台具体模型"
                    className="mx-pro-ctrl"
                    value={bgSelection.model}
                    onChange={(event) =>
                      void update({
                        backgroundModel: {
                          instanceId: bgSelection.instanceId,
                          model: event.target.value,
                        },
                      })
                    }
                  >
                    {bgProvider.models.map((model) => (
                      <option key={model.slug} value={model.slug}>
                        {model.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="mx-pro-item">
              <div className="mx-botset-pro-row">
                <div className="mx-botset-pro-info">
                  <div className="mx-botset-pro-title">每日后台执行上限</div>
                  <div className="mx-botset-pro-desc">
                    今日已用 {used} / {cfg.dailyRunLimit} 次（防后台任务失控）
                  </div>
                </div>
                <select
                  aria-label="每日后台执行上限"
                  className="mx-pro-ctrl"
                  value={cfg.dailyRunLimit}
                  onChange={(event) => void update({ dailyRunLimit: Number(event.target.value) })}
                >
                  <option value={10}>10 次/天</option>
                  <option value={20}>20 次/天</option>
                  <option value={50}>50 次/天</option>
                  <option value={100}>100 次/天</option>
                </select>
              </div>
            </div>

            <div className="mx-pro-item">
              <div className="mx-botset-pro-row">
                <div className="mx-botset-pro-info">
                  <div className="mx-botset-pro-title">自动整理助手记忆</div>
                  <div className="mx-botset-pro-desc">
                    后台定期合并重复或过长的跨会话笔记，无积压时不耗模型额度
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label="自动整理助手记忆"
                  aria-checked={autoTidyEnabled}
                  className="mx-botset-switch"
                  data-on={autoTidyEnabled}
                  onClick={() => void update({ autoTidyMemory: !autoTidyEnabled })}
                />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

export function BotRoutinesTab(props: {
  readonly assistantId: BotAssistantId;
  readonly botSpace: BotSpaceConnection;
  readonly channels: ReadonlyArray<BotChannel>;
  readonly onCreate: () => void;
  readonly onEdit: (routine: BotRoutine) => void;
}) {
  const flash = useFlash();
  const routines = (props.botSpace.snapshot?.routines ?? []).filter(
    (r) => r.assistantId === props.assistantId,
  );
  const activeCount = routines.filter((r) => r.enabled).length;

  const toggleEnabled = async (routine: BotRoutine) => {
    const err = await props.botSpace.command({
      type: "saveRoutine",
      routine: { ...routine, enabled: !routine.enabled },
    });
    if (err !== null) flash(`更新失败：${err}`);
  };

  const runNow = async (routine: BotRoutine) => {
    const err = await props.botSpace.command({ type: "runRoutineNow", id: routine.id });
    if (err !== null) flash(`试跑失败：${err}`);
    else flash(`已开始在独立线程试跑「${routine.name}」`);
  };

  const remove = async (routine: BotRoutine) => {
    const err = await props.botSpace.command({ type: "deleteRoutine", id: routine.id });
    if (err !== null) flash(`删除失败：${err}`);
    else flash(`已删除例行任务「${routine.name}」`);
  };

  const deliveryLabel = (routine: BotRoutine) => {
    if (routine.delivery === "channel" && routine.deliveryChannelId) {
      const ch = props.channels.find((c) => c.id === routine.deliveryChannelId);
      return `#${ch?.name ?? routine.deliveryChannelId}`;
    }
    return "私信";
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <span style={{ fontSize: 11.5, color: "var(--mx-fg-3)" }}>
          共 {routines.length} 项 · {activeCount} 项运行中
        </span>
        <button type="button" className="mx-head-btn" data-on onClick={props.onCreate}>
          <PlusIcon style={{ width: 12, height: 12 }} />
          新建例行
        </button>
      </div>

      {routines.length === 0 ? (
        <div className="mx-botset-card" style={{ padding: "14px 12px", textAlign: "center" }}>
          <div style={{ fontSize: 12.5, fontWeight: 500 }}>还没有例行任务</div>
          <div style={{ fontSize: 11.5, color: "var(--mx-fg-3)", marginTop: 4 }}>
            例行任务默认在独立线程静默运行，开启「无事不发」后没新情况不会打扰你。
          </div>
        </div>
      ) : (
        routines.map((routine) => (
          <div
            key={routine.id}
            className="mx-botset-card"
            style={{ opacity: routine.enabled ? 1 : 0.62, gap: 6 }}
          >
            <div className="mx-botset-pro-row">
              <div className="mx-botset-pro-info">
                <div className="mx-botset-pro-title">{routine.name}</div>
                <div className="mx-botset-pro-desc">{formatRoutineSchedule(routine)}</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={routine.enabled}
                className="mx-botset-switch"
                data-on={routine.enabled}
                onClick={() => void toggleEnabled(routine)}
              />
            </div>

            <div className="mx-botset-pro-tags">
              <span className="mx-botset-pro-tag">{routine.quiet ? "无事不发" : "必发汇报"}</span>
              <span className="mx-botset-pro-tag">独立线程</span>
              <span className="mx-botset-pro-tag">→ {deliveryLabel(routine)}</span>
              {routine.syncFeishu && <span className="mx-botset-pro-tag">飞书</span>}
            </div>

            <div className="mx-botset-pro-foot">
              <span className="mx-botset-pro-summary">
                {routine.lastSummary ?? (routine.enabled ? "等待下次触发" : "已暂停")}
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <button
                  type="button"
                  className="mx-botset-mini-btn"
                  disabled={routine.lastStatus === "running"}
                  onClick={() => void runNow(routine)}
                >
                  <PlayIcon style={{ width: 11, height: 11 }} />
                  试跑
                </button>
                <button
                  type="button"
                  className="mx-botset-mini-btn"
                  onClick={() => props.onEdit(routine)}
                >
                  <PencilIcon style={{ width: 11, height: 11 }} />
                </button>
                <button
                  type="button"
                  className="mx-botset-mini-btn"
                  onClick={() => void remove(routine)}
                >
                  <TrashIcon style={{ width: 11, height: 11 }} />
                </button>
              </div>
            </div>
          </div>
        ))
      )}
    </div>
  );
}

export function RoutineEditorSubpage(props: {
  readonly assistantId: BotAssistantId;
  readonly routine: BotRoutine | null;
  readonly channels: ReadonlyArray<BotChannel>;
  readonly botSpace: BotSpaceConnection;
  readonly onDone: () => void;
}) {
  const flash = useFlash();
  const base = props.routine;
  const [name, setName] = useState(base?.name ?? "");
  const [prompt, setPrompt] = useState(base?.prompt ?? "");
  const [scheduleKind, setScheduleKind] = useState<BotRoutineScheduleKind>(
    base?.scheduleKind ?? "weekdays",
  );
  const [time, setTime] = useState(base?.time ?? "09:30");
  const [weekday, setWeekday] = useState(base?.weekday ?? 1);
  const [intervalMinutes, setIntervalMinutes] = useState(base?.intervalMinutes ?? 60);
  const [runAt, setRunAt] = useState(() => {
    if (base?.runAt !== undefined) return base.runAt.slice(0, 16);
    const soon = new Date(Date.now() + 60 * 60 * 1000);
    return new Date(soon.getTime() - soon.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  });
  const [quiet, setQuiet] = useState(base?.quiet ?? true);
  const [delivery, setDelivery] = useState<BotRoutineDelivery>(base?.delivery ?? "dm");
  const [deliveryChannelId, setDeliveryChannelId] = useState(
    base?.deliveryChannelId ??
      props.channels.find((c) => c.kind !== "dm")?.id ??
      props.channels[0]?.id ??
      "general",
  );
  const [syncFeishu, setSyncFeishu] = useState(base?.syncFeishu ?? true);
  const [saving, setSaving] = useState(false);

  const publicChannels = props.channels.filter((c) => c.kind !== "dm");
  const canSave = name.trim() !== "" && prompt.trim() !== "";

  const save = async () => {
    if (!canSave) return;
    const nowIso = new Date().toISOString();
    setSaving(true);
    const next: BotRoutine = {
      id: base?.id ?? `routine-${Math.random().toString(36).slice(2, 10)}`,
      assistantId: props.assistantId,
      name: name.trim(),
      prompt: prompt.trim(),
      scheduleKind,
      ...(scheduleKind === "once"
        ? {
            runAt: Number.isFinite(Date.parse(runAt))
              ? new Date(Date.parse(runAt)).toISOString()
              : nowIso,
            deleteAfterRun: base?.deleteAfterRun ?? true,
            ...(base?.waitForTaskId !== undefined ? { waitForTaskId: base.waitForTaskId } : {}),
          }
        : scheduleKind === "interval"
          ? { intervalMinutes: Math.max(15, intervalMinutes) }
          : { time }),
      ...(scheduleKind === "weekly" ? { weekday } : {}),
      quiet,
      delivery,
      ...(delivery === "channel" ? { deliveryChannelId } : {}),
      syncFeishu,
      enabled: base?.enabled ?? true,
      ...(base?.lastRunAt !== undefined ? { lastRunAt: base.lastRunAt } : {}),
      ...(base?.lastStatus !== undefined ? { lastStatus: base.lastStatus } : {}),
      ...(base?.lastSummary !== undefined ? { lastSummary: base.lastSummary } : {}),
      createdAt: base?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };
    const err = await props.botSpace.command({ type: "saveRoutine", routine: next });
    setSaving(false);
    if (err !== null) {
      flash(`保存失败：${err}`);
      return;
    }
    flash(base === null ? "已新建例行任务" : "已保存例行任务");
    props.onDone();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="mx-botset-subtitle">{base === null ? "新建例行任务" : "编辑例行任务"}</div>

      <div className="mx-botset-card" style={{ gap: 10 }}>
        <label className="mx-field">
          <span>任务名称</span>
          <input
            value={name}
            placeholder="如：每日构建与报错巡检"
            onChange={(event) => setName(event.target.value)}
          />
        </label>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <label className="mx-field">
            <span>触发频率</span>
            <select
              className="mx-botset-sel"
              style={{ width: "100%", maxWidth: "none" }}
              value={scheduleKind}
              onChange={(event) => setScheduleKind(event.target.value as BotRoutineScheduleKind)}
            >
              <option value="weekdays">工作日</option>
              <option value="daily">每天</option>
              <option value="weekly">每周</option>
              <option value="interval">按间隔</option>
              <option value="once">一次性提醒 / 等待</option>
            </select>
          </label>

          {scheduleKind === "once" ? (
            <label className="mx-field">
              <span>触发时间</span>
              <input
                type="datetime-local"
                value={runAt}
                onChange={(event) => setRunAt(event.target.value)}
              />
            </label>
          ) : scheduleKind === "interval" ? (
            <label className="mx-field">
              <span>间隔时间</span>
              <select
                className="mx-botset-sel"
                style={{ width: "100%", maxWidth: "none" }}
                value={intervalMinutes}
                onChange={(event) => setIntervalMinutes(Number(event.target.value))}
              >
                <option value={15}>每 15 分钟</option>
                <option value={30}>每 30 分钟</option>
                <option value={60}>每 1 小时</option>
                <option value={120}>每 2 小时</option>
                <option value={360}>每 6 小时</option>
              </select>
            </label>
          ) : (
            <label className="mx-field">
              <span>执行时间</span>
              <input type="time" value={time} onChange={(event) => setTime(event.target.value)} />
            </label>
          )}
        </div>

        {scheduleKind === "weekly" && (
          <label className="mx-field">
            <span>星期几</span>
            <select
              className="mx-botset-sel"
              style={{ width: "100%", maxWidth: "none" }}
              value={weekday}
              onChange={(event) => setWeekday(Number(event.target.value))}
            >
              {WEEKDAY_LABELS.map((label, idx) => (
                <option key={label} value={idx}>
                  每{label}
                </option>
              ))}
            </select>
          </label>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <label className="mx-field">
            <span>有结果时发到</span>
            <select
              className="mx-botset-sel"
              style={{ width: "100%", maxWidth: "none" }}
              value={delivery}
              onChange={(event) => setDelivery(event.target.value as BotRoutineDelivery)}
            >
              <option value="dm">该助手私信</option>
              <option value="channel">指定频道</option>
            </select>
          </label>

          {delivery === "channel" && (
            <label className="mx-field">
              <span>目标频道</span>
              <select
                className="mx-botset-sel"
                style={{ width: "100%", maxWidth: "none" }}
                value={deliveryChannelId}
                onChange={(event) => setDeliveryChannelId(event.target.value)}
              >
                {publicChannels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    #{ch.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <label className="mx-field">
          <span>执行指令</span>
          <textarea
            rows={4}
            value={prompt}
            placeholder="例如：检查仓库最新失败的 CI 或报错日志；无异常就静默结束，有异常给出一句话结论和定位。"
            onChange={(event) => setPrompt(event.target.value)}
          />
        </label>

        <div className="mx-botset-pro-row">
          <div className="mx-botset-pro-info">
            <div className="mx-botset-pro-title">无事不发（静默协议）</div>
            <div className="mx-botset-pro-desc">没发现新情况时自动跳过，不推送未读</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={quiet}
            className="mx-botset-switch"
            data-on={quiet}
            onClick={() => setQuiet((v) => !v)}
          />
        </div>

        <div className="mx-botset-pro-row">
          <div className="mx-botset-pro-info">
            <div className="mx-botset-pro-title">同步推送到飞书</div>
            <div className="mx-botset-pro-desc">有产出时同步发到飞书私信</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={syncFeishu}
            className="mx-botset-switch"
            data-on={syncFeishu}
            onClick={() => setSyncFeishu((v) => !v)}
          />
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, marginTop: 4 }}>
          <button type="button" className="mx-head-btn" onClick={props.onDone}>
            取消
          </button>
          <button
            type="button"
            className="mx-head-btn"
            data-on
            disabled={!canSave || saving}
            onClick={() => void save()}
          >
            <SaveIcon style={{ width: 12, height: 12 }} />
            {saving ? "保存中…" : "保存"}
          </button>
        </div>
      </div>
    </div>
  );
}
