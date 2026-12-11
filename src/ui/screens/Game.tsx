/**
 * The play screen and its controller. One job: turn key presses into calls on the game layer (explore.ts, battle.ts) and lay
 * out the map, side panel, log, GM pane and dice tray. Only local movement (WASD/arrows) and the view hotkeys are keys; every
 * action (attack, cast, rest, travel, searching...) is said to the GM in the chat view. The game state is one mutable object
 * (the save document); a version counter re-renders after every change. Companion and monster turns run on a timer once the
 * dice tray is idle (also while the chat is open), so every roll is seen before the next one happens.
 */
import { Box, Text, useWindowSize, type Key } from "ink";
import { type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { type CombatState, alive, currentActor, moveTo } from "../../engine/combat.js";
import type { RollEvent } from "../../engine/combat.js";
import type { Pos } from "../../engine/environment.js";
import {
  type CombatReport, awaitingPlayer, finishCombat, pcCombatant, pendingChoices, playerAct, runOtherTurn, startFloorCombat,
} from "../../game/battle.js";
import { partyInDarkness, passTime, step } from "../../game/explore.js";
import { type GameState, deleteSave, pc, saveGame, say } from "../../game/state.js";
import { runDmCommand } from "../../gm/dmCommands.js";
import type { NarrationEvent } from "../../gm/narrator.js";
import { newMemoryId, recordDeath } from "../../memory/index.js";
import { SuspendContext, useKeys, Keys, Panel } from "../components.js";
import { DiceTray, animatesWhenFast } from "../DiceTray.js";
import { direction } from "../keys.js";
import { MapView } from "../MapView.js";
import { CombatSide, ExploreSide, GmPane, LogPane, TurnLine } from "../panels.js";
import { DEFAULT_ZOOM, type Zoom, combatScene, exploreScene, partySees, renderScene, stepZoom, viewportAround, zoomCols, zoomPx, zoomRows } from "../scene.js";
import { drainFx, clearFx } from "../../engine/fx.js";
import { FxPlayer, ambientInputFor, paintFx } from "../fx/compose.js";
import { ambientFrame } from "../fx/ambientFx.js";
import { FX_TICK_MS } from "../fx/types.js";
import { ansiRows, cloneBuf } from "../pixel.js";
import { useSvc } from "../services.js";
import { type Color, clip } from "../theme.js";
import { CommandBar } from "./CommandBar.js";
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

/** The one-line key hint shown under the map. */
const KEY_HINT = "WASD move  Enter/Z talk to the GM (attack, cast, rest, travel...)  / command  +/- zoom  X back";

export function Game(props: { initial: GameState; fresh: boolean; onExit: () => void }): ReactNode {
  const svc = useSvc();
  const { data, glyphs: g } = svc;
  const { columns, rows } = useWindowSize();
  const gsRef = useRef(props.initial);
  const gs = gsRef.current;
  const [ver, setVer] = useState(0);
  const bump = useCallback(() => setVer((v) => v + 1), []);
  const [view, setView] = useState<View>("main");
  const [zoom, setZoom] = useState<Zoom>(DEFAULT_ZOOM);
  const [dice, setDice] = useState<{ queue: RollEvent[]; serial: number }>({ queue: [], serial: 0 });
  const [gmPending, setGmPending] = useState(0);
  const [gmError, setGmError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<{ text: string; color: Color } | null>(null);
  const [confirm, setConfirm] = useState<{ dx: number; dy: number; label: string } | null>(null);
  const [report, setReport] = useState<CombatReport | null>(null);
  /** The anywhere `/command` line is open (it covers whatever screen is showing). */
  const [cmdOpen, setCmdOpen] = useState(false);
  const outerSuspended = useContext(SuspendContext);
  const viewRef = useRef<View>("main");
  viewRef.current = view;
  /** The map is covered (command line open) or the whole app is suspended (terminal too small): the effect clock rests. */
  const hiddenRef = useRef(false);
  hiddenRef.current = cmdOpen || outerSuspended;
  /** The last atmosphere frame drew nothing, so idle ticks would redraw the same picture. */
  const ambientStillRef = useRef(false);
  const flushRef = useRef<() => void>(() => undefined);
  const ended = useRef(false);
  const steps = useRef(0);
  const fxRef = useRef(new FxPlayer());
  /** Effect clock: bumps redraw only the overlay. */
  const [fxTick, setFxTick] = useState(0);
  const diceIdle = dice.queue.length === 0;

  // ---------------------------------------------------------------- plumbing

  /** Saves the run. Post: true when it was written (or nothing needs saving); false after showing why it could not be. */
  const save = useCallback((): boolean => {
    const st = gsRef.current;
    if (st.phase === "dead" || st.phase === "won") return true;
    try { saveGame(st, svc.saveDir); return true; } catch (e) { setPrompt({ text: `Could not save: ${(e as Error).message}`, color: "red" }); return false; }
  }, [svc.saveDir]);
  /** Leaves to the title screen, unless the save failed: then the error stays on screen so no progress is lost silently. */
  const saveAndExit = (): void => { if (save()) props.onExit(); else setView("main"); };

  /** Starts a GM narration. Post: when it finishes (GM tools may have changed the game) the screen is flushed. */
  const narrate = useCallback((e: NarrationEvent): void => {
    const st = gsRef.current;
    setGmPending((p) => p + 1);
    void svc.narrator.narrate(e, st).then((n) => {
      say(st, n.text, "gm");
      setGmError(n.error ?? null);
    }).finally(() => { setGmPending((p) => p - 1); flushRef.current(); });
  }, [svc.narrator]);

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

  /** Redraws after any change. Post: rolls are queued for the dice tray, except while the chat is open (no tray is shown then). */
  const flush = useCallback((): void => {
    const st = gsRef.current;
    const rolls = st.rollQueue.splice(0);
    const speed = svc.ui.dice;
    const shown = speed === "off" || viewRef.current === "gm" ? [] : speed === "fast" ? rolls.filter(animatesWhenFast) : rolls;
    if (shown.length > 0) setDice((d) => ({ queue: [...d.queue, ...shown], serial: d.serial }));
    for (const e of drainFx()) fxRef.current.push(e);
    checkDeath();
    bump();
  }, [svc.ui.dice, checkDeath, bump]);
  flushRef.current = flush;

  const consume = useCallback((n: number, serial: number): void => {
    setDice((d) => (d.serial !== serial ? d : { queue: d.queue.slice(n), serial: d.serial + 1 }));
  }, []);

  const say2 = (text: string, color: Color = "gray"): void => setPrompt({ text, color });

  // Effect clock: effects advance every FX_TICK_MS; the weather and light atmosphere redraws about 3 times a second. It only runs
  // while the map is on screen, and an idle atmosphere with nothing to animate (clear daylight, no lights) causes no redraw at all.
  useEffect(() => {
    clearFx();
    let n = 0;
    const timer = setInterval(() => {
      n++;
      if (viewRef.current === "gm") { fxRef.current.clear(); return; }
      if (viewRef.current !== "main" || hiddenRef.current) return;
      if (fxRef.current.busy) { fxRef.current.advance(); setFxTick((t) => t + 1); } else if (n % 3 === 0 && !ambientStillRef.current) setFxTick((t) => t + 1);
    }, FX_TICK_MS);
    return () => clearInterval(timer);
  }, []);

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
    setPrompt(null);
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
    if ((view !== "main" && view !== "gm") || (!diceIdle && view !== "gm") || st.phase !== "combat" || !st.combat) return;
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

  // ---------------------------------------------------------------- keys

  /** Starts the fight at `index` that a step walked into. Post: combat state exists and the GM is told. */
  const beginFight = (index: number, surprised?: "party" | "foes"): void => {
    const enc = gs.floor.encounters[index];
    startFloorCombat(data, gs, index, surprised);
    if (enc) narrate({ kind: "combat-start", foes: [...new Set(enc.foes.map((f) => f.name))], ...(surprised ? { surprised } : {}), ...(enc.title ? { title: enc.title } : {}) });
  };

  /**
   * One exploration step (or the confirmation of a hazardous one). Pre: phase is explore. Post: the party moved, was blocked
   * (prompt shown), or a hazard confirmation is pending; encounters, rooms and treasure are narrated.
   */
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
      else if (e.kind === "event") narrate({ kind: "event", title: e.title, text: e.text });
    }
    if (r.moved && (steps.current += 1) % AUTOSAVE_STEPS === 0) save();
    flush();
  };

  const quit = saveAndExit;

  /**
   * Keys shared by exploration and combat: the view hotkeys (inventory, spells, sheet, help, save, level-up, quit) and the ones
   * that open the GM chat (Enter/Z, g, /, t). Pre: not in a text field. Post: true when the key was consumed. Throws: never.
   */
  const commonKey = (input: string, key: Key): boolean => {
    if (key.return || input === "g" || input === "t") { setView("gm"); return true; }
    if (input === "i") { setView("inventory"); return true; }
    if (input === "b") { setView("spells"); return true; }
    if (input === "C") { setView("sheet"); return true; }
    if (input === "?") { setView("help"); return true; }
    if (input === "S") { if (save()) say2("Game saved.", "green"); return true; }
    if (input === "L") {
      const p = pendingChoices(data, gs);
      if (p.asi || p.subclass || p.fightingStyle || p.option) setView("levelup"); else say2("No level-up choices waiting.");
      return true;
    }
    if (input === "+" || input === "=" || input === "-" || input === "_") {
      const next = stepZoom(zoom, input === "+" || input === "=" ? -1 : 1);
      setZoom(next);
      say2(`Map zoom: ${next}${next === zoom ? " (limit)" : ""}. + closer, - wider.`);
      return true;
    }
    if (input === "q") { quit(); return true; }
    return false;
  };

  /** Exploration keys: movement (with the hazard confirmation) and the common keys; Esc/X quits to the menu. */
  const exploreKey = (input: string, key: Key): void => {
    if (confirm) {
      if (input === "y" || input === "Y" || key.return) doStep(confirm.dx, confirm.dy, true);
      else { setConfirm(null); setPrompt(null); }
      return;
    }
    const d = direction(input, key);
    if (d) { doStep(d[0], d[1], false); return; }
    if (key.escape) { quit(); return; }
    commonKey(input, key);
  };

  /**
   * One step of the hero in combat. Pre: it is the player's turn. Post: the hero moved one cell (or the engine's refusal is
   * shown); stepping into a living foe never attacks, it only reminds the player to tell the GM.
   */
  const stepInCombat = (dx: number, dy: number): void => {
    const s = gs.combat as CombatState;
    const me = currentActor(s);
    const dest = { x: me.pos.x + dx, y: me.pos.y + dy };
    if (s.combatants.some((c) => c.side === "foes" && alive(c) && c.pos.x === dest.x && c.pos.y === dest.y)) {
      say2("Tell the GM how you attack (Enter or Z).", "yellow");
      return;
    }
    const err = playerAct(data, gs, (cx, st, c) => { const r = moveTo(cx, st, c, dest); if (r.stoppedBecause) say(gs, `Stopped: ${r.stoppedBecause}.`, "warn"); });
    if (err) say2(err, "red"); else setPrompt(null);
    flush();
  };

  /** Combat keys: single steps on the player's turn and the common keys. Every other action goes through the GM chat. */
  const combatKey = (input: string, key: Key): void => {
    if (commonKey(input, key)) return;
    if (!awaitingPlayer(gs)) return;
    const d = direction(input, key);
    if (d) stepInCombat(d[0], d[1]);
  };


  // "/" opens the command line on every screen except the GM chat (it has its own) and the run-ending ones.
  useKeys((input) => { if (input === "/") setCmdOpen(true); }, { isActive: !cmdOpen && view !== "gm" && view !== "end" && view !== "report" && !ended.current, raw: true });

  const inputActive = view === "main" && !cmdOpen && (diceIdle || svc.ui.dice === "off") && !ended.current;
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
  // The map area counts cells, not columns: a cell is 8x4 (normal), 4x2 (compact), 2x1 (far) or 1x0.5 (wide) terminal cells.
  // At least one cell (two for "wide"), never more than fits: a bigger floor would draw past the panel and hide the hero.
  const viewW = Math.max(1, Math.floor((mapW - 2) / zoomCols(zoom)));
  const rawViewH = Math.max(1, Math.floor((mapH - 3) / zoomRows(zoom)));
  const viewH = zoom === "wide" ? Math.max(2, rawViewH - (rawViewH % 2)) : rawViewH; // two map rows share one terminal row

  const inCombat = gs.phase === "combat" && gs.combat !== null;
  const s = gs.combat;
  const me = s ? pcCombatant(s) : null;
  const myTurn = inCombat && awaitingPlayer(gs);

  const scene = useMemo(() => {
    if (inCombat && s) {
      const cur = currentActor(s);
      const base = combatScene(data, gs, cur.id, zoom);
      const focus = partySees(s, cur) ? cur.pos : (me ?? cur).pos;
      const vp = viewportAround(s.env, focus, viewW, viewH);
      return { px: renderScene(base, vp), vp, env: s.env, visible: base.visible };
    }
    const base = exploreScene(data, gs, zoom);
    const env = gs.floor.layout.env;
    const vp = viewportAround(env, gs.floor.positions[0] as Pos, viewW, viewH);
    return { px: renderScene(base, vp), vp, env, visible: base.visible };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ver, viewW, viewH, zoom, inCombat, myTurn, gs.depth]);

  // Spell, ability and terrain animations plus the continuous atmosphere are painted over the memoized pixels, so only
  // the cheap overlay is redone on each effect tick (never the scene composition).
  const mapRows = useMemo(() => {
    const ambient = ambientFrame(ambientInputFor(scene.env, scene.vp), fxTick);
    ambientStillRef.current = ambient.cells.size === 0 && !ambient.wash;
    const frames = [...fxRef.current.frames(), ambient];
    if (frames.every((f) => f.cells.size === 0 && !f.wash)) return ansiRows(scene.px);
    const out = cloneBuf(scene.px);
    paintFx(out, scene.vp, zoomPx(zoom), scene.visible, frames);
    return ansiRows(out);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, fxTick]);

  // ---------------------------------------------------------------- sub-screens

  const api: GameApi = {
    gs, flush, close: () => { setView("main"); flush(); }, narrate, gmPending: gmPending > 0, gmError, exit: saveAndExit,
  };
  /** Keeps `screen` mounted (state intact) but hidden and key-silent while the command line is open over it. */
  const withCommandBar = (screen: ReactNode): ReactNode => (
    <>
      <SuspendContext.Provider value={outerSuspended || cmdOpen}>
        <Box flexDirection="column" display={cmdOpen ? "none" : "flex"}>{screen}</Box>
      </SuspendContext.Provider>
      {cmdOpen ? (
        <CommandBar data={data} gs={gs} g={g} flush={flush} onClose={() => { setCmdOpen(false); flush(); }}
          onHelp={() => { setCmdOpen(false); say(gs, "> /help", "gm"); for (const l of runDmCommand(data, gs, "/help")?.lines ?? []) say(gs, l, "gm"); setView("gm"); flush(); }} />
      ) : null}
    </>
  );
  if (view === "inventory") return withCommandBar(<Inventory api={api} />);
  if (view === "spells") return withCommandBar(<Spellbook api={api} />);
  if (view === "sheet") return withCommandBar(<Sheet api={api} />);
  if (view === "gm") return <GmChat api={api} />;
  if (view === "help") return withCommandBar(<HelpScreen onClose={() => setView("main")} />);
  if (view === "levelup") return withCommandBar(<LevelUp api={api} />);
  if (view === "report" && report) return <ReportScreen report={report} onClose={closeReport} gs={gs} />;
  if (view === "end") return <EndScreen api={api} onExit={props.onExit} />;

  // ---------------------------------------------------------------- prompt line and side panel

  const promptLine = ((): { text: string; color: Color } => {
    if (confirm) return { text: `Step into ${confirm.label}? (y/n)`, color: "yellowBright" };
    if (prompt) return prompt;
    if (!diceIdle && svc.ui.dice !== "off") return { text: "Rolling... [space] skip  [esc] skip all", color: "gray" };
    if (inCombat) {
      if (!myTurn) return { text: s && !s.over ? `${currentActor(s).name} acts...` : "The fight is over.", color: "gray" };
      return { text: KEY_HINT, color: "gray" };
    }
    if (partyInDarkness(data, gs)) return { text: "It is pitch dark. Press Enter and ask the GM to light a torch.", color: "red" };
    return { text: `${KEY_HINT}  ? help  i items  b spells  C sheet`, color: "gray" };
  })();

  const side = inCombat && s ? (
    <CombatSide gs={gs} g={g} width={sideW} maxRows={mapH - 2} extraRows={(myTurn && me ? 1 : 0) + (myTurn && me && me.slots.some((n) => n > 0) ? 1 : 0)}>
      {myTurn && me ? <Box marginTop={0}><TurnLine me={me} g={g} /></Box> : null}
      {myTurn && me && me.slots.some((n) => n > 0) ? <Text color="magenta" wrap="truncate">{`Slots ${me.slots.map((n, i) => (n > 0 ? `${i + 1}:${n}` : "")).filter(Boolean).join(" ")}`}</Text> : null}
    </CombatSide>
  ) : <ExploreSide data={data} gs={gs} g={g} width={sideW} maxRows={mapH - 2} />;

  const logW = Math.floor(W * 0.56);
  const gmW = W - logW;
  const bottomInner = bottomH - 2;
  const place = gs.depth === 0 ? "Surface" : `${gs.site ?? "Floor"} ${gs.depth}`;
  const title = inCombat ? `Battle - ${place.toLowerCase()}` : `${place}${gs.depth > 0 && gs.depth === gs.finalDepth ? " (lair)" : ""}`;

  return withCommandBar(
    <Box flexDirection="column" width={W} height={H}>
      <Box flexDirection="row" height={mapH}>
        <Panel title={title} g={g} width={mapW} height={mapH} color={inCombat ? "red" : "gray"}>
          <MapView lines={mapRows} />
          <Text color={promptLine.color} wrap="truncate">{clip(promptLine.text, mapW - 2)}</Text>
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
    </Box>,
  );
}

export { Keys };
