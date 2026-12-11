/**
 * The side and bottom panes of the play screen: party status, floor and light, what is in sight, the initiative order, the
 * message log and the game master's narration. Display only.
 */
import { Box, Text } from "ink";
import type { ReactNode } from "react";
import { type CombatState, type Combatant, alive, currentActor, hasCondition } from "../engine/combat.js";
import type { GameData } from "../engine/data.js";
import { characterSenses } from "../engine/combat.js";
import { armorClass } from "../engine/character.js";
import { XP_FOR_LEVEL, formatCopper } from "../engine/tables.js";
import { describeFoes, noticeBetween, visibleNow } from "../game/explore.js";
import { type GameState, type Msg, pc } from "../game/state.js";
import { posKey } from "../engine/environment.js";
import { Spinner } from "./components.js";
import { partySees } from "./scene.js";
import { MSG_COLOR, type Glyphs, clip, clock, hpBar, wrap } from "./theme.js";

function HpLine(props: { cur: number; max: number; width: number; g: Glyphs; numbers: boolean }): ReactNode {
  const { cur, max, width, g, numbers } = props;
  const nums = numbers ? ` ${cur}/${max}` : "";
  const b = hpBar(cur, max, Math.max(4, width - nums.length - 1), g);
  return <Text><Text color={b.color}>{b.bar}</Text><Text color="gray">{nums}</Text></Text>;
}

export function lightLine(data: GameData, gs: GameState, g: Glyphs): { text: string; color: "yellow" | "gray" | "red" } {
  if (gs.light.lit && gs.light.kind) {
    const min = Math.ceil(gs.light.secondsLeft / 60);
    return { text: `${g.light} ${gs.light.kind} lit (${min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min}m`} left)`, color: "yellow" };
  }
  const dv = characterSenses(data, pc(gs)).darkvision;
  return dv > 0 ? { text: `${g.dark} no light (darkvision ${dv} ft)`, color: "gray" } : { text: `${g.dark} darkness! ask the GM to light a torch`, color: "red" };
}

/**
 * Names of up to four discovered landmarks on a floor. Pre: any floor object. Post: [] when the floor has no `landmarks` list;
 * entries that are not `{ name: string, discovered: true }` are skipped. Throws: never.
 */
function discoveredLandmarkNames(floor: object): string[] {
  if (!("landmarks" in floor) || !Array.isArray(floor.landmarks)) return [];
  const names: string[] = [];
  for (const l of floor.landmarks as unknown[]) {
    if (names.length >= 4) break;
    if (typeof l === "object" && l !== null && "name" in l && "discovered" in l && l.discovered === true && typeof l.name === "string") names.push(l.name);
  }
  return names;
}

/**
 * The exploration side panel. `maxRows` is the panel's inner height: when everything does not fit, the least needed lines go first
 * (people nearby, then landmarks, the campaign title, foes in sight, money, light), so the place, the clock and the party always show
 * and nothing is squashed into overlapping text.
 */
export function ExploreSide(props: { data: GameData; gs: GameState; g: Glyphs; width: number; maxRows: number }): ReactNode {
  const { data, gs, g, width, maxRows } = props;
  const inner = width - 2;
  const hero = pc(gs);
  const light = lightLine(data, gs, g);
  const vis = visibleNow(data, gs);
  const nearby = (gs.floor.npcs ?? []).filter((n) => vis.has(posKey(n.pos))).slice(0, 3);
  const inSight = gs.floor.encounters.map((e, i) => ({ e, i })).filter(({ e }) => !e.cleared && e.foes.some((f) => vis.has(posKey(f.pos))));
  const next = XP_FOR_LEVEL[hero.level] ?? null;
  const landmarks = discoveredLandmarkNames(gs.floor);
  // Each line with its importance (0 is kept longest).
  const lines: { prio: number; el: ReactNode }[] = [];
  const add = (prio: number, el: ReactNode): void => { lines.push({ prio, el }); };
  add(0, <Text key="place" wrap="truncate"><Text bold color="whiteBright">{gs.depth === 0 ? "Surface" : `${gs.site ?? "Dungeon"} ${gs.depth}/${gs.finalDepth}`}</Text><Text color="gray">{`  ${clock(gs.seconds)}`}</Text></Text>);
  if (landmarks.length > 0) add(6, <Text key="landmarks" color="cyan" wrap="truncate">{clip(`Landmarks: ${landmarks.join(", ")}`, inner, g)}</Text>);
  if (gs.campaign) add(7, <Text key="campaign" color="magenta" wrap="truncate">{clip(gs.campaign.title, inner, g)}</Text>);
  add(3, <Text key="light" color={light.color} wrap="truncate">{light.text}</Text>);
  add(4, <Text key="money" color="gray" wrap="truncate">{`${formatCopper(hero.cp) || "0 cp"}  XP ${hero.xp}${next ? `/${next}` : ""}`}</Text>);
  for (const ch of gs.party) {
    add(1, <Text key={`${ch.id}-name`} wrap="truncate"><Text bold color={ch.companion ? "cyanBright" : "yellowBright"}>{clip(ch.name, 14, g)}</Text><Text color="gray">{` L${ch.level} ${clip(`${ch.raceName} ${ch.className}`, Math.max(4, inner - 18), g)}`}</Text></Text>);
    add(2, <Text key={`${ch.id}-hp`} wrap="truncate"><Text color="gray">{`AC ${String(armorClass(data, ch)).padStart(2)} `}</Text><HpLine cur={ch.hp.current} max={ch.hp.max} width={inner - 6} g={g} numbers /></Text>);
  }
  if (nearby.length > 0) add(8, <Text key="nearby" color="cyanBright" bold>Nearby:</Text>);
  for (const n of nearby) add(8, <Text key={`npc-${n.id}`} color="cyan" wrap="truncate">{clip(`  ${n.name} (${n.role})`, inner, g)}</Text>);
  if (inSight.length > 0) add(5, <Text key="sight" color="redBright" bold>In sight:</Text>);
  for (const { e, i } of inSight.slice(0, 3)) {
    const aware = noticeBetween(data, gs, i).foesSee;
    add(5, <Text key={`foe-${i}`} color={e.boss ? "magentaBright" : "red"} wrap="truncate">{clip(`  ${describeFoes(e)}${aware ? "" : " (unaware)"}`, inner, g)}</Text>);
  }
  // Drop the least important lines (the latest of them first) until the rest fit.
  const budget = Math.max(1, maxRows);
  const order = lines.map((l, i) => ({ ...l, i })).sort((x, y) => x.prio - y.prio || x.i - y.i).slice(0, budget).map((l) => l.i);
  const keep = new Set(order);
  return (
    <Box flexDirection="column" width={inner} flexShrink={0}>
      {lines.filter((_, i) => keep.has(i)).map((l) => l.el)}
    </Box>
  );
}

function conditionsOf(c: Combatant): string {
  const names: string[] = c.conditions.map((x) => x.name);
  if (c.wildShape) names.unshift(`${c.wildShape.form.toLowerCase()} form`);
  const star = c.effects.find((e) => e.startsWith("starry:"));
  if (star) names.push(`starry ${star.slice("starry:".length)}`);
  if (c.effects.some((e) => e.startsWith("symbiotic:"))) names.push("symbiotic entity");
  if (c.hp <= 0 && !c.dead) names.unshift(c.stable ? "stable" : `dying (saves ${c.deathSaves.success} ok, ${c.deathSaves.failure} failed)`);
  if (c.concentration) names.push(`conc. ${c.concentration.spell}`);
  if (c.hiddenStealth !== undefined) names.push("hidden");
  return names.join(", ");
}

/**
 * The initiative side panel. `maxRows` is the panel's inner height and `extraRows` the lines `children` take (turn and slots lines):
 * combatants are listed in initiative order only while their lines fit, with a "+N more" line, so rows are never squashed together.
 */
export function CombatSide(props: { gs: GameState; g: Glyphs; width: number; maxRows: number; extraRows?: number; children?: ReactNode }): ReactNode {
  const { gs, g, width, maxRows, extraRows = 0, children } = props;
  const s = gs.combat as CombatState;
  const inner = width - 2;
  const cur = currentActor(s);
  const shown = s.order.map((id) => s.combatants.find((c) => c.id === id) as Combatant).filter((c) => c && alive(c) && partySees(s, c));
  const unseen = s.combatants.some((c) => c.side === "foes" && alive(c) && !partySees(s, c));
  // Header, the children, the "unseen" line and room for "+N more".
  const room = Math.max(1, maxRows - 1 - extraRows - (unseen ? 1 : 0) - 1);
  const rows: Combatant[] = [];
  let used = 0;
  for (const c of shown) {
    const need = conditionsOf(c) ? 2 : 1;
    const last = rows.length === shown.length - 1;
    // The "+N more" line is only needed when someone is left out, so the last combatant may use its row.
    if (used + need > room + (last ? 1 : 0)) break;
    rows.push(c);
    used += need;
  }
  if (rows.length === 0 && shown[0]) rows.push(shown[0]);
  return (
    <Box flexDirection="column" width={inner} flexShrink={0}>
      <Text wrap="truncate"><Text bold color="redBright">{`Round ${s.round}`}</Text><Text color="gray">{`  ${clip(`${cur.name}'s turn`, inner - 9, g)}`}</Text></Text>
      {rows.map((c) => {
        const mine = c.side === "party";
        const isCur = c.id === cur.id;
        const cond = conditionsOf(c);
        const nameW = Math.max(6, Math.floor(inner * 0.5) - 3);
        return (
          <Box key={c.id} flexDirection="column" flexShrink={0}>
            <Text wrap="truncate" {...(isCur ? { inverse: true } : {})}>
              <Text color="gray">{`${String(c.initiative).padStart(2)} `}</Text>
              <Text color={c.kind === "pc" ? "yellowBright" : mine ? "cyanBright" : c.ref === gs.bossName ? "magentaBright" : "redBright"} bold>{clip(c.name, nameW, g).padEnd(nameW)}</Text>
              <Text> </Text>
              <HpLine cur={Math.max(0, c.hp)} max={c.maxHp} width={inner - nameW - 4} g={g} numbers={mine} />
            </Text>
            {cond ? <Text color="yellow" wrap="truncate">{`   ${clip(cond, inner - 3, g)}`}</Text> : null}
          </Box>
        );
      })}
      {shown.length > rows.length ? <Text color="gray">{`  +${shown.length - rows.length} more`}</Text> : null}
      {unseen ? <Text color="gray">{"  ? something unseen"}</Text> : null}
      {children}
    </Box>
  );
}

/** Your remaining action economy, e.g. "Action * Bonus * Reaction * Move 30 ft". */
export function TurnLine(props: { me: Combatant; g: Glyphs }): ReactNode {
  const { me, g } = props;
  const dot = (on: boolean, l: string): ReactNode => <Text color={on ? "greenBright" : "gray"}>{`${on ? g.bullet : "-"}${l} `}</Text>;
  return (
    <Text wrap="truncate">{dot(me.turn.action, "Act")}{dot(me.turn.bonus, "Bonus")}{dot(me.turn.reaction, "React")}<Text color="cyan">{`${me.turn.movement} ft`}</Text>{hasCondition(me, "prone") ? <Text color="yellow"> prone</Text> : null}</Text>
  );
}

export function LogPane(props: { messages: readonly Msg[]; width: number; height: number }): ReactNode {
  const { messages, width, height } = props;
  const lines: { text: string; kind: Msg["kind"] }[] = [];
  for (const m of messages.filter((x) => x.kind !== "gm").slice(-height * 2)) for (const l of wrap(m.text, width)) lines.push({ text: l, kind: m.kind });
  const shown = lines.slice(-height);
  return (
    <Box flexDirection="column">
      {shown.map((l, i) => <Text key={`${i}`} color={MSG_COLOR[l.kind]} wrap="truncate" {...(i < shown.length - 3 ? { dimColor: true } : {})}>{l.text}</Text>)}
    </Box>
  );
}

export function GmPane(props: { messages: readonly Msg[]; width: number; height: number; pending: boolean; error: string | null; g: Glyphs }): ReactNode {
  const { messages, width, height, pending, error, g } = props;
  const room = height - (pending ? 1 : 0) - (error ? 1 : 0);
  const lines: string[] = [];
  const gm = messages.filter((m) => m.kind === "gm");
  for (const m of gm.slice(-4)) { if (lines.length) lines.push(""); lines.push(...wrap(m.text, width)); }
  const shown = lines.slice(-Math.max(0, room));
  return (
    <Box flexDirection="column">
      {shown.map((l, i) => <Text key={`${i}`} color="magentaBright" wrap="truncate" {...(i < shown.length - 4 ? { dimColor: true } : {})}>{l}</Text>)}
      {pending ? <Spinner g={g} label="The GM is thinking..." /> : null}
      {error ? <Text color="yellow" wrap="truncate">{clip(`GM offline: ${error}`, width, g)}</Text> : null}
    </Box>
  );
}
