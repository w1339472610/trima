import type {
  BotAssistant,
  BotAssistantProposal,
  BotAssistantProposalOverride,
  BotAvatarShape,
} from "@t3tools/contracts";
import { ArrowRightIcon, CheckIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";

import { BLOUB_PALETTE, BotFace, botLook } from "./Faces";
import type { MxAssistant } from "./messengerModel";

const CYCLE_SHAPES: ReadonlyArray<BotAvatarShape> = [
  "blob",
  "squircle",
  "capsule",
  "orb",
  "pillow",
  "cat",
  "star",
  "clover",
  "keycap-cloud",
  "snack-onigiri",
];

const SPARK_COLORS = ["#ffc247", "#ff86a6", "#36c78c", "#6599ff", "#9e94ff"] as const;

interface DraftEdits {
  readonly name?: string;
  readonly job?: string;
  readonly avatarInk?: string;
  readonly avatarShape?: BotAvatarShape;
  readonly removed?: boolean;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function burstSparkles(container: HTMLElement): void {
  if (prefersReducedMotion()) return;
  for (let i = 0; i < 6; i++) {
    const dot = document.createElement("span");
    dot.className = "mx-ap-spark";
    dot.style.background = SPARK_COLORS[i % SPARK_COLORS.length]!;
    container.append(dot);
    const angle = (Math.PI * 2 * i) / 6 - Math.PI / 2 + (Math.random() - 0.5) * 0.45;
    const dist = 22 + Math.random() * 8;
    const anim = dot.animate(
      [
        { transform: "translate(0, 0) scale(1)", opacity: 1 },
        {
          transform: `translate(${Math.cos(angle) * dist}px, ${Math.sin(angle) * dist}px) scale(0.3)`,
          opacity: 0,
        },
      ],
      { duration: 500, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)", fill: "forwards" },
    );
    anim.onfinish = () => dot.remove();
  }
}

function resolvedDraft(assistant: BotAssistant, edit: DraftEdits | undefined) {
  const defaultLook = botLook(assistant.id, assistant.avatarInk, assistant.avatarShape);
  return {
    name: edit?.name ?? assistant.name,
    job: edit?.job ?? (assistant.job || assistant.tagline),
    avatarInk: edit?.avatarInk ?? assistant.avatarInk ?? defaultLook.ink,
    avatarShape: edit?.avatarShape ?? assistant.avatarShape ?? defaultLook.variant,
    removed: edit?.removed === true,
  };
}

export function AssistantProposalBlock(props: {
  readonly proposal: BotAssistantProposal;
  readonly existingAssistants: ReadonlyArray<MxAssistant>;
  readonly onResolve: (
    action: "confirm" | "cancel" | "reopen",
    assistants?: ReadonlyArray<BotAssistantProposalOverride>,
  ) => Promise<string | null> | void;
  readonly onOpenAssistant: (assistantId: string) => void;
}) {
  const { proposal, existingAssistants, onResolve, onOpenAssistant } = props;
  const [editsById, setEditsById] = useState<Readonly<Record<string, DraftEdits>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const avaRefs = useRef<Map<string, HTMLButtonElement | HTMLSpanElement>>(new Map());

  const patchDraft = (id: string, patch: DraftEdits) => {
    setEditsById((prev) => ({
      ...prev,
      [id]: { ...prev[id], ...patch },
    }));
  };

  if (proposal.state === "cancelled") {
    return (
      <div className="mx-ap-cancelled">
        <span>已取消，没有新增助手。</span>
        <button
          type="button"
          className="mx-ap-link"
          disabled={submitting}
          onClick={() => {
            setSubmitting(true);
            void Promise.resolve(onResolve("reopen")).finally(() => setSubmitting(false));
          }}
        >
          重新看看
        </button>
      </div>
    );
  }

  const isPending = proposal.state === "pending";
  const isConfirmed = proposal.state === "confirmed";
  const multi = proposal.assistants.length > 1;

  const keptAssistants = proposal.assistants.filter((item) => editsById[item.id]?.removed !== true);
  const canConfirm =
    isPending &&
    !submitting &&
    keptAssistants.length > 0 &&
    keptAssistants.every((item) => {
      const draft = resolvedDraft(item, editsById[item.id]);
      return draft.name.trim() !== "";
    });

  const handleConfirm = () => {
    if (!canConfirm) return;
    setSubmitting(true);
    setCelebrating(true);

    const overrides: BotAssistantProposalOverride[] = keptAssistants.map((item) => {
      const draft = resolvedDraft(item, editsById[item.id]);
      return {
        id: item.id,
        name: draft.name.trim(),
        job: draft.job.trim(),
        ...(item.tagline === "" && draft.job.trim() !== ""
          ? { tagline: draft.job.trim().slice(0, 60) }
          : {}),
        avatarInk: draft.avatarInk,
        avatarShape: draft.avatarShape,
      };
    });

    if (!prefersReducedMotion()) {
      keptAssistants.forEach((item, index) => {
        const el = avaRefs.current.get(item.id);
        if (!el) return;
        const delay = 60 + index * 110;
        el.animate(
          [
            { transform: "none" },
            { transform: "translateY(2px) scale(1.12, 0.86)", offset: 0.18 },
            { transform: "translateY(-9px) scale(0.94, 1.08)", offset: 0.5 },
            { transform: "translateY(1px) scale(1.06, 0.94)", offset: 0.78 },
            { transform: "none" },
          ],
          { duration: 520, delay, easing: "ease-out" },
        );
        window.setTimeout(() => burstSparkles(el), delay + 220);
      });
    }

    void Promise.resolve(onResolve("confirm", overrides)).finally(() => {
      setSubmitting(false);
      window.setTimeout(() => setCelebrating(false), 1200);
    });
  };

  const handleCancel = () => {
    if (submitting) return;
    setSubmitting(true);
    void Promise.resolve(onResolve("cancel")).finally(() => setSubmitting(false));
  };

  const handleSwapAvatar = (assistant: BotAssistant) => {
    const draft = resolvedDraft(assistant, editsById[assistant.id]);
    const nextShapeIdx = (CYCLE_SHAPES.indexOf(draft.avatarShape) + 1) % CYCLE_SHAPES.length;
    const currentInkIdx = BLOUB_PALETTE.indexOf(draft.avatarInk as (typeof BLOUB_PALETTE)[number]);
    const nextInkIdx = (currentInkIdx + 1) % BLOUB_PALETTE.length;
    patchDraft(assistant.id, {
      avatarShape: CYCLE_SHAPES[nextShapeIdx]!,
      avatarInk: BLOUB_PALETTE[nextInkIdx]!,
    });
    const el = avaRefs.current.get(assistant.id);
    if (el && !prefersReducedMotion()) {
      el.animate(
        [
          { transform: "scale(0.7) rotate(-16deg)" },
          { transform: "scale(1.12) rotate(6deg)" },
          { transform: "none" },
        ],
        { duration: 340, easing: "ease-out" },
      );
    }
  };

  const liveById = new Map(existingAssistants.map((item) => [item.id, item]));

  return (
    <div className="mx-ap" data-state={proposal.state} data-celebrating={celebrating || undefined}>
      <div className="mx-ap-roster">
        {proposal.assistants.map((assistant, index) => {
          const edit = editsById[assistant.id];
          const draft = resolvedDraft(assistant, edit);
          const live = liveById.get(assistant.id);
          const editable = isPending && !draft.removed && !submitting;
          const displayName = isConfirmed ? (live?.name ?? assistant.name) : draft.name;
          const displayJob = isConfirmed
            ? assistant.job || assistant.tagline || live?.tagline || ""
            : draft.job;
          const displayInk = isConfirmed ? (live?.ink ?? assistant.avatarInk) : draft.avatarInk;
          const displayShape = isConfirmed
            ? (live?.avatarShape ?? assistant.avatarShape)
            : draft.avatarShape;
          const displayEyes = celebrating
            ? "happy"
            : isConfirmed
              ? (live?.avatarEyes ?? assistant.avatarEyes)
              : assistant.avatarEyes;
          const clickable = isConfirmed && live !== undefined;

          return (
            <div
              key={assistant.id}
              className="mx-ap-row"
              data-removed={(isPending && draft.removed) || undefined}
              data-clickable={clickable || undefined}
              style={{ animationDelay: `${index * 45}ms` }}
              onClick={clickable ? () => onOpenAssistant(assistant.id) : undefined}
              onKeyDown={
                clickable
                  ? (event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onOpenAssistant(assistant.id);
                      }
                    }
                  : undefined
              }
              role={clickable ? "button" : undefined}
              tabIndex={clickable ? 0 : undefined}
            >
              {editable ? (
                <button
                  type="button"
                  className="mx-ap-ava"
                  aria-label={`更换${displayName}的头像`}
                  ref={(node) => {
                    if (node) avaRefs.current.set(assistant.id, node);
                    else avaRefs.current.delete(assistant.id);
                  }}
                  onClick={() => handleSwapAvatar(assistant)}
                >
                  <BotFace
                    seed={assistant.id}
                    ink={displayInk}
                    shape={displayShape}
                    eyes={displayEyes}
                    size={36}
                  />
                </button>
              ) : (
                <span
                  className="mx-ap-ava"
                  ref={(node) => {
                    if (node) avaRefs.current.set(assistant.id, node);
                    else avaRefs.current.delete(assistant.id);
                  }}
                >
                  <BotFace
                    seed={assistant.id}
                    ink={displayInk}
                    shape={displayShape}
                    eyes={displayEyes}
                    emoji={isConfirmed ? live?.avatarEmoji : undefined}
                    image={isConfirmed ? live?.avatarImage : undefined}
                    size={36}
                  />
                  {isConfirmed && (
                    <span className="mx-ap-check" aria-hidden="true">
                      <CheckIcon />
                    </span>
                  )}
                </span>
              )}

              <div className="mx-ap-txt">
                {editable ? (
                  <>
                    <input
                      className="mx-ap-nm"
                      value={draft.name}
                      maxLength={24}
                      aria-label="助手名字"
                      placeholder="给它起个名字"
                      onChange={(event) => patchDraft(assistant.id, { name: event.target.value })}
                    />
                    <textarea
                      className="mx-ap-du"
                      rows={1}
                      value={draft.job}
                      maxLength={240}
                      aria-label="助手职责"
                      placeholder="它负责什么"
                      onChange={(event) => patchDraft(assistant.id, { job: event.target.value })}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                          event.preventDefault();
                        }
                      }}
                    />
                  </>
                ) : (
                  <>
                    <div className="mx-ap-nm-line">
                      <span className="mx-ap-nm-text">{displayName}</span>
                      {isConfirmed &&
                        (live !== undefined ? (
                          <span className="mx-ap-go">
                            去聊天
                            <ArrowRightIcon />
                          </span>
                        ) : (
                          <span className="mx-ap-gone">已移除</span>
                        ))}
                    </div>
                    {displayJob !== "" && <div className="mx-ap-du-text">{displayJob}</div>}
                  </>
                )}
              </div>

              {isPending && multi && (
                <div className="mx-ap-end">
                  {draft.removed ? (
                    <button
                      type="button"
                      className="mx-ap-restore"
                      disabled={submitting}
                      onClick={() => patchDraft(assistant.id, { removed: false })}
                    >
                      恢复
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="mx-ap-x"
                      aria-label={`暂不添加${displayName}`}
                      disabled={submitting}
                      onClick={() => patchDraft(assistant.id, { removed: true })}
                    >
                      <XIcon />
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {isPending ? (
        <div className="mx-ap-acts">
          <button
            type="button"
            className="mx-ap-btn mx-ap-btn-pri"
            disabled={!canConfirm}
            onClick={handleConfirm}
          >
            {multi
              ? keptAssistants.length > 0
                ? `添加这 ${keptAssistants.length} 位`
                : "至少留一位"
              : "确认添加"}
          </button>
          <button
            type="button"
            className="mx-ap-btn mx-ap-btn-sub"
            disabled={submitting}
            onClick={handleCancel}
          >
            取消
          </button>
          <span className="mx-ap-hint">名字、职责点一下就能改</span>
        </div>
      ) : (
        <div className="mx-ap-done">
          <span className="mx-ap-done-tick" aria-hidden="true">
            <CheckIcon />
          </span>
          <span>
            {proposal.assistants.length > 1
              ? `${proposal.assistants.length} 位都已加入，点一下就能开聊`
              : "已加入，点一下就能开聊"}
          </span>
        </div>
      )}
    </div>
  );
}
