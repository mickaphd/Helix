// What is picked by hand, drawn the same everywhere (a graph's drawings, a figure's graphs),
// in SVG, in the accent color of the group holding it: a dashed box around it and round
// handles. `scale`: what one px of the screen is where they are drawn (1 / the zoom).
import type * as React from "react";

/** A dashed box 3 px around `x0, y0` to `x1, y1`. */
export const PickedBox = ({
  x0,
  y0,
  x1,
  y1,
  scale = 1,
}: {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  scale?: number;
}) => (
  <rect
    x={x0 - 3 * scale}
    y={y0 - 3 * scale}
    width={x1 - x0 + 6 * scale}
    height={y1 - y0 + 6 * scale}
    fill="none"
    stroke="currentColor"
    strokeWidth={scale}
    strokeDasharray={`${4 * scale} ${3 * scale}`}
  />
);

/** A round handle at `x, y`. */
export const HandleDot = ({
  x,
  y,
  scale = 1,
  ...props
}: { x: number; y: number; scale?: number } & React.SVGProps<SVGCircleElement>) => (
  <circle cx={x} cy={y} r={4.5 * scale} fill="white" stroke="currentColor" strokeWidth={1.5 * scale} {...props} />
);
