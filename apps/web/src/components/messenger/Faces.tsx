import type { BotAvatarEyes, BotAvatarShape, BotChannelAvatar } from "@t3tools/contracts";
import { HashIcon } from "lucide-react";
import { memo } from "react";

import {
  ALL_BOT_AVATAR_SHAPES,
  isDarkHex,
  isVeryLightHex,
  StyledBotAvatarSvg,
  styleGroupOf,
} from "./BotAvatarStyles";
import type { BotState, ShapeName } from "./botface/engine";
import type { MxAssistant, MxRoom } from "./messengerModel";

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

export type BloubVariant = BotAvatarShape;

const CLASSIC_SEED_VARIANTS: ReadonlyArray<BloubVariant> = [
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

export const BLOUB_EYES: ReadonlyArray<BotAvatarEyes> = [
  "trima",
  "dots",
  "glossy",
  "happy",
  "wink",
  "calm",
  "side",
  "googly",
  "bigsmall",
  "starry",
  "cool",
  "sleepy",
];

export function resolveBotEyes(
  variant: BloubVariant,
  eyes: BotAvatarEyes | undefined,
): BotAvatarEyes {
  return eyes ?? (variant === "trima" ? "trima" : "dots");
}

const SEED_PRESETS: Readonly<
  Record<string, { readonly ink: string; readonly variant: BloubVariant }>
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

const CHANNEL_TONES = ["green", "plum", "indigo", "amber", "teal", "rose"] as const;

function hashSeed(seed: string): number {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash;
}

const VALID_VARIANT_SET: ReadonlySet<string> = new Set(ALL_BOT_AVATAR_SHAPES);

function isBloubVariant(value: string | undefined): value is BloubVariant {
  return value !== undefined && VALID_VARIANT_SET.has(value);
}

/** A stable colour and silhouette for an assistant. */
export function botLook(
  seed: string,
  ink?: string,
  shape?: string,
): { ink: string; shape: ShapeName; variant: BloubVariant } {
  const preset = SEED_PRESETS[seed];
  const hash = hashSeed(seed);
  const customInk = ink && ink.trim() !== "" ? ink.trim() : undefined;
  const resolvedInk = customInk ?? preset?.ink ?? SEED_PALETTE[hash % SEED_PALETTE.length]!;
  const variant = isBloubVariant(shape)
    ? shape
    : (preset?.variant ??
      CLASSIC_SEED_VARIANTS[(hash >>> 3) % CLASSIC_SEED_VARIANTS.length] ??
      "pillow");
  const fallbackShape: ShapeName =
    shape === "orb" ||
    shape === "squircle" ||
    shape === "capsule" ||
    shape === "hexagon" ||
    shape === "shield" ||
    shape === "clover" ||
    shape === "pebble" ||
    shape === "diamond" ||
    shape === "arch"
      ? shape
      : "squircle";
  return { ink: resolvedInk, shape: fallbackShape, variant };
}

function BloubEyesSvg(props: Parameters<typeof BloubEyesSvgArt>[0]) {
  return (
    <g className="mx-avatar-eyes">
      <BloubEyesSvgArt {...props} />
    </g>
  );
}

function BloubEyesSvgArt(props: {
  readonly eyes: BotAvatarEyes;
  readonly cy: number;
  readonly eyeInk: string;
  readonly glintInk: string;
  readonly lightBody?: boolean;
}) {
  const { eyes, cy, eyeInk, glintInk, lightBody = false } = props;
  const fillStyle = { fill: eyeInk };
  const scleraStroke = lightBody ? "rgba(20, 18, 28, 0.28)" : undefined;
  const scleraStrokeWidth = lightBody ? "0.75" : undefined;
  if (eyes === "trima") {
    // Exact proportion from assets/prod/logo.svg scaled to 40x40
    return (
      <g className="mx-bloub-eyes">
        <rect
          className="mx-bloub-eye"
          x="14.78"
          y={cy - 3.38}
          width="3.58"
          height="6.56"
          rx="1.79"
          style={fillStyle}
        />
        <rect
          className="mx-bloub-eye"
          x="21.54"
          y={cy - 3.38}
          width="3.78"
          height="6.76"
          rx="1.89"
          style={fillStyle}
        />
      </g>
    );
  }
  if (eyes === "glossy") {
    return (
      <g className="mx-bloub-eyes">
        <ellipse className="mx-bloub-eye" cx="15.9" cy={cy} rx="2.55" ry="3.2" style={fillStyle} />
        <ellipse className="mx-bloub-eye" cx="24.1" cy={cy} rx="2.55" ry="3.2" style={fillStyle} />
        <circle cx="15.1" cy={cy - 1.1} r="1.05" fill={glintInk} />
        <circle cx="23.3" cy={cy - 1.1} r="1.05" fill={glintInk} />
        <circle cx="16.9" cy={cy + 1.1} r="0.52" fill={glintInk} />
        <circle cx="25.1" cy={cy + 1.1} r="0.52" fill={glintInk} />
      </g>
    );
  }
  if (eyes === "happy") {
    return (
      <g
        className="mx-bloub-eyes"
        fill="none"
        stroke={eyeInk}
        strokeWidth="2.3"
        strokeLinecap="round"
      >
        <path d={`M12.4 ${cy + 1.1} Q15.0 ${cy - 3.0} 17.6 ${cy + 1.1}`} />
        <path d={`M22.4 ${cy + 1.1} Q25.0 ${cy - 3.0} 27.6 ${cy + 1.1}`} />
      </g>
    );
  }
  if (eyes === "calm") {
    return (
      <g
        className="mx-bloub-eyes"
        fill="none"
        stroke={eyeInk}
        strokeWidth="2.3"
        strokeLinecap="round"
      >
        <path d={`M12.4 ${cy - 0.8} Q15.0 ${cy + 3.0} 17.6 ${cy - 0.8}`} />
        <path d={`M22.4 ${cy - 0.8} Q25.0 ${cy + 3.0} 27.6 ${cy - 0.8}`} />
      </g>
    );
  }
  if (eyes === "side") {
    return (
      <g className="mx-bloub-eyes">
        <path
          className="mx-bloub-eye"
          d={`M12.9 ${cy - 1.3} H19.1 V${cy + 0.3} A3.1 2.7 0 0 1 12.9 ${cy + 0.3} Z`}
          style={fillStyle}
        />
        <path
          className="mx-bloub-eye"
          d={`M20.9 ${cy - 1.3} H27.1 V${cy + 0.3} A3.1 2.7 0 0 1 20.9 ${cy + 0.3} Z`}
          style={fillStyle}
        />
        <circle cx="17.2" cy={cy + 0.3} r="0.85" fill={glintInk} />
        <circle cx="25.2" cy={cy + 0.3} r="0.85" fill={glintInk} />
      </g>
    );
  }
  if (eyes === "starry") {
    return (
      <g className="mx-bloub-eye mx-bloub-eyes" style={fillStyle}>
        <path
          d={`M16 ${cy - 3.4} L16.95 ${cy - 0.95} L19.4 ${cy} L16.95 ${cy + 0.95} L16 ${cy + 3.4} L15.05 ${cy + 0.95} L12.6 ${cy} L15.05 ${cy - 0.95} Z`}
        />
        <path
          d={`M24 ${cy - 3.4} L24.95 ${cy - 0.95} L27.4 ${cy} L24.95 ${cy + 0.95} L24 ${cy + 3.4} L23.05 ${cy + 0.95} L20.6 ${cy} L23.05 ${cy - 0.95} Z`}
        />
      </g>
    );
  }
  if (eyes === "cool") {
    return (
      <g className="mx-bloub-eyes">
        <g className="mx-bloub-eye" style={fillStyle}>
          <rect x="11.4" y={cy - 2.7} width="7.4" height="5.4" rx="2" />
          <rect x="21.2" y={cy - 2.7} width="7.4" height="5.4" rx="2" />
          <rect x="18.4" y={cy - 1} width="3.2" height="1.6" rx="0.8" />
        </g>
        <line
          x1="13"
          y1={cy - 1.1}
          x2="15.1"
          y2={cy - 1.1}
          stroke={glintInk}
          strokeOpacity="0.65"
          strokeWidth="1"
          strokeLinecap="round"
        />
        <line
          x1="22.8"
          y1={cy - 1.1}
          x2="24.9"
          y2={cy - 1.1}
          stroke={glintInk}
          strokeOpacity="0.65"
          strokeWidth="1"
          strokeLinecap="round"
        />
      </g>
    );
  }
  if (eyes === "wink") {
    return (
      <g className="mx-bloub-eyes">
        <path
          d={`M12.5 ${cy + 0.9} Q15.2 ${cy - 2.9} 17.9 ${cy + 0.9}`}
          fill="none"
          stroke={eyeInk}
          strokeWidth="2.35"
          strokeLinecap="round"
        />
        <rect
          className="mx-bloub-eye"
          x="21.9"
          y={cy - 3.2}
          width="3.5"
          height="6.4"
          rx="1.75"
          style={fillStyle}
        />
      </g>
    );
  }
  if (eyes === "sleepy") {
    return (
      <g className="mx-bloub-eyes">
        <rect
          className="mx-bloub-eye"
          x="12.9"
          y={cy - 1.15}
          width="5.8"
          height="2.6"
          rx="1.3"
          style={fillStyle}
        />
        <rect
          className="mx-bloub-eye"
          x="21.3"
          y={cy - 1.15}
          width="5.8"
          height="2.6"
          rx="1.3"
          style={fillStyle}
        />
      </g>
    );
  }
  if (eyes === "googly") {
    return (
      <g className="mx-bloub-eyes">
        <circle
          cx="15.4"
          cy={cy}
          r="3.7"
          fill="var(--color-zinc-25)"
          stroke={scleraStroke}
          strokeWidth={scleraStrokeWidth}
        />
        <circle
          cx="24.6"
          cy={cy}
          r="3.7"
          fill="var(--color-zinc-25)"
          stroke={scleraStroke}
          strokeWidth={scleraStrokeWidth}
        />
        <circle className="mx-bloub-eye" cx="16.4" cy={cy} r="1.75" />
        <circle className="mx-bloub-eye" cx="25.6" cy={cy} r="1.75" />
      </g>
    );
  }
  if (eyes === "bigsmall") {
    return (
      <g className="mx-bloub-eyes">
        <circle
          cx="15.2"
          cy={cy}
          r="4.05"
          fill="var(--color-zinc-25)"
          stroke={scleraStroke}
          strokeWidth={scleraStrokeWidth}
        />
        <circle className="mx-bloub-eye" cx="16.1" cy={cy} r="1.85" />
        <circle
          cx="24.8"
          cy={cy + 0.35}
          r="2.9"
          fill="var(--color-zinc-25)"
          stroke={scleraStroke}
          strokeWidth={scleraStrokeWidth}
        />
        <circle className="mx-bloub-eye" cx="25.4" cy={cy + 0.35} r="1.4" />
      </g>
    );
  }
  return (
    <g className="mx-bloub-eyes">
      <ellipse className="mx-bloub-eye" cx="16.4" cy={cy} rx="1.65" ry="2.45" style={fillStyle} />
      <ellipse className="mx-bloub-eye" cx="23.6" cy={cy} rx="1.65" ry="2.45" style={fillStyle} />
    </g>
  );
}

/** Macro close-up face specimen tile used in the eye expression picker. */
export function BloubEyePreviewSvg(props: { readonly eyes: BotAvatarEyes; readonly ink: string }) {
  const { eyes, ink } = props;
  const dark = isDarkHex(ink);
  const eyeInk = dark ? "#f4f4f5" : "#14121c";
  const glintInk = dark ? "#14121c" : "#ffffff";
  const lightOutline = isVeryLightHex(ink);
  return (
    <svg className="mx-av-eye-svg" viewBox="8.5 11.5 23 16" width="38" height="26" aria-hidden>
      <rect
        x="9"
        y="12"
        width="22"
        height="15"
        rx="7.5"
        fill={ink}
        stroke={lightOutline ? "rgba(15, 23, 42, 0.16)" : undefined}
        strokeWidth={lightOutline ? "0.7" : undefined}
      />
      <BloubEyesSvg
        eyes={eyes}
        cy={19.5}
        eyeInk={eyeInk}
        glintInk={glintInk}
        lightBody={lightOutline}
      />
    </svg>
  );
}

export function BloubSvg(props: {
  readonly variant: BloubVariant;
  readonly eyes?: BotAvatarEyes | undefined;
  readonly ink?: string | undefined;
  readonly size: number;
}) {
  const { variant, ink = "#9a74f7", size } = props;
  const resolvedEyes = resolveBotEyes(variant, props.eyes);
  if (styleGroupOf(variant) !== "classic") {
    return <StyledBotAvatarSvg variant={variant} eyes={resolvedEyes} ink={ink} size={size} />;
  }
  const dark = isDarkHex(ink);
  const lightBody = isVeryLightHex(ink);
  const eyeInk = dark ? "#f4f4f5" : "#14121c";
  const glintInk = dark ? "#14121c" : "#ffffff";
  const bodyStroke = lightBody ? "rgba(15, 23, 42, 0.14)" : undefined;
  const bodyStrokeWidth = lightBody ? "0.8" : undefined;

  if (variant === "trima") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 40 40" width={size} height={size} aria-hidden>
        <path
          d="M18.82 4.5C24.59 4.5 28.36 7.28 29.16 11.65C29.35 12.65 29.95 13.04 31.14 13.44C34.52 14.44 36.51 16.62 36.11 19.8C35.81 21.99 34.32 23.38 32.14 23.97C35.12 24.97 36.71 27.15 36.11 30.33C35.51 33.91 31.34 35.5 23.99 35.5C14.25 35.5 8.89 32.92 8.29 25.96C8.09 23.78 7.5 22.98 6.3 22.38C4.12 21.39 3.32 19.4 3.72 17.02C4.12 14.63 6.1 13.24 8.29 12.85C9.68 12.65 10.28 11.85 10.68 10.46C11.67 6.69 14.45 4.5 18.82 4.5Z"
          fill="currentColor"
          stroke={bodyStroke}
          strokeWidth={bodyStrokeWidth}
        />
        <g transform="translate(-3.12 0)">
          <BloubEyesSvg
            eyes={resolvedEyes}
            cy={19.6}
            eyeInk={eyeInk}
            glintInk={glintInk}
            lightBody={lightBody}
          />
        </g>
      </svg>
    );
  }
  if (variant === "blob") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 40 40" width={size} height={size} aria-hidden>
        <path
          d="M20 4.5 C27.5 4.5 34.5 9 35.5 17 C36.5 25 32 34.5 22 35.5 C12 36.5 5 29 5 20.5 C5 12 11.5 4.5 20 4.5 Z"
          fill="currentColor"
          stroke={bodyStroke}
          strokeWidth={bodyStrokeWidth}
        />
        <BloubEyesSvg
          eyes={resolvedEyes}
          cy={19.5}
          eyeInk={eyeInk}
          glintInk={glintInk}
          lightBody={lightBody}
        />
      </svg>
    );
  }
  if (variant === "squircle") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 40 40" width={size} height={size} aria-hidden>
        <path
          d="M16 5.5 L27 6.5 C32 7 35.5 11.5 35.5 17.5 L34.5 27 C34 32 29.5 35.5 23.5 35.5 L14 34.5 C8.5 34 5 29.5 5 23.5 L6 14.5 C6.5 9 10.5 5 16 5.5 Z"
          fill="currentColor"
          stroke={bodyStroke}
          strokeWidth={bodyStrokeWidth}
        />
        <BloubEyesSvg
          eyes={resolvedEyes}
          cy={18.5}
          eyeInk={eyeInk}
          glintInk={glintInk}
          lightBody={lightBody}
        />
      </svg>
    );
  }
  if (variant === "capsule") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 40 40" width={size} height={size} aria-hidden>
        <rect
          x="4.5"
          y="9.5"
          width="31"
          height="22"
          rx="11"
          fill="currentColor"
          stroke={bodyStroke}
          strokeWidth={bodyStrokeWidth}
        />
        <BloubEyesSvg
          eyes={resolvedEyes}
          cy={20.5}
          eyeInk={eyeInk}
          glintInk={glintInk}
          lightBody={lightBody}
        />
      </svg>
    );
  }
  if (variant === "orb") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 40 40" width={size} height={size} aria-hidden>
        <circle
          cx="20"
          cy="20.5"
          r="15"
          fill="currentColor"
          stroke={bodyStroke}
          strokeWidth={bodyStrokeWidth}
        />
        <BloubEyesSvg
          eyes={resolvedEyes}
          cy={20}
          eyeInk={eyeInk}
          glintInk={glintInk}
          lightBody={lightBody}
        />
      </svg>
    );
  }
  if (variant === "cat") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 40 40" width={size} height={size} aria-hidden>
        <path
          d="M9 15 L10 6.5 C10.3 5 12 4.6 13.1 5.6 L18 10.2 C19.3 10 20.7 10 22 10.2 L26.9 5.6 C28 4.6 29.7 5 30 6.5 L31 15 C33.8 17.5 35 20.6 34.8 24.2 C34.5 31 28.8 35.5 20 35.5 C11.2 35.5 5.5 31 5.2 24.2 C5 20.6 6.2 17.5 9 15 Z"
          fill="currentColor"
          stroke={bodyStroke}
          strokeWidth={bodyStrokeWidth}
        />
        <BloubEyesSvg
          eyes={resolvedEyes}
          cy={22.5}
          eyeInk={eyeInk}
          glintInk={glintInk}
          lightBody={lightBody}
        />
      </svg>
    );
  }
  if (variant === "bear") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 40 40" width={size} height={size} aria-hidden>
        <circle
          cx="10.4"
          cy="11.6"
          r="5.4"
          fill="currentColor"
          stroke={bodyStroke}
          strokeWidth={bodyStrokeWidth}
        />
        <circle
          cx="29.6"
          cy="11.6"
          r="5.4"
          fill="currentColor"
          stroke={bodyStroke}
          strokeWidth={bodyStrokeWidth}
        />
        <ellipse
          cx="20"
          cy="22.4"
          rx="14.2"
          ry="13"
          fill="currentColor"
          stroke={bodyStroke}
          strokeWidth={bodyStrokeWidth}
        />
        <BloubEyesSvg
          eyes={resolvedEyes}
          cy={22}
          eyeInk={eyeInk}
          glintInk={glintInk}
          lightBody={lightBody}
        />
      </svg>
    );
  }
  if (variant === "ghost") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 40 40" width={size} height={size} aria-hidden>
        <path
          d="M20 5 C28.2 5 34 11 34 19.5 L34 32.5 C34 34.4 31.8 35.2 30.5 33.9 L28 31.5 L25.2 34.2 C24.2 35.1 22.8 35.1 21.8 34.2 L20 32.5 L18.2 34.2 C17.2 35.1 15.8 35.1 14.8 34.2 L12 31.5 L9.5 33.9 C8.2 35.2 6 34.4 6 32.5 L6 19.5 C6 11 11.8 5 20 5 Z"
          fill="currentColor"
          stroke={bodyStroke}
          strokeWidth={bodyStrokeWidth}
        />
        <BloubEyesSvg
          eyes={resolvedEyes}
          cy={19}
          eyeInk={eyeInk}
          glintInk={glintInk}
          lightBody={lightBody}
        />
      </svg>
    );
  }
  if (variant === "bot") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 40 40" width={size} height={size} aria-hidden>
        <circle cx="20" cy="6.2" r="2.6" fill="currentColor" />
        <rect x="18.8" y="8" width="2.4" height="4.5" fill="currentColor" />
        <rect
          x="6"
          y="11.5"
          width="28"
          height="23"
          rx="8.5"
          fill="currentColor"
          stroke={bodyStroke}
          strokeWidth={bodyStrokeWidth}
        />
        <rect x="3.5" y="19" width="3" height="8" rx="1.5" fill="currentColor" />
        <rect x="33.5" y="19" width="3" height="8" rx="1.5" fill="currentColor" />
        <BloubEyesSvg
          eyes={resolvedEyes}
          cy={22.8}
          eyeInk={eyeInk}
          glintInk={glintInk}
          lightBody={lightBody}
        />
      </svg>
    );
  }
  if (variant === "star") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 40 40" width={size} height={size} aria-hidden>
        <path
          d="M20 4 C23.2 4 24.4 10.6 26.8 12.6 C29.2 14.6 36 14.2 36.8 17.3 C37.6 20.4 31.8 23.8 31 26.8 C30.2 29.8 32.8 35.4 30.2 37 C27.6 38.6 23 34.2 20 34.2 C17 34.2 12.4 38.6 9.8 37 C7.2 35.4 9.8 29.8 9 26.8 C8.2 23.8 2.4 20.4 3.2 17.3 C4 14.2 10.8 14.6 13.2 12.6 C15.6 10.6 16.8 4 20 4 Z"
          fill="currentColor"
          stroke={bodyStroke}
          strokeWidth={bodyStrokeWidth}
        />
        <BloubEyesSvg
          eyes={resolvedEyes}
          cy={21.5}
          eyeInk={eyeInk}
          glintInk={glintInk}
          lightBody={lightBody}
        />
      </svg>
    );
  }
  if (variant === "clover") {
    return (
      <svg className="mx-bloub-svg" viewBox="0 0 40 40" width={size} height={size} aria-hidden>
        <circle cx="14.2" cy="14.5" r="8.8" fill="currentColor" />
        <circle cx="25.8" cy="14.5" r="8.8" fill="currentColor" />
        <circle cx="14.2" cy="25.8" r="8.8" fill="currentColor" />
        <circle cx="25.8" cy="25.8" r="8.8" fill="currentColor" />
        <rect x="12" y="12" width="16" height="16" fill="currentColor" />
        <BloubEyesSvg
          eyes={resolvedEyes}
          cy={20.2}
          eyeInk={eyeInk}
          glintInk={glintInk}
          lightBody={lightBody}
        />
      </svg>
    );
  }
  return (
    <svg className="mx-bloub-svg" viewBox="0 0 40 40" width={size} height={size} aria-hidden>
      <rect
        x="6"
        y="7"
        width="28"
        height="26"
        rx="11"
        fill="currentColor"
        stroke={bodyStroke}
        strokeWidth={bodyStrokeWidth}
      />
      <BloubEyesSvg
        eyes={resolvedEyes}
        cy={19.5}
        eyeInk={eyeInk}
        glintInk={glintInk}
        lightBody={lightBody}
      />
    </svg>
  );
}

/** OpenBot Bloub avatar: soft organic silhouette with expressive eyes, zero rAF overhead. */
export const BotFace = memo(function BotFace(props: {
  readonly seed: string;
  readonly ink?: string | undefined;
  readonly shape?: string | undefined;
  readonly eyes?: BotAvatarEyes | undefined;
  readonly emoji?: string | undefined;
  readonly image?: string | undefined;
  readonly size?: number;
  readonly state?: BotState;
  readonly animate?: boolean | undefined;
}) {
  const { seed, size = 32, state = "idle", image, emoji, eyes } = props;
  const look = botLook(seed, props.ink, props.shape);
  if (image && image.trim() !== "") {
    return (
      <span
        className="mx-face-bot"
        data-state={state}
        style={{
          width: size,
          height: size,
          overflow: "hidden",
          borderRadius: "50%",
        }}
      >
        <img
          src={image}
          alt=""
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        />
      </span>
    );
  }
  if (emoji && emoji.trim() !== "") {
    return (
      <span
        className="mx-face-bot"
        data-state={state}
        style={{
          width: size,
          height: size,
          borderRadius: "50%",
          background: `color-mix(in srgb, ${look.ink} 24%, var(--mx-panel, #18181b))`,
          border: `1px solid color-mix(in srgb, ${look.ink} 50%, transparent)`,
          display: "grid",
          placeItems: "center",
          fontSize: Math.round(size * 0.54),
          lineHeight: 1,
        }}
      >
        {emoji.trim()}
      </span>
    );
  }
  return (
    <span
      className="mx-face-bot"
      data-state={state}
      style={{ width: size, height: size, color: look.ink }}
    >
      <BloubSvg variant={look.variant} eyes={eyes} ink={look.ink} size={size} />
    </span>
  );
});

/** An assistant's avatar. */
export function AssistantFace(props: {
  readonly assistant: MxAssistant | undefined;
  readonly size?: number;
  readonly working?: boolean | undefined;
  readonly ring?: boolean | undefined;
  readonly animate?: boolean | undefined;
}) {
  const { assistant, size = 32, working, ring, animate } = props;
  return (
    <span className="mx-face" data-ring={ring || undefined} style={{ width: size, height: size }}>
      <BotFace
        seed={assistant?.id ?? "unknown"}
        ink={assistant?.ink}
        shape={assistant?.avatarShape ?? assistant?.shape}
        eyes={assistant?.avatarEyes}
        emoji={assistant?.avatarEmoji}
        image={assistant?.avatarImage}
        size={size}
        state={working ? "working" : "idle"}
        animate={animate}
      />
    </span>
  );
}

/** The person. */
function MeFace(props: { readonly size?: number; readonly name: string }) {
  const { size = 32, name } = props;
  return (
    <span
      className="mx-face mx-face-me"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      {[...name][0]?.toUpperCase() ?? "我"}
    </span>
  );
}

export async function resizeAvatarFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("图片格式不支持"));
    el.src = dataUrl;
  });
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx === null) return dataUrl;
  const side = Math.min(img.width, img.height);
  const sx = (img.width - side) / 2;
  const sy = (img.height - side) / 2;
  ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
  const webp = canvas.toDataURL("image/webp", 0.88);
  return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.88);
}

export function isLobbyRoom(room: MxRoom | undefined): boolean {
  return (
    room !== undefined &&
    (room.id === "general" || room.id === "ch-hall" || room.title.trim() === "大厅")
  );
}

export function defaultChannelInk(room: MxRoom | undefined): string {
  const seed = room?.id || room?.title || "channel";
  return SEED_PALETTE[hashSeed(seed) % SEED_PALETTE.length]!;
}

function renderAssistantCluster(
  cluster: ReadonlyArray<MxAssistant>,
  size: number,
  totalCount?: number,
) {
  if (cluster.length === 1 && (totalCount ?? 1) <= 1) {
    const single = cluster[0]!;
    return (
      <span className="mx-face" style={{ width: size, height: size }} aria-hidden>
        <BotFace
          seed={single.id}
          ink={single.ink}
          shape={single.avatarShape ?? single.shape}
          eyes={single.avatarEyes}
          emoji={single.avatarEmoji}
          image={single.avatarImage}
          size={size}
        />
      </span>
    );
  }

  const effectiveTotal = Math.max(totalCount ?? cluster.length, cluster.length);
  const overflow = effectiveTotal > 4 ? effectiveTotal - 3 : 0;
  const visible = overflow > 0 ? cluster.slice(0, 3) : cluster.slice(0, 4);
  const isLarge = size >= 44;
  const borderWidth = isLarge ? 2 : 1.5;

  let discSize: number;
  let slots: ReadonlyArray<{
    readonly left?: number;
    readonly right?: number;
    readonly top?: number;
    readonly bottom?: number;
    readonly zIndex: number;
  }>;

  if (visible.length === 2 && overflow === 0) {
    discSize = Math.max(12, Math.round(size * 0.64));
    const top = Math.round((size - discSize) / 2);
    slots = [
      { left: 0, top, zIndex: 2 },
      { right: 0, top, zIndex: 1 },
    ];
  } else if (visible.length === 3 && overflow === 0) {
    discSize = Math.max(11, Math.round(size * 0.54));
    slots = [
      { left: Math.round((size - discSize) / 2), top: 0, zIndex: 3 },
      { left: 0, bottom: 0, zIndex: 2 },
      { right: 0, bottom: 0, zIndex: 1 },
    ];
  } else {
    discSize = Math.max(11, Math.round(size * 0.5));
    const inset = size >= 40 ? 2 : 1;
    slots = [
      { left: inset, top: inset, zIndex: 4 },
      { right: inset, top: inset, zIndex: 3 },
      { left: inset, bottom: inset, zIndex: 2 },
      { right: inset, bottom: inset, zIndex: 1 },
    ];
  }

  const innerBox = Math.max(8, discSize - borderWidth * 2);
  const innerSize = Math.max(8, Math.round(innerBox * 0.86));
  const moreLabel = overflow > 99 ? "99+" : `+${overflow}`;
  const moreFontSize = Math.max(7, Math.round(innerBox * (moreLabel.length >= 3 ? 0.36 : 0.48)));

  return (
    <span
      className="mx-face mx-avatar-cluster"
      data-count={
        visible.length === 2 && overflow === 0
          ? "2"
          : visible.length === 3 && overflow === 0
            ? "3"
            : "4"
      }
      data-size={isLarge ? "lg" : undefined}
      style={{ width: size, height: size }}
      aria-hidden
    >
      {visible.map((assistant, index) => {
        const slot = slots[index]!;
        return (
          <span
            key={assistant.id}
            className="mx-avatar-disc"
            style={{
              width: discSize,
              height: discSize,
              borderWidth,
              left: slot.left,
              right: slot.right,
              top: slot.top,
              bottom: slot.bottom,
              zIndex: slot.zIndex,
            }}
          >
            <span className="mx-avatar-disc-inner" style={{ width: innerSize, height: innerSize }}>
              <BotFace
                seed={assistant.id}
                ink={assistant.ink}
                shape={assistant.avatarShape ?? assistant.shape}
                eyes={assistant.avatarEyes}
                emoji={assistant.avatarEmoji}
                image={assistant.avatarImage}
                size={innerSize}
              />
            </span>
          </span>
        );
      })}
      {overflow > 0 && (
        <span
          className="mx-avatar-disc mx-avatar-disc-more"
          style={{
            width: discSize,
            height: discSize,
            borderWidth,
            fontSize: moreFontSize,
            left: slots[3]!.left,
            right: slots[3]!.right,
            top: slots[3]!.top,
            bottom: slots[3]!.bottom,
            zIndex: slots[3]!.zIndex,
          }}
        >
          {moreLabel}
        </span>
      )}
    </span>
  );
}

/** A channel avatar (custom cluster/text/emoji/image, or default by room kind). */
export function RoomFace(props: {
  readonly size?: number;
  readonly room?: MxRoom | undefined;
  readonly assistants?: ReadonlyArray<MxAssistant> | undefined;
}) {
  const { size = 32, room, assistants } = props;
  const avatar: BotChannelAvatar | undefined = room?.avatar;

  if (avatar?.kind === "image" && avatar.image.trim() !== "") {
    return (
      <span
        className="mx-face"
        style={{
          width: size,
          height: size,
          overflow: "hidden",
          borderRadius: "50%",
        }}
      >
        <img
          src={avatar.image}
          alt=""
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        />
      </span>
    );
  }

  if (avatar?.kind === "emoji" && avatar.emoji.trim() !== "") {
    const ink = avatar.ink?.trim() || defaultChannelInk(room);
    return (
      <span
        className="mx-face"
        style={{
          width: size,
          height: size,
          borderRadius: "50%",
          background: `color-mix(in srgb, ${ink} 24%, var(--mx-panel, #18181b))`,
          border: `1px solid color-mix(in srgb, ${ink} 50%, transparent)`,
          display: "grid",
          placeItems: "center",
          fontSize: Math.round(size * 0.54),
          lineHeight: 1,
        }}
      >
        {avatar.emoji.trim()}
      </span>
    );
  }

  if (avatar?.kind === "cluster" && room !== undefined && assistants && assistants.length > 0) {
    const memberAssistants = room.members
      .filter((id) => id !== "me")
      .map((id) => assistants.find((a) => a.id === id))
      .filter((a): a is MxAssistant => a !== undefined);
    const pool = memberAssistants.length > 0 ? memberAssistants : assistants;
    if (pool.length > 0) {
      return renderAssistantCluster(pool, size, pool.length);
    }
  }

  if (avatar?.kind === "text" && room !== undefined) {
    const rawLabel = avatar.text?.trim() ?? "";
    const fallbackChar = [...room.title.trim()][0]?.toUpperCase() ?? "#";
    const label = rawLabel !== "" ? [...rawLabel].slice(0, 2).join("") : fallbackChar;
    const isMultiChar = [...label].length > 1;
    const customInk = avatar.ink?.trim();
    const tone = CHANNEL_TONES[hashSeed(room.id || room.title) % CHANNEL_TONES.length]!;
    return (
      <span
        className="mx-face mx-channel-glyph"
        data-tone={customInk ? undefined : tone}
        data-multi={isMultiChar || undefined}
        style={{
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.28),
          fontSize: Math.round(size * (isMultiChar ? 0.34 : 0.44)),
          ...(customInk
            ? {
                background: `linear-gradient(145deg, color-mix(in srgb, ${customInk} 90%, #ffffff), color-mix(in srgb, ${customInk} 72%, #000000))`,
                ...(isVeryLightHex(customInk) ? { color: "#18181b" } : {}),
              }
            : {}),
        }}
      >
        {label}
      </span>
    );
  }

  const isLobby = isLobbyRoom(room);

  if (isLobby && room !== undefined && assistants && assistants.length > 0) {
    const memberAssistants = room.members
      .filter((id) => id !== "me")
      .map((id) => assistants.find((a) => a.id === id))
      .filter((a): a is MxAssistant => a !== undefined);
    const pool = memberAssistants.length >= 2 ? memberAssistants : assistants;
    if (pool.length > 0) {
      return renderAssistantCluster(pool, size, pool.length);
    }
  }

  if (room !== undefined && room.title.trim() !== "") {
    const firstChar = [...room.title.trim()][0]?.toUpperCase() ?? "#";
    const tone = CHANNEL_TONES[hashSeed(room.id || room.title) % CHANNEL_TONES.length]!;
    return (
      <span
        className="mx-face mx-channel-glyph"
        data-tone={tone}
        style={{
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.28),
          fontSize: Math.round(size * 0.44),
        }}
      >
        {firstChar}
      </span>
    );
  }

  return (
    <span
      className="mx-face mx-face-tile"
      style={{ width: size, height: size, borderRadius: size * 0.28 }}
    >
      <HashIcon style={{ width: size * 0.5, height: size * 0.5 }} strokeWidth={2.4} />
    </span>
  );
}

/** Dedicated neutral topic avatar, visually separate from assistant and channel identities. */
export function TopicFace(props: {
  readonly size?: number;
  readonly settled?: boolean | undefined;
}) {
  return (
    <span
      className="mx-face mx-topic-face mx-topic-face-neutral"
      data-settled={props.settled || undefined}
      style={{ width: props.size ?? 36, height: props.size ?? 36 }}
      aria-hidden
    >
      <svg
        viewBox="0 0 16 16"
        width="15"
        height="15"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      >
        <path d="M3 4.75h10M5.25 8h7.75M7.5 11.25h5.5" />
      </svg>
    </span>
  );
}

/** Circular mini source avatar badge overlaid on the bottom-right corner of a topic avatar. */
export function TopicChannelBadge(props: {
  readonly room: MxRoom;
  readonly assistants?: ReadonlyArray<MxAssistant> | undefined;
  readonly assistant?: MxAssistant | undefined;
  readonly settled?: boolean | undefined;
}) {
  const { room, assistants, assistant, settled } = props;
  const isDm = room.kind === "dm";
  const ariaLabel = isDm ? `来自对话：${room.title}` : `来自频道：${room.title}`;
  const resolvedAssistant = isDm
    ? (assistant ?? assistants?.find((a) => a.id === room.assistantId))
    : undefined;
  const isCluster =
    !isDm &&
    (room.avatar?.kind === "cluster" || isLobbyRoom(room)) &&
    assistants !== undefined &&
    assistants.length > 0;
  const dataKind = isDm ? "dm" : isCluster ? "cluster" : room.avatar?.kind;
  const innerSize = 16;

  return (
    <span
      className="mx-topic-channel-badge"
      data-kind={dataKind}
      data-settled={settled || undefined}
      aria-label={ariaLabel}
    >
      {isDm ? (
        <AssistantFace assistant={resolvedAssistant} size={innerSize} />
      ) : (
        <RoomFace size={innerSize} room={room} assistants={assistants} />
      )}
    </span>
  );
}

/** Whoever said it. */
export function IdentityFace(props: {
  readonly id: string;
  readonly size?: number;
  readonly assistants: ReadonlyArray<MxAssistant>;
  readonly userName: string;
  readonly working?: boolean | undefined;
  readonly ring?: boolean | undefined;
}) {
  const { id, size = 32, assistants, userName } = props;
  if (id === "me") return <MeFace size={size} name={userName} />;
  return (
    <AssistantFace
      assistant={assistants.find((assistant) => assistant.id === id)}
      size={size}
      working={props.working}
      ring={props.ring}
    />
  );
}
