/**
 * The action console: talk to the game master. Everything the hero does beyond a single step (attacking, casting, resting,
 * searching, travelling, "I move 20 feet right", "walk to the tavern") is said here. Three kinds of input share one line:
 * - `/command` (see /help): instant answers from the book catalogs and your character sheet, no AI involved.
 * - Act mode (default; Tab toggles): anything your hero says or does. The GM adjudicates it and moves/acts through engine tools.
 * - Ask mode (Tab): a question the GM answers from the books and memory.
 * A status header (hero, place, and in a fight the round, turn and the foes the party can see) stays above the log. Esc leaves
 * the chat (the text field is raw, so x and z type letters here).
 */
import { Box, Text } from "ink";
import { type ReactNode, useState } from "react";
import { armorClass } from "../../engine/character.js";
import { type CombatState, alive, currentActor } from "../../engine/combat.js";
import { distanceFeet } from "../../engine/environment.js";
import { pcCombatant } from "../../game/battle.js";
import { roomAt } from "../../game/floor.js";
import { type GameState, type Msg, pc, say } from "../../game/state.js";
import { runDmCommand } from "../../gm/dmCommands.js";
import type { GameData } from "../../engine/data.js";
import { Frame, Spinner, TextInput, useKeys, useScreenSize } from "../components.js";
import { partySees } from "../scene.js";
import { useSvc } from "../services.js";
import { type Color, clip, wrap } from "../theme.js";
import type { GameApi } from "./Game.js";

/** How each kind of log line is coloured in the chat (GM lines magenta, the player's own lines yellow). */
const KIND_COLOR: Record<Msg["kind"], Color> = { gm: "magentaBright", info: "gray", combat: "white", good: "green", bad: "red", loot: "yellow", warn: "yellowBright" };

/**
 * The always-visible status lines. Pre: `gs` has a living party. Post: line 1 is hero HP/AC and place; line 2 (fights only) is
 * round, whose turn and the living foes the party can see with their distance in feet. Nothing unseen is described. Throws: never.
 */
export function statusLines(data: GameData, gs: GameState): string[] {
  const hero = pc(gs);
  const s: CombatState | null = gs.phase === "combat" ? gs.combat : null;
  const at = s ? pcCombatant(s).pos : (gs.floor.positions[0] ?? { x: 0, y: 0 });
  const room = roomAt(gs.floor.layout, at);
  const place = gs.depth === 0 ? "Surface" : `${gs.site ?? "Floor"} ${gs.depth}`;
  const where = `${place}${room ? `, ${room.role}` : ""} (${at.x},${at.y})`;
  const lines = [`${hero.name}  HP ${hero.hp.current}/${hero.hp.max}  AC ${armorClass(data, hero)}  ${where}`];
  if (s) {
    const me = pcCombatant(s);
    const foes = s.combatants.filter((c) => c.side === "foes" && alive(c) && partySees(s, c))
      .sort((a, b) => distanceFeet(me.pos, a.pos) - distanceFeet(me.pos, b.pos))
      .map((c) => `${c.name} ${c.hp}/${c.maxHp} ${distanceFeet(me.pos, c.pos)}ft`);
    lines.push(`Round ${s.round}  ${s.over ? "fight over" : `${currentActor(s).name} acts`}  Foes: ${foes.join(", ") || "none in sight"}`);
  }
  return lines;
}

export function GmChat(props: { api: GameApi }): ReactNode {
  const { api } = props;
  const svc = useSvc();
  const g = svc.glyphs;
  const { width, height } = useScreenSize();
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<"ask" | "act">("act");
  useKeys((_input, key) => { if (key.tab) setMode((m) => (m === "ask" ? "act" : "ask")); });
  const lines: { text: string; color: Color }[] = [];
  for (const m of api.gs.messages.slice(-80)) {
    const you = m.kind === "gm" && m.text.startsWith("> ");
    for (const l of wrap(m.text, width - 6)) lines.push({ text: l, color: you ? "yellow" : KIND_COLOR[m.kind] });
  }
  const status = statusLines(svc.data, api.gs);
  const room = Math.max(3, height - 8 - status.length);
  return (
    <Frame title={`Game master: ${svc.narrator.label}`} g={g} width={width} height={height} color="magenta" footer={[["Enter", mode === "ask" ? "ask" : "do it"], ["Tab", mode === "ask" ? "switch to acting" : "switch to asking"], ["/help", "commands"], ["Esc", "back to the map"]]}>
      {status.map((l, i) => <Text key={`s${i}`} color={i === 0 ? "cyanBright" : "redBright"} wrap="truncate">{clip(l, width - 4, g)}</Text>)}
      <Box flexDirection="column" height={room} overflow="hidden">
        {lines.slice(-room).map((l, i) => <Text key={`${i}`} color={l.color} wrap="truncate">{l.text}</Text>)}
      </Box>
      {api.gmPending ? <Spinner g={g} label="The GM is thinking..." /> : <Text> </Text>}
      {api.gmError ? <Text color="yellow" wrap="truncate">{`GM offline: ${api.gmError}`}</Text> : null}
      <Text><Text color={mode === "ask" ? "yellow" : "greenBright"}>{mode === "ask" ? "Ask: " : "Do:  "}</Text><TextInput value={q} onChange={setQ} width={width - 12}
        placeholder={mode === "ask" ? "e.g. what is a gelatinous cube?  or  /spell fireball" : "e.g. I attack the goblin  /  I move 20 feet right  /  walk to the tavern"} onCancel={api.close} onSubmit={(v) => {
        const text = v.trim();
        if (!text) return;
        say(api.gs, `> ${text}`, "gm");
        if (text.startsWith("/")) {
          const reply = runDmCommand(svc.data, api.gs, text);
          for (const l of reply?.lines ?? ["Unknown command. Try /help."]) say(api.gs, l, "gm");
        } else if (mode === "ask") api.narrate({ kind: "ask", question: text });
        else api.narrate({ kind: "act", text });
        setQ("");
        api.flush();
      }} /></Text>
    </Frame>
  );
}
