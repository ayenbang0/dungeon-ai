/** Draws precomputed pixel rows (see scene.ts). Memoized: it only re-renders when the rows object changes. */
import { Box, Text } from "ink";
import { memo, useMemo, type ReactNode } from "react";
import type { Segment } from "./pixel.js";

const HEX = /^#([0-9a-fA-F]{6})$/;

/** Truecolor SGR parameters ("38;2;r;g;b") for "#rrggbb" with the given SGR base (38 foreground, 48 background), or null for anything else. */
function sgr(base: 38 | 48, color: string): string | null {
  const m = HEX.exec(color);
  if (!m) return null;
  const n = parseInt(m[1] as string, 16);
  return `${base};2;${(n >> 16) & 255};${(n >> 8) & 255};${n & 255}`;
}

/**
 * One pre-built ANSI string for a row of plain truecolor segments (no dim/bold/inverse, hex colours only), or null when the row needs
 * styling Ink must apply itself. Pre: none. Post: the string renders identically to the nested `<Text>` form but is one Ink node.
 */
export function rowAnsi(row: readonly Segment[]): string | null {
  let out = "";
  for (const s of row) {
    if (s.dim || s.bold || s.inverse) return null;
    const fg = sgr(38, s.color);
    const bg = s.bg ? sgr(48, s.bg) : "";
    if (fg === null || bg === null) return null;
    out += `\u001b[${fg}${bg ? `;${bg}` : ""}m${s.text}`;
  }
  return `${out}\u001b[0m`;
}

export const MapView = memo(function MapView(props: { rows: readonly (readonly Segment[])[] }): ReactNode {
  const lines = useMemo(() => props.rows.map(rowAnsi), [props.rows]);
  return (
    <Box flexDirection="column">
      {props.rows.map((row, y) => (
        <Text key={`${y}`} wrap="truncate">
          {lines[y] ?? row.map((s, i) => (
            <Text key={`${i}`} color={s.color} {...(s.bg ? { backgroundColor: s.bg } : {})} {...(s.dim ? { dimColor: true } : {})} {...(s.bold ? { bold: true } : {})} {...(s.inverse ? { inverse: true } : {})}>{s.text}</Text>
          ))}
        </Text>
      ))}
    </Box>
  );
});
