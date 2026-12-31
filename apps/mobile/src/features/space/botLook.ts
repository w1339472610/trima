import type { BotAvatarShape } from "@t3tools/contracts";

export const ALL_MOBILE_BOT_SHAPES: ReadonlyArray<BotAvatarShape> = [
  "trima",
  "blob",
  "squircle",
  "capsule",
  "orb",
  "pillow",
  "cat",
  "bear",
  "ghost",
  "bot",
  "star",
  "clover",
  "pop-sq",
  "pop-tri",
  "pop-hex",
  "pop-pill",
  "pop-drop",
  "pop-circ",
  "keycap-dome",
  "keycap-pebble",
  "keycap-bun",
  "keycap-pill",
  "keycap-arch",
  "keycap-cloud",
  "snack-onigiri",
  "snack-pudding",
  "snack-boba",
  "snack-toast",
  "snack-peach",
  "snack-donut",
  "sticker-cat",
  "sticker-toast",
  "sticker-mochi",
  "sticker-star",
  "sticker-bear",
  "sticker-ghost",
  "pixel-cat",
  "pixel-bot",
  "pixel-frog",
  "pixel-chick",
  "pixel-bunny",
  "pixel-octo",
  "peek-01",
  "peek-02",
  "peek-03",
  "peek-04",
  "peek-05",
  "loop-01",
  "loop-02",
  "loop-03",
  "loop-04",
  "loop-05",
  "bite-01",
  "bite-02",
  "bite-03",
  "bite-04",
  "bite-05",
];

// Preserve existing generated identities when the picker palette changes.
const SEED_PALETTE = [
  "#9a74f7",
  "#36c78c",
  "#f08324",
  "#e64a94",
  "#fbbf24",
  "#60a5fa",
  "#34d399",
  "#94a3b8",
  "#c084fc",
  "#38bdf8",
  "#fb7185",
  "#a3e635",
] as const;

export const BLOUB_PALETTE = [
  "#9a74f7",
  "#c084fc",
  "#60a5fa",
  "#38bdf8",
  "#36c78c",
  "#a3e635",
  "#fbbf24",
  "#f08324",
  "#fb7185",
  "#e64a94",
  "#f4f4f5",
  "#94a3b8",
  "#27272a",
] as const;

const BLOUB_VARIANTS: ReadonlyArray<BotAvatarShape> = [
  "trima",
  "blob",
  "squircle",
  "capsule",
  "orb",
  "pillow",
  "cat",
  "ghost",
  "bot",
  "star",
  "clover",
];

const SEED_PRESETS: Readonly<
  Record<string, { readonly ink: string; readonly variant: BotAvatarShape }>
> = {
  lead: { ink: "#9a74f7", variant: "blob" },
  research: { ink: "#36c78c", variant: "squircle" },
  dev: { ink: "#f08324", variant: "capsule" },
  social: { ink: "#e64a94", variant: "orb" },
  pm: { ink: "#fbbf24", variant: "pillow" },
  ops: { ink: "#34d399", variant: "blob" },
  mac: { ink: "#94a3b8", variant: "pillow" },
  report: { ink: "#60a5fa", variant: "pillow" },
  content: { ink: "#c084fc", variant: "orb" },
  qa: { ink: "#38bdf8", variant: "squircle" },
};

/** Channel tiles without a custom ink fall back to one of these, picked the way desktop picks. */
const CHANNEL_TONES: ReadonlyArray<readonly [string, string]> = [
  ["#4b8f48", "#2f6b33"],
  ["#7c5988", "#583c63"],
  ["#5668c9", "#3b4999"],
  ["#c78532", "#985f1b"],
  ["#2d8b8b", "#1d6464"],
  ["#b85175", "#893453"],
];

function hashSeed(seed: string): number {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash;
}

const VALID_SHAPE_SET: ReadonlySet<string> = new Set(ALL_MOBILE_BOT_SHAPES);

function isBloubVariant(value: string | null | undefined): value is BotAvatarShape {
  return value !== null && value !== undefined && VALID_SHAPE_SET.has(value);
}

/** A stable ink and silhouette for an assistant, resolved exactly as the desktop resolves it. */
export function resolveBotLook(
  seed: string,
  color?: string | null,
  shape?: BotAvatarShape | null,
): { readonly ink: string; readonly variant: BotAvatarShape } {
  const preset = SEED_PRESETS[seed];
  const hash = hashSeed(seed);
  const customInk = color && color.trim() !== "" ? color.trim() : undefined;
  const ink = customInk ?? preset?.ink ?? SEED_PALETTE[hash % SEED_PALETTE.length]!;
  const variant = isBloubVariant(shape)
    ? shape
    : (preset?.variant ?? BLOUB_VARIANTS[(hash >>> 3) % BLOUB_VARIANTS.length] ?? "pillow");
  return { ink, variant };
}

/** A channel tile that names no ink gets a palette colour, picked the way desktop picks it. */
export function defaultChannelInk(seed: string): string {
  return SEED_PALETTE[hashSeed(seed) % SEED_PALETTE.length]!;
}

/** The two ends of a letter tile's gradient, for a channel that names no ink of its own. */
export function channelTone(seed: string): readonly [string, string] {
  return CHANNEL_TONES[hashSeed(seed) % CHANNEL_TONES.length]!;
}
