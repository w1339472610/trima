/* oxlint-disable shadcn/no-raw-colors -- SVG bot avatar artwork uses explicit illustration palettes rather than UI chrome tokens. */
import type { BotAvatarEyes, BotAvatarShape } from "@t3tools/contracts";
import { useId } from "react";

export type BotAvatarStyleGroup =
  | "peek"
  | "loop"
  | "bite"
  | "pop"
  | "keycap"
  | "snack"
  | "sticker"
  | "pixel"
  | "classic";

export interface BotAvatarStyleGroupDef {
  readonly id: BotAvatarStyleGroup;
  readonly label: string;
  readonly variants: ReadonlyArray<BotAvatarShape>;
}

export const BOT_AVATAR_STYLE_GROUPS: ReadonlyArray<BotAvatarStyleGroupDef> = [
  {
    id: "classic",
    label: "经典",
    variants: [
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
    ],
  },
  {
    id: "keycap",
    label: "软胶",
    variants: [
      "keycap-dome",
      "keycap-pebble",
      "keycap-bun",
      "keycap-pill",
      "keycap-arch",
      "keycap-cloud",
    ],
  },
  {
    id: "pop",
    label: "积木",
    variants: ["pop-sq", "pop-tri", "pop-hex", "pop-pill", "pop-drop", "pop-circ"],
  },
  {
    id: "sticker",
    label: "贴纸",
    variants: [
      "sticker-cat",
      "sticker-toast",
      "sticker-mochi",
      "sticker-star",
      "sticker-bear",
      "sticker-ghost",
    ],
  },
  {
    id: "pixel",
    label: "像素",
    variants: ["pixel-cat", "pixel-bot", "pixel-frog", "pixel-chick", "pixel-bunny", "pixel-octo"],
  },
];

// Keep legacy non-classic shapes decodable for assistants already saved with them.
export const ALL_BOT_AVATAR_SHAPES: ReadonlyArray<BotAvatarShape> = [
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
];

export function styleGroupOf(shape: BotAvatarShape): BotAvatarStyleGroup {
  if (shape.startsWith("peek-")) return "peek";
  if (shape.startsWith("loop-")) return "loop";
  if (shape.startsWith("bite-")) return "bite";
  if (shape.startsWith("pop-")) return "pop";
  if (shape.startsWith("keycap-")) return "keycap";
  if (shape.startsWith("snack-")) return "snack";
  if (shape.startsWith("sticker-")) return "sticker";
  if (shape.startsWith("pixel-")) return "pixel";
  return "classic";
}

function parseHex(hex: string): readonly [number, number, number] | null {
  const trimmed = hex.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(trimmed)) return null;
  const v = Number.parseInt(trimmed.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${clamp(r).toString(16).padStart(2, "0")}${clamp(g).toString(16).padStart(2, "0")}${clamp(b).toString(16).padStart(2, "0")}`;
}

/** Mix a `#rrggbb` hex colour toward white (`amount > 0`) or black (`amount < 0`). */
function shadeHex(hex: string, amount: number): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const target = amount >= 0 ? 255 : 0;
  const t = Math.min(1, Math.abs(amount));
  return toHex(
    rgb[0] + (target - rgb[0]) * t,
    rgb[1] + (target - rgb[1]) * t,
    rgb[2] + (target - rgb[2]) * t,
  );
}

export function isDarkHex(hex: string): boolean {
  const rgb = parseHex(hex);
  if (!rgb) return false;
  return (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 < 95;
}

export function isVeryLightHex(hex: string): boolean {
  const rgb = parseHex(hex);
  if (!rgb) return false;
  return (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000 > 225;
}

/** Expressive eyes on a 64×64 canvas, used by pop-blocks, keycaps, snacks, and stickers. */
function StyledEyes64(props: Parameters<typeof StyledEyes64Art>[0]) {
  return (
    <g className="mx-avatar-eyes">
      <StyledEyes64Art {...props} />
    </g>
  );
}

function StyledEyes64Art(props: {
  readonly eyes: BotAvatarEyes;
  readonly cy: number;
  readonly ink?: string;
  readonly dx?: number;
  readonly dy?: number;
  readonly scale?: number;
}) {
  const { eyes, cy, ink = "#18181b", dx = 0, dy = 0, scale = 1 } = props;
  const cx1 = 32 - 7.5 * scale;
  const cx2 = 32 + 7.5 * scale;

  if (eyes === "trima") {
    return (
      <g fill={ink}>
        <rect
          x={cx1 - 3.3 * scale}
          y={cy - 6.1 * scale}
          width={6.6 * scale}
          height={12.2 * scale}
          rx={3.3 * scale}
        />
        <rect
          x={cx2 - 3.5 * scale}
          y={cy - 6.1 * scale}
          width={7.0 * scale}
          height={12.6 * scale}
          rx={3.5 * scale}
        />
      </g>
    );
  }
  if (eyes === "glossy") {
    const glint = ink === "#f8fafc" ? "#18181b" : "#ffffff";
    return (
      <g>
        <ellipse cx={cx1} cy={cy} rx={4.4 * scale} ry={5.5 * scale} fill={ink} />
        <ellipse cx={cx2} cy={cy} rx={4.4 * scale} ry={5.5 * scale} fill={ink} />
        <circle cx={cx1 - 1.4 * scale} cy={cy - 1.9 * scale} r={1.8 * scale} fill={glint} />
        <circle cx={cx2 - 1.4 * scale} cy={cy - 1.9 * scale} r={1.8 * scale} fill={glint} />
        <circle cx={cx1 + 1.6 * scale} cy={cy + 1.8 * scale} r={0.9 * scale} fill={glint} />
        <circle cx={cx2 + 1.6 * scale} cy={cy + 1.8 * scale} r={0.9 * scale} fill={glint} />
      </g>
    );
  }
  if (eyes === "calm") {
    return (
      <g fill="none" stroke={ink} strokeWidth={3 * scale} strokeLinecap="round">
        <path
          d={`M${cx1 - 4.6 * scale} ${cy - 1.2 * scale} Q${cx1} ${cy + 4.4 * scale} ${cx1 + 4.6 * scale} ${cy - 1.2 * scale}`}
        />
        <path
          d={`M${cx2 - 4.6 * scale} ${cy - 1.2 * scale} Q${cx2} ${cy + 4.4 * scale} ${cx2 + 4.6 * scale} ${cy - 1.2 * scale}`}
        />
      </g>
    );
  }
  if (eyes === "side") {
    const glint = ink === "#f8fafc" ? "#18181b" : "#ffffff";
    return (
      <g>
        <path
          d={`M${cx1 - 5.2 * scale} ${cy - 2.2 * scale} H${cx1 + 5.2 * scale} V${cy + 0.6 * scale} A${5.2 * scale} ${4.4 * scale} 0 0 1 ${cx1 - 5.2 * scale} ${cy + 0.6 * scale} Z`}
          fill={ink}
        />
        <path
          d={`M${cx2 - 5.2 * scale} ${cy - 2.2 * scale} H${cx2 + 5.2 * scale} V${cy + 0.6 * scale} A${5.2 * scale} ${4.4 * scale} 0 0 1 ${cx2 - 5.2 * scale} ${cy + 0.6 * scale} Z`}
          fill={ink}
        />
        <circle cx={cx1 + 2 * scale} cy={cy + 0.4 * scale} r={1.4 * scale} fill={glint} />
        <circle cx={cx2 + 2 * scale} cy={cy + 0.4 * scale} r={1.4 * scale} fill={glint} />
      </g>
    );
  }

  if (eyes === "googly") {
    return (
      <g>
        <circle cx={cx1} cy={cy} r={6.2 * scale} fill="#ffffff" />
        <circle cx={cx2} cy={cy} r={6.2 * scale} fill="#ffffff" />
        <circle cx={cx1 + dx} cy={cy + dy} r={2.8 * scale} fill="#18181b" />
        <circle cx={cx2 + dx} cy={cy + dy} r={2.8 * scale} fill="#18181b" />
        <path
          d={`M${32 - 3.6 * scale} ${cy + 8.2 * scale} Q32 ${cy + 11.4 * scale} ${32 + 3.6 * scale} ${cy + 8.2 * scale}`}
          stroke={ink}
          strokeWidth={2.2 * scale}
          strokeLinecap="round"
        />
      </g>
    );
  }
  if (eyes === "bigsmall") {
    return (
      <g>
        <circle cx={cx1} cy={cy} r={6.6 * scale} fill="#ffffff" />
        <circle cx={cx1 + dx} cy={cy + dy} r={2.9 * scale} fill="#18181b" />
        <circle cx={cx2} cy={cy + 0.5 * scale} r={4.8 * scale} fill="#ffffff" />
        <circle cx={cx2 + dx * 0.8} cy={cy + 0.5 * scale + dy} r={2.2 * scale} fill="#18181b" />
      </g>
    );
  }
  if (eyes === "happy") {
    return (
      <g fill="none" stroke={ink} strokeWidth={2.8 * scale} strokeLinecap="round">
        <path
          d={`M${cx1 - 4.4 * scale} ${cy + 1.2 * scale} Q${cx1} ${cy - 4.2 * scale} ${cx1 + 4.4 * scale} ${cy + 1.2 * scale}`}
        />
        <path
          d={`M${cx2 - 4.4 * scale} ${cy + 1.2 * scale} Q${cx2} ${cy - 4.2 * scale} ${cx2 + 4.4 * scale} ${cy + 1.2 * scale}`}
        />
        <path
          d={`M${32 - 3 * scale} ${cy + 7.2 * scale} Q32 ${cy + 10 * scale} ${32 + 3 * scale} ${cy + 7.2 * scale}`}
          strokeWidth={2.2 * scale}
        />
      </g>
    );
  }
  if (eyes === "starry") {
    const r = 4.6 * scale;
    const m = 1.4 * scale;
    return (
      <g fill={ink}>
        <path
          d={`M${cx1} ${cy - r} L${cx1 + m} ${cy - m} L${cx1 + r} ${cy} L${cx1 + m} ${cy + m} L${cx1} ${cy + r} L${cx1 - m} ${cy + m} L${cx1 - r} ${cy} L${cx1 - m} ${cy - m} Z`}
        />
        <path
          d={`M${cx2} ${cy - r} L${cx2 + m} ${cy - m} L${cx2 + r} ${cy} L${cx2 + m} ${cy + m} L${cx2} ${cy + r} L${cx2 - m} ${cy + m} L${cx2 - r} ${cy} L${cx2 - m} ${cy - m} Z`}
        />
      </g>
    );
  }
  if (eyes === "cool") {
    return (
      <g>
        <rect
          x={cx1 - 7.5 * scale}
          y={cy - 4.8 * scale}
          width={14.5 * scale}
          height={9.8 * scale}
          rx={4.5 * scale}
          fill="#18181b"
        />
        <rect
          x={cx2 - 7 * scale}
          y={cy - 4.8 * scale}
          width={14.5 * scale}
          height={9.8 * scale}
          rx={4.5 * scale}
          fill="#18181b"
        />
        <line
          x1={32 - 2 * scale}
          y1={cy - 0.5 * scale}
          x2={32 + 2 * scale}
          y2={cy - 0.5 * scale}
          stroke="#18181b"
          strokeWidth={2.6 * scale}
        />
        <line
          x1={cx1 - 4.2 * scale}
          y1={cy - 1.8 * scale}
          x2={cx1 - 0.8 * scale}
          y2={cy - 1.8 * scale}
          stroke="#67e8f9"
          strokeWidth={1.8 * scale}
          strokeLinecap="round"
        />
        <line
          x1={cx2 - 3.7 * scale}
          y1={cy - 1.8 * scale}
          x2={cx2 - 0.3 * scale}
          y2={cy - 1.8 * scale}
          stroke="#67e8f9"
          strokeWidth={1.8 * scale}
          strokeLinecap="round"
        />
      </g>
    );
  }
  if (eyes === "wink") {
    return (
      <g>
        <circle cx={cx1} cy={cy} r={5.6 * scale} fill="#ffffff" />
        <circle cx={cx1 + dx} cy={cy + dy} r={2.6 * scale} fill="#18181b" />
        <path
          d={`M${cx2 - 4.4 * scale} ${cy + 1 * scale} Q${cx2} ${cy - 4 * scale} ${cx2 + 4.4 * scale} ${cy + 1 * scale}`}
          fill="none"
          stroke={ink}
          strokeWidth={2.8 * scale}
          strokeLinecap="round"
        />
        <path
          d={`M${32 - 3.2 * scale} ${cy + 7.6 * scale} Q32 ${cy + 10.4 * scale} ${32 + 3.2 * scale} ${cy + 7.6 * scale}`}
          fill="none"
          stroke={ink}
          strokeWidth={2.2 * scale}
          strokeLinecap="round"
        />
      </g>
    );
  }
  if (eyes === "sleepy") {
    return (
      <g>
        <path
          d={`M${cx1 - 5 * scale} ${cy - 0.4 * scale} H${cx1 + 5 * scale} C${cx1 + 5 * scale} ${cy + 5.2 * scale} ${cx1 - 5 * scale} ${cy + 5.2 * scale} ${cx1 - 5 * scale} ${cy - 0.4 * scale} Z`}
          fill="#ffffff"
        />
        <path
          d={`M${cx2 - 5 * scale} ${cy - 0.4 * scale} H${cx2 + 5 * scale} C${cx2 + 5 * scale} ${cy + 5.2 * scale} ${cx2 - 5 * scale} ${cy + 5.2 * scale} ${cx2 - 5 * scale} ${cy - 0.4 * scale} Z`}
          fill="#ffffff"
        />
        <circle cx={cx1 + dx * 0.6} cy={cy + 1.4 * scale} r={1.9 * scale} fill="#18181b" />
        <circle cx={cx2 + dx * 0.6} cy={cy + 1.4 * scale} r={1.9 * scale} fill="#18181b" />
      </g>
    );
  }
  // dots
  return (
    <g>
      <circle cx={cx1} cy={cy} r={3.3 * scale} fill={ink} />
      <circle cx={cx2} cy={cy} r={3.3 * scale} fill={ink} />
      <circle cx={cx1 + 1 * scale} cy={cy - 1.1 * scale} r={1.1 * scale} fill="#ffffff" />
      <circle cx={cx2 + 1 * scale} cy={cy - 1.1 * scale} r={1.1 * scale} fill="#ffffff" />
      <path
        d={`M${32 - 3.2 * scale} ${cy + 6.4 * scale} Q32 ${cy + 9.2 * scale} ${32 + 3.2 * scale} ${cy + 6.4 * scale}`}
        fill="none"
        stroke={ink}
        strokeWidth={2.2 * scale}
        strokeLinecap="round"
      />
    </g>
  );
}

/** 1. Tilted Pop-Blocks (方案 F 歪头软积木) */
function PopBlockSvg(props: {
  readonly variant: BotAvatarShape;
  readonly eyes: BotAvatarEyes;
  readonly ink: string;
  readonly size: number;
  readonly uid: string;
}) {
  const { variant, eyes, ink, size, uid } = props;
  const light = shadeHex(ink, 0.36);
  const dark = shadeHex(ink, -0.34);
  const faceInk = isDarkHex(ink) ? "#f8fafc" : "#18181b";

  const config: Record<
    string,
    { d: string; tilt: number; dx: number; dy: number; cy: number; prop?: "handle" | "sprout" }
  > = {
    "pop-sq": {
      d: "M18 13 H46 C50 13 53 16 53 20 V46 C53 50 50 53 46 53 H18 C14 53 11 50 11 46 V20 C11 16 14 13 18 13 Z",
      tilt: -6,
      dx: 1.8,
      dy: 0,
      cy: 33,
    },
    "pop-tri": {
      d: "M32 10 C36 10 53 42 53 47 C53 52 48 54 32 54 C16 54 11 52 11 47 C11 42 28 10 32 10 Z",
      tilt: -8,
      dx: 1.8,
      dy: -0.5,
      cy: 39,
    },
    "pop-hex": {
      d: "M32 9 L50 19 C52 20 53 22 53 24 V42 C53 44 52 46 50 47 L32 57 L14 47 C12 46 11 44 11 42 V24 C11 22 12 20 14 19 Z",
      tilt: 6,
      dx: 0,
      dy: -1.4,
      cy: 33,
      prop: "sprout",
    },
    "pop-pill": {
      d: "M20 15 H44 C50 15 54 20 54 26 V40 C54 46 50 51 44 51 H20 C14 51 10 46 10 40 V26 C10 20 14 15 20 15 Z",
      tilt: 7,
      dx: -1.8,
      dy: 0,
      cy: 33,
      prop: "handle",
    },
    "pop-drop": {
      d: "M32 10 C38 10 52 27 52 38 C52 48 44 55 32 55 C20 55 12 48 12 38 C12 27 26 10 32 10 Z",
      tilt: 8,
      dx: 1.8,
      dy: 0,
      cy: 36,
    },
    "pop-circ": {
      d: "M32 11 C44 11 53 20 53 33 C53 46 44 55 32 55 C20 55 11 46 11 33 C11 20 20 11 32 11 Z",
      tilt: -5,
      dx: -1.6,
      dy: 0,
      cy: 33,
    },
  };

  const c = config[variant] ?? config["pop-sq"]!;
  // Default "dots" on pop-blocks uses expressive googly eyes so the style feels alive out of the box
  const resolvedEyes: BotAvatarEyes = eyes === "dots" ? "googly" : eyes;

  return (
    <svg className="mx-bloub-svg" viewBox="0 0 64 64" width={size} height={size} aria-hidden>
      <defs>
        <linearGradient
          id={`${uid}g`}
          x1="14"
          y1="10"
          x2="50"
          y2="56"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor={light} />
          <stop offset="52%" stopColor={ink} />
          <stop offset="100%" stopColor={dark} />
        </linearGradient>
      </defs>
      <g transform={`rotate(${c.tilt} 32 33)`}>
        {c.prop === "handle" && (
          <path
            d="M24 15 V11 C24 9 26 8 28 8 H36 C38 8 40 9 40 11 V15"
            fill="none"
            stroke={dark}
            strokeWidth={3.6}
            strokeLinecap="round"
          />
        )}
        <path d={c.d} fill={dark} transform="translate(0, 2.5)" />
        <path d={c.d} fill={`url(#${uid}g)`} />
        <StyledEyes64 eyes={resolvedEyes} cy={c.cy} ink={faceInk} dx={c.dx} dy={c.dy} />
        {c.prop === "sprout" && (
          <path d="M32 11 C33 5 40 3 43 7 C40 11 35 12 32 11 Z" fill="#4ade80" />
        )}
      </g>
    </svg>
  );
}

/** 2. Squishy Keycap / Silicone Blocks (硅胶软积木) */
function KeycapSvg(props: {
  readonly variant: BotAvatarShape;
  readonly eyes: BotAvatarEyes;
  readonly ink: string;
  readonly size: number;
  readonly uid: string;
}) {
  const { variant, eyes, ink, size, uid } = props;
  const light = shadeHex(ink, 0.32);
  const dark = shadeHex(ink, -0.32);
  const faceInk = isDarkHex(ink) ? "#f8fafc" : "#18181b";

  const paths: Record<string, string> = {
    "keycap-dome":
      "M32 13 C45 13 52 24 52 38 C52 49 45 54 32 54 C19 54 12 49 12 38 C12 24 19 13 32 13 Z",
    "keycap-pebble":
      "M31 14 C44 13.5 53 21 53 34 C53 47 45 54 32 54 C18.5 54 11 47.5 11 35 C11 22 18.5 14.5 31 14 Z",
    "keycap-bun":
      "M32 16 C45 16 54 24 54 36 C54 48 46 54 32 54 C18 54 10 48 10 36 C10 24 19 16 32 16 Z",
    "keycap-pill":
      "M22 14 H42 C49 14 53 18 53 25 V43 C53 50 49 54 42 54 H22 C15 54 11 50 11 43 V25 C11 18 15 14 22 14 Z",
    "keycap-arch":
      "M32 13 C44 13 51 21 51 33 V46 C51 51 47 54 42 54 H22 C17 54 13 51 13 46 V33 C13 21 20 13 32 13 Z",
    "keycap-cloud":
      "M21 20 C24 14 39 14 43 20 C50 20 54 26 54 34 C54 45 48 53 32 53 C16 53 10 45 10 34 C10 26 14 20 21 20 Z",
  };
  const d = paths[variant] ?? paths["keycap-dome"]!;

  return (
    <svg className="mx-bloub-svg" viewBox="0 0 64 64" width={size} height={size} aria-hidden>
      <defs>
        <linearGradient
          id={`${uid}k`}
          x1="16"
          y1="12"
          x2="48"
          y2="56"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor={light} />
          <stop offset="48%" stopColor={ink} />
          <stop offset="100%" stopColor={dark} />
        </linearGradient>
      </defs>
      <path d={d} fill={dark} transform="translate(0, 2.4)" />
      <path d={d} fill={`url(#${uid}k)`} />
      <path d={d} fill="none" stroke="#ffffff" strokeOpacity="0.25" strokeWidth="1.4" />
      <StyledEyes64 eyes={eyes} cy={35} ink={faceInk} dx={1} dy={0} />
    </svg>
  );
}

/** 3. Kawaii Bento Snacks (萌系小食便当) */
function SnackSvg(props: {
  readonly variant: BotAvatarShape;
  readonly eyes: BotAvatarEyes;
  readonly ink: string;
  readonly size: number;
}) {
  const { variant, eyes, ink, size } = props;

  if (variant === "snack-onigiri") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 64 64" width={size} height={size} aria-hidden>
        <path
          d="M32 9 C38 9 54 32 55 44 C56 52 49 55 32 55 C15 55 8 52 9 44 C10 32 26 9 32 9Z"
          fill="#fffdf7"
        />
        <rect x="21" y="40" width="22" height="15" rx="3" fill="#23302a" />
        <circle cx="32" cy="18" r="4" fill={ink} />
        <ellipse cx="18" cy="35" rx="3" ry="1.8" fill="#ff8fa3" />
        <ellipse cx="46" cy="35" rx="3" ry="1.8" fill="#ff8fa3" />
        <StyledEyes64 eyes={eyes} cy={30.5} ink="#1f2937" scale={0.85} />
      </svg>
    );
  }
  if (variant === "snack-pudding") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 64 64" width={size} height={size} aria-hidden>
        <path
          d="M32 14 Q36 7 41 9"
          fill="none"
          stroke="#22c55e"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <circle cx="32" cy="15" r="5" fill="#ff4757" />
        <circle cx="30.5" cy="13.5" r="1.5" fill="#ffb8c0" />
        <path
          d="M16 25 C17 19 23 17 32 17 C41 17 47 19 48 25 L54 49 C55 53 51 56 32 56 C13 56 9 53 10 49 Z"
          fill="#ffe066"
        />
        <path
          d="M16 25 C17 19 23 17 32 17 C41 17 47 19 48 25 C46 28 43 29 41 26 C39 23 36 28 33 27 C30 26 28 29 25 26 C22 23 19 28 16 25Z"
          fill="#92400e"
        />
        <ellipse cx="18" cy="43" rx="3" ry="1.8" fill="#fb923c" />
        <ellipse cx="46" cy="43" rx="3" ry="1.8" fill="#fb923c" />
        <StyledEyes64 eyes={eyes} cy={38.5} ink="#451a03" scale={0.85} />
      </svg>
    );
  }
  if (variant === "snack-boba") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 64 64" width={size} height={size} aria-hidden>
        <rect
          x="34"
          y="6"
          width="6"
          height="16"
          rx="2.5"
          transform="rotate(14 37 14)"
          fill="#ff7eb6"
        />
        <path
          d="M15 21 H49 L45 53 C44.5 55.5 42.5 57 40 57 H24 C21.5 57 19.5 55.5 19 53 Z"
          fill={shadeHex(ink, 0.25)}
        />
        <rect x="12" y="17" width="40" height="6" rx="3" fill="#fffbeb" />
        <circle cx="24" cy="51" r="2.8" fill="#1c1917" />
        <circle cx="32" cy="52" r="2.8" fill="#1c1917" />
        <circle cx="40" cy="51" r="2.8" fill="#1c1917" />
        <ellipse cx="20" cy="39" rx="2.8" ry="1.7" fill="#fb7185" />
        <ellipse cx="44" cy="39" rx="2.8" ry="1.7" fill="#fb7185" />
        <StyledEyes64 eyes={eyes} cy={34} ink="#064e3b" scale={0.82} />
      </svg>
    );
  }
  if (variant === "snack-toast") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 64 64" width={size} height={size} aria-hidden>
        <path
          d="M14 14 C14 9 20 8 32 8 C44 8 50 9 50 14 C54 17 54 24 51 27 V50 C51 54 48 56 44 56 H20 C16 56 13 54 13 50 V27 C10 24 10 17 14 14Z"
          fill="#d97706"
        />
        <path
          d="M17 16 C17 12.5 22 12 32 12 C42 12 47 12.5 47 16 C49.5 18 49.5 23 47.5 25 V49 C47.5 51 46 52 44 52 H20 C18 52 16.5 51 16.5 49 V25 C14.5 23 14.5 18 17 16Z"
          fill="#fef3c7"
        />
        <path
          d="M22 25 C25 21 39 21 43 26 C47 31 46 43 39 45 C32 47 20 46 19 38 C18 32 19 28 22 25Z"
          fill="#ffffff"
        />
        <circle cx="32" cy="34" r="10.5" fill="#fbbf24" />
        <StyledEyes64 eyes={eyes} cy={33.5} ink="#451a03" scale={0.65} />
      </svg>
    );
  }
  if (variant === "snack-peach") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 64 64" width={size} height={size} aria-hidden>
        <path d="M32 16 C35 9 43 7 47 11 C44 16 37 18 32 16Z" fill="#4ade80" />
        <path d="M32 16 C28 11 21 10 18 14 C22 18 28 18 32 16Z" fill="#22c55e" />
        <path
          d="M32 15 C45 15 55 24 55 37 C55 49 45 56 32 56 C19 56 9 49 9 37 C9 24 19 15 32 15Z"
          fill="#ff9ebb"
        />
        <path
          d="M32 15 C43 15 52 22 54 33 C47 26 39 22 32 22 C25 22 17 26 10 33 C12 22 21 15 32 15Z"
          fill="#ff6b9d"
          opacity="0.45"
        />
        <ellipse cx="18" cy="42" rx="3" ry="1.8" fill="#ff477e" opacity="0.6" />
        <ellipse cx="46" cy="42" rx="3" ry="1.8" fill="#ff477e" opacity="0.6" />
        <StyledEyes64 eyes={eyes} cy={36.5} ink="#4a102a" scale={0.85} />
      </svg>
    );
  }
  // snack-donut
  return (
    <svg className="mx-bloub-svg" viewBox="0 0 64 64" width={size} height={size} aria-hidden>
      <circle cx="32" cy="33" r="23" fill="#fdba74" />
      <path
        d="M32 10 C44.7 10 55 20.3 55 33 C55 36 51 39 48 36 C45 33 43 40 39 39 C35 38 35 42 32 42 C29 42 29 38 25 39 C21 40 19 33 16 36 C13 39 9 36 9 33 C9 20.3 19.3 10 32 10Z"
        fill={ink}
      />
      <rect
        x="20"
        y="16"
        width="5"
        height="2.2"
        rx="1.1"
        transform="rotate(-25 20 16)"
        fill="#fde047"
      />
      <rect
        x="39"
        y="15"
        width="5"
        height="2.2"
        rx="1.1"
        transform="rotate(20 39 15)"
        fill="#ff7eb6"
      />
      <rect
        x="45"
        y="25"
        width="5"
        height="2.2"
        rx="1.1"
        transform="rotate(-40 45 25)"
        fill="#7cf29c"
      />
      <StyledEyes64 eyes={eyes} cy={29.5} ink="#0f172a" scale={0.82} />
    </svg>
  );
}

/** 4. Comic Die-Cut Stickers (涂鸦贴纸风) */
function StickerSvg(props: {
  readonly variant: BotAvatarShape;
  readonly eyes: BotAvatarEyes;
  readonly ink: string;
  readonly size: number;
}) {
  const { variant, eyes, ink, size } = props;
  const fill = shadeHex(ink, 0.22);

  if (variant === "sticker-cat") {
    const d =
      "M14 25 L16 11 L26 18 C29 17 35 17 38 18 L48 11 L50 25 C55 29 56 36 55 43 C53 53 45 57 32 57 C19 57 11 53 9 43 C8 36 9 29 14 25Z";
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 64 64" width={size} height={size} aria-hidden>
        <path d={d} fill="#ffffff" stroke="#ffffff" strokeWidth="5.5" strokeLinejoin="round" />
        <path d={d} fill={fill} stroke="#18181b" strokeWidth="3" strokeLinejoin="round" />
        <path
          d="M44 16 L46 20 L50 21 L47 24 L48 28 L44 26 L40 28 L41 24 L38 21 L42 20 Z"
          fill="#fde047"
          stroke="#18181b"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <ellipse cx="16.5" cy="41.5" rx="3.2" ry="1.8" fill="#fb7185" />
        <ellipse cx="47.5" cy="41.5" rx="3.2" ry="1.8" fill="#fb7185" />
        <StyledEyes64 eyes={eyes} cy={36} ink="#18181b" scale={0.88} />
      </svg>
    );
  }
  if (variant === "sticker-toast") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 64 64" width={size} height={size} aria-hidden>
        <rect
          x="9"
          y="12"
          width="46"
          height="44"
          rx="14"
          fill="#ffffff"
          stroke="#ffffff"
          strokeWidth="5.5"
        />
        <rect
          x="9"
          y="12"
          width="46"
          height="44"
          rx="14"
          fill={fill}
          stroke="#18181b"
          strokeWidth="3"
        />
        <path
          d="M35 6 L27 17 H33 L30 25 L40 14 H34 Z"
          fill="#fde047"
          stroke="#18181b"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <StyledEyes64 eyes={eyes} cy={34} ink="#18181b" scale={0.92} />
      </svg>
    );
  }
  if (variant === "sticker-mochi") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 64 64" width={size} height={size} aria-hidden>
        <circle cx="32" cy="36" r="21" fill="#ffffff" stroke="#ffffff" strokeWidth="5.5" />
        <path
          d="M32 15 C32 8 39 5 44 8 C42 14 36 16 32 15Z"
          fill="#ffffff"
          stroke="#ffffff"
          strokeWidth="5"
          strokeLinejoin="round"
        />
        <path
          d="M32 15 C32 8 39 5 44 8 C42 14 36 16 32 15Z"
          fill="#4ade80"
          stroke="#18181b"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        <circle cx="32" cy="36" r="21" fill={fill} stroke="#18181b" strokeWidth="3" />
        <StyledEyes64 eyes={eyes} cy={34.5} ink="#18181b" scale={0.9} />
      </svg>
    );
  }
  if (variant === "sticker-star") {
    const d = "M32 7 L39 21 L54 23 L43 34 L46 50 L32 42 L18 50 L21 34 L10 23 L25 21 Z";
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 64 64" width={size} height={size} aria-hidden>
        <path d={d} fill="#ffffff" stroke="#ffffff" strokeWidth="6" strokeLinejoin="round" />
        <path d={d} fill={fill} stroke="#18181b" strokeWidth="3" strokeLinejoin="round" />
        <circle cx="22" cy="35" r="2.4" fill="#fb7185" />
        <circle cx="42" cy="35" r="2.4" fill="#fb7185" />
        <StyledEyes64 eyes={eyes} cy={31} ink="#18181b" scale={0.76} />
      </svg>
    );
  }
  if (variant === "sticker-bear") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 64 64" width={size} height={size} aria-hidden>
        <circle cx="17" cy="18" r="7.5" fill="#ffffff" stroke="#ffffff" strokeWidth="5" />
        <circle cx="47" cy="18" r="7.5" fill="#ffffff" stroke="#ffffff" strokeWidth="5" />
        <rect
          x="10"
          y="16"
          width="44"
          height="40"
          rx="20"
          fill="#ffffff"
          stroke="#ffffff"
          strokeWidth="5.5"
        />
        <circle cx="17" cy="18" r="7.5" fill={fill} stroke="#18181b" strokeWidth="3" />
        <circle cx="47" cy="18" r="7.5" fill={fill} stroke="#18181b" strokeWidth="3" />
        <rect
          x="10"
          y="16"
          width="44"
          height="40"
          rx="20"
          fill={fill}
          stroke="#18181b"
          strokeWidth="3"
        />
        <ellipse
          cx="32"
          cy="43.5"
          rx="6.5"
          ry="4.4"
          fill="#fff1f2"
          stroke="#18181b"
          strokeWidth="1.8"
        />
        <StyledEyes64 eyes={eyes} cy={34} ink="#18181b" scale={0.86} />
      </svg>
    );
  }
  // sticker-ghost
  const gd =
    "M12 31 C12 17 21 9 32 9 C43 9 52 17 52 31 V51 L45 46 L38 52 L32 46 L26 52 L19 46 L12 51 Z";
  return (
    <svg className="mx-bloub-svg" viewBox="0 0 64 64" width={size} height={size} aria-hidden>
      <path d={gd} fill="#ffffff" stroke="#ffffff" strokeWidth="5.5" strokeLinejoin="round" />
      <path d={gd} fill={fill} stroke="#18181b" strokeWidth="3" strokeLinejoin="round" />
      <circle cx="18" cy="35" r="2.5" fill="#fde047" />
      <circle cx="46" cy="35" r="2.5" fill="#fde047" />
      <StyledEyes64 eyes={eyes} cy={29.5} ink="#18181b" scale={0.86} />
    </svg>
  );
}

/** Pixel eyes on a 16×16 grid. */
function PixelEyes16(props: Parameters<typeof PixelEyes16Art>[0]) {
  return (
    <g className="mx-avatar-eyes">
      <PixelEyes16Art {...props} />
    </g>
  );
}

function PixelEyes16Art(props: {
  readonly eyes: BotAvatarEyes;
  readonly y: number;
  readonly ink?: string;
}) {
  const { eyes, y, ink = "#18181b" } = props;
  if (eyes === "trima") {
    return (
      <g fill={ink}>
        <rect x="4" y={y - 1} width="2" height="4" />
        <rect x="10" y={y - 1} width="2" height="4" />
      </g>
    );
  }
  if (eyes === "glossy") {
    return (
      <g>
        <rect x="4" y={y} width="3" height="3" fill={ink} />
        <rect x="9" y={y} width="3" height="3" fill={ink} />
        <rect x="4" y={y} width="1" height="1" fill="#ffffff" />
        <rect x="9" y={y} width="1" height="1" fill="#ffffff" />
        <rect x="6" y={y + 2} width="1" height="1" fill="#ffffff" />
        <rect x="11" y={y + 2} width="1" height="1" fill="#ffffff" />
      </g>
    );
  }
  if (eyes === "calm") {
    return (
      <g fill={ink}>
        <rect x="4" y={y} width="1" height="1" />
        <rect x="5" y={y + 1} width="1" height="1" />
        <rect x="6" y={y} width="1" height="1" />
        <rect x="9" y={y} width="1" height="1" />
        <rect x="10" y={y + 1} width="1" height="1" />
        <rect x="11" y={y} width="1" height="1" />
      </g>
    );
  }
  if (eyes === "side") {
    return (
      <g>
        <rect x="4" y={y + 1} width="3" height="2" fill={ink} />
        <rect x="9" y={y + 1} width="3" height="2" fill={ink} />
        <rect x="6" y={y + 1} width="1" height="1" fill="#ffffff" />
        <rect x="11" y={y + 1} width="1" height="1" fill="#ffffff" />
      </g>
    );
  }
  if (eyes === "happy") {
    return (
      <g fill={ink}>
        <rect x="4" y={y + 1} width="1" height="1" />
        <rect x="5" y={y} width="1" height="1" />
        <rect x="6" y={y + 1} width="1" height="1" />
        <rect x="9" y={y + 1} width="1" height="1" />
        <rect x="10" y={y} width="1" height="1" />
        <rect x="11" y={y + 1} width="1" height="1" />
      </g>
    );
  }
  if (eyes === "starry") {
    return (
      <g fill="#fde047">
        <rect x="5" y={y - 1} width="1" height="3" />
        <rect x="4" y={y} width="3" height="1" />
        <rect x="10" y={y - 1} width="1" height="3" />
        <rect x="9" y={y} width="3" height="1" />
      </g>
    );
  }
  if (eyes === "cool") {
    return (
      <g>
        <rect x="3" y={y} width="4" height="2" fill="#18181b" />
        <rect x="9" y={y} width="4" height="2" fill="#18181b" />
        <rect x="7" y={y} width="2" height="1" fill="#18181b" />
        <rect x="4" y={y} width="1" height="1" fill="#38bdf8" />
        <rect x="10" y={y} width="1" height="1" fill="#38bdf8" />
      </g>
    );
  }
  if (eyes === "wink") {
    return (
      <g>
        <rect x="4" y={y} width="2" height="2" fill={ink} />
        <rect x="4" y={y} width="1" height="1" fill="#ffffff" />
        <rect x="9" y={y + 1} width="3" height="1" fill={ink} />
      </g>
    );
  }
  if (eyes === "sleepy") {
    return (
      <g fill={ink}>
        <rect x="4" y={y + 1} width="3" height="1" />
        <rect x="9" y={y + 1} width="3" height="1" />
      </g>
    );
  }
  if (eyes === "googly" || eyes === "bigsmall") {
    return (
      <g>
        <rect x="4" y={y} width="3" height="3" fill="#ffffff" />
        <rect x="5" y={y + 1} width="2" height="2" fill={ink} />
        <rect
          x="9"
          y={y}
          width={eyes === "bigsmall" ? 2 : 3}
          height={eyes === "bigsmall" ? 2 : 3}
          fill="#ffffff"
        />
        <rect x="10" y={y + 1} width="1" height={eyes === "bigsmall" ? 1 : 2} fill={ink} />
      </g>
    );
  }
  return (
    <g>
      <rect x="4" y={y} width="2" height="3" fill={ink} />
      <rect x="10" y={y} width="2" height="3" fill={ink} />
      <rect x="4" y={y} width="1" height="1" fill="#ffffff" />
      <rect x="10" y={y} width="1" height="1" fill="#ffffff" />
    </g>
  );
}

/** 5. Pocket Pixel Pets (像素电子宠) */
function PixelPetSvg(props: {
  readonly variant: BotAvatarShape;
  readonly eyes: BotAvatarEyes;
  readonly ink: string;
  readonly size: number;
}) {
  const { variant, eyes, ink, size } = props;
  const light = shadeHex(ink, 0.35);
  const dark = shadeHex(ink, -0.28);

  if (variant === "pixel-cat") {
    return (
      <svg
        className="mx-bloub-svg"
        viewBox="0 0 16 16"
        width={size}
        height={size}
        shapeRendering="crispEdges"
        aria-hidden
      >
        <rect x="2" y="1" width="3" height="3" fill={ink} />
        <rect x="11" y="1" width="3" height="3" fill={ink} />
        <rect x="3" y="2" width="1" height="2" fill="#ffe082" />
        <rect x="12" y="2" width="1" height="2" fill="#ffe082" />
        <rect x="2" y="4" width="12" height="9" fill={ink} />
        <rect x="1" y="5" width="14" height="7" fill={ink} />
        <rect x="3" y="13" width="10" height="1" fill={dark} />
        <rect x="3" y="5" width="3" height="1" fill={light} />
        <rect x="2" y="9" width="2" height="1" fill="#ff80ab" />
        <rect x="12" y="9" width="2" height="1" fill="#ff80ab" />
        <rect x="7" y="10" width="2" height="1" fill="#1e1038" />
        <rect x="7" y="2" width="2" height="2" fill="#7cf29c" />
        <PixelEyes16 eyes={eyes} y={7} ink="#1e1038" />
      </svg>
    );
  }
  if (variant === "pixel-bot") {
    return (
      <svg
        className="mx-bloub-svg"
        viewBox="0 0 16 16"
        width={size}
        height={size}
        shapeRendering="crispEdges"
        aria-hidden
      >
        <rect x="7" y="1" width="2" height="1" fill="#38bdf8" />
        <rect x="7" y="2" width="2" height="2" fill={light} />
        <rect x="3" y="4" width="10" height="10" fill={ink} />
        <rect x="2" y="5" width="12" height="8" fill={ink} />
        <rect x="1" y="7" width="1" height="4" fill={dark} />
        <rect x="14" y="7" width="1" height="4" fill={dark} />
        <rect x="3" y="13" width="10" height="1" fill={dark} />
        <rect x="3" y="6" width="10" height="4" fill="#1e1b4b" />
        <rect x="4" y="11" width="1" height="1" fill="#ffe082" />
        <rect x="11" y="11" width="1" height="1" fill="#ffe082" />
        <rect x="6" y="11" width="4" height="1" fill="#1e1b4b" />
        <PixelEyes16 eyes={eyes} y={7} ink="#38bdf8" />
      </svg>
    );
  }
  if (variant === "pixel-frog") {
    return (
      <svg
        className="mx-bloub-svg"
        viewBox="0 0 16 16"
        width={size}
        height={size}
        shapeRendering="crispEdges"
        aria-hidden
      >
        <rect x="3" y="2" width="3" height="3" fill={light} />
        <rect x="10" y="2" width="3" height="3" fill={light} />
        <rect x="4" y="3" width="1" height="1" fill="#064e3b" />
        <rect x="11" y="3" width="1" height="1" fill="#064e3b" />
        <rect x="2" y="5" width="12" height="8" fill={ink} />
        <rect x="1" y="6" width="14" height="6" fill={ink} />
        <rect x="3" y="13" width="10" height="1" fill={dark} />
        <rect x="5" y="10" width="6" height="3" fill="#d1fae5" />
        <rect x="2" y="8" width="2" height="1" fill="#fb7185" />
        <rect x="12" y="8" width="2" height="1" fill="#fb7185" />
        <rect x="7" y="3" width="2" height="2" fill="#fde047" />
        <PixelEyes16 eyes={eyes} y={6} ink="#064e3b" />
      </svg>
    );
  }
  if (variant === "pixel-chick") {
    return (
      <svg
        className="mx-bloub-svg"
        viewBox="0 0 16 16"
        width={size}
        height={size}
        shapeRendering="crispEdges"
        aria-hidden
      >
        <rect x="7" y="1" width="2" height="2" fill="#ff6b6b" />
        <rect x="4" y="3" width="8" height="10" fill={ink} />
        <rect x="2" y="5" width="12" height="7" fill={ink} />
        <rect x="3" y="4" width="10" height="9" fill={ink} />
        <rect x="4" y="13" width="8" height="1" fill={dark} />
        <rect x="4" y="4" width="3" height="1" fill={light} />
        <rect x="7" y="10" width="2" height="2" fill="#f97316" />
        <rect x="6" y="10" width="4" height="1" fill="#fb923c" />
        <rect x="3" y="10" width="1" height="1" fill="#fb7185" />
        <rect x="12" y="10" width="1" height="1" fill="#fb7185" />
        <PixelEyes16 eyes={eyes} y={7} ink="#291a06" />
      </svg>
    );
  }
  if (variant === "pixel-bunny") {
    return (
      <svg
        className="mx-bloub-svg"
        viewBox="0 0 16 16"
        width={size}
        height={size}
        shapeRendering="crispEdges"
        aria-hidden
      >
        <rect x="4" y="1" width="2" height="4" fill={ink} />
        <rect x="10" y="1" width="2" height="4" fill={ink} />
        <rect x="3" y="5" width="10" height="8" fill={ink} />
        <rect x="2" y="6" width="12" height="6" fill={ink} />
        <rect x="3" y="13" width="2" height="1" fill={dark} />
        <rect x="7" y="13" width="2" height="1" fill={dark} />
        <rect x="11" y="13" width="2" height="1" fill={dark} />
        <rect x="4" y="6" width="2" height="1" fill={light} />
        <rect x="7" y="11" width="2" height="1" fill="#fff1f2" />
        <PixelEyes16 eyes={eyes} y={8} ink="#3b0726" />
      </svg>
    );
  }
  // pixel-octo
  return (
    <svg
      className="mx-bloub-svg"
      viewBox="0 0 16 16"
      width={size}
      height={size}
      shapeRendering="crispEdges"
      aria-hidden
    >
      <rect x="4" y="2" width="8" height="2" fill={ink} />
      <rect x="3" y="4" width="10" height="7" fill={ink} />
      <rect x="2" y="5" width="12" height="5" fill={ink} />
      <rect x="2" y="11" width="2" height="3" fill={dark} />
      <rect x="5" y="11" width="2" height="3" fill={dark} />
      <rect x="9" y="11" width="2" height="3" fill={dark} />
      <rect x="12" y="11" width="2" height="3" fill={dark} />
      <rect x="3" y="9" width="1" height="1" fill="#fde047" />
      <rect x="12" y="9" width="1" height="1" fill="#fde047" />
      <PixelEyes16 eyes={eyes} y={6} ink="#0f172a" />
    </svg>
  );
}

/** 6. Peek (探头) */
function PeekStudyEyes(props: {
  readonly eyes: BotAvatarEyes;
  readonly dx: number;
  readonly dy: number;
}) {
  const { eyes, dx, dy } = props;
  if (eyes === "trima") {
    return (
      <g fill="#fffef9">
        <rect x={-19.5} y={-14} width={13} height={27} rx={6.5} />
        <rect x={6.5} y={-14} width={14} height={28} rx={7} />
      </g>
    );
  }
  if (eyes === "calm") {
    return (
      <g fill="none" stroke="#fffef9" strokeWidth={5.2} strokeLinecap="round">
        <path d="M-22 -3 Q-12.5 10 -3 -3" />
        <path d="M3 -3 Q12.5 10 22 -3" />
      </g>
    );
  }
  if (eyes === "happy") {
    return (
      <g fill="none" stroke="#fffef9" strokeWidth={5.2} strokeLinecap="round">
        <path d="M-22 3 Q-12.5 -10 -3 3" />
        <path d="M3 3 Q12.5 -10 22 3" />
      </g>
    );
  }
  if (eyes === "starry") {
    return (
      <g fill="#fffef9">
        <path d="M-12.5 -13 L-9.5 -3 L-1.5 0 L-9.5 3 L-12.5 13 L-15.5 3 L-23.5 0 L-15.5 -3 Z" />
        <path d="M12.5 -13 L15.5 -3 L23.5 0 L15.5 3 L12.5 13 L9.5 3 L1.5 0 L9.5 -3 Z" />
      </g>
    );
  }
  if (eyes === "cool") {
    return (
      <g>
        <rect x={-26} y={-9} width={22} height={15} rx={6} fill="#fffef9" />
        <rect x={4} y={-9} width={22} height={15} rx={6} fill="#fffef9" />
        <rect x={-23} y={-6} width={16} height={9} rx={3.5} fill="#101012" />
        <rect x={7} y={-6} width={16} height={9} rx={3.5} fill="#101012" />
        <line x1={-4} y1={-1.5} x2={4} y2={-1.5} stroke="#fffef9" strokeWidth={3.5} />
      </g>
    );
  }
  if (eyes === "wink") {
    return (
      <g>
        <ellipse cx={-12.5} cy={0} rx={11.8} ry={16} fill="#fffef9" />
        <ellipse cx={-12.5 + dx} cy={dy} rx={5.9} ry={8.4} fill="#101012" />
        <path
          d="M3 2 Q12.5 -10 22 2"
          fill="none"
          stroke="#fffef9"
          strokeWidth={5.2}
          strokeLinecap="round"
        />
      </g>
    );
  }
  if (eyes === "sleepy") {
    return (
      <g>
        <path d="M-24 -1 H-1 C-1 13 -24 13 -24 -1 Z" fill="#fffef9" />
        <path d="M1 -1 H24 C24 13 1 13 1 -1 Z" fill="#fffef9" />
        <circle cx={-12.5 + dx * 0.6} cy={4} r={4.2} fill="#101012" />
        <circle cx={12.5 + dx * 0.6} cy={4} r={4.2} fill="#101012" />
      </g>
    );
  }
  if (eyes === "bigsmall") {
    return (
      <g>
        <ellipse cx={-12.5} cy={0} rx={12.6} ry={16.8} fill="#fffef9" />
        <ellipse cx={-12.5 + dx} cy={dy} rx={6.2} ry={8.8} fill="#101012" />
        <ellipse cx={13} cy={1} rx={8.8} ry={12} fill="#fffef9" />
        <ellipse cx={13 + dx * 0.75} cy={1 + dy * 0.75} rx={4.5} ry={6.2} fill="#101012" />
      </g>
    );
  }
  return (
    <g>
      <ellipse cx={-12.5} cy={0} rx={11.8} ry={16} fill="#fffef9" />
      <ellipse cx={-12.5 + dx} cy={dy} rx={5.9} ry={8.4} fill="#101012" />
      <ellipse cx={12.5} cy={0} rx={11.8} ry={16} fill="#fffef9" />
      <ellipse cx={12.5 + dx} cy={dy} rx={5.9} ry={8.4} fill="#101012" />
    </g>
  );
}

function PeekStudySvg(props: {
  readonly variant: BotAvatarShape;
  readonly eyes: BotAvatarEyes;
  readonly ink: string;
  readonly size: number;
  readonly uid: string;
}) {
  const { variant, eyes, ink, size, uid } = props;
  const bgInk = isDarkHex(ink) ? shadeHex(ink, 0.55) : ink;
  const config: Record<
    string,
    { d: string; ex: number; ey: number; rot: number; dx: number; dy: number }
  > = {
    "peek-01": {
      d: "M-15 116V87Q-14 63 14 48L45 32C82 12 103 64 95 117Z",
      ex: 59,
      ey: 54,
      rot: -18,
      dx: 4,
      dy: -2,
    },
    "peek-02": {
      d: "M107 105L47 108C20 108 17 83 36 63L59 39Q75 21 108 20Z",
      ex: 57,
      ey: 67,
      rot: 24,
      dx: -4,
      dy: -1,
    },
    "peek-03": {
      d: "M-10 -10H75L76 26C79 70 62 86 40 86C10 86 4 59 -10 58Z",
      ex: 44,
      ey: 58,
      rot: 12,
      dx: 1,
      dy: 6,
    },
    "peek-04": {
      d: "M9 110V47C9 13 47 8 52 44C62 19 92 30 92 59V110Z",
      ex: 49,
      ey: 57,
      rot: 8,
      dx: -3,
      dy: -4,
    },
    "peek-05": {
      d: "M-10 109L-9 21C29 4 41 12 49 34L68 81Q78 102 69 109Z",
      ex: 37,
      ey: 54,
      rot: -28,
      dx: 4,
      dy: 3,
    },
  };
  const c = config[variant] ?? config["peek-01"]!;
  return (
    <svg className="mx-bloub-svg" viewBox="0 0 100 100" width={size} height={size} aria-hidden>
      <defs>
        <clipPath id={`${uid}p`}>
          <circle cx={50} cy={50} r={48} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${uid}p)`}>
        <circle cx={50} cy={50} r={48} fill={bgInk} />
        <path d={c.d} fill="#101012" />
        <g transform={`translate(${c.ex} ${c.ey}) rotate(${c.rot})`}>
          <PeekStudyEyes eyes={eyes} dx={c.dx} dy={c.dy} />
        </g>
      </g>
    </svg>
  );
}

/** 7. Loop (绕绕) */
function LoopStudyEyes(props: { readonly eyes: BotAvatarEyes; readonly eyeInk: string }) {
  const { eyes, eyeInk } = props;
  if (eyes === "trima") {
    return (
      <g fill={eyeInk}>
        <rect x={-15.5} y={-12} width={11.5} height={23} rx={5.75} />
        <rect x={4.5} y={-12} width={12} height={24} rx={6} />
      </g>
    );
  }
  if (eyes === "calm") {
    return (
      <g fill="none" stroke={eyeInk} strokeWidth={5.2} strokeLinecap="round">
        <path d="M-16 -2 Q-9 9 -2 -2" />
        <path d="M2 -2 Q9 9 16 -2" />
      </g>
    );
  }
  if (eyes === "googly") {
    return (
      <g>
        <ellipse cx={-9} cy={0} rx={8} ry={11} fill="#fffef9" stroke={eyeInk} strokeWidth={2.4} />
        <ellipse cx={9} cy={0} rx={8} ry={11} fill="#fffef9" stroke={eyeInk} strokeWidth={2.4} />
        <circle cx={-7} cy={0} r={4} fill={eyeInk} />
        <circle cx={11} cy={0} r={4} fill={eyeInk} />
      </g>
    );
  }
  if (eyes === "bigsmall") {
    return (
      <g fill={eyeInk}>
        <ellipse cx={-9.5} cy={0} rx={6.8} ry={12} />
        <ellipse cx={9.5} cy={1} rx={4.6} ry={8} />
      </g>
    );
  }
  if (eyes === "happy") {
    return (
      <g fill="none" stroke={eyeInk} strokeWidth={5.2} strokeLinecap="round">
        <path d="M-16 3 Q-9 -8 -2 3" />
        <path d="M2 3 Q9 -8 16 3" />
      </g>
    );
  }
  if (eyes === "starry") {
    return (
      <g fill={eyeInk}>
        <path d="M-9 -10 L-6.8 -2.4 L0 0 L-6.8 2.4 L-9 10 L-11.2 2.4 L-18 0 L-11.2 -2.4 Z" />
        <path d="M9 -10 L11.2 -2.4 L18 0 L11.2 2.4 L9 10 L6.8 2.4 L0 0 L6.8 -2.4 Z" />
      </g>
    );
  }
  if (eyes === "cool") {
    return (
      <g fill={eyeInk}>
        <rect x={-21} y={-7} width={18} height={13} rx={5} />
        <rect x={3} y={-7} width={18} height={13} rx={5} />
        <rect x={-4} y={-2} width={8} height={4} rx={2} />
      </g>
    );
  }
  if (eyes === "wink") {
    return (
      <g>
        <ellipse cx={-9} cy={0} rx={5.9} ry={11} fill={eyeInk} />
        <path
          d="M2 2 Q9 -8 16 2"
          fill="none"
          stroke={eyeInk}
          strokeWidth={5}
          strokeLinecap="round"
        />
      </g>
    );
  }
  if (eyes === "sleepy") {
    return (
      <g fill="none" stroke={eyeInk} strokeWidth={5.2} strokeLinecap="round">
        <line x1={-15} y1={1} x2={-3} y2={1} />
        <line x1={3} y1={1} x2={15} y2={1} />
      </g>
    );
  }
  return (
    <g fill={eyeInk}>
      <ellipse cx={-9} cy={0} rx={5.9} ry={11} />
      <ellipse cx={9} cy={0} rx={5.9} ry={11} />
    </g>
  );
}

function LoopStudySvg(props: {
  readonly variant: BotAvatarShape;
  readonly eyes: BotAvatarEyes;
  readonly ink: string;
  readonly size: number;
}) {
  const { variant, eyes, ink, size } = props;
  const eyeInk = isDarkHex(ink) ? "#f8fafc" : "#101012";
  const config: Record<string, { d: string; cx: number; cy: number; rot: number }> = {
    "loop-01": {
      d: "M10 72Q12 39 23 38C39 36 27 79 43 79C60 79 35 17 58 17C75 17 61 72 77 72Q87 72 90 42",
      cx: 50,
      cy: 50,
      rot: -7,
    },
    "loop-02": {
      d: "M16 74C-8 46 52 32 75 28C114 22 67 84 46 84C13 84 31 10 47 12C63 14 94 53 83 77",
      cx: 52,
      cy: 51,
      rot: 14,
    },
    "loop-03": {
      d: "M11 66C-2 34 58 -1 39 26C28 42 7 87 31 83C53 79 87 0 65 18C49 31 46 93 74 80Q88 73 90 49",
      cx: 50,
      cy: 56,
      rot: 9,
    },
    "loop-04": {
      d: "M27 88C32 71 4 65 11 48C15 38 27 42 32 32C37 22 40 8 57 13C68 16 65 30 76 33C95 38 97 54 80 64C65 73 83 87 62 86Q50 85 42 79",
      cx: 51,
      cy: 53,
      rot: -12,
    },
    "loop-05": {
      d: "M10 66Q12 31 28 30C59 28 63 85 81 76C99 67 78 13 62 21C45 29 52 91 31 81Q20 76 27 56",
      cx: 49,
      cy: 51,
      rot: -18,
    },
  };
  const c = config[variant] ?? config["loop-01"]!;
  return (
    <svg className="mx-bloub-svg" viewBox="0 0 100 100" width={size} height={size} aria-hidden>
      <path d={c.d} fill="none" stroke={ink} strokeLinecap="round" strokeWidth={13} />
      <g transform={`translate(${c.cx} ${c.cy}) rotate(${c.rot})`}>
        <LoopStudyEyes eyes={eyes} eyeInk={eyeInk} />
      </g>
    </svg>
  );
}

/** 8. Bite (缺一口) */
function BiteStudyEyes(props: { readonly eyes: BotAvatarEyes }) {
  const { eyes } = props;
  if (eyes === "trima") {
    return (
      <g fill="#fffef9">
        <rect x={-13} y={-8.5} width={9.5} height={17} rx={4.75} />
        <rect x={3.5} y={-8.5} width={10} height={17.5} rx={5} />
      </g>
    );
  }
  if (eyes === "calm") {
    return (
      <g fill="none" stroke="#fffef9" strokeWidth={4.4} strokeLinecap="round">
        <path d="M-13.5 -1.5 Q-8 6 -2.5 -1.5" />
        <path d="M2.5 -1.5 Q8 6 13.5 -1.5" />
      </g>
    );
  }
  if (eyes === "googly") {
    return (
      <g>
        <ellipse cx={-8.5} cy={0} rx={6.4} ry={8} fill="#fffef9" />
        <ellipse cx={8.5} cy={0} rx={6.4} ry={8} fill="#fffef9" />
        <circle cx={-6.8} cy={0} r={3.1} fill="#101012" />
        <circle cx={10.2} cy={0} r={3.1} fill="#101012" />
      </g>
    );
  }
  if (eyes === "bigsmall") {
    return (
      <g fill="#fffef9">
        <ellipse cx={-8.5} cy={0} rx={5.8} ry={7.6} />
        <ellipse cx={8.5} cy={0.8} rx={3.8} ry={5.2} />
      </g>
    );
  }
  if (eyes === "happy") {
    return (
      <g fill="none" stroke="#fffef9" strokeWidth={4.4} strokeLinecap="round">
        <path d="M-13.5 2 Q-8 -5.5 -2.5 2" />
        <path d="M2.5 2 Q8 -5.5 13.5 2" />
      </g>
    );
  }
  if (eyes === "starry") {
    return (
      <g fill="#fffef9">
        <path d="M-8 -7.5 L-6 -2 L-0.5 0 L-6 2 L-8 7.5 L-10 2 L-15.5 0 L-10 -2 Z" />
        <path d="M8 -7.5 L10 -2 L15.5 0 L10 2 L8 7.5 L6 2 L0.5 0 L6 -2 Z" />
      </g>
    );
  }
  if (eyes === "cool") {
    return (
      <g fill="#101012">
        <rect x={-18} y={-5.5} width={15} height={11} rx={4} />
        <rect x={3} y={-5.5} width={15} height={11} rx={4} />
        <rect x={-4} y={-1.5} width={8} height={3} rx={1.5} />
      </g>
    );
  }
  if (eyes === "wink") {
    return (
      <g>
        <ellipse cx={-8} cy={0} rx={4.8} ry={6.4} fill="#fffef9" />
        <path
          d="M2.5 1.5 Q8 -5.5 13.5 1.5"
          fill="none"
          stroke="#fffef9"
          strokeWidth={4.2}
          strokeLinecap="round"
        />
      </g>
    );
  }
  if (eyes === "sleepy") {
    return (
      <g fill="none" stroke="#fffef9" strokeWidth={4.4} strokeLinecap="round">
        <line x1={-13} y1={0.5} x2={-3} y2={0.5} />
        <line x1={3} y1={0.5} x2={13} y2={0.5} />
      </g>
    );
  }
  return (
    <g fill="#fffef9">
      <ellipse cx={-8} cy={0} rx={4.8} ry={6.4} />
      <ellipse cx={8} cy={0} rx={4.8} ry={6.4} />
    </g>
  );
}

function BiteStudySvg(props: {
  readonly variant: BotAvatarShape;
  readonly eyes: BotAvatarEyes;
  readonly ink: string;
  readonly size: number;
}) {
  const { variant, eyes, ink, size } = props;
  const config: Record<string, { d: string; cx: number; cy: number; rot: number }> = {
    "bite-01": {
      d: "M11 81V45C11 5 80 -3 91 39L48 57L92 62Q88 85 62 85H11Z",
      cx: 49,
      cy: 32,
      rot: -9,
    },
    "bite-02": {
      d: "M6 83L9 46L26 51L21 26L43 39L50 9L63 36L88 18L79 46L97 47L77 84Z",
      cx: 55,
      cy: 59,
      rot: 4,
    },
    "bite-03": {
      d: "M5 82V36C5 11 47 8 50 40H96V59L83 54L75 63L66 55L57 63L45 56L32 66L91 71L91 82Z",
      cx: 27,
      cy: 37,
      rot: 0,
    },
    "bite-04": {
      d: "M12 89L12 29Q12 5 31 10Q43 12 45 37L59 17Q73 0 85 15Q91 24 80 41C75 51 91 53 91 71V89Z",
      cx: 52,
      cy: 62,
      rot: -6,
    },
    "bite-05": {
      d: "M7 51C7 1 90 0 93 47V86L72 68L57 86L41 69L23 86L7 72Z",
      cx: 65,
      cy: 41,
      rot: 12,
    },
  };
  const c = config[variant] ?? config["bite-01"]!;
  return (
    <svg className="mx-bloub-svg" viewBox="0 0 100 100" width={size} height={size} aria-hidden>
      <path d={c.d} fill={ink} />
      <g transform={`translate(${c.cx} ${c.cy}) rotate(${c.rot})`}>
        <BiteStudyEyes eyes={eyes} />
      </g>
    </svg>
  );
}

export function StyledBotAvatarSvg(props: {
  readonly variant: BotAvatarShape;
  readonly eyes: BotAvatarEyes;
  readonly ink: string;
  readonly size: number;
}) {
  const { variant, eyes, ink, size } = props;
  const uid = `bav${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const group = styleGroupOf(variant);

  if (group === "peek") {
    return <PeekStudySvg variant={variant} eyes={eyes} ink={ink} size={size} uid={uid} />;
  }
  if (group === "loop") {
    return <LoopStudySvg variant={variant} eyes={eyes} ink={ink} size={size} />;
  }
  if (group === "bite") {
    return <BiteStudySvg variant={variant} eyes={eyes} ink={ink} size={size} />;
  }
  if (group === "pop") {
    return <PopBlockSvg variant={variant} eyes={eyes} ink={ink} size={size} uid={uid} />;
  }
  if (group === "keycap") {
    return <KeycapSvg variant={variant} eyes={eyes} ink={ink} size={size} uid={uid} />;
  }
  if (group === "snack") {
    return <SnackSvg variant={variant} eyes={eyes} ink={ink} size={size} />;
  }
  if (group === "sticker") {
    return <StickerSvg variant={variant} eyes={eyes} ink={ink} size={size} />;
  }
  return <PixelPetSvg variant={variant} eyes={eyes} ink={ink} size={size} />;
}
