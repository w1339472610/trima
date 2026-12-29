import { describe, expect } from "vite-plus/test";
import { it } from "@effect/vitest";
import type { BotAssistant, BotTask } from "@t3tools/contracts";
import {
  blankMarkdownCodeAndQuotes,
  findReplyMentionTargets,
  formatRequesterWakeText,
  isSilentWakeReply,
  MAX_FOLLOW_UP_DEPTH,
  mentionsUserInText,
  mergeUserMention,
} from "./followup.ts";

const makeAssistant = (id: string, name: string, canDispatch = false): BotAssistant => ({
  id,
  name,
  job: name,
  tagline: name,
  canDispatch,
  workspaceRoot: "/tmp/ws",
  modelSelection: null,
  runtimeMode: "full-access",
});

const makeTask = (overrides: Partial<BotTask> = {}): BotTask => ({
  id: "t-12345678",
  title: "实现登录接口",
  brief: "补全 OAuth 登录逻辑",
  requesterId: "lead",
  doerId: "dev",
  channelId: "eng",
  requestSeq: 1,
  recordSeq: 2,
  threadId: "bot:task:t-12345678",
  projectId: "proj-1",
  status: "done",
  createdAt: "2026-12-09T12:00:00.000Z",
  ...overrides,
});

describe("followup helpers", () => {
  it("recognizes [silent] wake replies case-insensitively", () => {
    expect(isSilentWakeReply("[silent]")).toBe(true);
    expect(isSilentWakeReply("  [SILENT]\n")).toBe(true);
    expect(isSilentWakeReply("[silent] 正在等待")).toBe(false);
  });

  it("blanks @mentions inside fenced code blocks, inline code, and blockquotes", () => {
    const text = [
      "请 @测试助手 帮忙回归。",
      "> 引用：@开发助手 之前说过",
      "示例 `@产品助手` 忽略。",
      "```ts",
      "// @运维助手 这里也不该触发",
      "```",
    ].join("\n");
    const masked = blankMarkdownCodeAndQuotes(text);
    expect(masked).toContain("@测试助手");
    expect(masked).not.toContain("@开发助手");
    expect(masked).not.toContain("@产品助手");
    expect(masked).not.toContain("@运维助手");
  });

  it("finds ordered mention targets excluding speaker and already-dispatched assistants", () => {
    const lead = makeAssistant("lead", "主管", true);
    const dev = makeAssistant("dev", "开发助手");
    const qa = makeAssistant("qa", "测试助手");
    const text = "先请 @测试助手 看一下，如果不行再找 @开发助手；` @主管 ` 忽略。";
    const targets = findReplyMentionTargets(text, [lead, dev, qa], "lead", new Set(["dev"]));
    expect(targets.map((item) => item.id)).toEqual(["qa"]);
  });

  it("formats coalesced wake-up text with active siblings and depth limit notice", () => {
    const devTask = makeTask();
    const docTask = makeTask({
      id: "t-22222222",
      title: "更新文档",
      doerId: "doc",
      status: "running",
    });
    const normalWake = formatRequesterWakeText({
      settled: [
        { task: devTask, doerName: "开发助手", outcome: "done", excerpt: "已完成登录逻辑" },
      ],
      activeSiblings: [{ task: docTask, doerName: "文档助手" }],
      nextDepth: 1,
    });
    expect(normalWake).toContain("开发助手");
    expect(normalWake).toContain("已完成登录逻辑");
    expect(normalWake).toContain("更新文档");
    expect(normalWake).toContain("chat_start_task");
    expect(normalWake).toContain("[silent]");
    expect(normalWake).toContain("agent auto-close is currently disabled");
    expect(normalWake).toContain("do not call `chat_archive_task(archived: true)`");

    const customDisabledWake = formatRequesterWakeText({
      settled: [{ task: devTask, doerName: "开发助手", outcome: "done", excerpt: "已完成" }],
      activeSiblings: [],
      nextDepth: 1,
      autoCloseEnabled: false,
      needsYouPrompt: "只要涉及接口变更就必须标为需要你。",
    });
    expect(customDisabledWake).toContain("agent auto-close is currently disabled");
    expect(customDisabledWake).toContain("只要涉及接口变更就必须标为需要你。");

    const enabledWake = formatRequesterWakeText({
      settled: [{ task: devTask, doerName: "开发助手", outcome: "done", excerpt: "已完成" }],
      activeSiblings: [],
      nextDepth: 1,
      autoCloseEnabled: true,
      autoClosePrompt: "只有纯文档整理才可以自动收尾。",
      needsYouPrompt: "涉及生产发布一律需要我确认。",
    });
    expect(enabledWake).toContain("只有纯文档整理才可以自动收尾。");
    expect(enabledWake).toContain("涉及生产发布一律需要我确认。");
    expect(enabledWake).toContain("chat_archive_task(tasks: [...], archived: true)");

    const cappedWake = formatRequesterWakeText({
      settled: [{ task: devTask, doerName: "开发助手", outcome: "done", excerpt: "已完成" }],
      activeSiblings: [],
      nextDepth: MAX_FOLLOW_UP_DEPTH,
    });
    expect(cappedWake).toContain(`maximum depth (${MAX_FOLLOW_UP_DEPTH} rounds)`);
    expect(cappedWake).toContain("Do not automatically dispatch new tasks");
  });

  it("detects explicit @我 mentions outside code/quotes and skips false positives", () => {
    expect(mentionsUserInText("@我 请审批一下这个 PR")).toBe(true);
    expect(mentionsUserInText("当前卡住了，需要@我确认是否删除旧数据")).toBe(true);
    expect(mentionsUserInText("请确认，@我。")).toBe(true);
    expect(mentionsUserInText("正常回复，不需要打扰")).toBe(false);
    expect(mentionsUserInText("@我们一起看下方案")).toBe(false);
    expect(mentionsUserInText("foo@我")).toBe(false);
    expect(mentionsUserInText("说明：遇到卡点可以写 `@我`")).toBe(false);
    expect(mentionsUserInText("> @我 之前说过")).toBe(false);
    expect(mentionsUserInText("```\n@我 这里是代码\n```")).toBe(false);

    expect(mergeUserMention([], "@我 请拍板")).toEqual(["user"]);
    expect(mergeUserMention(["lead"], "@我 请拍板")).toEqual(["lead", "user"]);
    expect(mergeUserMention(["user"], "@我 请拍板")).toEqual(["user"]);
    expect(mergeUserMention(["lead"], "普通汇报")).toEqual(["lead"]);
  });
});
