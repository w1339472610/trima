import type { ColorValue } from "react-native";
import { useGT } from "gt-react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function T3Wordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  const gt = useGT();
  const aspectRatio = 76 / 68;
  return (
    <Svg
      accessibilityLabel={gt`Trima`}
      height={props.height}
      width={props.height * aspectRatio}
      viewBox="26 30 76 68"
    >
      <ThemedPath
        fillRule="evenodd"
        clipRule="evenodd"
        d="M61.42 30C74.06 30 82.34 36.1 84.08 45.69C84.52 47.87 85.83 48.74 88.44 49.62C95.85 51.79 100.21 56.59 99.34 63.56C98.69 68.36 95.42 71.41 90.62 72.72C97.16 74.9 100.65 79.69 99.34 86.67C98.03 94.51 88.88 98 72.75 98C51.39 98 39.62 92.33 38.31 77.08C37.88 72.28 36.57 70.54 33.96 69.23C29.16 67.05 27.42 62.69 28.29 57.46C29.16 52.23 33.52 49.18 38.31 48.31C41.37 47.87 42.67 46.13 43.55 43.08C45.73 34.79 51.83 30 61.42 30ZM49.65 55.72A3.92 3.92 0 0 1 53.58 59.64V66.18A3.92 3.92 0 0 1 49.65 70.1A3.92 3.92 0 0 1 45.73 66.18V59.64A3.92 3.92 0 0 1 49.65 55.72ZM64.69 55.72A4.14 4.14 0 0 1 68.83 59.86V66.4A4.14 4.14 0 0 1 64.69 70.54A4.14 4.14 0 0 1 60.55 66.4V59.86A4.14 4.14 0 0 1 64.69 55.72Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
    </Svg>
  );
}
