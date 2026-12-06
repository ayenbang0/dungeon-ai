/** Character sheet: abilities, saves, skills, defences, features and gear for each party member. */
import { type FightingStyle, STYLE_TEXT, characterAncestry, featureLeft, featurePools } from "../../engine/featureRules.js";
import { Box, Text } from "ink";
import { type ReactNode, useState } from "react";
import type { Ability } from "../../data/schema.js";
import type { GameData } from "../../engine/data.js";
import { type Character, armorClass, proficiency, resolveRaceBonuses, saveBonus, skillBonus } from "../../engine/character.js";
import { characterSenses } from "../../engine/combat.js";
import { type OptionKind, findOption, isManeuverName, optionScopeLabel } from "../../engine/classOptions.js";
import { SKILLS, XP_FOR_LEVEL, abilityMod } from "../../engine/tables.js";
import { useKeys, Frame, useScreenSize } from "../components.js";
import { useSvc } from "../services.js";
import { clip, signed, wrap } from "../theme.js";
import type { GameApi } from "./Game.js";

const ABILITIES: Ability[] = ["str", "dex", "con", "int", "wis", "cha"];

type Group = "Race" | "Class" | "Subclass" | "Background" | "Feat" | "Proficient" | "Keepsake" | "Details";
const GROUP_COLOR: Record<Group, string> = { Race: "yellow", Class: "cyan", Subclass: "cyanBright", Background: "magenta", Feat: "green", Proficient: "blue", Keepsake: "gray", Details: "white" };
interface SheetRow { group: Group; name: string; text: string }

/** Everything on a hero's sheet besides numbers, each with its book text: racial traits, class and subclass features
 * gained so far, the background feature, feats, proficiencies, languages and keepsakes. */
export function sheetRows(data: GameData, ch: Character): SheetRow[] {
  const out: SheetRow[] = [];
  const race = data.races.find(ch.raceName);
  const parent = race?.parent ? data.races.find(race.parent) : undefined;
  for (const r of [parent, race]) for (const t of r?.traits ?? []) if (!out.some((o) => o.group === "Race" && o.name === t.name)) out.push({ group: "Race", name: t.name, text: t.text });
  const cls = data.classes.find(ch.className);
  for (const f of cls?.features ?? []) if (f.level <= ch.level && ch.features.includes(f.name)) out.push({ group: "Class", name: `${f.name} (L${f.level})`, text: f.text });
  const sub = ch.subclassName ? data.subclasses.find(ch.subclassName) : undefined;
  for (const f of sub?.features ?? []) if (f.level <= ch.level && !isManeuverName(data, f.name)) out.push({ group: "Subclass", name: `${f.name} (L${f.level})`, text: f.text });
  // Chosen class options (classOptions.ts), with how much of each the tactical engine plays out.
  const optRows: [OptionKind, string, string[]][] = [["pact", "Pact", ch.pactBoon ? [ch.pactBoon] : []], ["metamagic", "Metamagic", ch.metamagic ?? []], ["invocation", "Invocation", ch.invocations ?? []], ["maneuver", "Maneuver", ch.maneuvers ?? []]];
  for (const [kind, label, names] of optRows) for (const n of names) {
    const o = findOption(data, kind, n);
    const scope = o ? optionScopeLabel(o) : "";
    const cost = kind === "metamagic" && o?.cost !== undefined ? ` (${o.cost < 0 ? "spell level" : o.cost} SP)` : "";
    out.push({ group: kind === "maneuver" ? "Subclass" : "Class", name: `${label}: ${kind === "pact" ? `Pact of the ${n}` : n}${cost}${scope ? ` [${scope}]` : ""}`, text: o?.text ?? n });
  }
  if (ch.fightingStyle) out.push({ group: "Class", name: `Fighting style: ${ch.fightingStyle}`, text: STYLE_TEXT[ch.fightingStyle as FightingStyle] ?? ch.fightingStyle });
  const anc = characterAncestry(data, ch);
  if (anc) out.push({ group: "Race", name: `Ancestry: ${anc.dragon} dragon`, text: `Breath weapon: ${anc.damage} damage in a ${anc.shape === "line" ? "5 by 30 ft. line" : "15 ft. cone"}, ${anc.save.toUpperCase()} save for half. Resistance to ${anc.damage} damage.` });
  for (const [name, pool] of Object.entries(featurePools(data, ch))) out.push({ group: "Class", name: `${name}: ${featureLeft(data, ch, name)}/${pool.max}`, text: `Uses left of ${name}. They come back after a ${pool.per} rest.` });
  const bg = data.backgrounds.find(ch.backgroundName);
  if (bg) out.push({ group: "Background", name: bg.feature.name, text: bg.feature.text });
  for (const name of ch.feats) { const f = data.feats.find(name); out.push({ group: "Feat", name, text: f ? [f.prerequisite ? `Prerequisite: ${f.prerequisite}.` : "", ...f.benefits].filter(Boolean).join(" ") : name }); }
  const speeds = race ? Object.entries({ ...(parent?.speedOther ?? {}), ...race.speedOther }).map(([k, v]) => `${k} ${v} ft`) : [];
  if (speeds.length) out.push({ group: "Race", name: `Speed: ${speeds.join(", ")}`, text: `Besides walking, this hero can move ${speeds.join(", ")}.` });
  if (cls) {
    if (cls.armorProficiencies.length) out.push({ group: "Proficient", name: `Armor: ${cls.armorProficiencies.join(", ")}`, text: `Armor training from the ${cls.name} class: ${cls.armorProficiencies.join(", ")}.` });
    if (cls.weaponProficiencies.length) out.push({ group: "Proficient", name: `Weapons: ${cls.weaponProficiencies.join(", ")}`, text: `Weapon training from the ${cls.name} class: ${cls.weaponProficiencies.join(", ")}.` });
  }
  const tools = [...(cls?.toolProficiencies ?? []), ...(bg?.tools ?? [])];
  if (tools.length) out.push({ group: "Proficient", name: `Tools: ${tools.join(", ")}`, text: `Tool proficiencies from class and background: ${tools.join(", ")}.` });
  const extra = [...(parent?.proficiencies ?? []), ...(race?.proficiencies ?? [])];
  if (extra.length) out.push({ group: "Proficient", name: `From race: ${extra.join(", ")}`, text: `Proficiencies from the ${ch.raceName} race: ${extra.join(", ")}.` });
  const langs = [...new Set([...(parent?.languages ?? []), ...(race?.languages ?? [])])];
  if (langs.length || bg?.languages) out.push({ group: "Proficient", name: `Languages: ${[...langs, ...(bg?.languages ? [bg.languages] : [])].join(", ")}`, text: `Languages: ${langs.join(", ")}${bg?.languages ? `; from the background: ${bg.languages}` : ""}.` });
  for (const k of ch.keepsakes ?? []) out.push({ group: "Keepsake", name: k, text: `${k}. Carried from the ${ch.backgroundName} background; it has no rules of its own.` });
  const pr = ch.profile;
  if (pr) {
    const looks = [pr.age && `age ${pr.age}`, pr.height && `height ${pr.height}`, pr.weight && `weight ${pr.weight}`, pr.eyes && `${pr.eyes} eyes`, pr.hair && `${pr.hair} hair`, pr.skin && `${pr.skin} skin`].filter(Boolean).join(", ");
    const detail: [string, string | undefined][] = [["Alignment", pr.alignment], ["Looks", [looks, pr.appearance].filter(Boolean).join(". ")], ["Trait", pr.trait], ["Ideal", pr.ideal], ["Bond", pr.bond], ["Flaw", pr.flaw], ["Backstory", pr.backstory]];
    for (const [name, text] of detail) if (text) out.push({ group: "Details", name, text });
  }
  return out.length ? out : [{ group: "Class", name: "(none)", text: "" }];
}

export function Sheet(props: { api: GameApi }): ReactNode {
  const { api } = props;
  const { gs } = api;
  const { data, glyphs: g } = useSvc();
  const { width, height } = useScreenSize();
  const [who, setWho] = useState(0);
  const [scroll, setScroll] = useState(0);
  const ch = (gs.party[Math.min(who, gs.party.length - 1)] ?? gs.party[0]) as Character;
  // During a fight the hero's combatant may be in a Wild Shape form; the sheet shows it above the normal numbers.
  const shaped = gs.combat?.combatants.find((c) => c.side === "party" && c.ref === ch.id && c.wildShape);
  useKeys((input, key) => {
    if (key.escape || input === "c" || input === "C" || input === "q") { api.close(); return; }
    if (key.tab || key.rightArrow) { setWho((w) => (w + 1) % gs.party.length); setScroll(0); return; }
    if (key.leftArrow) { setWho((w) => (w - 1 + gs.party.length) % gs.party.length); setScroll(0); return; }
    if (key.downArrow) setScroll((s) => Math.min(s + 1, Math.max(0, sheetRows(data, ch).length - 1)));
    if (key.upArrow) setScroll((s) => Math.max(0, s - 1));
  });
  let speed = 30;
  try { speed = resolveRaceBonuses(data, ch.raceName).speed; } catch { /* unknown race: PHB default */ }
  const senses = characterSenses(data, ch);
  const next = XP_FOR_LEVEL[ch.level];
  const colW = Math.floor((width - 4) / 3);
  const rows = sheetRows(data, ch);
  const sel = Math.min(scroll, rows.length - 1);
  const detailW = Math.max(20, width - 4 - colW * 2);
  const detail = rows[sel] ? wrap(rows[sel].text, detailW - 1) : [];
  const detailRoom = Math.min(detail.length, Math.max(3, Math.floor((height - 10) / 2)));
  const listRoom = Math.max(3, height - 11 - detailRoom);
  const off = Math.max(0, Math.min(sel - Math.floor(listRoom / 2), rows.length - listRoom));
  return (
    <Frame title={`${ch.name}${ch.companion ? " (companion)" : ""}`} g={g} width={width} height={height} footer={[["Tab", "next member"], ["up/down", "read traits and features"], ["Esc", "back"]]}>
      <Text wrap="truncate"><Text bold color="whiteBright">{`Level ${ch.level} ${ch.raceName} ${ch.className}${ch.subclassName ? ` (${ch.subclassName})` : ""}`}</Text><Text color="gray">{`  ${ch.backgroundName}  XP ${ch.xp}${next ? `/${next}` : ""}`}</Text></Text>
      {shaped ? <Text wrap="truncate" color="greenBright">{`In Wild Shape as a ${shaped.wildShape?.form} (${shaped.hp}/${shaped.maxHp} HP, AC ${shaped.ac}); normal form ${shaped.wildShape?.normal.hp}/${shaped.wildShape?.normal.maxHp} HP.`}</Text> : null}
      <Text wrap="truncate"><Text color="green">{`HP ${ch.hp.current}/${ch.hp.max}${ch.hp.temp ? ` +${ch.hp.temp}` : ""}`}</Text><Text>{`  AC ${armorClass(data, ch)}  Speed ${speed} ft  Proficiency ${signed(proficiency(ch))}  Hit dice ${ch.hitDiceLeft}/${ch.level}`}</Text><Text color="gray">{senses.darkvision ? `  Darkvision ${senses.darkvision} ft` : ""}{senses.devilsSight ? `  Devil's Sight ${senses.devilsSight} ft` : ""}</Text></Text>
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
        <Box flexDirection="column" width={detailW}>
          <Text bold color="cyanBright">{`Traits and features (${sel + 1}/${rows.length})`}</Text>
          {rows.slice(off, off + listRoom).map((r, i) => {
            const at = off + i;
            return (
              <Text key={`${at}`} wrap="truncate" color={at === sel ? "whiteBright" : undefined} inverse={at === sel}>
                <Text color={at === sel ? undefined : GROUP_COLOR[r.group]}>{`${r.group.padEnd(10)}`}</Text>{clip(` ${r.name}`, detailW - 11, g)}
              </Text>
            );
          })}
          {detail.slice(0, detailRoom).map((l, i) => <Text key={`d${i}`} color="gray" wrap="truncate">{l}</Text>)}
        </Box>
      </Box>
    </Frame>
  );
}
