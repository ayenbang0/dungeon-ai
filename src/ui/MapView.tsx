/** Draws precomputed scene rows (see scene.ts). Memoized: it only re-renders when the rows object changes. */
import { Box, Text } from "ink";
import { memo, type ReactNode } from "react";
import type { Segment } from "./scene.js";

export const MapView = memo(function MapView(props: { rows: readonly (readonly Segment[])[] }): ReactNode {
  return (
    <Box flexDirection="column">
      {props.rows.map((row, y) => (
        <Text key={`${y}`} wrap="truncate">
          {row.map((s, i) => (
            <Text key={`${i}`} color={s.color} {...(s.bg ? { backgroundColor: s.bg } : {})} {...(s.dim ? { dimColor: true } : {})} {...(s.bold ? { bold: true } : {})} {...(s.inverse ? { inverse: true } : {})}>{s.text}</Text>
          ))}
        </Text>
      ))}
    </Box>
  );
});
