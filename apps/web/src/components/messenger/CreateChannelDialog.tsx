import type { EnvironmentId } from "@t3tools/contracts";
import { CheckIcon, MonitorIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { AssistantFace } from "./Faces";
import type { MxAssistant } from "./messengerModel";

export interface CreateChannelMachineOption {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly assistants: ReadonlyArray<MxAssistant>;
  readonly connected: boolean;
}

export function CreateChannelDialog(props: {
  readonly open: boolean;
  readonly assistants: ReadonlyArray<MxAssistant>;
  readonly machines?: ReadonlyArray<CreateChannelMachineOption> | undefined;
  readonly defaultEnvironmentId?: EnvironmentId | null | undefined;
  readonly onClose: () => void;
  readonly onCreate: (
    name: string,
    memberIds: ReadonlyArray<string>,
    environmentId?: EnvironmentId,
  ) => void;
}) {
  const { open, onClose, machines, defaultEnvironmentId } = props;
  const [name, setName] = useState("");
  const [selectedIds, setSelectedIds] = useState<ReadonlyArray<string>>([]);
  const [selectedEnvId, setSelectedEnvId] = useState<EnvironmentId | null>(null);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setSelectedEnvId(defaultEnvironmentId ?? machines?.[0]?.environmentId ?? null);
      setSelectedIds([]);
    }
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes modal on Escape while open
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!props.open) return null;

  const hasMultiMachines = machines !== undefined && machines.length >= 2;
  const activeMachine = hasMultiMachines
    ? (machines.find((m) => m.environmentId === selectedEnvId) ?? machines[0])
    : undefined;
  const activeAssistants =
    activeMachine !== undefined ? activeMachine.assistants : props.assistants;

  const defaultAssistant =
    activeAssistants.find((assistant) => assistant.canDispatch) ?? activeAssistants[0];
  const selectableAssistants = activeAssistants.filter(
    (assistant) => assistant.id !== defaultAssistant?.id,
  );
  const trimmedName = name.trim();
  const canCreate = trimmedName !== "";

  const toggleAssistant = (id: string) => {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const resetAndClose = () => {
    setName("");
    setSelectedIds([]);
    props.onClose();
  };

  const submit = () => {
    if (!canCreate) return;
    const memberIds = [
      ...(defaultAssistant !== undefined ? [defaultAssistant.id] : []),
      ...selectedIds.filter((id) => selectableAssistants.some((assistant) => assistant.id === id)),
    ];
    if (activeMachine?.environmentId !== undefined) {
      props.onCreate(trimmedName, memberIds, activeMachine.environmentId);
    } else {
      props.onCreate(trimmedName, memberIds);
    }
    setName("");
    setSelectedIds([]);
    props.onClose();
  };

  return createPortal(
    <div
      className="mx-popover-portal mx-ch-modal-backdrop"
      data-mx-popover=""
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) resetAndClose();
      }}
    >
      <div
        className="mx-ch-modal"
        role="dialog"
        aria-modal="true"
        aria-label="新建频道"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 className="mx-ch-modal-title">新建频道</h2>
        {hasMultiMachines && (
          <div className="mx-ch-env-row" role="radiogroup" aria-label="所属机器">
            <span className="mx-ch-env-label">
              <MonitorIcon className="size-3.5" aria-hidden="true" />
              所属机器
            </span>
            <div className="mx-ch-env-chips">
              {machines.map((machine) => {
                const selected = machine.environmentId === activeMachine?.environmentId;
                return (
                  <button
                    key={machine.environmentId}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className="mx-ch-env-chip"
                    data-on={selected || undefined}
                    onClick={() => {
                      setSelectedEnvId(machine.environmentId);
                      setSelectedIds([]);
                    }}
                  >
                    <span
                      className="mx-v2-machine-dot"
                      data-status={machine.connected ? "connected" : "offline"}
                      aria-hidden="true"
                    />
                    <span>{machine.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <input
          autoFocus
          className="mx-ch-modal-input"
          value={name}
          placeholder="起个名字"
          aria-label="频道名称"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
        />
        <div className="mx-ch-modal-sub">
          {defaultAssistant !== undefined
            ? `助手 · ${defaultAssistant.name} 默认在`
            : "选择进入频道的助手"}
        </div>
        <div className="mx-ch-pick-list" role="group" aria-label="选择进入频道的助手">
          {selectableAssistants.length === 0 ? (
            <div className="mx-ch-pick-empty">暂无其他助手，创建后可在频道设置中随时添加</div>
          ) : (
            selectableAssistants.map((assistant) => {
              const checked = selectedIds.includes(assistant.id);
              return (
                <button
                  key={assistant.id}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  className="mx-ch-pick-row"
                  data-checked={checked || undefined}
                  onClick={() => toggleAssistant(assistant.id)}
                >
                  <AssistantFace assistant={assistant} size={26} />
                  <span className="mx-ch-pick-name">{assistant.name}</span>
                  <span
                    className="mx-ch-pick-box"
                    data-checked={checked || undefined}
                    aria-hidden="true"
                  >
                    {checked && <CheckIcon className="size-3.5" />}
                  </span>
                </button>
              );
            })
          )}
        </div>
        <div className="mx-ch-modal-foot">
          <button type="button" className="mx-ch-btn mx-ch-btn-ghost" onClick={resetAndClose}>
            取消
          </button>
          <button
            type="button"
            className="mx-ch-btn mx-ch-btn-primary"
            disabled={!canCreate}
            onClick={submit}
          >
            创建频道
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
