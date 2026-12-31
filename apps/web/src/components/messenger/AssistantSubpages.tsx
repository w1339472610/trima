import type {
  BotAssistant,
  BotAvatarEyes,
  BotAvatarShape,
  BotMemoryHistoryEntry,
  BotMemoryHistoryKind,
  BotMemoryTidySchedule,
  BotMemoryTidyStatus,
  BotModelSelection,
  ServerProvider,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronsUpDownIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RotateCcwIcon,
  SaveIcon,
  ShuffleIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
  UploadIcon,
  XIcon,
} from "lucide-react";
import { type CSSProperties, useId, useState } from "react";

import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { BOT_AVATAR_STYLE_GROUPS, type BotAvatarStyleGroup, styleGroupOf } from "./BotAvatarStyles";
import { type ArcTabItem, CurvedTabBar } from "./CurvedTabBar";
import {
  BLOUB_EYES,
  BLOUB_PALETTE,
  BloubEyePreviewSvg,
  BloubSvg,
  BotFace,
  botLook,
  resizeAvatarFile,
  resolveBotEyes,
} from "./Faces";

const EYE_META: Readonly<Record<BotAvatarEyes, { readonly short: string; readonly name: string }>> =
  {
    trima: { short: "Logo", name: "Logo 胶囊" },
    dots: { short: "豆眼", name: "经典豆眼" },
    glossy: { short: "亮眼", name: "星光萌眼" },
    happy: { short: "笑眼", name: "弯弯笑眼" },
    wink: { short: "眨眼", name: "俏皮眨眼" },
    calm: { short: "闭眼", name: "温柔闭眼" },
    side: { short: "斜睨", name: "斜睨机灵" },
    googly: { short: "大眼", name: "机灵大眼" },
    bigsmall: { short: "大小", name: "大小逗眼" },
    starry: { short: "星眼", name: "闪亮星眼" },
    cool: { short: "墨镜", name: "酷炫墨镜" },
    sleepy: { short: "淡定", name: "淡定眯眼" },
  };

const SHAPE_LABELS: Readonly<Partial<Record<BotAvatarShape, string>>> = {
  trima: "Trima",
  blob: "云团",
  squircle: "方圆",
  capsule: "胶囊",
  orb: "圆球",
  pillow: "软枕",
  cat: "猫咪",
  bear: "小熊",
  ghost: "幽灵",
  bot: "机械",
  star: "星芒",
  clover: "四叶",
  "keycap-dome": "穹顶",
  "keycap-pebble": "鹅卵石",
  "keycap-bun": "小团子",
  "keycap-pill": "软胶囊",
  "keycap-arch": "拱门",
  "keycap-cloud": "云朵",
  "pop-sq": "方块",
  "pop-tri": "三角",
  "pop-hex": "六边",
  "pop-pill": "提手",
  "pop-drop": "水滴",
  "pop-circ": "圆盘",
  "sticker-cat": "贴纸猫",
  "sticker-toast": "闪电吐司",
  "sticker-mochi": "嫩芽团子",
  "sticker-star": "星星",
  "sticker-bear": "小熊",
  "sticker-ghost": "幽灵",
  "pixel-cat": "像素猫",
  "pixel-bot": "像素机",
  "pixel-frog": "像素蛙",
  "pixel-chick": "像素鸡",
  "pixel-bunny": "像素兔",
  "pixel-octo": "像素章鱼",
};

type AvatarMode = "bloub" | "image";

function pickRandom<T>(items: ReadonlyArray<T>, fallback: T): T {
  return items[Math.floor(Math.random() * items.length)] ?? fallback;
}

export type AssistantSubpage =
  | "profile"
  | "job"
  | "rules"
  | "memory"
  | "triage"
  | "workspace"
  | "proactive"
  | "connect"
  | "routine-edit";

type SetDraftField = <Key extends keyof BotAssistant>(
  key: Key,
  value: BotAssistant[Key],
  options?: { readonly debounce?: boolean },
) => void;

export function ProfileSubpage(props: {
  readonly draft: BotAssistant;
  readonly isNew: boolean;
  readonly set: SetDraftField;
  readonly onError: (message: string) => void;
}) {
  const { draft, isNew, set } = props;
  const look = botLook(draft.id, draft.avatarInk, draft.avatarShape);
  const hasImage = Boolean(draft.avatarImage && draft.avatarImage.trim() !== "");
  const hasEmoji = !hasImage && Boolean(draft.avatarEmoji && draft.avatarEmoji.trim() !== "");
  const [mode, setMode] = useState<AvatarMode>(() => (hasImage ? "image" : "bloub"));
  const [styleGroup, setStyleGroup] = useState<BotAvatarStyleGroup>(() => {
    const group = styleGroupOf(look.variant);
    return BOT_AVATAR_STYLE_GROUPS.some((item) => item.id === group) ? group : "classic";
  });
  const [remixTick, setRemixTick] = useState(0);
  const activeStyleDef =
    BOT_AVATAR_STYLE_GROUPS.find((group) => group.id === styleGroup) ?? BOT_AVATAR_STYLE_GROUPS[0]!;
  const selectedShapeGroup =
    BOT_AVATAR_STYLE_GROUPS.find((group) => group.id === styleGroupOf(look.variant)) ??
    BOT_AVATAR_STYLE_GROUPS[0]!;
  const currentEyes: BotAvatarEyes = resolveBotEyes(look.variant, draft.avatarEyes);
  const shapeLabel = SHAPE_LABELS[look.variant] ?? look.variant;

  const switchMode = (next: AvatarMode) => {
    setMode(next);
    if (next === "bloub") {
      set("avatarImage", undefined);
      set("avatarEmoji", undefined);
    }
  };

  const pickShape = (shape: BotAvatarShape) => {
    setMode("bloub");
    const group = styleGroupOf(shape);
    if (BOT_AVATAR_STYLE_GROUPS.some((item) => item.id === group)) {
      setStyleGroup(group);
    }
    set("avatarImage", undefined);
    set("avatarEmoji", undefined);
    set("avatarShape", shape);
  };

  const pickEyes = (eyes: BotAvatarEyes) => {
    setMode("bloub");
    set("avatarImage", undefined);
    set("avatarEmoji", undefined);
    set("avatarEyes", eyes);
  };

  const pickInk = (ink: string, debounce = false) => {
    if (mode === "image") setMode("bloub");
    const opts = debounce ? { debounce: true } : undefined;
    set("avatarImage", undefined, opts);
    set("avatarEmoji", undefined, opts);
    set("avatarInk", ink, opts);
  };

  const randomize = () => {
    setRemixTick((n) => n + 1);
    const ink = pickRandom(BLOUB_PALETTE, "#9a74f7");
    const shape = pickRandom(activeStyleDef.variants, "trima");
    const eyes = pickRandom(BLOUB_EYES, "trima");
    setMode("bloub");
    set("avatarImage", undefined);
    set("avatarEmoji", undefined);
    set("avatarShape", shape);
    set("avatarEyes", eyes);
    set("avatarInk", ink);
  };

  const handleUpload = async (file: File | undefined) => {
    if (file === undefined) return;
    try {
      const resized = await resizeAvatarFile(file);
      setMode("image");
      set("avatarEmoji", undefined);
      set("avatarImage", resized);
    } catch (error) {
      props.onError(error instanceof Error ? error.message : "上传头像失败");
    }
  };

  const displayName = draft.name.trim() || "未命名助手";
  const displayTagline = draft.tagline.trim();
  const stageStyle = { "--av-ink": look.ink } as CSSProperties;

  return (
    <div className="mx-subpage mx-av-page" style={stageStyle}>
      <div className="mx-subpage-head">
        <div>
          <div className="mx-botset-subtitle">{isNew ? "新建助手" : "外观与身份"}</div>
          <div className="mx-subpage-desc">定制形象轮廓、眼睛表情与专属配色</div>
        </div>
      </div>

      <div className="mx-av-stage">
        <div className="mx-av-stage-canvas">
          {mode !== "image" && (
            <button
              type="button"
              className="mx-av-rand-btn"
              onClick={randomize}
              aria-label="随机灵感"
            >
              <ShuffleIcon className="size-3" />
              <span>随机灵感</span>
            </button>
          )}

          <div key={remixTick} className={remixTick > 0 ? "mx-av-hero mx-av-pop" : "mx-av-hero"}>
            <div className="mx-av-hero-aura" aria-hidden />
            <BotFace
              seed={draft.id}
              ink={draft.avatarInk}
              shape={draft.avatarShape}
              eyes={currentEyes}
              emoji={draft.avatarEmoji}
              image={draft.avatarImage}
              size={76}
            />
          </div>

          <div className="mx-av-live-pill" aria-label="小尺寸预览">
            <BotFace
              seed={draft.id}
              ink={draft.avatarInk}
              shape={draft.avatarShape}
              eyes={currentEyes}
              emoji={draft.avatarEmoji}
              image={draft.avatarImage}
              size={18}
            />
            <span className="mx-av-live-name">{displayName}</span>
            {displayTagline !== "" && <span className="mx-av-live-tag">{displayTagline}</span>}
          </div>
        </div>

        {mode === "bloub" && (
          <div className="mx-av-presets">
            {(
              [
                ["Logo 同款白", "trima", "trima", "#f4f4f5"],
                ["紫色主管", "trima", "trima", "#9a74f7"],
                ["曜石黑反白", "trima", "trima", "#18181b"],
                ["软胶 · 亮眼", "keycap-dome", "glossy", "#58a6ff"],
              ] as const
            ).map(([label, shape, eyes, ink]) => (
              <button
                key={label}
                type="button"
                className="mx-av-mode"
                onClick={() => {
                  pickShape(shape);
                  set("avatarEyes", eyes);
                  set("avatarInk", ink);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="mx-av-modes" role="tablist" aria-label="头像类型">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "bloub"}
            className="mx-av-mode"
            data-on={mode === "bloub"}
            onClick={() => switchMode("bloub")}
          >
            图形
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "image"}
            className="mx-av-mode"
            data-on={mode === "image"}
            onClick={() => switchMode("image")}
          >
            自定义图片
          </button>
        </div>
      </div>

      <div className="mx-botset-blocks">
        {mode === "bloub" && (
          <>
            <div className="mx-botset-block mx-av-block">
              <div className="mx-botset-block-head">
                <span className="mx-botset-block-title">眼睛表情</span>
                <span className="mx-av-meta">{EYE_META[currentEyes].name}</span>
              </div>
              <div className="mx-av-eyes-grid">
                {BLOUB_EYES.map((eyes) => {
                  const meta = EYE_META[eyes];
                  const active = !hasImage && !hasEmoji && currentEyes === eyes;
                  return (
                    <button
                      key={eyes}
                      type="button"
                      className="mx-av-eye-tile"
                      data-on={active}
                      onClick={() => pickEyes(eyes)}
                      aria-label={`眼睛表情 ${meta.name}`}
                      aria-pressed={active}
                    >
                      <BloubEyePreviewSvg eyes={eyes} ink={look.ink} />
                      <span className="mx-av-eye-lbl">{meta.short}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mx-botset-block mx-av-block">
              <div className="mx-botset-block-head">
                <span className="mx-botset-block-title">造型风格</span>
                <span className="mx-av-meta">
                  {selectedShapeGroup.label} · {shapeLabel}
                </span>
              </div>

              {BOT_AVATAR_STYLE_GROUPS.length > 1 && (
                <div className="mx-av-style-bar" role="tablist" aria-label="头像风格">
                  {BOT_AVATAR_STYLE_GROUPS.map((group) => (
                    <button
                      key={group.id}
                      type="button"
                      role="tab"
                      aria-selected={styleGroup === group.id}
                      className="mx-av-style-tab"
                      data-on={styleGroup === group.id}
                      onClick={() => setStyleGroup(group.id)}
                    >
                      {group.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="mx-av-shapes-grid">
                {activeStyleDef.variants.map((variant) => {
                  const active = !hasImage && !hasEmoji && look.variant === variant;
                  const label = SHAPE_LABELS[variant] ?? variant;
                  return (
                    <button
                      key={variant}
                      type="button"
                      className="mx-av-shape-tile"
                      data-on={active}
                      onClick={() => pickShape(variant)}
                      aria-label={`头像造型 ${label}`}
                      aria-pressed={active}
                    >
                      <span className="mx-av-shape-icon" style={{ color: look.ink }}>
                        <BloubSvg variant={variant} eyes={currentEyes} ink={look.ink} size={28} />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {mode !== "image" && (
          <div className="mx-botset-block mx-av-block">
            <div className="mx-botset-block-head">
              <span className="mx-botset-block-title">专属配色</span>
              <span className="mx-av-hex">{look.ink.toUpperCase()}</span>
            </div>
            <div className="mx-av-colors-grid">
              {BLOUB_PALETTE.map((color) => {
                const active = look.ink.toLowerCase() === color.toLowerCase();
                return (
                  <button
                    key={color}
                    type="button"
                    className="mx-av-color-btn"
                    data-on={active}
                    onClick={() => pickInk(color)}
                    aria-label={`头像颜色 ${color}`}
                    aria-pressed={active}
                  >
                    <span className="mx-av-color-dot" style={{ background: color }} />
                  </button>
                );
              })}
              <label
                className="mx-av-color-btn"
                data-on={!BLOUB_PALETTE.some((c) => c.toLowerCase() === look.ink.toLowerCase())}
                aria-label="自定义颜色"
              >
                <span className="mx-av-color-dot mx-av-color-custom" />
                <input
                  type="color"
                  className="mx-av-color-input"
                  value={look.ink.startsWith("#") ? look.ink : "#9a74f7"}
                  onChange={(event) => pickInk(event.target.value, true)}
                />
              </label>
            </div>
          </div>
        )}

        {mode === "image" && (
          <div className="mx-botset-block mx-av-block">
            <div className="mx-botset-block-head">
              <span className="mx-botset-block-title">自定义图片</span>
            </div>
            <div className="mx-av-upload-box">
              <div className="mx-av-upload-actions">
                <label className="mx-av-upload-primary">
                  <UploadIcon className="size-3.5" />
                  <span>{hasImage ? "更换图片" : "选择本地图片"}</span>
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: "none" }}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      void handleUpload(file);
                    }}
                  />
                </label>
                {hasImage && (
                  <button
                    type="button"
                    className="mx-av-upload-clear"
                    onClick={() => switchMode("bloub")}
                  >
                    清除图片
                  </button>
                )}
              </div>
              <div className="mx-av-upload-hint">
                支持 PNG / JPG / WebP，自动居中裁切为高清圆角头像
              </div>
            </div>
          </div>
        )}

        <div className="mx-botset-block mx-av-block">
          <div className="mx-botset-block-head">
            <span className="mx-botset-block-title">身份信息</span>
          </div>
          <div className="mx-av-fields">
            <div className="mx-av-field">
              <label htmlFor="mx-profile-name" className="mx-av-field-lbl">
                名字
              </label>
              <input
                id="mx-profile-name"
                className="mx-subpage-input"
                value={draft.name}
                placeholder="例如：调研员"
                onChange={(event) => set("name", event.target.value, { debounce: true })}
              />
            </div>
            {isNew && (
              <div className="mx-av-field">
                <label htmlFor="mx-profile-id" className="mx-av-field-lbl">
                  ID（字母、数字、-、_）
                </label>
                <input
                  id="mx-profile-id"
                  className="mx-subpage-input font-mono text-xs"
                  value={draft.id}
                  onChange={(event) => set("id", event.target.value)}
                />
              </div>
            )}
            <div className="mx-av-field">
              <label htmlFor="mx-profile-tagline" className="mx-av-field-lbl">
                一句话简介
              </label>
              <input
                id="mx-profile-tagline"
                className="mx-subpage-input"
                value={draft.tagline}
                placeholder="它会做什么"
                onChange={(event) => set("tagline", event.target.value, { debounce: true })}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function JobSubpage(props: { readonly draft: BotAssistant; readonly set: SetDraftField }) {
  const { draft, set } = props;
  return (
    <div className="mx-subpage">
      <div className="mx-subpage-head">
        <div>
          <div className="mx-botset-subtitle">职责说明</div>
          <div className="mx-subpage-desc">每轮自动注入的系统提示词，定义角色与边界</div>
        </div>
      </div>

      <div className="mx-botset-blocks">
        <div className="mx-botset-block">
          <div className="mx-botset-block-head">
            <label htmlFor="mx-job-prompt" className="mx-botset-block-title">
              系统提示词
            </label>
          </div>
          <textarea
            id="mx-job-prompt"
            className="mx-subpage-textarea"
            value={draft.job}
            placeholder="描述助手的核心职责、风格与交付边界…"
            onChange={(event) => set("job", event.target.value, { debounce: true })}
          />
        </div>

        <div className="mx-botset-block">
          <div className="mx-botset-block-head">
            <label htmlFor="mx-job-needs" className="mx-botset-block-title">
              开工前会问 <span className="mx-subpage-count">可选</span>
            </label>
          </div>
          <input
            id="mx-job-needs"
            className="mx-subpage-input"
            value={draft.needs ?? ""}
            placeholder="例如：目标仓库路径和验收标准"
            onChange={(event) => set("needs", event.target.value, { debounce: true })}
          />
        </div>
      </div>
    </div>
  );
}

export function RulesSubpage(props: { readonly draft: BotAssistant; readonly set: SetDraftField }) {
  const { draft, set } = props;
  const [newWay, setNewWay] = useState("");
  const [newRule, setNewRule] = useState("");
  const ways = draft.ways ?? [];
  const rules = draft.rules ?? [];

  const addWay = () => {
    const trimmed = newWay.trim();
    if (trimmed === "" || ways.includes(trimmed)) return;
    set("ways", [...ways, trimmed]);
    setNewWay("");
  };

  const addRule = () => {
    const trimmed = newRule.trim();
    if (trimmed === "" || rules.includes(trimmed)) return;
    set("rules", [...rules, trimmed]);
    setNewRule("");
  };

  return (
    <div className="mx-subpage">
      <div className="mx-subpage-head">
        <div>
          <div className="mx-botset-subtitle">做法与规矩</div>
          <div className="mx-subpage-desc">默认工作习惯与长期约束，每轮对话自动遵循</div>
        </div>
      </div>

      <div className="mx-botset-blocks">
        <div className="mx-botset-block">
          <div className="mx-botset-block-head">
            <span className="mx-botset-block-title">
              做法
              {ways.length > 0 && <span className="mx-subpage-count">{ways.length}</span>}
            </span>
          </div>
          <div className="mx-mem-composer">
            <input
              type="text"
              className="mx-mem-composer-input"
              value={newWay}
              placeholder="添加一条默认工作习惯，回车确认…"
              onChange={(event) => setNewWay(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addWay();
                }
              }}
            />
            <button
              type="button"
              className="mx-mem-composer-add"
              aria-label="添加做法"
              disabled={newWay.trim() === ""}
              onClick={addWay}
            >
              <PlusIcon className="mx-mem-btn-ic" />
            </button>
          </div>
          {ways.length > 0 && (
            <div className="mx-subpage-list">
              {ways.map((item) => (
                <div key={item} className="mx-subpage-row">
                  <span className="mx-subpage-row-text">{item}</span>
                  <button
                    type="button"
                    className="mx-mem-icon-btn mx-mem-icon-btn-danger"
                    aria-label="删除做法"
                    onClick={() =>
                      set(
                        "ways",
                        ways.filter((candidate) => candidate !== item),
                      )
                    }
                  >
                    <XIcon />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mx-botset-block">
          <div className="mx-botset-block-head">
            <span className="mx-botset-block-title">
              规矩
              {rules.length > 0 && <span className="mx-subpage-count">{rules.length}</span>}
            </span>
          </div>
          <div className="mx-mem-composer">
            <input
              type="text"
              className="mx-mem-composer-input"
              value={newRule}
              placeholder="聊天中说「以后…」会自动沉淀到这里…"
              onChange={(event) => setNewRule(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addRule();
                }
              }}
            />
            <button
              type="button"
              className="mx-mem-composer-add"
              aria-label="添加规矩"
              disabled={newRule.trim() === ""}
              onClick={addRule}
            >
              <PlusIcon className="mx-mem-btn-ic" />
            </button>
          </div>
          {rules.length > 0 && (
            <div className="mx-subpage-list">
              {rules.map((item) => (
                <div key={item} className="mx-subpage-row">
                  <span className="mx-subpage-row-text">{item}</span>
                  <button
                    type="button"
                    className="mx-mem-icon-btn mx-mem-icon-btn-danger"
                    aria-label="删除规矩"
                    onClick={() =>
                      set(
                        "rules",
                        rules.filter((candidate) => candidate !== item),
                      )
                    }
                  >
                    <XIcon />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

type MemoryFactKind = "rule" | "prefers" | "decided" | "lesson" | "fact";

interface MemoryFact {
  readonly line: number;
  readonly text: string;
}

const MEMORY_FACT_LINE = /^\s*[-*]\s+(.+?)\s*$/;

function parseMemoryFacts(raw: string): ReadonlyArray<MemoryFact> {
  return raw.split(/\r?\n/).flatMap((line, index) => {
    const text = MEMORY_FACT_LINE.exec(line)?.[1]?.trim();
    return text ? [{ line: index, text }] : [];
  });
}

function serializeMemoryFacts(facts: ReadonlyArray<MemoryFact>): string {
  const lines = ["# Memory", "", "One line per fact, newest first."];
  if (facts.length > 0) lines.push("", ...facts.map((fact) => `- ${fact.text}`));
  return `${lines.join("\n")}\n`;
}

const FACT_KIND_MAP: Record<string, string> = {
  rule: "规矩",
  prefers: "偏好",
  decided: "拍板",
  lesson: "经验",
  fact: "事实",
  规矩: "规矩",
  偏好: "偏好",
  拍板: "拍板",
  经验: "经验",
  事实: "事实",
};

interface ParsedFactDisplay {
  readonly date?: string;
  readonly kind?: string;
  readonly source?: string;
  readonly body: string;
}

function parseFactDisplay(raw: string): ParsedFactDisplay {
  let rest = raw.trim();
  let date: string | undefined;
  let kind: string | undefined;
  let source: string | undefined;

  const dateMatch = /^(?:\d{4}-)?(\d{2}-\d{2})\s+/.exec(rest);
  if (dateMatch?.[1]) {
    date = dateMatch[1];
    rest = rest.slice(dateMatch[0].length);
  }

  const kindMatch = /^(rule|prefers|decided|lesson|fact|规矩|偏好|拍板|经验|事实)[:：]\s*/i.exec(
    rest,
  );
  if (kindMatch?.[1]) {
    kind = FACT_KIND_MAP[kindMatch[1].toLowerCase()] ?? kindMatch[1];
    rest = rest.slice(kindMatch[0].length);
  }

  const sourceMatch = /\s+·\s+(?:from:\s*)?([^\s·][^\n·]{0,48})$/i.exec(rest);
  if (sourceMatch?.[1]) {
    source = sourceMatch[1].trim();
    rest = rest.slice(0, sourceMatch.index).trim();
  }

  return {
    ...(date ? { date } : {}),
    ...(kind ? { kind } : {}),
    ...(source ? { source } : {}),
    body: rest || raw,
  };
}

const MEMORY_TIDY_THRESHOLD_PRESETS = [20, 40, 60, 100, 150] as const;

const TIDY_SCHEDULE_LABELS: Record<BotMemoryTidySchedule, string> = {
  threshold: "超过阈值时",
  daily: "每天一次",
  weekly: "每周一次",
  off: "仅手动整理",
};

function memoryFactSortKey(raw: string): number {
  const trimmed = raw.trim();
  const full = /^(\d{4})-(\d{2})-(\d{2})(?:\s|$|:|-)/.exec(trimmed);
  if (full) {
    return Date.UTC(Number(full[1]), Number(full[2]) - 1, Number(full[3]));
  }
  const short = /^(\d{2})-(\d{2})(?:\s|$|:|-)/.exec(trimmed);
  if (short) {
    return Date.UTC(new Date().getUTCFullYear(), Number(short[1]) - 1, Number(short[2]));
  }
  return Number.POSITIVE_INFINITY;
}

function sortMemoryFactsNewestFirst(facts: ReadonlyArray<MemoryFact>): ReadonlyArray<MemoryFact> {
  return facts
    .map((fact, index) => ({ fact, index, key: memoryFactSortKey(fact.text) }))
    .toSorted((a, b) => (b.key !== a.key ? b.key - a.key : a.index - b.index))
    .map((entry) => entry.fact);
}

function formatTidyTimestamp(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatTidyStatusSummary(status: BotMemoryTidyStatus): {
  readonly text: string;
  readonly isError: boolean;
} {
  const ts = status.lastTidiedAt ?? status.lastErrorAt;
  const when = ts !== undefined ? `上次 ${formatTidyTimestamp(ts)}` : "";
  const outcome =
    status.lastOutcome === "updated"
      ? (status.lastMessage ?? `移除 ${status.lastArchivedCount ?? 0} 条`)
      : status.lastOutcome === "noop"
        ? (status.lastMessage ?? "无需删减")
        : status.lastOutcome === "rejected"
          ? `未应用（${status.lastMessage ?? "已跳过"}）`
          : status.lastOutcome === "failed"
            ? `失败（${status.lastMessage ?? "执行异常"}）`
            : "";
  const parts = [`已整理 ${status.runCount} 次`, when, outcome, status.lastModel ?? ""].filter(
    Boolean,
  );
  return {
    text: parts.join(" · "),
    isError: status.lastOutcome === "failed" || status.lastOutcome === "rejected",
  };
}

const HISTORY_KIND_LABELS: Record<BotMemoryHistoryKind, string> = {
  add: "新增",
  forget: "移除",
  tidy: "整理",
  edit: "编辑",
  undo: "撤销",
};

function formatModelLabel(
  selection: BotModelSelection | null,
  providers: ReadonlyArray<ServerProvider>,
): string | null {
  if (selection === null) return null;
  const provider = providers.find((candidate) => candidate.instanceId === selection.instanceId);
  const providerLabel = provider?.displayName ?? selection.instanceId;
  const modelLabel =
    provider?.models.find((candidate) => candidate.slug === selection.model)?.name ??
    selection.model;
  return `${providerLabel} · ${modelLabel}`;
}

type MemoryView = "cards" | "raw" | "history";

export function MemorySubpage(props: {
  readonly memoryEnabled: boolean;
  readonly savingMemorySetting: boolean;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly memoryTidyModel: BotModelSelection | null;
  readonly memoryTidySchedule: BotMemoryTidySchedule;
  readonly memoryTidyThreshold: number;
  readonly memoryTidyStatus: BotMemoryTidyStatus | null;
  readonly inheritedBackgroundModel: BotModelSelection | null;
  readonly savingMemoryTidyModel: boolean;
  readonly tidyingNotes: boolean;
  readonly notesRaw: string;
  readonly savingNotes: boolean;
  readonly memoryHistory: ReadonlyArray<BotMemoryHistoryEntry>;
  readonly undoingHistoryId: string | null;
  readonly onToggleMemory: (next: boolean) => void;
  readonly onChangeMemoryTidyModel: (next: BotModelSelection | null) => void;
  readonly onChangeMemoryTidySchedule: (next: BotMemoryTidySchedule) => void;
  readonly onChangeMemoryTidyThreshold: (next: number) => void;
  readonly onTidyNotes: () => void;
  readonly onChange: (next: string) => void;
  readonly onSaveNotes: (rawOverride?: string) => void;
  readonly onUndoHistory: (historyId: string) => void;
}) {
  const panelId = useId();
  const [view, setView] = useState<MemoryView>("cards");
  const [tidySettingsOpen, setTidySettingsOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [newKind, setNewKind] = useState<MemoryFactKind>("lesson");
  const [newText, setNewText] = useState("");
  const [editingItem, setEditingItem] = useState<{
    readonly line: number;
    readonly value: string;
  } | null>(null);

  const memoryFacts = parseMemoryFacts(props.notesRaw);
  const sortedMemoryFacts = sortMemoryFactsNewestFirst(memoryFacts);
  const totalCount = memoryFacts.length;
  const thresholdOptions = MEMORY_TIDY_THRESHOLD_PRESETS.includes(
    props.memoryTidyThreshold as (typeof MEMORY_TIDY_THRESHOLD_PRESETS)[number],
  )
    ? [...MEMORY_TIDY_THRESHOLD_PRESETS]
    : [...MEMORY_TIDY_THRESHOLD_PRESETS, props.memoryTidyThreshold].toSorted((a, b) => a - b);
  const scheduleSummary =
    props.memoryTidySchedule === "off"
      ? "仅手动整理"
      : props.memoryTidySchedule === "daily"
        ? `每天或超 ${props.memoryTidyThreshold} 条整理`
        : props.memoryTidySchedule === "weekly"
          ? `每周或超 ${props.memoryTidyThreshold} 条整理`
          : `超 ${props.memoryTidyThreshold} 条自动整理`;
  const tidyRunSummary =
    props.memoryTidyStatus !== null ? formatTidyStatusSummary(props.memoryTidyStatus) : null;
  const usableProviders = props.providers.filter(
    (provider) => provider.enabled && provider.installed,
  );
  const tidySelection = props.memoryTidyModel;
  const tidyProvider =
    tidySelection === null
      ? undefined
      : props.providers.find((provider) => provider.instanceId === tidySelection.instanceId);
  const tidySelectedModel =
    tidySelection === null
      ? undefined
      : tidyProvider?.models.find((model) => model.slug === tidySelection.model);
  const inheritedBackgroundLabel = formatModelLabel(
    props.inheritedBackgroundModel,
    props.providers,
  );

  const commitFacts = (next: ReadonlyArray<MemoryFact>) => {
    const serialized = serializeMemoryFacts(next);
    props.onChange(serialized);
    props.onSaveNotes(serialized);
  };

  const addQuickItem = () => {
    const cleaned = newText.trim().replace(/\s+/g, " ");
    if (cleaned === "") return;
    const nowDate = new Date().toISOString().slice(0, 10);
    const kind = newKind.slice(0, 1).toUpperCase() + newKind.slice(1);
    const text = /^\d{4}-\d{2}-\d{2}/.test(cleaned) ? cleaned : `${nowDate} ${kind}: ${cleaned}`;
    const next = [{ line: -1, text }, ...memoryFacts];
    setNewText("");
    commitFacts(next);
  };

  const saveEditedItem = () => {
    if (editingItem === null) return;
    const cleaned = editingItem.value.trim().replace(/\s+/g, " ");
    if (cleaned === "") return;
    const next = memoryFacts.map((fact) =>
      fact.line === editingItem.line ? { ...fact, text: cleaned } : fact,
    );
    setEditingItem(null);
    commitFacts(next);
  };

  const removeItem = (line: number) => {
    const next = memoryFacts.filter((fact) => fact.line !== line);
    if (editingItem?.line === line) {
      setEditingItem(null);
    }
    commitFacts(next);
  };

  const memoryViewTabs: ReadonlyArray<ArcTabItem<MemoryView>> = [
    { id: "cards", label: "记忆条目", count: totalCount },
    { id: "raw", label: "Markdown 原文" },
    { id: "history", label: "变更历史", dot: props.memoryHistory.length > 0 },
  ];

  return (
    <div className="mx-mem-page">
      <div className="mx-mem-upper">
        <h2 className="mx-botset-subtitle">长期记忆</h2>
        <div className="mx-mem-config">
          <div className="mx-subpage-head">
            <div>
              <div className="mx-mem-config-title">开启 Trima 跨会话记忆</div>
              <div className="mx-subpage-desc">跨会话与跨模型共用，一行一条持久化保存</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-label="开启 Trima 跨会话记忆"
              aria-checked={props.memoryEnabled}
              disabled={props.savingMemorySetting}
              className="mx-botset-switch"
              data-on={props.memoryEnabled}
              onClick={() => props.onToggleMemory(!props.memoryEnabled)}
            />
          </div>

          <div className="mx-mem-tidy-section">
            <div className="mx-mem-tidy-bar">
              <div className="mx-mem-tidy-bar-info">
                <div className="mx-mem-status-text" data-enabled={props.memoryEnabled || undefined}>
                  {props.memoryEnabled
                    ? `已开启 · ${memoryFacts.length} 条 · ${scheduleSummary}`
                    : "当前已关闭 · 不再读取、写入或自动整理（已有内容会保留）"}
                </div>
                {props.memoryEnabled && (
                  <div
                    className="mx-mem-tidy-meta"
                    data-error={tidyRunSummary?.isError ? "true" : undefined}
                  >
                    {tidyRunSummary !== null ? tidyRunSummary.text : "尚未触发过自动整理"}
                  </div>
                )}
              </div>
              <div className="mx-mem-tidy-bar-actions">
                <button
                  type="button"
                  className="mx-botset-text-btn mx-mem-tidy-btn"
                  aria-expanded={tidySettingsOpen}
                  onClick={() => setTidySettingsOpen((open) => !open)}
                >
                  <SlidersHorizontalIcon className="mx-mem-btn-ic" />
                  <span>整理设置</span>
                </button>
                <button
                  type="button"
                  className="mx-botset-text-btn mx-mem-tidy-btn"
                  disabled={
                    !props.memoryEnabled || props.notesRaw.trim() === "" || props.tidyingNotes
                  }
                  onClick={props.onTidyNotes}
                >
                  <PlayIcon className="mx-mem-btn-ic" />
                  <span>{props.tidyingNotes ? "整理中…" : "立即整理"}</span>
                </button>
              </div>
            </div>

            {tidySettingsOpen && (
              <div className="mx-mem-tidy-panel">
                <div className="mx-mem-tidy-row">
                  <label className="mx-mem-tidy-label" htmlFor="mx-mem-tidy-schedule">
                    自动整理周期
                  </label>
                  <div className="mx-mem-kind-wrap">
                    <select
                      id="mx-mem-tidy-schedule"
                      aria-label="自动整理周期"
                      className="mx-mem-kind-select"
                      disabled={props.savingMemoryTidyModel}
                      value={props.memoryTidySchedule}
                      onChange={(event) =>
                        props.onChangeMemoryTidySchedule(
                          event.target.value as BotMemoryTidySchedule,
                        )
                      }
                    >
                      {(Object.keys(TIDY_SCHEDULE_LABELS) as BotMemoryTidySchedule[]).map((key) => (
                        <option key={key} value={key}>
                          {TIDY_SCHEDULE_LABELS[key]}
                        </option>
                      ))}
                    </select>
                    <ChevronDownIcon className="mx-mem-kind-chev" aria-hidden="true" />
                  </div>
                </div>

                {props.memoryTidySchedule !== "off" && (
                  <div className="mx-mem-tidy-row">
                    <label className="mx-mem-tidy-label" htmlFor="mx-mem-tidy-threshold">
                      触发条目阈值
                    </label>
                    <div className="mx-mem-kind-wrap">
                      <select
                        id="mx-mem-tidy-threshold"
                        aria-label="触发条目阈值"
                        className="mx-mem-kind-select"
                        disabled={props.savingMemoryTidyModel}
                        value={String(props.memoryTidyThreshold)}
                        onChange={(event) =>
                          props.onChangeMemoryTidyThreshold(Number(event.target.value))
                        }
                      >
                        {thresholdOptions.map((count) => (
                          <option key={count} value={String(count)}>
                            {count === 60 ? `${count} 条（默认）` : `${count} 条`}
                          </option>
                        ))}
                      </select>
                      <ChevronDownIcon className="mx-mem-kind-chev" aria-hidden="true" />
                    </div>
                  </div>
                )}

                <div className="mx-mem-tidy-model-block">
                  <span className="mx-mem-tidy-label">整理模型</span>
                  <button
                    type="button"
                    className="mx-botset-model-trigger"
                    aria-expanded={modelPickerOpen}
                    aria-label="选择整理模型"
                    disabled={props.savingMemoryTidyModel}
                    onClick={() => setModelPickerOpen((open) => !open)}
                  >
                    <span className="mx-botset-model-main">
                      {tidyProvider !== undefined ? (
                        <ProviderInstanceIcon
                          driverKind={tidyProvider.driver}
                          displayName={tidyProvider.displayName ?? tidyProvider.instanceId}
                          accentColor={tidyProvider.accentColor}
                          acpRegistryIconUrl={tidyProvider.iconUrl}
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
                          {tidySelection === null
                            ? "跟随后台模型"
                            : (tidySelectedModel?.name ?? tidySelection.model)}
                        </span>
                        {tidySelection === null && inheritedBackgroundLabel !== null ? (
                          <span className="mx-botset-model-prov">
                            {" "}
                            · {inheritedBackgroundLabel}
                          </span>
                        ) : tidyProvider !== undefined && tidySelection !== null ? (
                          <span className="mx-botset-model-prov">
                            {" "}
                            · {tidyProvider.displayName ?? tidyProvider.instanceId}
                          </span>
                        ) : null}
                      </span>
                    </span>
                    <ChevronsUpDownIcon className="mx-botset-model-chev" aria-hidden="true" />
                  </button>

                  {modelPickerOpen && (
                    <div className="mx-botset-model-pop" role="listbox" aria-label="整理模型列表">
                      <button
                        type="button"
                        role="option"
                        aria-selected={tidySelection === null}
                        className="mx-botset-model-opt"
                        onClick={() => {
                          props.onChangeMemoryTidyModel(null);
                          setModelPickerOpen(false);
                        }}
                      >
                        <span className="mx-botset-model-opt-main">
                          <span>跟随后台模型</span>
                          <small>{inheritedBackgroundLabel ?? "空间默认"}</small>
                        </span>
                        {tidySelection === null && (
                          <CheckIcon className="mx-botset-model-check" aria-hidden="true" />
                        )}
                      </button>
                      {usableProviders.map((candidate) =>
                        candidate.models.map((model) => {
                          const active =
                            tidySelection?.instanceId === candidate.instanceId &&
                            tidySelection.model === model.slug;
                          return (
                            <button
                              key={`${candidate.instanceId}:${model.slug}`}
                              type="button"
                              role="option"
                              aria-selected={active}
                              className="mx-botset-model-opt"
                              onClick={() => {
                                props.onChangeMemoryTidyModel({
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
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <CurvedTabBar
        items={memoryViewTabs}
        active={view}
        ariaLabel="记忆视图"
        panelId={panelId}
        onSelect={setView}
      />

      <div
        className="mx-mem-panel"
        role="tabpanel"
        id={panelId}
        aria-labelledby={`${panelId}-${view}`}
      >
        {view === "cards" ? (
          <div className="mx-mem-section">
            <div className="mx-mem-composer">
              <input
                type="text"
                className="mx-mem-composer-input"
                placeholder="快速添加一条偏好、规矩或避坑经验…"
                value={newText}
                onChange={(event) => setNewText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addQuickItem();
                  }
                }}
              />
              <div className="mx-mem-composer-footer">
                <div className="mx-mem-kind-wrap">
                  <select
                    aria-label="记忆分类"
                    className="mx-mem-kind-select"
                    value={newKind}
                    onChange={(event) => setNewKind(event.target.value as MemoryFactKind)}
                  >
                    <option value="rule">规矩</option>
                    <option value="prefers">偏好</option>
                    <option value="decided">拍板</option>
                    <option value="lesson">经验</option>
                    <option value="fact">事实</option>
                  </select>
                  <ChevronDownIcon className="mx-mem-kind-chev" aria-hidden="true" />
                </div>
                <button
                  type="button"
                  className="mx-mem-composer-add"
                  aria-label="添加"
                  disabled={props.savingNotes || newText.trim() === ""}
                  onClick={addQuickItem}
                >
                  <PlusIcon className="mx-mem-btn-ic" />
                  添加
                </button>
              </div>
            </div>

            {totalCount === 0 ? (
              <div className="mx-mem-empty">
                暂无记忆条目，可在上方快速添加，或在对话中由助手自动沉淀。
              </div>
            ) : (
              <div className="mx-mem-list" data-disabled={!props.memoryEnabled || undefined}>
                {sortedMemoryFacts.map((fact, index) => {
                  const isEditing = editingItem?.line === fact.line;
                  const display = parseFactDisplay(fact.text);
                  return (
                    <div key={`${fact.line}-${fact.text}`} className="mx-mem-row">
                      {isEditing ? (
                        <div className="mx-mem-edit-row">
                          <input
                            type="text"
                            autoFocus
                            aria-label={`编辑第 ${index + 1} 条`}
                            className="mx-mem-edit-input"
                            value={editingItem.value}
                            onChange={(event) =>
                              setEditingItem({ ...editingItem, value: event.target.value })
                            }
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                saveEditedItem();
                              } else if (event.key === "Escape") {
                                setEditingItem(null);
                              }
                            }}
                          />
                          <div className="mx-mem-row-actions">
                            <button
                              type="button"
                              className="mx-mem-icon-btn mx-mem-icon-btn-primary"
                              aria-label="保存条目"
                              disabled={props.savingNotes}
                              onClick={saveEditedItem}
                            >
                              <CheckIcon />
                            </button>
                            <button
                              type="button"
                              className="mx-mem-icon-btn"
                              aria-label="取消编辑"
                              onClick={() => setEditingItem(null)}
                            >
                              <XIcon />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="mx-mem-row-actions mx-mem-row-actions-float">
                            <button
                              type="button"
                              className="mx-mem-icon-btn"
                              aria-label={`编辑第 ${index + 1} 条`}
                              disabled={props.savingNotes}
                              onClick={() => setEditingItem({ line: fact.line, value: fact.text })}
                            >
                              <PencilIcon />
                            </button>
                            <button
                              type="button"
                              className="mx-mem-icon-btn mx-mem-icon-btn-danger"
                              aria-label={`删除第 ${index + 1} 条`}
                              disabled={props.savingNotes}
                              onClick={() => removeItem(fact.line)}
                            >
                              <Trash2Icon />
                            </button>
                          </div>
                          <div className="mx-mem-fact">
                            {display.kind && (
                              <span className="mx-mem-kind-tag">{display.kind}</span>
                            )}
                            {display.date && (
                              <span className="mx-mem-date-tag">{display.date}</span>
                            )}
                            <span className="mx-mem-fact-text">{display.body}</span>
                            {display.source && (
                              <span className="mx-mem-source-tag">· {display.source}</span>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : view === "raw" ? (
          <div className="mx-mem-raw">
            <textarea
              className="mx-mem-textarea"
              aria-labelledby={`${panelId}-raw`}
              data-disabled={!props.memoryEnabled || undefined}
              value={props.notesRaw}
              placeholder="# Memory&#10;&#10;One line per fact, newest first.&#10;&#10;- 2026-12-13 Lesson: ..."
              onChange={(event) => props.onChange(event.target.value)}
            />
            <div className="mx-mem-raw-foot">
              <button
                type="button"
                className="mx-mem-btn mx-mem-save-btn"
                disabled={props.savingNotes}
                onClick={() => props.onSaveNotes()}
              >
                <SaveIcon className="mx-mem-btn-ic" />
                <span>{props.savingNotes ? "保存中…" : "保存笔记"}</span>
              </button>
            </div>
          </div>
        ) : props.memoryHistory.length === 0 ? (
          <div className="mx-mem-empty">
            暂无记忆变更历史；后续新增、整理或手动编辑都会记录在这里，并支持一键撤销。
          </div>
        ) : (
          <div className="mx-mem-list">
            {props.memoryHistory.map((entry) => {
              const isUndone = entry.undoneAt !== undefined;
              return (
                <div key={entry.id} className="mx-mem-history-row">
                  <div className="mx-mem-history-main">
                    <div className="mx-mem-history-head">
                      <span className="mx-mem-badge" data-kind={entry.kind}>
                        {HISTORY_KIND_LABELS[entry.kind]}
                      </span>
                      <span className="mx-mem-history-summary">{entry.summary}</span>
                    </div>
                    <div className="mx-mem-history-time">
                      {entry.at.slice(0, 16).replace("T", " ")}
                      {isUndone
                        ? ` · 已于 ${entry.undoneAt!.slice(0, 16).replace("T", " ")} 撤销`
                        : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="mx-botset-text-btn mx-mem-undo-btn"
                    disabled={isUndone || props.undoingHistoryId !== null}
                    onClick={() => props.onUndoHistory(entry.id)}
                  >
                    <RotateCcwIcon className="mx-mem-btn-ic" />
                    <span>
                      {props.undoingHistoryId === entry.id
                        ? "撤销中…"
                        : isUndone
                          ? "已撤销"
                          : "撤销"}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function WorkspaceDispatchSubpage(props: {
  readonly draft: BotAssistant;
  readonly set: SetDraftField;
}) {
  const { draft, set } = props;
  const gt = useGT();
  const concurrency =
    draft.maxConcurrency !== undefined && draft.maxConcurrency > 0 ? draft.maxConcurrency : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="mx-botset-subtitle">工作目录与调度</div>
      <div className="mx-botset-card">
        <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
          <label className="text-xs text-muted-foreground">工作目录（留空使用独立目录）</label>
          <input
            className="h-8 rounded-md border border-border bg-card px-2.5 font-mono text-xs"
            value={draft.workspaceRoot}
            placeholder="留空自动创建"
            onChange={(event) => set("workspaceRoot", event.target.value, { debounce: true })}
          />
        </div>

        <div
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}
        >
          <div>
            <div className="text-xs font-medium">{gt`Maximum concurrent tasks`}</div>
            <div className="text-2xs text-muted-foreground">
              {gt`Tasks run in parallel by default. Set a limit to queue extra tasks.`}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button
              type="button"
              className="mx-head-btn"
              disabled={concurrency <= 0}
              aria-label={gt`Decrease task limit`}
              onClick={() => set("maxConcurrency", concurrency <= 1 ? undefined : concurrency - 1)}
            >
              −
            </button>
            <span className="font-mono text-xs" style={{ minWidth: 28, textAlign: "center" }}>
              {concurrency === 0 ? gt`Unlimited` : concurrency}
            </span>
            <button
              type="button"
              className="mx-head-btn"
              disabled={concurrency >= 8}
              aria-label={gt`Increase task limit`}
              onClick={() => set("maxConcurrency", Math.min(8, concurrency + 1))}
            >
              +
            </button>
          </div>
        </div>

        <div
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}
        >
          <div>
            <div className="text-xs font-medium">允许向其他助手派活</div>
            <div className="text-2xs text-muted-foreground">开启后可将子任务调度给其他助手</div>
          </div>
          <button
            type="button"
            className="mx-botset-switch"
            data-on={draft.canDispatch}
            aria-label="允许向其他助手派活"
            onClick={() => set("canDispatch", !draft.canDispatch)}
          />
        </div>
      </div>
    </div>
  );
}
