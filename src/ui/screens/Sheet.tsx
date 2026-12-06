/** Character sheet: abilities, saves, skills, defences, features and gear for each party member. */
import { Box, Text } from "ink";
import { type ReactNode, useState } from "react";
import type { Ability } from "../../data/schema.js";
import { type Character, armorClass, proficiency, resolveRaceBonuses, saveBonus, skillBonus } from "../../engine/character.js";
import { characterSenses } from "../../engine/combat.js";
import { SKILLS, XP_FOR_LEVEL, abilityMod } from "../../engine/tables.js";
import { useKeys, Frame, useScreenSize } from "../components.js";
import { useSvc } from "../services.js";
import { clip, signed, wrap } from "../theme.js";
import type { GameApi } from "./Game.js";

const ABILITIES: Ability[] = ["str", "dex", "con", "int", "wis", "cha"];

export function Sheet(props: { api: GameApi }): ReactNode {
  const { api } = props;
  const { gs } = api;
  const { data, glyphs: g } = useSvc();
  const { width, height } = useScreenSize();
  const [who, setWho] = useState(0);
  const [scroll, setScroll] = useState(0);
  const ch = (gs.party[Math.min(who, gs.party.length - 1)] ?? gs.party[0]) as Character;
  useKeys((input, key) => {
    if (key.escape || input === "c" || input === "C" || input === "q") { api.close(); return; }
    if (key.tab || key.rightArrow) { setWho((w) => (w + 1) % gs.party.length); setScroll(0); return; }
    if (key.leftArrow) { setWho((w) => (w - 1 + gs.party.length) % gs.party.length); setScroll(0); return; }
    if (key.downArrow) setScroll((s) => s + 1);
    if (key.upArrow) setScroll((s) => Math.max(0, s - 1));
  });
  let speed = 30;
  try { speed = resolveRaceBonuses(data, ch.raceName).speed; } catch { /* unknown race: PHB default */ }
  const senses = characterSenses(data, ch);
  const next = XP_FOR_LEVEL[ch.level];
  const colW = Math.floor((width - 4) / 3);
  const features = ch.features.map((f) => `${g.bullet} ${f}`);
  const featRoom = Math.max(3, height - 12);
  const featLines = features.flatMap((f) => wrap(f, colW * 2 - 2));
  const off = Math.min(scroll, Math.max(0, featLines.length - featRoom));
  return (
    <Frame title={`${ch.name}${ch.companion ? " (companion)" : ""}`} g={g} width={width} height={height} footer={[["Tab", "next member"], ["up/down", "scroll features"], ["Esc", "back"]]}>
      <Text wrap="truncate"><Text bold color="whiteBright">{`Level ${ch.level} ${ch.raceName} ${ch.className}${ch.subclassName ? ` (${ch.subclassName})` : ""}`}</Text><Text color="gray">{`  ${ch.backgroundName}  XP ${ch.xp}${next ? `/${next}` : ""}`}</Text></Text>
      <Text wrap="truncate"><Text color="green">{`HP ${ch.hp.current}/${ch.hp.max}${ch.hp.temp ? ` +${ch.hp.temp}` : ""}`}</Text><Text>{`  AC ${armorClass(data, ch)}  Speed ${speed} ft  Proficiency ${signed(proficiency(ch))}  Hit dice ${ch.hitDiceLeft}/${ch.level}`}</Text><Text color="gray">{senses.darkvision ? `  Darkvision ${senses.darkvision} ft` : ""}</Text></Text>
      <Box flexDirection="row" marginTop={1}>
        <Box flexDirection="column" width={colW}>
          <Text bold color="cyanBright">Abilities   (save)</Text>
          {ABILITIES.map((a) => (
            <Text key={a}><Text color="yellow">{a.toUpperCase()}</Text>{` ${String(ch.abilities[a]).padStart(2)} (${signed(abilityMod(ch.abilities[a]))})`}<Text color={ch.saveProficiencies.includes(a) ? "greenBright" : "gray"}>{`  ${signed(saveBonus(ch, a))}${ch.saveProficiencies.includes(a) ? "*" : ""}`}</Text></Text>
          ))}
          <Text bold color="cyanBright">Equipped</Text>
          <Text wrap="truncate">{clip(`Main: ${ch.equipment.mainHand ?? "-"}`, colW, g)}</Text>
          <Text wrap="truncate">{clip(`Off: ${ch.equipment.offHand ?? "-"}`, colW, g)}</Text>
          <Text wrap="truncate">{clip(`Armor: ${ch.equipment.armor ?? "-"}`, colW, g)}</Text>
          {ch.attuned.length ? <Text wrap="truncate" color="magenta">{clip(`Attuned: ${ch.attuned.join(", ")}`, colW, g)}</Text> : null}
        </Box>
        <Box flexDirection="column" width={colW}>
          <Text bold color="cyanBright">Skills</Text>
          {Object.keys(SKILLS).slice(0, Math.max(6, height - 9)).map((s) => {
            const prof = ch.skillProficiencies.some((x) => x.toLowerCase() === s.toLowerCase());
            return <Text key={s} color={prof ? "greenBright" : "gray"} wrap="truncate">{`${signed(skillBonus(ch, s)).padStart(3)} ${s}${prof ? "*" : ""}`}</Text>;
          })}
        </Box>
        <Box flexDirection="column" width={colW}>
          <Text bold color="cyanBright">{`Features (${features.length})`}</Text>
          {featLines.slice(off, off + featRoom).map((l, i) => <Text key={`${i}`} wrap="truncate">{l}</Text>)}
        </Box>
      </Box>
    </Frame>
  );
}
