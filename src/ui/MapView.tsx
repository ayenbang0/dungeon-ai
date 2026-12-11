/**
 * Draws precomputed map rows: one ready-made truecolor ANSI string per terminal row (see `ansiRows` in pixel.ts), so each row is a
 * single Ink text node. Memoized: it only re-renders when the lines array changes.
 */
import { Box, Text } from "ink";
import { memo, type ReactNode } from "react";

export const MapView = memo(function MapView(props: { lines: readonly string[] }): ReactNode {
  return (
    <Box flexDirection="column">
      {props.lines.map((line, y) => <Text key={`${y}`} wrap="truncate">{line}</Text>)}
    </Box>
  );
});
