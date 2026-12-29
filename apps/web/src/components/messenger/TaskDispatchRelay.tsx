import type { ServerProvider } from "@t3tools/contracts";
import {
  ArrowLeftRightIcon,
  ArrowRightIcon,
  ChevronRightIcon,
  CpuIcon,
  FolderIcon,
} from "lucide-react";
import { useState } from "react";

import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { CollapsibleMessageBody } from "./CollapsibleMessageBody";
import { IdentityFace } from "./Faces";
import {
  ME,
  allAssistants,
  anyAssistantOf,
  resolveTaskModelDisplay,
  type MxSpace,
  type MxTask,
} from "./messengerModel";

function folderName(path: string): string {
  return path.split(/[\\/]/).findLast((part) => part !== "") ?? path;
}

/**
 * Compact avatar-relay pill attached below a dispatch bubble inside a topic.
 * Clicking unfolds the task's mode, model, workspace, and full brief inline.
 */
export function TaskDispatchRelay(props: {
  readonly space: MxSpace;
  readonly task: MxTask;
  readonly userName: string;
  readonly providers?: ReadonlyArray<ServerProvider> | undefined;
  readonly onExpand?: (() => void) | undefined;
}) {
  const { space, task, userName } = props;
  const [open, setOpen] = useState(false);
  const requester = anyAssistantOf(space, task.requesterId);
  const doer = anyAssistantOf(space, task.doerId);
  const doerName = doer?.name ?? "助手";
  const requesterName = requester?.name ?? "你";
  const faces = allAssistants(space);
  const isCollaborate = task.mode === "collaborate";
  const phrase = isCollaborate ? `拉${doerName}协作` : `转交给${doerName}`;
  const modeLabel = isCollaborate ? "协作模式" : "Handoff 移交";
  const taskModel =
    task.modelSelection === undefined
      ? undefined
      : resolveTaskModelDisplay(task.modelSelection, props.providers);

  const toggle = () => {
    setOpen((value) => {
      const next = !value;
      if (next) props.onExpand?.();
      return next;
    });
  };

  return (
    <div className="mx-relay" data-open={open || undefined}>
      <button type="button" className="mx-relay-pill" aria-expanded={open} onClick={toggle}>
        <span className="mx-relay-pair" aria-hidden>
          <span className="mx-relay-face">
            <IdentityFace
              id={requester?.id ?? ME}
              size={17}
              assistants={faces}
              userName={userName}
            />
          </span>
          <span className="mx-relay-arrow" data-mode={isCollaborate ? "collaborate" : "handoff"}>
            {isCollaborate ? <ArrowLeftRightIcon /> : <ArrowRightIcon />}
          </span>
          <span className="mx-relay-face">
            <IdentityFace id={task.doerId} size={17} assistants={faces} userName={userName} />
          </span>
        </span>
        <span className="mx-relay-phrase">{phrase}</span>
        {task.title !== "" && (
          <>
            <span className="mx-relay-sep" aria-hidden>
              ·
            </span>
            <SharedTooltipTrigger render={<span className="mx-relay-title" />} label={task.title}>
              {task.title}
            </SharedTooltipTrigger>
          </>
        )}
        <span className="mx-chev" aria-hidden>
          <ChevronRightIcon />
        </span>
      </button>
      {open && (
        <div className="mx-relay-detail">
          <div className="mx-relay-meta">
            <span
              className="mx-relay-meta-mode"
              data-mode={isCollaborate ? "collaborate" : "handoff"}
            >
              {modeLabel}
            </span>
            {taskModel !== undefined && (
              <>
                <span className="mx-relay-sep" aria-hidden>
                  ·
                </span>
                <SharedTooltipTrigger
                  render={<span className="mx-relay-meta-item" />}
                  label={taskModel.rawLabel}
                >
                  {taskModel.provider !== undefined ? (
                    <ProviderInstanceIcon
                      driverKind={taskModel.provider.driver}
                      displayName={taskModel.providerLabel}
                      accentColor={taskModel.provider.accentColor}
                      acpRegistryIconUrl={taskModel.provider.iconUrl}
                      className="mx-relay-model-ic"
                      iconClassName="size-3"
                      indicatorBackground="var(--mx-panel)"
                    />
                  ) : (
                    <CpuIcon />
                  )}
                  <span className="mx-relay-meta-text">{taskModel.fullLabel}</span>
                </SharedTooltipTrigger>
              </>
            )}
            {task.workspaceRoot !== undefined && (
              <>
                <span className="mx-relay-sep" aria-hidden>
                  ·
                </span>
                <SharedTooltipTrigger
                  render={<span className="mx-relay-meta-item" />}
                  label={task.workspaceRoot}
                >
                  <FolderIcon />
                  <span className="mx-relay-meta-text">{folderName(task.workspaceRoot)}</span>
                </SharedTooltipTrigger>
              </>
            )}
          </div>
          {task.brief.trim() !== "" && (
            <div className="mx-relay-brief">
              <div className="mx-relay-said">{requesterName}的说明：</div>
              <CollapsibleMessageBody onExpand={props.onExpand}>
                <div className="mx-relay-brief-text">{task.brief}</div>
              </CollapsibleMessageBody>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
