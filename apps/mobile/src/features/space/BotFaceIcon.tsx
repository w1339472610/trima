import { PreviewEyes } from "./PreviewEyes";
import type { BotAvatarEyes, BotAvatarShape } from "@t3tools/contracts";
import { Image } from "expo-image";
import { useId } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from "react-native-svg";

import { AppText as Text } from "../../components/ui/AppText";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { isDarkHex, MobileStyledBotAvatarSvg, mobileStyleGroupOf } from "./BotAvatarStyles";
import { channelTone, resolveBotLook } from "./botLook";
import type { SpaceGroupFace, SpaceRoomAvatar } from "./spaceModel";

/** Where the eyes sit in the 40×40 view box, per classic silhouette. */
const EYE_CY: Readonly<Partial<Record<BotAvatarShape, number>>> = {
  trima: 19.6,
  blob: 19.5,
  squircle: 18.5,
  capsule: 20.5,
  orb: 20,
  pillow: 19.5,
  cat: 22.5,
  bear: 22,
  ghost: 19,
  bot: 22.8,
  star: 21.5,
  clover: 20.2,
};

type Rgb = readonly [number, number, number];

/** The silhouettes of the desktop BloubSvg, so an assistant reads the same on both. */
function BloubBody(props: { readonly variant: BotAvatarShape; readonly fill: string }) {
  const fill = props.fill;
  switch (props.variant) {
    case "trima":
      return (
        <Path
          d="M18.82 4.5C24.59 4.5 28.36 7.28 29.16 11.65C29.35 12.65 29.95 13.04 31.14 13.44C34.52 14.44 36.51 16.62 36.11 19.8C35.81 21.99 34.32 23.38 32.14 23.97C35.12 24.97 36.71 27.15 36.11 30.33C35.51 33.91 31.34 35.5 23.99 35.5C14.25 35.5 8.89 32.92 8.29 25.96C8.09 23.78 7.5 22.98 6.3 22.38C4.12 21.39 3.32 19.4 3.72 17.02C4.12 14.63 6.1 13.24 8.29 12.85C9.68 12.65 10.28 11.85 10.68 10.46C11.67 6.69 14.45 4.5 18.82 4.5Z"
          fill={fill}
        />
      );
    case "blob":
      return (
        <Path
          d="M20 4.5 C27.5 4.5 34.5 9 35.5 17 C36.5 25 32 34.5 22 35.5 C12 36.5 5 29 5 20.5 C5 12 11.5 4.5 20 4.5 Z"
          fill={fill}
        />
      );
    case "squircle":
      return (
        <Path
          d="M16 5.5 L27 6.5 C32 7 35.5 11.5 35.5 17.5 L34.5 27 C34 32 29.5 35.5 23.5 35.5 L14 34.5 C8.5 34 5 29.5 5 23.5 L6 14.5 C6.5 9 10.5 5 16 5.5 Z"
          fill={fill}
        />
      );
    case "capsule":
      return <Rect x={4.5} y={9.5} width={31} height={22} rx={11} fill={fill} />;
    case "orb":
      return <Circle cx={20} cy={20.5} r={15} fill={fill} />;
    case "cat":
      return (
        <Path
          d="M9 15 L10 6.5 C10.3 5 12 4.6 13.1 5.6 L18 10.2 C19.3 10 20.7 10 22 10.2 L26.9 5.6 C28 4.6 29.7 5 30 6.5 L31 15 C33.8 17.5 35 20.6 34.8 24.2 C34.5 31 28.8 35.5 20 35.5 C11.2 35.5 5.5 31 5.2 24.2 C5 20.6 6.2 17.5 9 15 Z"
          fill={fill}
        />
      );
    case "bear":
      return (
        <G fill={fill}>
          <Circle cx={10.4} cy={11.6} r={5.4} />
          <Circle cx={29.6} cy={11.6} r={5.4} />
          <Ellipse cx={20} cy={22.4} rx={14.2} ry={13} />
        </G>
      );
    case "ghost":
      return (
        <Path
          d="M20 5 C28.2 5 34 11 34 19.5 L34 32.5 C34 34.4 31.8 35.2 30.5 33.9 L28 31.5 L25.2 34.2 C24.2 35.1 22.8 35.1 21.8 34.2 L20 32.5 L18.2 34.2 C17.2 35.1 15.8 35.1 14.8 34.2 L12 31.5 L9.5 33.9 C8.2 35.2 6 34.4 6 32.5 L6 19.5 C6 11 11.8 5 20 5 Z"
          fill={fill}
        />
      );
    case "bot":
      return (
        <G fill={fill}>
          <Circle cx={20} cy={6.2} r={2.6} />
          <Rect x={18.8} y={8} width={2.4} height={4.5} />
          <Rect x={6} y={11.5} width={28} height={23} rx={8.5} />
          <Rect x={3.5} y={19} width={3} height={8} rx={1.5} />
          <Rect x={33.5} y={19} width={3} height={8} rx={1.5} />
        </G>
      );
    case "star":
      return (
        <Path
          d="M20 4 C23.2 4 24.4 10.6 26.8 12.6 C29.2 14.6 36 14.2 36.8 17.3 C37.6 20.4 31.8 23.8 31 26.8 C30.2 29.8 32.8 35.4 30.2 37 C27.6 38.6 23 34.2 20 34.2 C17 34.2 12.4 38.6 9.8 37 C7.2 35.4 9.8 29.8 9 26.8 C8.2 23.8 2.4 20.4 3.2 17.3 C4 14.2 10.8 14.6 13.2 12.6 C15.6 10.6 16.8 4 20 4 Z"
          fill={fill}
        />
      );
    case "clover":
      return (
        <G fill={fill}>
          <Circle cx={14.2} cy={14.5} r={8.8} />
          <Circle cx={25.8} cy={14.5} r={8.8} />
          <Circle cx={14.2} cy={25.8} r={8.8} />
          <Circle cx={25.8} cy={25.8} r={8.8} />
          <Rect x={12} y={12} width={16} height={16} />
        </G>
      );
    default:
      return <Rect x={6} y={7} width={28} height={26} rx={11} fill={fill} />;
  }
}

/** Eyes are holes: they take the colour behind the face, as on desktop. */
function BloubEyes(props: Parameters<typeof BloubEyesArt>[0]) {
  return (
    <PreviewEyes cy={props.cy} distance={1.2}>
      <BloubEyesArt {...props} />
    </PreviewEyes>
  );
}

function BloubEyesArt(props: {
  readonly eyes: BotAvatarEyes;
  readonly cy: number;
  readonly ink: string;
  readonly glintInk: string;
}) {
  const { eyes, cy, ink, glintInk } = props;
  if (eyes === "trima") {
    return (
      <G fill={ink}>
        <Rect x={14.78} y={cy - 3.38} width={3.58} height={6.56} rx={1.79} />
        <Rect x={21.54} y={cy - 3.38} width={3.78} height={6.76} rx={1.89} />
      </G>
    );
  }
  if (eyes === "glossy") {
    return (
      <G>
        <Ellipse cx={15.9} cy={cy} rx={2.55} ry={3.2} fill={ink} />
        <Ellipse cx={24.1} cy={cy} rx={2.55} ry={3.2} fill={ink} />
        <Circle cx={15.1} cy={cy - 1.1} r={1.05} fill={glintInk} />
        <Circle cx={23.3} cy={cy - 1.1} r={1.05} fill={glintInk} />
        <Circle cx={16.9} cy={cy + 1.1} r={0.52} fill={glintInk} />
        <Circle cx={25.1} cy={cy + 1.1} r={0.52} fill={glintInk} />
      </G>
    );
  }
  if (eyes === "happy") {
    return (
      <G fill="none" stroke={ink} strokeWidth={2.3} strokeLinecap="round">
        <Path d={`M12.4 ${cy + 1.1} Q15.0 ${cy - 3.0} 17.6 ${cy + 1.1}`} />
        <Path d={`M22.4 ${cy + 1.1} Q25.0 ${cy - 3.0} 27.6 ${cy + 1.1}`} />
      </G>
    );
  }
  if (eyes === "calm") {
    return (
      <G fill="none" stroke={ink} strokeWidth={2.3} strokeLinecap="round">
        <Path d={`M12.4 ${cy - 0.8} Q15.0 ${cy + 3.0} 17.6 ${cy - 0.8}`} />
        <Path d={`M22.4 ${cy - 0.8} Q25.0 ${cy + 3.0} 27.6 ${cy - 0.8}`} />
      </G>
    );
  }
  if (eyes === "side") {
    return (
      <G>
        <Path
          d={`M12.9 ${cy - 1.3} H19.1 V${cy + 0.3} A3.1 2.7 0 0 1 12.9 ${cy + 0.3} Z`}
          fill={ink}
        />
        <Path
          d={`M20.9 ${cy - 1.3} H27.1 V${cy + 0.3} A3.1 2.7 0 0 1 20.9 ${cy + 0.3} Z`}
          fill={ink}
        />
        <Circle cx={17.2} cy={cy + 0.3} r={0.85} fill={glintInk} />
        <Circle cx={25.2} cy={cy + 0.3} r={0.85} fill={glintInk} />
      </G>
    );
  }
  if (eyes === "starry") {
    return (
      <G fill={ink}>
        <Path
          d={`M16 ${cy - 3.4} L16.95 ${cy - 0.95} L19.4 ${cy} L16.95 ${cy + 0.95} L16 ${cy + 3.4} L15.05 ${cy + 0.95} L12.6 ${cy} L15.05 ${cy - 0.95} Z`}
        />
        <Path
          d={`M24 ${cy - 3.4} L24.95 ${cy - 0.95} L27.4 ${cy} L24.95 ${cy + 0.95} L24 ${cy + 3.4} L23.05 ${cy + 0.95} L20.6 ${cy} L23.05 ${cy - 0.95} Z`}
        />
      </G>
    );
  }
  if (eyes === "cool") {
    return (
      <G fill={ink}>
        <Rect x={11.4} y={cy - 2.7} width={7.4} height={5.4} rx={2} />
        <Rect x={21.2} y={cy - 2.7} width={7.4} height={5.4} rx={2} />
        <Rect x={18.4} y={cy - 1} width={3.2} height={1.6} rx={0.8} />
      </G>
    );
  }
  if (eyes === "wink") {
    return (
      <G>
        <Path
          d={`M12.5 ${cy + 0.9} Q15.2 ${cy - 2.9} 17.9 ${cy + 0.9}`}
          fill="none"
          stroke={ink}
          strokeWidth={2.35}
          strokeLinecap="round"
        />
        <Rect x={21.9} y={cy - 3.2} width={3.5} height={6.4} rx={1.75} fill={ink} />
      </G>
    );
  }
  if (eyes === "sleepy") {
    return (
      <G fill={ink}>
        <Rect x={12.9} y={cy - 1.15} width={5.8} height={2.6} rx={1.3} />
        <Rect x={21.3} y={cy - 1.15} width={5.8} height={2.6} rx={1.3} />
      </G>
    );
  }
  if (eyes === "googly") {
    return (
      <G>
        <Circle cx={15.4} cy={cy} r={3.7} fill="#ffffff" />
        <Circle cx={24.6} cy={cy} r={3.7} fill="#ffffff" />
        <Circle cx={16.4} cy={cy} r={1.75} fill="#14121c" />
        <Circle cx={25.6} cy={cy} r={1.75} fill="#14121c" />
      </G>
    );
  }
  if (eyes === "bigsmall") {
    return (
      <G>
        <Circle cx={15.2} cy={cy} r={4.05} fill="#ffffff" />
        <Circle cx={16.1} cy={cy} r={1.85} fill="#14121c" />
        <Circle cx={24.8} cy={cy + 0.35} r={2.9} fill="#ffffff" />
        <Circle cx={25.4} cy={cy + 0.35} r={1.4} fill="#14121c" />
      </G>
    );
  }
  return (
    <G fill={ink}>
      <Ellipse cx={16.4} cy={cy} rx={1.65} ry={2.45} />
      <Ellipse cx={23.6} cy={cy} rx={1.65} ry={2.45} />
    </G>
  );
}

/** `#rrggbb` only, which is every ink the palette hands out; anything else tints nothing. */
function rgb(color: string): Rgb | null {
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) return null;
  const value = Number.parseInt(color.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function rgba(color: Rgb, alpha: number): string {
  return `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;
}

/** `color`, with `share` of it kept and the rest of `other`. */
function mix(color: Rgb, other: Rgb, share: number): Rgb {
  return [
    Math.round(color[0] * share + other[0] * (1 - share)),
    Math.round(color[1] * share + other[1] * (1 - share)),
    Math.round(color[2] * share + other[2] * (1 - share)),
  ];
}

function tileRadius(size: number): number {
  return Math.round(size * 0.28);
}

function AvatarImage(props: { readonly image: string; readonly size: number }) {
  return (
    <Image
      source={{ uri: props.image }}
      contentFit="cover"
      style={{ width: props.size, height: props.size, borderRadius: props.size * 0.28 }}
    />
  );
}

/** A custom emoji avatar: the emoji on a tile tinted with its ink. */
function EmojiTile(props: { readonly emoji: string; readonly ink: string; readonly size: number }) {
  const { colors } = useControlTheme();
  const ink = rgb(props.ink);
  return (
    <View
      className="items-center justify-center overflow-hidden border"
      style={{
        width: props.size,
        height: props.size,
        borderRadius: tileRadius(props.size),
        backgroundColor: colors["--color-grouped-card"],
        borderColor: ink ? rgba(ink, 0.5) : undefined,
      }}
    >
      <View
        className="absolute inset-0"
        style={{ backgroundColor: ink ? rgba(ink, 0.24) : undefined }}
      />
      <Text style={{ fontSize: Math.round(props.size * 0.54), lineHeight: props.size }}>
        {props.emoji}
      </Text>
    </View>
  );
}

/** The top-left corner of each member when one to four faces share a square. */
function clusterSlots(span: number, count: number): ReadonlyArray<readonly [number, number]> {
  const middle = Math.round(span / 2);
  switch (count) {
    case 2:
      return [
        [0, 0],
        [span, span],
      ];
    case 3:
      return [
        [0, 0],
        [span, 0],
        [middle, span],
      ];
    default:
      return [
        [0, 0],
        [span, 0],
        [0, span],
        [span, span],
      ];
  }
}

function FaceCluster(props: { readonly faces: readonly SpaceGroupFace[]; readonly size: number }) {
  const member = Math.max(10, Math.floor((props.size - 2) / 2));
  const slots = clusterSlots(props.size - member, props.faces.length);
  return (
    <View style={{ width: props.size, height: props.size }}>
      {props.faces.map((face, index) => (
        <View
          key={face.id}
          style={{ position: "absolute", left: slots[index]?.[0], top: slots[index]?.[1] }}
        >
          <SpaceFace face={face} size={member} />
        </View>
      ))}
    </View>
  );
}

/** A channel that shows a letter instead of faces: its first letter or a short custom label. */
function GlyphTile(props: {
  readonly label: string;
  readonly ink: string | null;
  readonly toneKey: string;
  readonly size: number;
}) {
  const gradientId = `glyph${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const ink = props.ink ? rgb(props.ink) : null;
  const [from, to] = ink
    ? [rgba(mix(ink, [255, 255, 255], 0.9), 1), rgba(mix(ink, [0, 0, 0], 0.72), 1)]
    : channelTone(props.toneKey);
  const multiChar = [...props.label].length > 1;
  const radius = tileRadius(props.size);
  return (
    <View
      className="items-center justify-center overflow-hidden"
      style={{ width: props.size, height: props.size, borderRadius: radius }}
    >
      <Svg width={props.size} height={props.size} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={from} />
            <Stop offset="1" stopColor={to} />
          </LinearGradient>
        </Defs>
        <Rect width={props.size} height={props.size} rx={radius} fill={`url(#${gradientId})`} />
      </Svg>
      <Text
        className={multiChar ? "font-t3-bold" : "font-t3-semibold"}
        style={{
          color: "#ffffff",
          fontSize: Math.round(props.size * (multiChar ? 0.34 : 0.44)),
          lineHeight: Math.round(props.size * 0.5),
        }}
      >
        {props.label}
      </Text>
    </View>
  );
}

function SpaceFace(props: { readonly face: SpaceGroupFace; readonly size: number }) {
  const { face, size } = props;
  const look = resolveBotLook(face.id, face.avatarInk, face.avatarShape);
  const resolvedEyes: BotAvatarEyes =
    face.avatarEyes ?? (look.variant === "trima" ? "trima" : "dots");
  if (face.avatarImage?.trim()) return <AvatarImage image={face.avatarImage} size={size} />;
  if (face.avatarEmoji?.trim()) {
    return <EmojiTile emoji={face.avatarEmoji} ink={look.ink} size={size} />;
  }
  if (mobileStyleGroupOf(look.variant) !== "classic") {
    return (
      <MobileStyledBotAvatarSvg
        variant={look.variant}
        eyes={resolvedEyes}
        ink={look.ink}
        size={size}
      />
    );
  }
  const dark = isDarkHex(look.ink);
  const eyeInk = dark ? "#f4f4f5" : "#14121c";
  const glintInk = dark ? "#14121c" : "#ffffff";
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40" fill="none">
      <BloubBody variant={look.variant} fill={look.ink} />
      <G transform={look.variant === "trima" ? "translate(-3.12, 0)" : undefined}>
        <BloubEyes
          eyes={resolvedEyes}
          cy={EYE_CY[look.variant] ?? 19.5}
          ink={eyeInk}
          glintInk={glintInk}
        />
      </G>
    </Svg>
  );
}

/** One assistant's face, for message rows and anywhere the speaker is already known. */
export function BotFaceIcon(props: {
  readonly image?: string | null;
  readonly emoji?: string | null;
  readonly seed?: string | null;
  readonly shape?: BotAvatarShape | null;
  readonly color?: string | null;
  readonly eyes?: BotAvatarEyes | null;
  readonly size?: number;
}) {
  return (
    <SpaceFace
      face={{
        id: props.seed ?? "trima",
        avatarShape: props.shape ?? null,
        avatarInk: props.color ?? null,
        avatarEyes: props.eyes ?? null,
        avatarImage: props.image ?? null,
        avatarEmoji: props.emoji ?? null,
      }}
      size={props.size ?? 32}
    />
  );
}

export function SpaceRoomAvatarView(props: {
  readonly avatar: SpaceRoomAvatar;
  readonly size: number;
}) {
  const { avatar, size } = props;
  switch (avatar.kind) {
    case "face":
      return <SpaceFace face={avatar.face} size={size} />;
    case "cluster":
      return <FaceCluster faces={avatar.faces} size={size} />;
    case "image":
      return <AvatarImage image={avatar.image} size={size} />;
    case "emoji":
      return <EmojiTile emoji={avatar.emoji} ink={avatar.ink} size={size} />;
    case "glyph":
      return (
        <GlyphTile label={avatar.label} ink={avatar.ink} toneKey={avatar.toneKey} size={size} />
      );
    default:
      return (
        <View
          className="items-center justify-center border border-border bg-grouped-card"
          style={{ width: size, height: size, borderRadius: tileRadius(size) }}
        >
          <SpaceChannelIcon size={Math.round(size * 0.5)} />
        </View>
      );
  }
}

function SpaceChannelIcon(props: { readonly size?: number }) {
  const { colors } = useControlTheme();
  const size = props.size ?? 16;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 9H20M4 15H20M10 3L8 21M16 3L14 21"
        stroke={colors["--color-foreground"]}
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
