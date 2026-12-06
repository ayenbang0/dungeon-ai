/**
 * Spellbook: each caster's cantrips and spells with their full book entry (level, school, casting time, range, components,
 * duration, effect), spell slots left, and, for prepared casters, choosing which spells are prepared (outside combat).
 */
import { Box, Text } from "ink";
import { type ReactNode, useState } from "react";
import type { Spell } from "../../data/schema.js";
import { type Character, maxSlots, slotRow, slotsRemaining, spellSaveDc } from "../../engine/character.js";
import { classList } from "../../engine/loadout.js";
import { abilityMod } from "../../engine/tables.js";
import type { GameData } from "../../engine/data.js";
import { useKeys, Frame, SelectList, listKey, useScreenSize } from "../components.js";
import { useSvc } from "../services.js";
import { bookShort, type Color, clip, wrap } from "../theme.js";
import type { GameApi } from "./Game.js";

const SCHOOL_COLOR: Record<Spell["school"], Color> = {
  abjuration: "blueBright", conjuration: "yellowBright", divination: "whiteBright", enchantment: "magentaBright", evocation: "redBright",
  illusion: "magenta", necromancy: "green", transmutation: "cyanBright",
};

/** How many leveled spells a prepared caster may have ready (PHB: level, or half level for half casters, + ability modifier, min 1). */
export function preparedLimit(data: GameData, ch: Character): number | null {
  const cls = data.classes.find(ch.className);
  const sc = cls?.spellcasting;
  if (!cls || !sc || !sc.prepared || sc.kind === "none") return null;
  const divisor = sc.kind === "half" ? 2 : sc.kind === "third" ? 3 : 1;
  return Math.max(1, Math.floor(ch.level / divisor) + abilityMod(ch.abilities[sc.ability]));
}

/** Spells shown in the book: what the character knows, plus (for clerics, druids, paladins...) everything they could prepare. */
function bookSpells(data: GameData, ch: Character): Spell[] {
  const names = new Set([...ch.knownSpells, ...ch.preparedSpells]);
  const cls = data.classes.find(ch.className);
  if (cls?.spellcasting?.prepared && cls.name !== "Wizard") {
    const row = slotRow(cls, ch.level);
    const maxLevel = row.reduce((m, n, i) => (n > 0 ? i + 1 : m), 0);
    for (let l = 1; l <= maxLevel; l++) for (const s of classList(data, cls, l)) names.add(s.name);
  }
  return [...names].flatMap((n) => { const s = data.spells.find(n); return s ? [s] : []; }).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}

export function spellFacts(sp: Spell): string[] {
  const comp = [sp.components.v ? "V" : "", sp.components.s ? "S" : "", sp.components.m ? `M (${sp.components.m})` : ""].filter(Boolean).join(", ");
  const m = sp.mechanics;
  const mech = [m.attack ? `${m.attack} spell attack` : "", m.save ? `${m.save.toUpperCase()} save${m.saveEffect ? ` (${m.saveEffect})` : ""}` : "", m.damage?.length ? m.damage.map((d) => `${d.dice} ${d.type}`).join(" + ") : "", m.healing ? `heals ${m.healing}` : "", m.area ?? "", m.conditions?.length ? m.conditions.join(", ") : ""].filter(Boolean).join("; ");
  return [
    `${sp.level === 0 ? "Cantrip" : `Level ${sp.level}`} ${sp.school}${sp.ritual ? " (ritual)" : ""}`,
    `Casting time: ${sp.castingTime}`, `Range: ${sp.range}`, `Components: ${comp || "none"}`,
    `Duration: ${sp.concentration && !/concentration/i.test(sp.duration) ? "Concentration, " : ""}${sp.duration}`, ...(mech ? [mech] : []),
  ];
}

export function Spellbook(props: { api: GameApi }): ReactNode {
  const { api } = props;
  const { gs } = api;
  const { data, glyphs: g } = useSvc();
  const { width, height } = useScreenSize();
  const casters = gs.party.filter((c) => c.knownSpells.length + c.preparedSpells.length > 0);
  const [who, setWho] = useState(0);
  const [idx, setIdx] = useState(0);
  const [note, setNote] = useState<{ text: string; color: Color } | null>(null);
  const [, setV] = useState(0);
  const ch = casters[Math.min(who, Math.max(0, casters.length - 1))];
  const spells = ch ? bookSpells(data, ch) : [];
  const i = Math.min(idx, Math.max(0, spells.length - 1));
  const sp = spells[i];
  const limit = ch ? preparedLimit(data, ch) : null;

  useKeys((input, key) => {
    if (key.escape || input === "b" || input === "q") { api.close(); return; }
    if ((key.tab || key.rightArrow) && casters.length > 0) { setWho((w) => (w + 1) % casters.length); setIdx(0); setNote(null); return; }
    if (key.leftArrow && casters.length > 0) { setWho((w) => (w - 1 + casters.length) % casters.length); setIdx(0); setNote(null); return; }
    const ni = listKey(input, key, i, spells.length);
    if (ni !== null) { setIdx(ni); setNote(null); return; }
    if ((input === "p" || key.return) && ch && sp) {
      if (limit === null) { setNote({ text: `${ch.className}s know their spells; there is nothing to prepare.`, color: "yellow" }); return; }
      if (sp.level === 0) { setNote({ text: "Cantrips are always ready.", color: "yellow" }); return; }
      if (gs.phase !== "explore") { setNote({ text: "Spells are prepared after a rest, not mid-fight.", color: "red" }); return; }
      if (ch.preparedSpells.includes(sp.name)) ch.preparedSpells = ch.preparedSpells.filter((n) => n !== sp.name);
      else if (ch.preparedSpells.length >= limit) { setNote({ text: `${ch.name} can prepare only ${limit} spells. Unprepare one first.`, color: "red" }); return; }
      else { ch.preparedSpells.push(sp.name); if (!ch.knownSpells.includes(sp.name)) ch.knownSpells.push(sp.name); }
      setNote(null);
      setV((v) => v + 1);
    }
  });

  if (!ch) {
    return (
      <Frame title="Spellbook" g={g} width={width} height={height} footer={[["Esc", "back"]]}>
        <Text color="gray">Nobody in the party casts spells.</Text>
      </Frame>
    );
  }
  const max = maxSlots(data, ch);
  const left = slotsRemaining(data, ch);
  const slots = max.map((n, l) => (n > 0 ? `${l + 1}:${left[l]}/${n}` : "")).filter(Boolean).join("  ");
  const listW = Math.max(26, Math.floor((width - 4) * 0.4));
  const detW = width - 4 - listW - 2;
  const items = spells.map((s) => ({
    label: s.name, hint: s.level === 0 ? "C" : `L${s.level}`, color: SCHOOL_COLOR[s.school],
    marked: s.level === 0 ? ch.knownSpells.includes(s.name) : ch.preparedSpells.includes(s.name),
  }));
  let dc = "";
  try { dc = `Save DC ${spellSaveDc(data, ch)}`; } catch { dc = ""; }
  return (
    <Frame title={`Spellbook: ${ch.name} the ${ch.className}`} g={g} width={width} height={height}
      footer={[["up/down", "pick"], ["Tab", "next caster"], ...(limit !== null ? [["p", "prepare"] as const] : []), ["Esc", "back"]]}>
      <Text wrap="truncate"><Text color="magenta">{`Slots ${slots || "none"}`}</Text><Text color="gray">{`  ${dc}${limit !== null ? `  Prepared ${ch.preparedSpells.length}/${limit}` : ""}  (${g.ascii ? "*" : "●"} = ready)`}</Text></Text>
      <Box flexDirection="row" marginTop={1} flexGrow={1}>
        <Box width={listW} flexDirection="column"><SelectList items={items} index={i} height={Math.max(3, height - 8)} width={listW} g={g} /></Box>
        <Box width={detW} marginLeft={2} flexDirection="column">
          {sp ? (
            <>
              <Text bold color={SCHOOL_COLOR[sp.school]}>{sp.name}</Text>
              {spellFacts(sp).map((f, n) => <Text key={`${n}`} color="cyan" wrap="truncate">{clip(f, detW, g)}</Text>)}
              {wrap(sp.summary, detW).slice(0, Math.max(2, height - 18)).map((l, n) => <Text key={`s${n}`}>{l}</Text>)}
              {sp.higherLevels ? <Text color="gray" wrap="truncate">{clip(`Higher levels: ${sp.higherLevels}`, detW * 2, g)}</Text> : null}
              <Text color="gray">{`${bookShort(sp.source.book)} p.${sp.source.page}`}</Text>
            </>
          ) : null}
        </Box>
      </Box>
      {note ? <Text color={note.color} wrap="truncate">{note.text}</Text> : null}
    </Frame>
  );
}
