import { describe, expect, it } from "vite-plus/test";

import {
  assistantMentions,
  insertMention,
  matchMentions,
  mentionAt,
  topicMentions,
} from "./mentions";
import type { MxAssistant, MxSpace } from "./messengerModel";

const assistant = (id: string, name: string): MxAssistant => ({
  id,
  name,
  tagline: `${name}的简介`,
  canDispatch: false,
  ink: "#000",
  shape: "orb",
});

const assistants = [
  assistant("lead", "主管"),
  assistant("dev", "开发助手"),
  assistant("qa", "主管 backup"),
];

const makeSpace = (): MxSpace => ({
  assistants,
  rooms: [
    {
      id: "lobby",
      title: "总控台",
      kind: "channel",
      members: ["lead", "dev"],
      lastAt: 5000,
      unread: 0,
    },
    { id: "other", title: "其他群", kind: "channel", members: ["lead"], lastAt: 4000, unread: 0 },
  ],
  messages: [
    {
      seq: 10,
      roomId: "lobby",
      by: "lead",
      at: 1000,
      text: "",
      kind: "dispatch",
      task: {
        id: "t-old",
        title: "修复登录态",
        requesterId: "lead",
        doerId: "dev",
        roomId: "lobby",
        status: "done",
        archived: true,
        brief: "",
        startedAt: 1000,
        endedAt: 1500,
        result: "已修复",
      },
    },
    {
      seq: 20,
      roomId: "lobby",
      by: "lead",
      at: 2000,
      text: "",
      kind: "dispatch",
      task: {
        id: "t-open",
        title: "修复登录态",
        requesterId: "lead",
        doerId: "dev",
        roomId: "lobby",
        status: "running",
        brief: "",
        startedAt: 2000,
      },
    },
    {
      seq: 25,
      roomId: "lobby",
      by: "lead",
      at: 3000,
      text: "",
      kind: "dispatch",
      task: {
        id: "t-new",
        title: "接入支付回调",
        requesterId: "lead",
        doerId: "dev",
        roomId: "lobby",
        status: "done",
        brief: "",
        startedAt: 2500,
        endedAt: 3500,
      },
    },
    {
      seq: 30,
      roomId: "other",
      by: "lead",
      at: 4000,
      text: "",
      kind: "dispatch",
      task: {
        id: "t-other",
        title: "别的频道话题",
        requesterId: "lead",
        doerId: "dev",
        roomId: "other",
        status: "done",
        brief: "",
        startedAt: 4000,
      },
    },
  ],
  now: 5000,
});

describe("mentionAt", () => {
  it("opens at a space, the start, or right after Chinese text, never inside a handle", () => {
    expect(mentionAt("@", 1)).toStrictEqual({ from: 0, query: "" });
    expect(mentionAt("看看 @主管 这个", 6)).toStrictEqual({ from: 3, query: "主管" });
    expect(mentionAt("看看@主管", 5)).toStrictEqual({ from: 2, query: "主管" });
    expect(mentionAt("你好 ＠开发", 6)).toStrictEqual({ from: 3, query: "开发" });
    expect(mentionAt("me@example.com", 14)).toBeNull();
    expect(mentionAt("看看 @主管 这个", 7)).toBeNull();
  });

  it("closes on a space, another @, or the bracket of a mention already picked", () => {
    expect(mentionAt("@主管 你好", 8)).toBeNull();
    expect(mentionAt("@主管@", 4)).toStrictEqual({ from: 3, query: "" });
    expect(mentionAt("@话题[按文档重构 bot 界面] ", 17)).toBeNull();
    expect(mentionAt("@话题[按文档重构 bot 界面]", 16)).toBeNull();
  });
});

describe("mention items", () => {
  it("builds assistant mention items with @name inserts", () => {
    const items = assistantMentions(assistants);
    expect(items.map((item) => item.insert)).toStrictEqual(["@主管", "@开发助手", "@主管 backup"]);
  });

  it("builds recent topic mention items scoped to the current room and deduplicated by title", () => {
    const topics = topicMentions(makeSpace(), "lobby");
    expect(
      topics.map((item) => ({ id: item.id, insert: item.insert, note: item.note })),
    ).toStrictEqual([
      { id: "t-new", insert: "@话题[接入支付回调]", note: "#25 · 已完成" },
      { id: "t-open", insert: "@话题[修复登录态]", note: "#20 · 进行中" },
    ]);
    expect(topicMentions(makeSpace(), "lobby", 25).map((item) => item.id)).toStrictEqual([
      "t-open",
    ]);
  });

  it("matches assistants and topics by name, title, or #seq", () => {
    const items = [
      ...assistantMentions([
        assistant("ops", "值班主管"),
        assistant("dev", "开发助手"),
        assistant("lead", "主管"),
      ]),
      ...topicMentions(makeSpace(), "lobby"),
    ];
    expect(matchMentions(items, "主管").map((item) => item.id)).toStrictEqual(["lead", "ops"]);
    expect(matchMentions(items, "开发").map((item) => item.id)).toStrictEqual(["dev"]);
    expect(matchMentions(items, "支付").map((item) => item.id)).toStrictEqual(["t-new"]);
    expect(matchMentions(items, "#20").map((item) => item.id)).toStrictEqual(["t-open"]);
    expect(matchMentions(items, "没有这个")).toStrictEqual([]);
  });

  it("replaces the @ and the query, then leaves a space unless one follows", () => {
    const lead = assistantMentions(assistants)[0]!;
    expect(insertMention("看看 @", { from: 3, query: "" }, lead, 4)).toStrictEqual({
      text: "看看 @主管 ",
      caret: 7,
    });
    expect(insertMention("看看 @ 世界", { from: 3, query: "" }, lead, 4)).toStrictEqual({
      text: "看看 @主管 世界",
      caret: 6,
    });
  });
});
