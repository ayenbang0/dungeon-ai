/**
 * Paints a grid of `{ch, tone}` cells with Ink: one <Text> per run of equal tone, one row per line.
 */
import React from "react";
import { Box, Text } from "ink";
import type { Cell } from "./mapView.js";
import { type Look, toneColor } from "./theme.js";

/** Groups a row into [text, tone] runs so each run is one Ink node. Pure. */
export function runsOf(row: readonly Cell[]): { text: string; tone: Cell["tone"] }[] {
  const runs: { text: string; tone: Cell["tone"] }[] = [];
  for (const c of row) {
    const last = runs[runs.length - 1];
    if (last && last.tone === c.tone) last.text += c.ch;
    else runs.push({ text: c.ch, tone: c.tone });
  }
  return runs;
}

export function MapGrid({ rows, look }: { rows: readonly (readonly Cell[])[]; look: Look }): React.ReactElement {
  return (
    <Box flexDirection="column">
      {rows.map((row, y) => (
        <Text key={y}>
          {runsOf(row).map((r, i) => {
            const color = toneColor(r.tone, look);
            return (
              <Text key={i} {...(color ? { color } : {})} dimColor={r.tone === "remembered"} bold={r.tone === "hero" || r.tone === "cursor"}>
                {r.text}
              </Text>
            );
          })}
        </Text>
      ))}
    </Box>
  );
}
