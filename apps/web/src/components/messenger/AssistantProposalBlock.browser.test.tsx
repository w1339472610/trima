import type { BotAssistant, BotAssistantProposal } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { AssistantProposalBlock } from "./AssistantProposalBlock";
import type { MxAssistant } from "./messengerModel";
import "./messenger.css";

const draftButler: BotAssistant = {
  id: "butler",
  name: "生活管家",
  tagline: "打理日常琐事",
  job: "管理日程与采购清单",
  canDispatch: false,
  workspaceRoot: "",
  modelSelection: null,
  runtimeMode: "approval-required",
};

const draftCoach: BotAssistant = {
  id: "coach",
  name: "健身私教",
  tagline: "制定训练计划",
  job: "安排每周力量训练并督促打卡",
  canDispatch: false,
  workspaceRoot: "",
  modelSelection: null,
  runtimeMode: "approval-required",
};

it("lets the user edit, exclude, restore, and confirm proposed assistants", async () => {
  const onResolve = vi.fn();
  const onOpenAssistant = vi.fn();
  const proposal: BotAssistantProposal = {
    state: "pending",
    assistants: [draftButler, draftCoach],
  };

  await using _screen = await render(
    <div className="mx-root" style={{ padding: 16 }}>
      <AssistantProposalBlock
        proposal={proposal}
        existingAssistants={[]}
        onResolve={onResolve}
        onOpenAssistant={onOpenAssistant}
      />
    </div>,
  );

  // Edit first assistant name.
  const nameInputs = page.getByLabelText("助手名字");
  await userEvent.clear(nameInputs.nth(0));
  await userEvent.type(nameInputs.nth(0), "小满管家");

  // Exclude the second assistant, verify button count updates, then restore it.
  await userEvent.click(page.getByLabelText("暂不添加健身私教"));
  await expect.element(page.getByRole("button", { name: "添加这 1 位" })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "恢复" }));
  await expect.element(page.getByRole("button", { name: "添加这 2 位" })).toBeVisible();

  // Exclude second again and confirm only the edited first assistant.
  await userEvent.click(page.getByLabelText("暂不添加健身私教"));
  await userEvent.click(page.getByRole("button", { name: "添加这 1 位" }));

  expect(onResolve).toHaveBeenCalledTimes(1);
  expect(onResolve).toHaveBeenCalledWith(
    "confirm",
    expect.arrayContaining([
      expect.objectContaining({
        id: "butler",
        name: "小满管家",
        job: "管理日程与采购清单",
      }),
    ]),
  );
});

it("opens the created assistant DM when clicking a confirmed row", async () => {
  const onResolve = vi.fn();
  const onOpenAssistant = vi.fn();
  const proposal: BotAssistantProposal = {
    state: "confirmed",
    assistants: [draftButler],
  };
  const existing: ReadonlyArray<MxAssistant> = [
    {
      id: "butler",
      name: "生活管家",
      tagline: "打理日常琐事",
      canDispatch: false,
      ink: "#fbbf24",
      shape: "orb",
    },
  ];

  await using _screen = await render(
    <div className="mx-root" style={{ padding: 16 }}>
      <AssistantProposalBlock
        proposal={proposal}
        existingAssistants={existing}
        onResolve={onResolve}
        onOpenAssistant={onOpenAssistant}
      />
    </div>,
  );

  await expect.element(page.getByText("去聊天")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: /生活管家/ }));
  expect(onOpenAssistant).toHaveBeenCalledWith("butler");
});

it("lets the user reopen a cancelled proposal", async () => {
  const onResolve = vi.fn();
  const proposal: BotAssistantProposal = {
    state: "cancelled",
    assistants: [draftButler],
  };

  await using _screen = await render(
    <div className="mx-root" style={{ padding: 16 }}>
      <AssistantProposalBlock
        proposal={proposal}
        existingAssistants={[]}
        onResolve={onResolve}
        onOpenAssistant={vi.fn()}
      />
    </div>,
  );

  await userEvent.click(page.getByRole("button", { name: "重新看看" }));
  expect(onResolve).toHaveBeenCalledWith("reopen");
});
