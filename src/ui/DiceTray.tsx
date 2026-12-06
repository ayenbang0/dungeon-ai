/**
 * The dice tray: plays queued rolls one at a time with the casino animation from diceAnim.ts (reels tumble and lock, the
 * modifier slides in, the total counts up, the verdict flashes). Space skips the current roll, Esc or Enter skips them all.
 * The outcome was decided by the engine before the animation starts; this only shows it. Owns its own tick state so the rest of
 * the screen does not redraw 25 times a second.
 */
import { Box, Text } from "ink";
import { useKeys } from "./components.js";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import type { RollEvent } from "../engine/combat.js";
import { type Frame, TICK_MS, dieLines, frameAt, planRoll } from "./diceAnim.js";
import type { Glyphs } from "./theme.js";
import { clip, signed } from "./theme.js";
import type { DiceSpeed } from "./uiSettings.js";

/** Extra ticks the finished result stays on screen before the next roll. */
const HOLD_TICKS = 10;

function seedOf(ev: RollEvent, n: number): number {
  let h = n * 31 + ev.total;
  for (const ch of ev.label) h = (h * 33 + ch.charCodeAt(0)) | 0;
  return h >>> 0;
}

/** Rolls the "fast" speed still animates (d20 tests); everything else is shown at once. */
export const animatesWhenFast = (ev: RollEvent): boolean => ev.sides === 20;

export function DiceTray(props: { queue: readonly RollEvent[]; serial: number; speed: DiceSpeed; g: Glyphs; width: number; onConsume: (n: number, serial: number) => void }): ReactNode {
  const { queue, serial, speed, g, width, onConsume } = props;
  const ev = queue[0] as RollEvent;
  const plan = useMemo(() => planRoll(ev), [ev]);
  // Tick is tagged with the roll serial so a new roll always starts at 0, even in the render before effects run.
  const [st, setSt] = useState({ s: serial, t: 0 });
  const tick = st.s === serial ? st.t : 0;
  const step = speed === "fast" ? 2 : 1;
  useEffect(() => {
    const id = setInterval(() => setSt((p) => ({ s: serial, t: (p.s === serial ? p.t : 0) + step })), TICK_MS);
    return () => clearInterval(id);
  }, [serial, step]);
  useEffect(() => {
    if (tick >= plan.totalTicks + HOLD_TICKS) onConsume(1, serial);
  }, [tick, plan, onConsume, serial]);
  useKeys((input, key) => {
    if (key.escape || key.return) { onConsume(queue.length, serial); return; }
    if (input === " ") setSt((p) => { const t = p.s === serial ? p.t : 0; return { s: serial, t: t >= plan.totalTicks ? plan.totalTicks + HOLD_TICKS : plan.totalTicks }; });
  });
  const f = frameAt(plan, tick, seedOf(ev, serial));
  return <RollView ev={ev} frame={f} g={g} width={width} remaining={queue.length - 1} />;
}

function verdictColor(ev: RollEvent): "green" | "red" | "yellow" {
  return ev.outcome === "crit" || ev.outcome === "hit" || ev.outcome === "success" ? "green" : ev.outcome === "info" ? "yellow" : "red";
}

/** One frame of a roll: label, reels side by side, modifier, running total, target number and verdict. */
export function RollView(props: { ev: RollEvent; frame: Frame; g: Glyphs; width: number; remaining: number }): ReactNode {
  const { ev, frame: f, g, width, remaining } = props;
  const reels = f.reels.map((r) => ({ lines: dieLines(r.face, { ascii: g.ascii, dropped: r.dropped }), r }));
  const reelColor = (i: number): "white" | "gray" | "yellowBright" | "greenBright" | "redBright" => {
    const r = reels[i]?.r;
    if (!r) return "white";
    if (!r.locked) return "white";
    if (r.dropped) return "gray";
    if (ev.sides === 20 && r.final === 20) return "greenBright";
    if (ev.sides === 20 && r.final === 1) return "redBright";
    return "yellowBright";
  };
  const mode = ev.mode ? ` (${ev.mode})` : "";
  const head = `${clip(ev.label, Math.max(10, width - 24), g)}${mode}`;
  const mod = f.showModifier && ev.modifier !== 0 ? ` ${signed(ev.modifier)}` : "";
  const total = f.totalShown !== null ? ` = ${f.totalShown}` : ev.sides === 0 && f.done ? ` = ${ev.total}` : "";
  const vs = ev.against ? `  vs ${ev.against.label} ${ev.against.value}` : "";
  const lines = [0, 1, 2].map((row) => reels.map((x) => x.lines[row] as string));
  return (
    <Box flexDirection="column">
      <Text wrap="truncate"><Text color="whiteBright" bold>{head}</Text><Text color="gray">{remaining > 0 ? `   +${remaining} more  ` : "   "}[space] skip  [esc] skip all</Text></Text>
      {reels.length === 0 ? <Text color="yellowBright" bold>{`  ${ev.total}`}</Text> : (
        lines.map((cells, row) => (
          <Text key={`${row}`} wrap="truncate">
            {cells.map((c, i) => <Text key={`${i}`} color={reelColor(i)} {...(reels[i]?.r.locked && !reels[i]?.r.dropped ? { bold: true } : {})}>{`${c} `}</Text>)}
            {row === 1 ? (
              <Text>
                <Text color="cyan">{mod}</Text>
                <Text color="whiteBright" bold>{total}</Text>
                <Text color="gray">{vs}</Text>
                {f.verdict ? <Text color={verdictColor(ev)} bold {...(f.flash ? { inverse: true } : {})}>{`  ${f.verdict} `}</Text> : null}
              </Text>
            ) : null}
          </Text>
        ))
      )}
    </Box>
  );
}
