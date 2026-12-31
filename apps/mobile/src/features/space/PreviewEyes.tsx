import { createContext, useContext, useEffect, type ReactNode } from "react";
import Animated, {
  cancelAnimation,
  interpolate,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  Easing,
} from "react-native-reanimated";
import { G } from "react-native-svg";

export const AvatarMotion = createContext(false);
const AnimatedGroup = Animated.createAnimatedComponent(G);
type EyeProps = { readonly children: ReactNode; readonly distance: number; readonly cy: number };
export function PreviewEyes(props: EyeProps) {
  const enabled = useContext(AvatarMotion);
  return enabled ? <MovingEyes {...props} /> : <>{props.children}</>;
}
function MovingEyes({ children, distance, cy }: EyeProps) {
  const reduced = useReducedMotion();
  const phase = useSharedValue(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Start and cancel the native animation with the focused preview.
  useEffect(() => {
    if (reduced) return;
    phase.value = withRepeat(withTiming(100, { duration: 5600, easing: Easing.linear }), -1);
    return () => cancelAnimation(phase);
  }, [phase, reduced]);
  const animatedProps = useAnimatedProps(
    () => {
      const x = interpolate(
        phase.value,
        [0, 12, 16, 33, 37, 51, 55, 71, 75, 100],
        [0, 0, distance, distance, 0, 0, -distance, -distance, 0, 0],
      );
      const scale = interpolate(
        phase.value,
        [0, 29, 31, 33, 84, 86, 88, 100],
        [1, 1, 0.09, 1, 1, 0.09, 1, 1],
      );
      return {
        transform: [1, 0, 0, scale, x, cy * (1 - scale)] as [
          number,
          number,
          number,
          number,
          number,
          number,
        ],
      };
    },
    undefined,
    (props) => {
      "worklet";
      // Native SVG groups accept the six affine coefficients through matrix.
      props.matrix = props.transform;
      delete props.transform;
    },
  );
  return reduced ? (
    <>{children}</>
  ) : (
    <AnimatedGroup animatedProps={animatedProps}>{children}</AnimatedGroup>
  );
}
