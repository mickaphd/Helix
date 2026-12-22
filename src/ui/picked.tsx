// What is picked by hand, drawn the same everywhere (a graph's drawings, a figure's graphs),
// in SVG, in the accent color of the group holding it: a dashed box around it and round
// handles. `scale`: what one px of the screen is where they are drawn (1 / the zoom).
import type * as React from "react";

/** The corners of a box, each by its direction from its center. */
export const CORNERS = [
  { x: -1, y: -1 },
  { x: 1, y: -1 },
  { x: -1, y: 1 },
  { x: 1, y: 1 },
] as const;
export type Corner = (typeof CORNERS)[number];

/** A dashed box from `x0, y0` to `x1, y1`, its handles' centers on its corners. */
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
    x={x0}
    y={y0}
    width={x1 - x0}
    height={y1 - y0}
    fill="none"
    stroke="currentColor"
    strokeWidth={scale}
    strokeDasharray={`${4 * scale} ${3 * scale}`}
  />
);

/** The lines of a page (or plot) `width` by `height` px that what is moved lines up on. */
export const GuideLines = ({
  at,
  width,
  height,
  scale = 1,
}: {
  at: { x?: number; y?: number };
  width: number;
  height: number;
  scale?: number;
}) => (
  <g stroke="currentColor" strokeWidth={scale}>
    {at.x !== undefined && <line x1={at.x} x2={at.x} y2={height} />}
    {at.y !== undefined && <line y1={at.y} y2={at.y} x2={width} />}
  </g>
);

/** The double arrow over a handle dragged along `dx, dy` (y down): a corner's is diagonal (its
 *  signs alone given), a line's end's the nearest to the line. */
export function resizeCursor(dx: number, dy: number): string {
  if (Math.abs(dy) < 0.4 * Math.abs(dx)) return "ew-resize";
  if (Math.abs(dx) < 0.4 * Math.abs(dy)) return "ns-resize";
  return dx > 0 === dy > 0 ? "nwse-resize" : "nesw-resize";
}

/** A round handle at `x, y`. */
export const HandleDot = ({
  x,
  y,
  scale = 1,
  ...props
}: { x: number; y: number; scale?: number } & React.SVGProps<SVGCircleElement>) => (
  <circle cx={x} cy={y} r={4.5 * scale} fill="white" stroke="currentColor" strokeWidth={1.5 * scale} {...props} />
);
