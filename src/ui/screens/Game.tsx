/**
 * The play screen and its controller. One job: turn key presses into calls on the game layer (explore.ts, battle.ts) and the
 * engine's combat actions, and lay out the map, side panel, log, GM pane and dice tray. The game state is one mutable object
 * (the save document); a version counter re-renders after every change. Companion and monster turns run on a timer once the
 * dice tray is idle, so every roll is seen before the next one happens.
 */
import { Box, Text, useWindowSize, type Key } from "ink";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type CombatState, type Combatant, alive, attackAction, byId, currentActor, disengage, dodge, dash, help, hide, moveTo, reachable, standUp,
  toggleLight as toggleCombatLight,
} from "../../engine/combat.js";
import type { RollEvent } from "../../engine/combat.js";
import { type Pos, distanceFeet, posKey } from "../../engine/environment.js";
import { castSpell } from "../../engine/spellcast.js";
import { featureRows, featureTargets, useFeature } from "../../engine/features.js";
import { beastOptions } from "../../engine/wildshape.js";
import { saveAbilityTargets } from "../../engine/abilities.js";
import {
  type CombatReport, awaitingPlayer, combatPotion, endPlayerTurn, finishCombat, pcCombatant, pendingChoices, playerAct, runOtherTurn,
  startFloorCombat, startWanderingCombat,
} from "../../game/battle.js";
import {
  ambushRoll, descend, describeFoes, longRest, partyInDarkness, passTime, shortRest, step, toggleLight, unawareSpotted,
} from "../../game/explore.js";
import { type GameState, deleteSave, pc, saveGame, say } from "../../game/state.js";
import type { NarrationEvent } from "../../gm/narrator.js";
import { newMemoryId, recordDeath } from "../../memory/index.js";
import { useKeys, Keys, Panel, SelectList, type ListItem, listKey } from "../components.js";
import {
  type CMode, MENU, adjacentAllies, areaPreview, attackOptions, attackTargets, metaRows, moveCursor, potionRows, slotChoices, spellRows, spellTargets,
  targetingKind,
} from "../combatUi.js";
import type { Spell } from "../../data/schema.js";
import { DiceTray, animatesWhenFast } from "../DiceTray.js";
import { direction } from "../keys.js";
import { MapView } from "../MapView.js";
import { CombatSide, ExploreSide, GmPane, LogPane, TurnLine } from "../panels.js";
import { combatScene, exploreScene, partySees, sceneRows, viewportAround } from "../scene.js";
import { useSvc } from "../services.js";
import { type Color, clip, signed } from "../theme.js";
import { EndScreen, ReportScreen } from "./End.js";
import { GmChat } from "./GmChat.js";
import { HelpScreen } from "./Help.js";
import { Inventory } from "./Inventory.js";
import { LevelUp } from "./LevelUp.js";
import { Sheet } from "./Sheet.js";
import { Spellbook } from "./Spellbook.js";

type View = "main" | "inventory" | "spells" | "sheet" | "gm" | "help" | "levelup" | "report" | "end";

/** What sub-screens get from the controller. */
export interface GameApi {
  gs: GameState;
  /** Call after mutating the game: queues new dice, checks for death, redraws. */
  flush: () => void;
  close: () => void;
  narrate: (e: NarrationEvent) => void;
  gmPending: boolean;
  gmError: string | null;
  exit: () => void;
}

const AUTOSAVE_STEPS = 10;

/** A blocked target's reason, cut to a list hint ("out of range", "no line of sight"). */
function shortReason(r: string): string {
  const m = /(out of range|beyond|no line of sight|line of sight|total cover|cannot see|can't see|unseen|already dead|not hostile|self only|too far)/i.exec(r);
  return m ? (m[1] as string).toLowerCase() : "not possible";
}

export function Game(props: { initial: GameState; fresh: boolean; onExit: () => void }): ReactNode {
  const svc = useSvc();
  const { data, glyphs: g } = svc;
  const { columns, rows } = useWindowSize();
  const gsRef = useRef(props.initial);
  const gs = gsRef.current;
  const [ver, setVer] = useState(0);
  const bump = useCallback(() => setVer((v) => v + 1), []);
  const [view, setView] = useState<View>("main");
  const [dice, setDice] = useState<{ queue: RollEvent[]; serial: number }>({ queue: [], serial: 0 });
  const [gmPending, setGmPending] = useState(0);
  const [gmError, setGmError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<{ text: string; color: Color } | null>(null);
  const [confirm, setConfirm] = useState<{ dx: number; dy: number; label: string } | null>(null);
  const [report, setReport] = useState<CombatReport | null>(null);
  const [cmode, setCmode] = useState<CMode>(MENU);
  const ended = useRef(false);
  const steps = useRef(0);
  const diceIdle = dice.queue.length === 0;

  // ---------------------------------------------------------------- plumbing

  const save = useCallback((): void => {
    const st = gsRef.current;
    if (st.phase === "dead" || st.phase === "won") return;
    try { saveGame(st, svc.saveDir); } catch (e) { setPrompt({ text: `Could not save: ${(e as Error).message}`, color: "red" }); }
  }, [svc.saveDir]);

  const narrate = useCallback((e: NarrationEvent): void => {
    const st = gsRef.current;
    setGmPending((p) => p + 1);
    void svc.narrator.narrate(e, st).then((n) => {
      say(st, n.text, "gm");
      setGmError(n.error ?? null);
    }).finally(() => { setGmPending((p) => p - 1); bump(); });
  }, [svc.narrator, bump]);

  const recordLegacy = useCallback((won: boolean): void => {
    const st = gsRef.current;
    const hero = pc(st);
    if (!svc.store) return;
    try {
      if (!won) {
        recordDeath(svc.store, { characterName: hero.name, className: hero.className, race: hero.raceName, level: hero.level, causeOfDeath: st.deathCause ?? "unknown causes", deeds: st.deeds, runId: st.runId, turn: st.turn });
      } else {
        svc.store.add({
          id: newMemoryId(), kind: "legacy", subject: hero.name,
          text: `${hero.name}, a level ${hero.level} ${hero.raceName} ${hero.className}, conquered all ${st.finalDepth} floors and slew ${st.bossName} on turn ${st.turn}. Deeds: ${st.deeds.join("; ") || "none recorded"}.`,
          tags: ["legacy", "victory", hero.className.toLowerCase(), hero.raceName.toLowerCase()], importance: 5, createdTurn: st.turn, lastUsedTurn: st.turn, runId: st.runId, source: "engine",
        });
      }
    } catch (e) { setPrompt({ text: `Could not record the legacy: ${(e as Error).message}`, color: "red" }); }
  }, [svc.store]);

  /** Ends the run on death: legacy, save removed, eulogy. Runs once. */
  const checkDeath = useCallback((): boolean => {
    const st = gsRef.current;
    if (ended.current || st.phase !== "dead") return false;
    ended.current = true;
    recordLegacy(false);
    try { deleteSave(svc.saveDir); } catch { /* nothing to delete */ }
    narrate({ kind: "death", name: pc(st).name, cause: st.deathCause ?? "unknown causes" });
    setView("end");
    return true;
  }, [recordLegacy, narrate, svc.saveDir]);

  const flush = useCallback((): void => {
    const st = gsRef.current;
    const rolls = st.rollQueue.splice(0);
    const speed = svc.ui.dice;
    const shown = speed === "off" ? [] : speed === "fast" ? rolls.filter(animatesWhenFast) : rolls;
    if (shown.length > 0) setDice((d) => ({ queue: [...d.queue, ...shown], serial: d.serial }));
    checkDeath();
    bump();
  }, [svc.ui.dice, checkDeath, bump]);

  const consume = useCallback((n: number, serial: number): void => {
    setDice((d) => (d.serial !== serial ? d : { queue: d.queue.slice(n), serial: d.serial + 1 }));
  }, []);

  const say2 = (text: string, color: Color = "gray"): void => setPrompt({ text, color });

  // First frame of a new run: the GM opens the tale.
  useEffect(() => {
    if (props.fresh) { narrate({ kind: "intro" }); save(); }
    flush();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------------------------------------------------------- the fight's own clock

  const settle = useCallback((): void => {
    const st = gsRef.current;
    const s = st.combat as CombatState;
    passTime(data, st, s.round * 6);
    const rep = finishCombat(data, st);
    setCmode(MENU);
    if (checkDeath()) { flush(); return; }
    setReport(rep);
    narrate({ kind: "victory", foes: rep.foes, xpEach: rep.xpEach, loot: rep.lootItems });
    for (const l of rep.levels) if (l.name === pc(st).name) narrate({ kind: "level", name: l.name, level: l.level, features: l.features });
    save();
    setView("report");
    flush();
  }, [data, checkDeath, narrate, save, flush]);

  useEffect(() => {
    const st = gsRef.current;
    if (view !== "main" || !diceIdle || st.phase !== "combat" || !st.combat) return;
    const s = st.combat;
    const me = pcCombatant(s);
    if (!s.over && me.dead) s.over = "defeat"; // the run ends with the hero; no need to watch the rest
    if (s.over) { const t = setTimeout(settle, 400); return () => clearTimeout(t); }
    if (awaitingPlayer(st)) return;
    const t = setTimeout(() => { runOtherTurn(data, st); flush(); }, svc.ui.dice === "off" ? 120 : 380);
    return () => clearTimeout(t);
  }, [ver, diceIdle, view, data, flush, settle, svc.ui.dice]);

  const closeReport = useCallback((): void => {
    const st = gsRef.current;
    setReport(null);
    if (st.phase === "won" && !ended.current) {
      ended.current = true;
      recordLegacy(true);
      try { deleteSave(svc.saveDir); } catch { /* none */ }
      narrate({ kind: "won" });
      setView("end");
      return;
    }
    const p = pendingChoices(data, st);
    setView(p.asi || p.subclass || p.fightingStyle || p.option ? "levelup" : "main");
  }, [data, narrate, recordLegacy, svc.saveDir]);

  // ---------------------------------------------------------------- exploration actions

  const beginFight = (index: number, surprised?: "party" | "foes"): void => {
    const enc = gs.floor.encounters[index];
    startFloorCombat(data, gs, index, surprised);
    setCmode(MENU);
    if (enc) narrate({ kind: "combat-start", foes: [...new Set(enc.foes.map((f) => f.name))], ...(surprised ? { surprised } : {}), ...(enc.title ? { title: enc.title } : {}) });
  };

  const doStep = (dx: number, dy: number, confirmed: boolean): void => {
    setConfirm(null);
    const r = step(data, gs, dx, dy, { confirm: confirmed });
    if (r.confirm) { setConfirm({ dx, dy, label: r.confirm }); flush(); return; }
    if (r.blocked) say2(`Blocked: ${r.blocked}.`);
    else setPrompt(null);
    for (const e of r.events) {
      if (e.kind === "room") narrate({ kind: "room", role: e.role, roomId: e.roomId });
      else if (e.kind === "treasure" && e.items.length > 0) narrate({ kind: "treasure", items: e.items });
      else if (e.kind === "combat") beginFight(e.index, e.surprised);
    }
    if (r.moved && (steps.current += 1) % AUTOSAVE_STEPS === 0) save();
    flush();
  };

  const rest = (long: boolean): void => {
    const r = long ? longRest(data, gs) : shortRest(data, gs);
    if (r.interrupted) {
      startWanderingCombat(data, gs, r.interrupted.foes, r.interrupted.positions);
      setCmode(MENU);
      narrate({ kind: "combat-start", foes: [...new Set(r.interrupted.foes)] });
    } else if (!r.ok) say2(r.reason ?? "You cannot rest now.", "yellow");
    else save();
    flush();
  };

  const quit = (): void => { save(); props.onExit(); };

  const commonKey = (input: string): boolean => {
    if (input === "i") { setView("inventory"); return true; }
    if (input === "b") { setView("spells"); return true; }
    if (input === "C") { setView("sheet"); return true; }
    if (input === "g") { setView("gm"); return true; }
    if (input === "?") { setView("help"); return true; }
    if (input === "S") { save(); say2("Game saved.", "green"); return true; }
    if (input === "L") {
      const p = pendingChoices(data, gs);
      if (p.asi || p.subclass || p.fightingStyle || p.option) setView("levelup"); else say2("No level-up choices waiting.");
      return true;
    }
    if (input === "q") { quit(); return true; }
    return false;
  };

  const exploreKey = (input: string, key: Key): void => {
    if (confirm) {
      if (input === "y" || input === "Y" || key.return) doStep(confirm.dx, confirm.dy, true);
      else { setConfirm(null); setPrompt(null); }
      return;
    }
    const d = direction(input, key);
    if (d) { doStep(d[0], d[1], false); return; }
    if (key.escape) { quit(); return; }
    if (commonKey(input)) return;
    switch (input) {
      case "c": setView("sheet"); return;
      case ">": {
        const err = descend(data, gs);
        if (err) say2(err, "yellow");
        else { setPrompt(null); narrate({ kind: "descend", depth: gs.depth }); save(); }
        flush();
        return;
      }
      case "f": {
        const list = unawareSpotted(data, gs);
        const lead = gs.floor.positions[0] as Pos;
        const near = list.sort((a, b) => Math.min(...(gs.floor.encounters[a]?.foes ?? []).map((f) => distanceFeet(f.pos, lead))) - Math.min(...(gs.floor.encounters[b]?.foes ?? []).map((f) => distanceFeet(f.pos, lead))))[0];
        if (near === undefined) { say2("No unaware enemies in sight to ambush.", "yellow"); return; }
        const surprised = ambushRoll(data, gs, near);
        beginFight(near, surprised);
        flush();
        return;
      }
      case "l": {
        const r = toggleLight(data, gs);
        say2(r === "lit" ? "Light!" : r === "snuffed" ? "You put the light out." : "Nothing to light.", r === "none" ? "red" : "yellow");
        flush();
        return;
      }
      case "r": rest(false); return;
      case "R": rest(true); return;
      case ".": case "5": passTime(data, gs, 6); gs.turn += 1; say2("You wait and listen."); flush(); return;
      default: return;
    }
  };

  // ---------------------------------------------------------------- combat actions

  const act = (f: Parameters<typeof playerAct>[2], okText?: string): boolean => {
    const err = playerAct(data, gs, f);
    if (err) { say2(err, "red"); flush(); return false; }
    setPrompt(okText ? { text: okText, color: "gray" } : null);
    setCmode(MENU);
    flush();
    return true;
  };

  const endTurn = (): void => { endPlayerTurn(data, gs); setCmode(MENU); setPrompt(null); flush(); };

  /** After the spell (and any Metamagic) is chosen: cast a self spell at once, else pick creatures or aim an area. */
  const aimSpell = (sp: Spell, slot: number | undefined, meta: string[], transmute: string | undefined): void => {
    const s = gs.combat as CombatState;
    const me = currentActor(s);
    const extra = { ...(meta.length > 0 ? { meta } : {}), ...(transmute ? { transmute } : {}) };
    const tk = targetingKind(sp, me);
    if (tk === "self") { castNow(sp.name, slot, {}, meta, transmute); return; }
    if (tk === "creatures") { setCmode({ kind: "cast-target", spell: sp.name, slot, index: 0, picked: [], ...extra }); setPrompt(null); return; }
    const foe = s.combatants.filter((c) => c.side === "foes" && alive(c) && partySees(s, c)).sort((a, b) => distanceFeet(me.pos, a.pos) - distanceFeet(me.pos, b.pos))[0];
    setCmode({ kind: "cast-point", spell: sp.name, slot, cursor: foe ? { ...foe.pos } : { ...me.pos }, ...extra });
    setPrompt(null);
  };

  const combatKey = (input: string, key: Key): void => {
    const s = gs.combat as CombatState;
    if (!awaitingPlayer(gs)) { if (commonKey(input)) return; return; }
    const me = currentActor(s);
    const ctx = { data, rng: undefined as never };
    void ctx;
    const d = direction(input, key);
    const back = (): void => { setCmode(MENU); setPrompt(null); };
    switch (cmode.kind) {
      case "menu": {
        if (d) {
          const dest = { x: me.pos.x + d[0], y: me.pos.y + d[1] };
          const foe = s.combatants.find((c) => c.side === "foes" && alive(c) && c.pos.x === dest.x && c.pos.y === dest.y);
          if (foe) {
            const opt = attackOptions(me)[0];
            if (!opt) { say2("You have no attack.", "red"); return; }
            act((cx, st, c) => { attackAction(cx, st, c, foe.id, opt.name); });
          } else act((cx, st, c) => { const r = moveTo(cx, st, c, dest); if (r.stoppedBecause) say(gs, `Stopped: ${r.stoppedBecause}.`, "warn"); });
          return;
        }
        if (commonKey(input)) return;
        switch (input) {
          case "a": {
            const opts = attackOptions(me);
            if (opts.length === 0) { say2("You have no attack.", "red"); return; }
            if (opts.length === 1) setCmode({ kind: "attack-target", option: (opts[0] as { name: string }).name, index: 0 });
            else setCmode({ kind: "attack-option", index: 0 });
            setPrompt(null);
            return;
          }
          case "c": {
            if (me.spells.length === 0) { say2("You know no spells.", "yellow"); return; }
            setCmode({ kind: "cast-spell", index: 0 }); setPrompt(null); return;
          }
          case "m": setCmode({ kind: "move", cursor: { ...me.pos } }); setPrompt(null); return;
          case "f": {
            if (featureRows({ data, rng: undefined as never }, s, me).length === 0) { say2("You have no class features to use in a fight yet.", "yellow"); return; }
            setCmode({ kind: "feature", index: 0 }); setPrompt(null); return;
          }
          case "d": act((_cx, st, c) => dodge(st, c), "You focus on defence."); return;
          case "D": act((_cx, st, c) => dash(st, c), "You dash: extra movement this turn."); return;
          case "x": act((_cx, st, c) => disengage(st, c), "You disengage: no opportunity attacks this turn."); return;
          case "H": act((cx, st, c) => { const ok = hide(cx, st, c); say(gs, ok ? `${c.name} is hidden.` : `${c.name} fails to hide.`, ok ? "good" : "warn"); }); return;
          case "l": act((_cx, st, c) => toggleCombatLight(st, c)); return;
          case "s": act((_cx, st, c) => standUp(st, c)); return;
          case "p": {
            if (potionRows(data, pc(gs)).length === 0) { say2("No healing potions.", "yellow"); return; }
            setCmode({ kind: "potion", index: 0 }); setPrompt(null); return;
          }
          case "h": {
            if (adjacentAllies(s, me, false).length === 0) { say2("No ally within 5 feet to help.", "yellow"); return; }
            setCmode({ kind: "help-target", index: 0 }); setPrompt(null); return;
          }
          case "e": endTurn(); return;
          default: return;
        }
      }
      case "move": {
        if (key.escape) { back(); return; }
        if (d) { setCmode({ kind: "move", cursor: moveCursor(s, cmode.cursor, d[0], d[1]) }); return; }
        if (key.return) { const dest = cmode.cursor; act((cx, st, c) => { const r = moveTo(cx, st, c, dest); if (r.stoppedBecause) say(gs, `Stopped: ${r.stoppedBecause}.`, "warn"); }); }
        return;
      }
      case "attack-option": {
        if (key.escape) { back(); return; }
        const opts = attackOptions(me);
        const ni = listKey(input, key, cmode.index, opts.length);
        if (ni !== null) { setCmode({ ...cmode, index: ni }); return; }
        if (key.return) { const o = opts[cmode.index]; if (o) setCmode({ kind: "attack-target", option: o.name, index: 0 }); }
        return;
      }
      case "attack-target": {
        if (key.escape) { back(); return; }
        const opt = me.attacks.find((a) => a.name === cmode.option);
        if (!opt) { back(); return; }
        const rowsT = attackTargets(s, me, opt);
        const ni = key.tab ? (cmode.index + 1) % Math.max(1, rowsT.length) : listKey(input, key, cmode.index, rowsT.length);
        if (ni !== null) { setCmode({ ...cmode, index: ni }); return; }
        if (key.return) {
          const t = rowsT[cmode.index];
          if (!t) { say2("No target in sight.", "yellow"); return; }
          if (t.blocked) { say2(t.blocked, "red"); return; }
          act((cx, st, c) => { attackAction(cx, st, c, t.c.id, opt.name); });
        }
        return;
      }
      case "cast-spell": {
        if (key.escape) { back(); return; }
        const list = spellRows({ data, rng: undefined as never }, me);
        const ni = listKey(input, key, cmode.index, list.length);
        if (ni !== null) { setCmode({ ...cmode, index: ni }); return; }
        if (!key.return) return;
        const row = list[cmode.index];
        if (!row) return;
        if (!row.usable) { say2(`${row.name}: ${row.reason ?? "not now"}`, "red"); return; }
        const slot = slotChoices(me, row.spell)[0];
        // Sorcerers choose Metamagic before aiming (Distant changes the range, Twinned needs a second target).
        if (metaRows(me, row.spell, slot ?? row.spell.level).length > 0) {
          setCmode({ kind: "cast-meta", spell: row.name, slot, index: 0, picked: row.quicken ? ["Quickened Spell"] : [], locked: Boolean(row.quicken) });
          setPrompt(null);
          return;
        }
        aimSpell(row.spell, slot, [], undefined);
        return;
      }
      case "cast-meta": {
        if (key.escape) { setCmode({ kind: "cast-spell", index: 0 }); setPrompt(null); return; }
        const sp = data.spells.find(cmode.spell);
        if (!sp) { back(); return; }
        const rowsM = metaRows(me, sp, cmode.slot ?? sp.level);
        const ni = listKey(input, key, cmode.index, rowsM.length);
        if (ni !== null) { setCmode({ ...cmode, index: ni }); return; }
        const cur = rowsM[cmode.index];
        if (input === " " && cur) {
          if (cur.blocked) { say2(`${cur.name}: ${cur.blocked}`, "red"); return; }
          if (cmode.locked && cur.name === "Quickened Spell") { say2("Your action is spent: this spell needs Quickened Spell.", "yellow"); return; }
          const on = cmode.picked.includes(cur.name) && (cur.transmute === undefined || cmode.transmute === cur.transmute);
          const picked = on ? cmode.picked.filter((x) => x !== cur.name) : [...cmode.picked.filter((x) => x !== cur.name), cur.name];
          const transmute = cur.name === "Transmuted Spell" ? (on ? undefined : cur.transmute) : cmode.transmute;
          setCmode({ kind: "cast-meta", spell: cmode.spell, slot: cmode.slot, index: cmode.index, picked, locked: cmode.locked, ...(transmute ? { transmute } : {}) });
          return;
        }
        if (key.return) aimSpell(sp, cmode.slot, cmode.picked, cmode.transmute);
        return;
      }
      case "cast-target": case "cast-point": {
        if (key.escape) { setCmode({ kind: "cast-spell", index: 0 }); setPrompt(null); return; }
        const sp = data.spells.find(cmode.spell);
        if (!sp) { back(); return; }
        if (input === "[" || input === "]") {
          const ch = slotChoices(me, sp);
          if (ch.length === 0 || cmode.slot === undefined) return;
          const i = ch.indexOf(cmode.slot);
          const next = ch[Math.max(0, Math.min(ch.length - 1, i + (input === "]" ? 1 : -1)))];
          setCmode({ ...cmode, slot: next });
          return;
        }
        if (cmode.kind === "cast-point") {
          if (d) { setCmode({ ...cmode, cursor: moveCursor(s, cmode.cursor, d[0], d[1]) }); return; }
          if (key.tab) {
            const foes = s.combatants.filter((c) => c.side === "foes" && alive(c) && partySees(s, c));
            const i = foes.findIndex((f) => f.pos.x === cmode.cursor.x && f.pos.y === cmode.cursor.y);
            const nf = foes[(i + 1) % Math.max(1, foes.length)];
            if (nf) setCmode({ ...cmode, cursor: { ...nf.pos } });
            return;
          }
          if (key.return) {
            const pv = areaPreview(s, me, sp, cmode.cursor, cmode.meta);
            if (pv.error) { say2(pv.error, "red"); return; }
            castNow(sp.name, cmode.slot, { point: cmode.cursor }, cmode.meta, cmode.transmute);
          }
          return;
        }
        const rowsT = spellTargets(s, me, sp, cmode.meta);
        const ni = key.tab ? (cmode.index + 1) % Math.max(1, rowsT.length) : listKey(input, key, cmode.index, rowsT.length);
        if (ni !== null) { setCmode({ ...cmode, index: ni }); return; }
        const cur = rowsT[cmode.index];
        if (input === " " && cur) {
          const picked = cmode.picked.includes(cur.c.id) ? cmode.picked.filter((x) => x !== cur.c.id) : [...cmode.picked, cur.c.id];
          setCmode({ ...cmode, picked });
          return;
        }
        if (key.return) {
          const ids = cmode.picked.length > 0 ? cmode.picked : cur ? [cur.c.id] : [];
          if (ids.length === 0) { say2("No target.", "yellow"); return; }
          if (cmode.picked.length === 0 && cur?.blocked) { say2(cur.blocked, "red"); return; }
          castNow(sp.name, cmode.slot, { targetIds: ids }, cmode.meta, cmode.transmute);
        }
        return;
      }
      case "potion": {
        if (key.escape) { back(); return; }
        const list = potionRows(data, pc(gs));
        const ni = listKey(input, key, cmode.index, list.length);
        if (ni !== null) { setCmode({ ...cmode, index: ni }); return; }
        if (key.return) { const p = list[cmode.index]; if (p) setCmode({ kind: "potion-target", item: p.name, index: 0 }); }
        return;
      }
      case "potion-target": {
        if (key.escape) { setCmode({ kind: "potion", index: 0 }); return; }
        const list = adjacentAllies(s, me, true);
        const ni = listKey(input, key, cmode.index, list.length);
        if (ni !== null) { setCmode({ ...cmode, index: ni }); return; }
        if (key.return) {
          const t = list[cmode.index];
          if (!t) return;
          const err = combatPotion(data, gs, cmode.item, t.id);
          if (err) say2(err, "red"); else { setCmode(MENU); setPrompt(null); }
          flush();
        }
        return;
      }
      case "feature": {
        if (key.escape) { back(); return; }
        const list = featureRows({ data, rng: undefined as never }, s, me);
        const ni = listKey(input, key, cmode.index, list.length);
        if (ni !== null) { setCmode({ ...cmode, index: ni }); return; }
        if (!key.return) return;
        const row = list[cmode.index];
        if (!row) return;
        if (row.blocked) { say2(`${row.name}: ${row.blocked}`, "red"); return; }
        if (row.target === "ally" || row.target === "foe") {
          if (featureTargets(s, me, row.id).length === 0) { say2(row.target === "ally" ? "No ally in reach." : "No foe in reach.", "yellow"); return; }
          setCmode({ kind: "feature-target", id: row.id, index: 0 }); setPrompt(null); return;
        }
        if (row.target === "beast") { setCmode({ kind: "feature-beast", id: row.id, index: 0, all: false }); setPrompt(null); return; }
        if (row.target === "point") {
          const foe = s.combatants.filter((c) => c.side === "foes" && alive(c) && partySees(s, c)).sort((a, b) => distanceFeet(me.pos, a.pos) - distanceFeet(me.pos, b.pos))[0];
          setCmode({ kind: "feature-point", id: row.id, cursor: foe ? { ...foe.pos } : { ...me.pos } }); setPrompt(null); return;
        }
        act((cx, st, c) => useFeature(cx, st, c, row.id));
        return;
      }
      case "feature-beast": {
        if (key.escape) { setCmode({ kind: "feature", index: 0 }); return; }
        if (key.tab) { setCmode({ ...cmode, all: !cmode.all, index: 0 }); return; }
        const list = beastOptions({ data, rng: undefined as never }, me, cmode.all);
        const ni = listKey(input, key, cmode.index, list.length);
        if (ni !== null) { setCmode({ ...cmode, index: ni }); return; }
        if (key.return) { const b = list[cmode.index]; const id = cmode.id; if (b) act((cx, st, c) => useFeature(cx, st, c, id, { beast: b.name })); }
        return;
      }
      case "feature-target": {
        if (key.escape) { setCmode({ kind: "feature", index: 0 }); return; }
        const list = featureTargets(s, me, cmode.id);
        const ni = key.tab ? (cmode.index + 1) % Math.max(1, list.length) : listKey(input, key, cmode.index, list.length);
        if (ni !== null) { setCmode({ ...cmode, index: ni }); return; }
        if (key.return) { const t = list[cmode.index]; const id = cmode.id; if (t) act((cx, st, c) => useFeature(cx, st, c, id, { targetId: t.id })); }
        return;
      }
      case "feature-point": {
        if (key.escape) { setCmode({ kind: "feature", index: 0 }); return; }
        if (d) { setCmode({ ...cmode, cursor: moveCursor(s, cmode.cursor, d[0], d[1]) }); return; }
        if (key.tab) {
          const foes = s.combatants.filter((c) => c.side === "foes" && alive(c) && partySees(s, c));
          const i = foes.findIndex((f) => f.pos.x === cmode.cursor.x && f.pos.y === cmode.cursor.y);
          const nf = foes[(i + 1) % Math.max(1, foes.length)];
          if (nf) setCmode({ ...cmode, cursor: { ...nf.pos } });
          return;
        }
        if (key.return) { const id = cmode.id; const point = cmode.cursor; act((cx, st, c) => useFeature(cx, st, c, id, { point })); }
        return;
      }
      case "help-target": {
        if (key.escape) { back(); return; }
        const list = adjacentAllies(s, me, false);
        const ni = listKey(input, key, cmode.index, list.length);
        if (ni !== null) { setCmode({ ...cmode, index: ni }); return; }
        if (key.return) { const t = list[cmode.index]; if (t) act((_cx, st, c) => help(st, c, t.id), `You help ${t.name}: their next attack has advantage.`); }
        return;
      }
    }
  };

  const castNow = (spell: string, slot: number | undefined, req: { targetIds?: string[]; point?: Pos }, meta: readonly string[] = [], transmute?: string): void => {
    act((cx, st, c) => {
      const r = castSpell(cx, st, c, { spell, ...(slot !== undefined ? { slotLevel: slot } : {}), ...req, ...(meta.length > 0 ? { metamagic: meta } : {}), ...(transmute ? { transmute } : {}) });
      if (r.narrativeOnly && r.note) say(gs, `${spell}: ${r.note}`, "info");
    });
  };

  const inputActive = view === "main" && (diceIdle || svc.ui.dice === "off") && !ended.current;
  useKeys((input, key) => {
    if (gs.phase === "explore") exploreKey(input, key);
    else if (gs.phase === "combat" && gs.combat) combatKey(input, key);
  }, { isActive: inputActive });

  // ---------------------------------------------------------------- layout

  const H = Math.max(10, rows - 1);
  const W = columns;
  const sideW = W >= 120 ? 40 : W >= 100 ? 36 : 32;
  const bottomH = H >= 40 ? 13 : H >= 30 ? 11 : 9;
  const mapW = W - sideW;
  const mapH = H - bottomH;
  const viewW = Math.max(10, mapW - 2);
  const viewH = Math.max(3, mapH - 3);

  const inCombat = gs.phase === "combat" && gs.combat !== null;
  const s = gs.combat;
  const me = s ? pcCombatant(s) : null;
  const myTurn = inCombat && awaitingPlayer(gs);

  const { mapRows, preview } = useMemo(() => {
    if (inCombat && s) {
      const cur = currentActor(s);
      const base = combatScene(data, gs, g, cur.id, gs.bossName);
      const highlight = new Map<string, Color>();
      let cursor: Pos | undefined;
      let pv: { cells: Set<string>; targets: Combatant[]; error: string | null } | null = null;
      if (myTurn && me) {
        if (cmode.kind === "move") { for (const k of reachable(s, me).keys()) highlight.set(k, "blue"); cursor = cmode.cursor; }
        if (cmode.kind === "attack-target") {
          const opt = me.attacks.find((a) => a.name === cmode.option);
          const t = opt ? attackTargets(s, me, opt)[cmode.index] : undefined;
          if (t) { highlight.set(posKey(t.c.pos), t.blocked ? "gray" : "red"); cursor = t.c.pos; }
        }
        if (cmode.kind === "cast-target") {
          const sp = data.spells.find(cmode.spell);
          const list = sp ? spellTargets(s, me, sp, cmode.meta) : [];
          for (const id of cmode.picked) { const c = s.combatants.find((x) => x.id === id); if (c) highlight.set(posKey(c.pos), "magenta"); }
          const t = list[cmode.index];
          if (t) { cursor = t.c.pos; if (!highlight.has(posKey(t.c.pos))) highlight.set(posKey(t.c.pos), t.blocked ? "gray" : "magenta"); }
        }
        if (cmode.kind === "cast-point") {
          const sp = data.spells.find(cmode.spell);
          if (sp) { pv = areaPreview(s, me, sp, cmode.cursor, cmode.meta); for (const k of pv.cells) highlight.set(k, pv.error ? "gray" : "magenta"); }
          cursor = cmode.cursor;
        }
        if (cmode.kind === "feature-target") {
          const t = featureTargets(s, me, cmode.id)[cmode.index];
          if (t) { cursor = t.pos; highlight.set(posKey(t.pos), t.side === me.side ? "cyan" : "red"); }
        }
        if (cmode.kind === "feature-point") {
          const optName = cmode.id.startsWith("form-ability:") ? cmode.id.slice("form-ability:".length) : "Breath Weapon";
          const opt = me.attacks.find((a) => a.name === optName);
          if (opt) {
            try { const r = saveAbilityTargets(s, me, opt, cmode.cursor); pv = { cells: new Set(r.cells.map(posKey)), targets: r.targets, error: null }; }
            catch (e) { pv = { cells: new Set(), targets: [], error: (e as Error).message }; }
            for (const k of pv.cells) highlight.set(k, pv.error ? "gray" : "magenta");
          }
          cursor = cmode.cursor;
        }
        if (cmode.kind === "potion-target" || cmode.kind === "help-target") {
          const t = adjacentAllies(s, me, cmode.kind === "potion-target")[cmode.index];
          if (t) cursor = t.pos;
        }
      }
      const focus = cursor ?? (partySees(s, cur) ? cur.pos : (me ?? cur).pos);
      const vp = viewportAround(s.env, focus, viewW, viewH);
      return { mapRows: sceneRows({ ...base, highlight, ...(cursor ? { cursor } : {}) }, vp), preview: pv };
    }
    const base = exploreScene(data, gs, g);
    const vp = viewportAround(gs.floor.layout.env, gs.floor.positions[0] as Pos, viewW, viewH);
    return { mapRows: sceneRows(base, vp), preview: null };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ver, cmode, viewW, viewH, inCombat, myTurn, gs.depth]);

  // ---------------------------------------------------------------- sub-screens

  const api: GameApi = {
    gs, flush, close: () => { setView("main"); flush(); }, narrate, gmPending: gmPending > 0, gmError, exit: () => { save(); props.onExit(); },
  };
  if (view === "inventory") return <Inventory api={api} />;
  if (view === "spells") return <Spellbook api={api} />;
  if (view === "sheet") return <Sheet api={api} />;
  if (view === "gm") return <GmChat api={api} />;
  if (view === "help") return <HelpScreen onClose={() => setView("main")} />;
  if (view === "levelup") return <LevelUp api={api} />;
  if (view === "report" && report) return <ReportScreen report={report} onClose={closeReport} gs={gs} />;
  if (view === "end") return <EndScreen api={api} onExit={props.onExit} />;

  // ---------------------------------------------------------------- prompt line and side panel

  const promptLine = ((): { text: string; color: Color } => {
    if (confirm) return { text: `Step into ${confirm.label}? (y/n)`, color: "yellowBright" };
    if (prompt) return prompt;
    if (!diceIdle && svc.ui.dice !== "off") return { text: "Rolling... [space] skip  [esc] skip all", color: "gray" };
    if (inCombat) {
      if (!myTurn) return { text: s && !s.over ? `${currentActor(s).name} acts...` : "The fight is over.", color: "gray" };
      switch (cmode.kind) {
        case "menu": return { text: "arrows step/attack  a attack  c cast  f features  m move  d dodge  D dash  x disengage  h help  H hide  p potion  s stand  l light  e end turn", color: "gray" };
        case "move": return { text: "Move: arrows pick a square, Enter go, Esc back", color: "cyan" };
        case "attack-option": return { text: "Attack: pick a weapon, Enter, Esc back", color: "cyan" };
        case "attack-target": return { text: "Target: up/down or Tab, Enter attack, Esc back", color: "cyan" };
        case "cast-spell": return { text: "Cast: pick a spell, Enter, Esc back", color: "cyan" };
        case "cast-meta": return { text: `Metamagic (${me?.uses["feat:Sorcery Points"] ?? 0} SP): Space toggle, Enter aim, Esc back${cmode.picked.length ? `  [${cmode.picked.map((n) => (n === "Transmuted Spell" && cmode.transmute ? `Transmuted: ${cmode.transmute}` : n)).join(", ")}]` : ""}`, color: "cyan" };
        case "cast-target": return { text: "Targets: up/down, Space add more, [ ] slot level, Enter cast, Esc back", color: "cyan" };
        case "cast-point": return { text: preview?.error ? preview.error : `Aim: arrows move, Tab next foe, [ ] slot level, Enter cast (${preview?.targets.length ?? 0} caught)`, color: preview?.error ? "red" : "cyan" };
        case "potion": return { text: "Potion: pick one, Enter, Esc back", color: "cyan" };
        case "potion-target": case "help-target": case "feature-target": return { text: "Who? up/down, Enter, Esc back", color: "cyan" };
        case "feature-beast": { const b = s && me ? beastOptions({ data, rng: undefined as never }, me, cmode.all)[cmode.index] : undefined; return { text: `${b ? `${b.name}: CR ${b.cr}, ${b.hp} HP, AC ${b.ac}, ${b.speed}${b.elemental ? ", 2 uses" : ""}. ` : ""}Enter shift, Tab ${cmode.all ? "best forms" : "all forms"}, Esc back`, color: "cyan" }; }
        case "feature": { const r = s && me ? featureRows({ data, rng: undefined as never }, s, me)[cmode.index] : undefined; return { text: r ? `${r.name}: ${r.detail}. Enter ${r.toggle ? "toggle" : "use"}, Esc back` : "Features: Esc back", color: "cyan" }; }
        case "feature-point": return { text: preview?.error ? preview.error : `Aim: arrows move, Tab next foe, Enter ${cmode.id === "breath-weapon" ? "breathe" : "use"} (${preview?.targets.length ?? 0} caught)`, color: preview?.error ? "red" : "cyan" };
      }
    }
    if (partyInDarkness(data, gs)) return { text: "It is pitch dark. Press l to light a torch.", color: "red" };
    return { text: "? help  arrows/1-9 move  > stairs  f ambush  l light  r/R rest  i items  b spells  c sheet  g ask GM  L level up  q quit", color: "gray" };
  })();

  const modeList = ((): { title: string; items: ListItem[]; index: number } | null => {
    if (!myTurn || !s || !me) return null;
    const ctx = { data, rng: undefined as never };
    switch (cmode.kind) {
      case "attack-option": return { title: "Attack with", index: cmode.index, items: attackOptions(me).map((o) => ({ label: o.name, hint: o.kind === "multiattack" ? "all" : `${signed(o.toHit)} ${o.damage.map((x) => x.dice).join("+")}` })) };
      case "attack-target": {
        const opt = me.attacks.find((a) => a.name === cmode.option);
        return { title: `${cmode.option}: target`, index: cmode.index, items: opt ? attackTargets(s, me, opt).map((t) => ({ label: t.c.name, hint: t.blocked ? shortReason(t.blocked) : `${t.feet} ft`, disabled: !!t.blocked })) : [] };
      }
      case "cast-spell": return { title: "Cast", index: cmode.index, items: spellRows(ctx, me).map((r) => ({ label: r.name, hint: r.usable ? `${r.level === 0 ? "cantrip" : `L${r.level}`}${r.quicken ? " quick" : ""}` : (r.reason ?? "no"), disabled: !r.usable })) };
      case "cast-meta": {
        const sp = data.spells.find(cmode.spell);
        return {
          title: `${cmode.spell}: Metamagic`, index: cmode.index,
          items: sp ? metaRows(me, sp, cmode.slot ?? sp.level).map((r) => ({
            label: r.transmute ? `${r.name}: ${r.transmute}` : r.name, hint: r.blocked ? shortReason(r.blocked) : `${r.cost} SP`, disabled: Boolean(r.blocked),
            marked: cmode.picked.includes(r.name) && (r.transmute === undefined || r.transmute === cmode.transmute),
          })) : [],
        };
      }
      case "cast-target": {
        const sp = data.spells.find(cmode.spell);
        return { title: `${cmode.spell}${cmode.slot ? ` (slot ${cmode.slot})` : ""}`, index: cmode.index, items: sp ? spellTargets(s, me, sp, cmode.meta).map((t) => ({ label: t.c.id === me.id ? `${t.c.name} (you)` : t.c.name, hint: t.blocked ? shortReason(t.blocked) : `${t.feet} ft`, disabled: !!t.blocked, marked: cmode.picked.includes(t.c.id), color: t.c.side === me.side ? "cyan" : "red" })) : [] };
      }
      case "cast-point": return { title: `${cmode.spell}${cmode.slot ? ` (slot ${cmode.slot})` : ""}`, index: 0, items: (preview?.targets ?? []).map((t) => (partySees(s, t) ? { label: t.name, color: t.side === me.side ? "cyan" : "red", hint: t.side === me.side ? "ally!" : "" } : { label: "something unseen", color: "gray" })) };
      case "potion": return { title: "Potion", index: cmode.index, items: potionRows(data, pc(gs)).map((p) => ({ label: `${p.name} x${p.qty}`, hint: p.dice })) };
      case "potion-target": return { title: `${cmode.item} for`, index: cmode.index, items: adjacentAllies(s, me, true).map((c) => ({ label: c.name, hint: `${c.hp}/${c.maxHp}` })) };
      case "help-target": return { title: "Help", index: cmode.index, items: adjacentAllies(s, me, false).map((c) => ({ label: c.name })) };
      case "feature": return { title: "Class features", index: cmode.index, items: featureRows(ctx, s, me).map((r) => ({ label: r.toggle ? `${r.name} [${r.on ? "on" : "off"}]` : r.name, hint: r.blocked ? shortReason(r.blocked) : r.cost === "free" ? "free" : r.cost, disabled: !!r.blocked })) };
      case "feature-target": return { title: "Use on", index: cmode.index, items: featureTargets(s, me, cmode.id).map((c) => ({ label: c.name, hint: `${c.hp}/${c.maxHp}`, color: c.side === me.side ? "cyan" : "red" })) };
      case "feature-beast": return { title: cmode.all ? "Wild Shape: every legal form" : "Wild Shape: best forms", index: cmode.index, items: beastOptions(ctx, me, cmode.all).map((b) => ({ label: `${b.name} (CR ${b.cr})`, hint: `${b.hp}hp AC${b.ac}${b.elemental ? " 2 uses" : ""}` })) };
      case "feature-point": return { title: cmode.id.startsWith("form-ability:") ? cmode.id.slice("form-ability:".length) : "Breath Weapon", index: 0, items: (preview?.targets ?? []).map((t) => (partySees(s, t) ? { label: t.name, color: t.side === me.side ? "cyan" : "red", hint: t.side === me.side ? "ally!" : "" } : { label: "something unseen", color: "gray" })) };
      default: return null;
    }
  })();

  const sideInner = sideW - 2;
  const listRows = Math.max(3, Math.floor((mapH - 2) / 2) - 2);
  const side = inCombat && s ? (
    <CombatSide gs={gs} g={g} width={sideW} maxRows={modeList ? Math.max(2, Math.floor((mapH - 2) / 4)) : Math.max(3, Math.floor((mapH - 4) / 2))}>
      {myTurn && me ? <Box marginTop={0}><TurnLine me={me} g={g} /></Box> : null}
      {myTurn && me && me.slots.some((n) => n > 0) ? <Text color="magenta" wrap="truncate">{`Slots ${me.slots.map((n, i) => (n > 0 ? `${i + 1}:${n}` : "")).filter(Boolean).join(" ")}`}</Text> : null}
      {modeList ? (
        <Box flexDirection="column" marginTop={0}>
          <Text color="yellowBright" bold wrap="truncate">{clip(modeList.title, sideInner, g)}</Text>
          <SelectList items={modeList.items} index={modeList.index} height={listRows} width={sideInner} g={g} active={cmode.kind !== "cast-point" && cmode.kind !== "feature-point"} />
        </Box>
      ) : null}
    </CombatSide>
  ) : <ExploreSide data={data} gs={gs} g={g} width={sideW} />;

  const logW = Math.floor(W * 0.56);
  const gmW = W - logW;
  const bottomInner = bottomH - 2;
  const title = inCombat ? `Battle - floor ${gs.depth}` : `Floor ${gs.depth}${gs.depth === gs.finalDepth ? " (lair)" : ""}`;
  const spotted = !inCombat ? gs.floor.encounters.filter((e) => e.spotted && !e.cleared).length : 0;
  void spotted; void describeFoes; void byId;

  return (
    <Box flexDirection="column" width={W} height={H}>
      <Box flexDirection="row" height={mapH}>
        <Panel title={title} g={g} width={mapW} height={mapH} color={inCombat ? "red" : "gray"}>
          <MapView rows={mapRows} />
          <Text color={promptLine.color} wrap="truncate">{clip(promptLine.text, viewW, g)}</Text>
        </Panel>
        <Panel title={inCombat ? "Initiative" : "Party"} g={g} width={sideW} height={mapH} color={inCombat ? "red" : "gray"}>
          {side}
        </Panel>
      </Box>
      <Box flexDirection="row" height={bottomH}>
        {!diceIdle && svc.ui.dice !== "off" ? (
          <Panel title="Dice" g={g} width={W} height={bottomH} color="yellow" heavy>
            <DiceTray queue={dice.queue} serial={dice.serial} speed={svc.ui.dice} g={g} width={W - 2} onConsume={consume} />
          </Panel>
        ) : (
          <>
            <Panel title="Log" g={g} width={logW} height={bottomH}>
              <LogPane messages={gs.messages} width={logW - 2} height={bottomInner} />
            </Panel>
            <Panel title={`GM: ${clip(svc.narrator.label, gmW - 12, g)}`} g={g} width={gmW} height={bottomH} color="magenta">
              <GmPane messages={gs.messages} width={gmW - 2} height={bottomInner} pending={gmPending > 0} error={gmError} g={g} />
            </Panel>
          </>
        )}
      </Box>
    </Box>
  );
}

export { Keys };
