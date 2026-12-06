/**
 * The in-dungeon screen: map, status, message log, GM narration and the keyboard controls for exploring and fighting.
 *
 * One job: translate key presses into `game/run` calls, show their results, and ask the GM to narrate beats. Rules live in the
 * engine; a refused action (out of range, no action left) is shown as a message, never swallowed.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Box, Text, useInput } from "ink";
import type { GmProvider } from "../ai/index.js";
import type { MemoryStore } from "../memory/index.js";
import { armorClass, equip, type Slot } from "../engine/character.js";
import {
  type CombatState, type Combatant, attackAction, attackBlockedReason, characterAttackOptions,
  dash, disengage, dodge, moveTo, reachable,
} from "../engine/combat.js";
import { distanceFeet, type Pos } from "../engine/environment.js";
import { castSpell, castableSpells, parseArea } from "../engine/spellcast.js";
import {
  type Dir, type Run, type StepResult, descend, endPlayerTurn, hero, heroSlots, isPlayerTurn, longRestAtEntrance,
  settleIfOver, shortRest, step,
} from "../game/run.js";
import { maybeSummarize, narrate, recordLegacy } from "../game/gm.js";
import { MapGrid } from "./MapGrid.js";
import { Menu, type MenuItem } from "./Menu.js";
import { arenaView, combatLabels, exploreView, hpBar, viewportAround } from "./mapView.js";
import { type Look, MIN_COLS, MIN_ROWS, hpColor } from "./theme.js";

/** Combat log entries already shown, per fight (a WeakMap so finished fights are collected). */
const SEEN = new WeakMap<CombatState, number>();

/** New combat log lines since the last call for this fight. */
function freshCombatLines(s: CombatState): string[] {
  const from = SEEN.get(s) ?? 0;
  SEEN.set(s, s.log.length);
  return s.log.slice(from).map((e) => e.text);
}

type Mode =
  | { k: "explore" }
  | { k: "menu" }
  | { k: "weapon" }
  | { k: "spells" }
  | { k: "target"; what: { kind: "attack"; option: string } | { kind: "spell"; spell: string } }
  | { k: "move"; cursor: Pos }
  | { k: "aim"; spell: string; cursor: Pos }
  | { k: "bag" }
  | { k: "pause" };

export interface PlayProps {
  readonly run: Run;
  readonly provider: GmProvider;
  readonly store: MemoryStore;
  readonly look: Look;
  /** Called once when the run has ended (death) and the player pressed a key to leave. */
  readonly onEnd: () => void;
  readonly onQuit: () => void;
}

const DIRS: Record<string, Dir> = { up: "up", down: "down", left: "left", right: "right", w: "up", s: "down", a: "left", d: "right" };
const CURSOR_DELTA: Record<Dir, Pos> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

export function Play({ run, provider, store, look, onEnd, onQuit }: PlayProps): React.ReactElement {
  const cols = process.stdout.columns ?? 80;
  const rowsAvail = process.stdout.rows ?? 24;
  const [, setTick] = useState(0);
  const redraw = useCallback(() => setTick((t) => t + 1), []);
  const [mode, setMode] = useState<Mode>({ k: "explore" });
  const [log, setLog] = useState<string[]>(["You descend into the dark. Arrows or WASD to move, ? for help."]);
  const [story, setStory] = useState<string>("");
  const [gmStatus, setGmStatus] = useState<string>("");
  const abort = useRef(new AbortController());
  const [helpOpen, setHelpOpen] = useState(false);
  const over = run.ending !== null;
  const legacyWritten = useRef(false);

  useEffect(() => () => abort.current.abort(), []);
  useEffect(() => {
    process.stdout.on("resize", redraw);
    return () => { process.stdout.off("resize", redraw); };
  }, [redraw]);

  const say = useCallback((lines: readonly string[]) => {
    if (lines.length > 0) setLog((l) => [...l, ...lines].slice(-60));
  }, []);

  /** Asks the GM about a beat without blocking play; late answers from an abandoned screen are dropped. */
  const tell = useCallback((beat: string) => {
    setGmStatus("the GM ponders...");
    narrate(provider, store, run, beat, abort.current.signal).then((n) => {
      setStory(n.text);
      setGmStatus(n.error ? `GM unavailable (${n.error.slice(0, 60)}); showing plain text` : "");
      return maybeSummarize(provider, store, abort.current.signal).catch(() => false);
    }).catch(() => { /* aborted on unmount */ });
  }, [provider, store, run]);

  // On death, write the legacy memory once.
  useEffect(() => {
    if (run.ending && !legacyWritten.current) {
      legacyWritten.current = true;
      recordLegacy(store, run);
    }
  });

  /** Runs one engine action: gathers its combat log + result lines, narrates its beat, settles the screen mode. */
  const act = useCallback((fn: () => StepResult | void, after: Mode = { k: "explore" }) => {
    const before = run.combat;
    let result: StepResult | void;
    try {
      result = fn();
    } catch (e) {
      say([`(${(e as Error).message})`]);
      redraw();
      return;
    }
    const s = run.combat ?? before;
    const lines: string[] = s ? freshCombatLines(s) : [];
    if (result) lines.push(...result.lines);
    say(lines);
    if (result?.beat) tell(result.beat);
    if (run.ending) setMode({ k: "explore" });
    else if (run.combat) setMode(isPlayerTurn(run) ? (after.k === "explore" ? { k: "menu" } : after) : { k: "menu" });
    else setMode({ k: "explore" });
    redraw();
  }, [run, say, tell, redraw]);

  const heroCombatant = (): Combatant | undefined => run.combat?.combatants.find((c) => c.kind === "pc" && c.ref === hero(run).id);

  // ------------------------------------------------------------------ keys
  useInput((input, key) => {
    if (over) { if (key.return || input === " " || key.escape) onEnd(); return; }
    if (helpOpen) { setHelpOpen(false); return; }
    if (input === "?") { setHelpOpen(true); return; }
    if (mode.k === "explore") {
      if (run.combat) { setMode({ k: "menu" }); return; }
      const dir = key.upArrow ? "up" : key.downArrow ? "down" : key.leftArrow ? "left" : key.rightArrow ? "right" : DIRS[input];
      if (dir) { act(() => step(run, dir)); return; }
      if (input === "r") { act(() => ({ lines: shortRest(run) })); return; }
      if (input === "L") { act(() => ({ lines: longRestAtEntrance(run) })); return; }
      if (input === ">" || input === ".") { act(() => ({ lines: run.pos.x === run.layout.exit.x && run.pos.y === run.layout.exit.y ? descend(run) : ["There are no stairs here."] })); return; }
      if (input === "i") { setMode({ k: "bag" }); return; }
      if (key.escape) setMode({ k: "pause" });
      return;
    }
    if (mode.k === "move" || mode.k === "aim") {
      const dir = key.upArrow ? "up" : key.downArrow ? "down" : key.leftArrow ? "left" : key.rightArrow ? "right" : DIRS[input];
      const s = run.combat;
      if (!s) return;
      if (dir) {
        const d = CURSOR_DELTA[dir];
        const c = { x: Math.max(0, Math.min(s.env.width - 1, mode.cursor.x + d.x)), y: Math.max(0, Math.min(s.env.height - 1, mode.cursor.y + d.y)) };
        setMode(mode.k === "move" ? { k: "move", cursor: c } : { k: "aim", spell: mode.spell, cursor: c });
      } else if (key.escape) setMode({ k: "menu" });
      else if (key.return || input === " ") {
        const me = heroCombatant();
        if (!me) return;
        if (mode.k === "move") act(() => { const r = moveTo({ data: run.data, rng: run.rng }, s, me, mode.cursor); return { lines: [`You move ${r.feet} ft.`] }; }, { k: "menu" });
        else act(() => { castSpell({ data: run.data, rng: run.rng }, s, me, { spell: mode.spell, point: mode.cursor }); return settleIfOver(run); }, { k: "menu" });
      }
    }
  }, { isActive: mode.k === "explore" || mode.k === "move" || mode.k === "aim" || over || helpOpen });

  // ------------------------------------------------------------------ menus
  const me = heroCombatant();
  const ctx = { data: run.data, rng: run.rng };

  const menuFor = (): React.ReactElement | null => {
    const s = run.combat;
    const back = (): void => setMode(s ? { k: "menu" } : { k: "explore" });
    if (mode.k === "pause") {
      return (
        <Menu look={look} title="Paused" onCancel={back} onSelect={(v: string) => (v === "quit" ? onQuit() : back())}
          items={[{ label: "Resume", value: "resume" }, { label: "Quit to desktop (the run is lost)", value: "quit" }]} />
      );
    }
    if (mode.k === "bag") {
      const ch = hero(run);
      const items: MenuItem<string>[] = ch.inventory.map((e) => {
        const it = run.data.items.find(e.name);
        const wearable = Boolean(it?.weapon || it?.armor || it?.kind === "magic-armor");
        return { label: `${e.name}${e.qty > 1 ? ` x${e.qty}` : ""}`, value: e.name, hint: ch.equipment.mainHand === e.name || ch.equipment.armor === e.name || ch.equipment.offHand === e.name ? "worn" : wearable ? "Enter to equip" : "", ...(wearable ? {} : { disabled: "Not equippable." }) };
      });
      if (items.length === 0) items.push({ label: "(empty)", value: "", disabled: "Your pack is empty." });
      return (
        <Menu look={look} title={`Pack  (AC ${armorClass(run.data, ch)}, ${ch.cp} cp)`} items={items} maxRows={Math.max(4, rowsAvail - 12)} onCancel={back}
          onSelect={(name) => {
            const it = run.data.items.find(name);
            const slot: Slot | undefined = it?.weapon ? "mainHand" : undefined;
            act(() => { equip(run.data, ch, name, slot); return { lines: [`You equip ${name}.`] }; }, { k: "bag" });
            setMode({ k: "bag" });
          }} />
      );
    }
    if (!s || !me) return null;
    if (mode.k === "menu") {
      const t = me.turn;
      const items: MenuItem<string>[] = [
        { label: "Attack", value: "attack", hint: t.action ? "action" : "", ...(t.action ? {} : { disabled: "No action left this turn." }) },
        { label: "Cast spell", value: "spells", ...(me.spells.length > 0 ? {} : { disabled: "You know no spells." }) },
        { label: "Move", value: "move", hint: `${t.movement} ft left`, ...(t.movement > 0 ? {} : { disabled: "No movement left." }) },
        { label: "Dash", value: "dash", ...(t.action ? {} : { disabled: "No action left this turn." }) },
        { label: "Dodge", value: "dodge", ...(t.action ? {} : { disabled: "No action left this turn." }) },
        { label: "Disengage", value: "disengage", ...(t.action ? {} : { disabled: "No action left this turn." }) },
        { label: "End turn", value: "end" },
      ];
      return (
        <Menu look={look} title={`Your turn (round ${s.round})`} items={items} active={isPlayerTurn(run)}
          onSelect={(v) => {
            if (v === "attack") setMode({ k: "weapon" });
            else if (v === "spells") setMode({ k: "spells" });
            else if (v === "move") setMode({ k: "move", cursor: me.pos });
            else if (v === "dash") act(() => dash(s, me), { k: "menu" });
            else if (v === "dodge") act(() => dodge(s, me), { k: "menu" });
            else if (v === "disengage") act(() => disengage(s, me), { k: "menu" });
            else act(() => endPlayerTurn(run));
          }} />
      );
    }
    if (mode.k === "weapon") {
      const opts = characterAttackOptions(run.data, hero(run));
      return (
        <Menu look={look} title="Attack with" onCancel={back} items={opts.map((o) => ({ label: o.name, value: o.name, hint: `+${o.toHit}, ${o.melee ? `reach ${o.reach}` : `range ${o.rangeNormal}/${o.rangeLong}`}` }))}
          onSelect={(name) => setMode({ k: "target", what: { kind: "attack", option: name } })} />
      );
    }
    if (mode.k === "spells") {
      const list = castableSpells(ctx, me);
      return (
        <Menu look={look} title="Cast" onCancel={back} maxRows={Math.max(4, rowsAvail - 12)}
          items={list.map((sp) => ({ label: sp.name, value: sp.name, hint: sp.level === 0 ? "cantrip" : `level ${sp.level}`, ...(sp.usable ? {} : { disabled: sp.reason ?? "Cannot cast right now." }) }))}
          onSelect={(name) => {
            const spell = run.data.spells.require(name);
            if (parseArea(spell)) {
              const foe = s.combatants.filter((c) => c.side === "foes" && !c.dead && c.hp > 0).sort((a, b) => distanceFeet(me.pos, a.pos) - distanceFeet(me.pos, b.pos))[0];
              setMode({ k: "aim", spell: name, cursor: foe?.pos ?? me.pos });
            } else if (/^self/i.test(spell.range)) {
              act(() => { castSpell(ctx, s, me, { spell: name, targetIds: [me.id] }); return settleIfOver(run); }, { k: "menu" });
            } else setMode({ k: "target", what: { kind: "spell", spell: name } });
          }} />
      );
    }
    if (mode.k === "target") {
      const what = mode.what;
      const labels = combatLabels(s);
      const option = what.kind === "attack" ? characterAttackOptions(run.data, hero(run)).find((o) => o.name === what.option) : undefined;
      const candidates = s.combatants.filter((c) => !c.dead && c.hp > 0 && (what.kind === "spell" || c.side === "foes")).sort((a, b) => distanceFeet(me.pos, a.pos) - distanceFeet(me.pos, b.pos));
      const items: MenuItem<string>[] = candidates.map((c) => {
        const blocked = option ? attackBlockedReason(s, me, c, option) : null;
        return { label: `${labels.get(c.id) ?? "?"}  ${c.name}${c.side === "party" ? " (ally)" : ""}`, value: c.id, hint: `${c.hp}/${c.maxHp} HP, ${distanceFeet(me.pos, c.pos)} ft`, ...(blocked ? { disabled: blocked } : {}) };
      });
      return (
        <Menu look={look} title="Target" onCancel={back} items={items} maxRows={Math.max(4, rowsAvail - 12)}
          onSelect={(id) => {
            if (what.kind === "attack") act(() => { attackAction(ctx, s, me, id, what.option); return settleIfOver(run); }, { k: "menu" });
            else act(() => { castSpell(ctx, s, me, { spell: what.spell, targetIds: [id] }); return settleIfOver(run); }, { k: "menu" });
          }} />
      );
    }
    return null;
  };

  // ------------------------------------------------------------------ layout
  if (cols < MIN_COLS || rowsAvail < MIN_ROWS) {
    return <Text color="yellow">Terminal too small ({cols}x{rowsAvail}); need at least {MIN_COLS}x{MIN_ROWS}. Resize to continue.</Text>;
  }
  const ch = hero(run);
  const mapW = Math.min(cols - 2, run.layout.env.width);
  const mapH = Math.max(6, Math.min(run.layout.env.height, rowsAvail - 14));
  const s = run.combat;
  let rows;
  if (s && me) {
    const cursor = mode.k === "move" || mode.k === "aim" ? mode.cursor : undefined;
    const reach = mode.k === "move" ? new Set(reachable(s, me).keys()) : undefined;
    const vp = viewportAround(s.env, cursor ?? me.pos, mapW, mapH);
    rows = arenaView(s, me, vp, look.ascii, { ...(cursor ? { cursor } : {}), ...(reach ? { reach } : {}) });
  } else {
    rows = exploreView(run, viewportAround(run.layout.env, run.pos, mapW, mapH), look.ascii);
  }
  const slots = heroSlots(run);
  const hpC = hpColor(ch.hp.current, ch.hp.max, look);
  const logLines = log.slice(-5);
  return (
    <Box flexDirection="column">
      <Text>
        <Text bold>{ch.name}</Text> L{ch.level} {ch.className}  HP <Text {...(hpC ? { color: hpC } : {})}>{hpBar(ch.hp.current, ch.hp.max, 10, look.ascii)} {ch.hp.current}/{ch.hp.max}</Text>  AC {armorClass(run.data, ch)}  Depth {run.depth}
        {slots.some((n) => n > 0) ? `  Slots ${slots.map((n, i) => (n > 0 ? `L${i + 1}:${n}` : "")).filter(Boolean).join(" ")}` : ""}
      </Text>
      <MapGrid rows={rows} look={look} />
      {s ? <Foes s={s} /> : null}
      <Box flexDirection="column" marginTop={1}>
        {logLines.map((l, i) => <Text key={i} dimColor={i < logLines.length - 1}>{l}</Text>)}
      </Box>
      {story ? <Box marginTop={1}><Text italic>{story}</Text></Box> : null}
      {gmStatus ? <Text dimColor>{gmStatus}</Text> : null}
      <Box marginTop={1} flexDirection="column">
        {over ? <Box flexDirection="column"><Text bold color={look.mono ? undefined : "red"}>You have died: {run.ending?.cause}.</Text><Text>Reached depth {run.ending?.depth}. Press Enter.</Text></Box>
          : helpOpen ? <Help ascii={look.ascii} />
          : mode.k === "explore" ? <Text dimColor>Move: arrows/WASD  r short rest  L long rest (entrance)  i pack  ? help  Esc menu</Text>
          : mode.k === "move" || mode.k === "aim" ? <Text dimColor>Arrows move the cursor, Enter confirms, Esc cancels. {mode.k === "move" ? "Dots show where you can reach." : "Pick the centre of the spell."}</Text>
          : menuFor()}
      </Box>
    </Box>
  );
}

function Foes({ s }: { s: CombatState }): React.ReactElement {
  const labels = combatLabels(s);
  const foes = s.combatants.filter((c) => c.side === "foes" && !c.dead && c.hp > 0);
  return (
    <Text>
      {foes.length === 0 ? "No foes standing." : foes.map((c) => `${labels.get(c.id)} ${c.name} ${c.hp}/${c.maxHp}`).join("  |  ")}
    </Text>
  );
}

function Help({ ascii }: { ascii: boolean }): React.ReactElement {
  const rows = [
    ["@", "you"], ["1-9", "allies"], ["A-Z", "foes"], [ascii ? "#" : "█", "wall"], [ascii ? "+" : "▯", "door"],
    [ascii ? ">" : "▼", "stairs down"], ["$", "treasure"], ["%", "fallen"],
  ];
  return (
    <Box flexDirection="column">
      <Text bold>Legend</Text>
      <Text>{rows.map(([g, n]) => `${g} ${n}`).join("   ")}</Text>
      <Text dimColor>Explore: arrows/WASD move, walk into doors to open, r rest, L long rest at the entrance, i pack.</Text>
      <Text dimColor>Combat: pick actions from the menu (number keys work). Death is permanent. Any key closes this.</Text>
    </Box>
  );
}
