import { describe, expect, it } from "vite-plus/test";

import { botRefKey, botRefTitle, findBotRefs, splitBotMentions } from "./botMentions.ts";

describe("bot mentions", () => {
  it("finds each session, topic, and doc by its brackets, spaces in the title included", () => {
    const text =
      "看看 @会话[修复登录 超时]、@话题[按文档重构 T3 bot 界面] 和 @文档[资料库方案 调研]，再叫上 @主管";
    const refs = findBotRefs(text);
    expect(refs.map((ref) => [ref.kind, ref.title])).toStrictEqual([
      ["session", "修复登录 超时"],
      ["topic", "按文档重构 T3 bot 界面"],
      ["doc", "资料库方案 调研"],
    ]);
    expect(text.slice(refs[0]!.start, refs[0]!.end)).toBe("@会话[修复登录 超时]");
    expect(text.slice(refs[1]!.start, refs[1]!.end)).toBe("@话题[按文档重构 T3 bot 界面]");
    expect(text.slice(refs[2]!.start, refs[2]!.end)).toBe("@文档[资料库方案 调研]");
  });

  it("leaves out an empty title, an unclosed bracket, and another word in brackets", () => {
    expect(findBotRefs("@会话[] 看看 @未知[别的话]")).toStrictEqual([]);
    expect(findBotRefs("@话题[没写完就发出去了")).toStrictEqual([]);
  });

  it("makes a title safe to carry and reads one back as the same", () => {
    const carried = botRefTitle("  按文档\n重构 [T3]  bot 界面 ");
    expect(carried).toBe("按文档 重构 T3 bot 界面");
    expect(botRefKey(carried)).toBe(botRefKey("按文档 重构  t3 BOT 界面"));
    expect(findBotRefs(`@话题[${carried}]`)[0]?.title).toBe(carried);
  });

  it("cuts a message into plain text, named assistants, and references", () => {
    expect(
      splitBotMentions(
        "@主管 看 @话题[重构 bot 界面] 和 @文档[架构设计]，再找 @会话[打招呼] 和@开发助手。",
      ),
    ).toStrictEqual([
      { type: "name", name: "主管" },
      { type: "text", text: " 看 " },
      { type: "ref", kind: "topic", title: "重构 bot 界面" },
      { type: "text", text: " 和 " },
      { type: "ref", kind: "doc", title: "架构设计" },
      { type: "text", text: "，再找 " },
      { type: "ref", kind: "session", title: "打招呼" },
      { type: "text", text: " 和" },
      { type: "name", name: "开发助手" },
      { type: "text", text: "。" },
    ]);
    expect(splitBotMentions("没有提到谁")).toStrictEqual([{ type: "text", text: "没有提到谁" }]);
  });
});
