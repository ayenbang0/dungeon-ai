/**
 * Inventory and equipment for each party member: every item with its procedurally generated sigil and its book data (kind,
 * rarity, weight, cost, weapon and armor numbers, description). Equip, unequip and drink healing potions outside combat.
 */
import { Box, Text } from "ink";
import { type ReactNode, useState } from "react";
import type { Item } from "../../data/schema.js";
import { type Character, type Slot, armorClass, carriedWeight, carryCapacity, equip, transferCoin, transferItem } from "../../engine/character.js";
import { formatCopper } from "../../engine/tables.js";
import { drinkPotion, healingDice } from "../../game/explore.js";
import { autoEquip } from "../../engine/loadout.js";
import { generateSigil } from "../../sigil/sigil.js";
import { useKeys, Frame, SelectList, listKey, useScreenSize } from "../components.js";
import { useSvc } from "../services.js";
import { bookShort, type Color, clip, wrap } from "../theme.js";
import type { GameApi } from "./Game.js";

export const RARITY_COLOR: Record<NonNullable<Item["rarity"]>, Color> = {
  common: "white", uncommon: "greenBright", rare: "blueBright", "very rare": "magentaBright", legendary: "yellowBright", artifact: "redBright", varies: "cyan",
};

function slotOf(ch: Character, name: string): Slot | undefined {
  return (Object.keys(ch.equipment) as Slot[]).find((k) => ch.equipment[k] === name);
}

export function itemFacts(it: Item): string[] {
  const out: string[] = [];
  out.push(`${it.kind.replace(/-/g, " ")}${it.rarity ? `, ${it.rarity}` : ""}${it.attunement?.required ? `, requires attunement${it.attunement.by ? ` ${it.attunement.by}` : ""}` : ""}`);
  const wc = [it.weight !== undefined ? `${it.weight} lb` : "", it.cost ? `${it.cost.amount} ${it.cost.unit}` : ""].filter(Boolean).join(", ");
  if (wc) out.push(wc);
  if (it.weapon) out.push(`${it.weapon.category} ${it.weapon.melee ? "melee" : "ranged"} weapon${it.weapon.damage ? `: ${it.weapon.damage.dice} ${it.weapon.damage.type}` : ""}${it.weapon.versatile ? ` (versatile ${it.weapon.versatile})` : ""}${it.weapon.range ? `, range ${it.weapon.range}` : ""}${it.weapon.properties.length ? `; ${it.weapon.properties.join(", ")}` : ""}`);
  if (it.armor) out.push(`${it.armor.category} armor: AC ${it.armor.baseAc}${it.armor.category === "shield" ? " bonus" : ""}${it.armor.strengthRequired ? `, Str ${it.armor.strengthRequired}` : ""}${it.armor.stealthDisadvantage ? ", Stealth disadvantage" : ""}`);
  if (it.magic?.bonus) out.push(`+${it.magic.bonus} magic bonus`);
  if (it.magic?.charges) out.push(`${it.magic.charges.max} charges${it.magic.charges.recharge ? `, regains ${it.magic.charges.recharge}` : ""}`);
  return out;
}

export function Inventory(props: { api: GameApi }): ReactNode {
  const { api } = props;
  const { gs } = api;
  const { data, glyphs: g } = useSvc();
  const { width, height } = useScreenSize();
  const [who, setWho] = useState(0);
  const [idx, setIdx] = useState(0);
  const [using, setUsing] = useState<string | null>(null);
  const [giving, setGiving] = useState<"item" | "stack" | "coin" | null>(null);
  const [note, setNote] = useState<{ text: string; color: Color } | null>(null);
  const [, setV] = useState(0);
  const member = (gs.party[Math.min(who, gs.party.length - 1)] ?? gs.party[0]) as Character;
  const inv = member.inventory.filter((e) => e.qty > 0);
  const i = Math.min(idx, Math.max(0, inv.length - 1));
  const cur = inv[i];
  const item = cur ? data.items.find(cur.name) : undefined;
  const canAct = gs.phase === "explore";

  const startGiving = (what: "item" | "stack" | "coin"): void => {
    if (gs.party.length < 2) { setNote({ text: "There is no one to give it to.", color: "yellow" }); return; }
    if (!canAct) { setNote({ text: "Not during a fight.", color: "red" }); return; }
    if (what !== "coin" && !cur) return;
    if (what === "coin" && member.cp < 1) { setNote({ text: `${member.name} has no coin.`, color: "yellow" }); return; }
    setGiving(what);
  };

  useKeys((input, key) => {
    if (giving) {
      const n = Number(input);
      if (Number.isInteger(n) && n >= 1 && n <= gs.party.length && gs.party[n - 1] !== member) {
        const to = gs.party[n - 1] as Character;
        try {
          if (giving === "coin") { const cp = member.cp; transferCoin(member, to, cp); setNote({ text: `${member.name} gives ${formatCopper(cp)} to ${to.name}.`, color: "green" }); }
          else if (cur) { const qty = giving === "stack" ? cur.qty : 1; transferItem(member, to, cur.name, qty); if (to.companion) autoEquip(data, to); setNote({ text: `${member.name} gives ${qty > 1 ? `${qty} x ` : ""}${cur.name} to ${to.name}.`, color: "green" }); }
        } catch (e) { setNote({ text: (e as Error).message, color: "red" }); }
        setV((v) => v + 1);
      }
      setGiving(null);
      return;
    }
    if (using) {
      const n = Number(input);
      if (Number.isInteger(n) && n >= 1 && n <= gs.party.length) { setNote({ text: drinkPotion(data, gs, using, n - 1), color: "green" }); api.flush(); }
      setUsing(null);
      return;
    }
    if (key.escape || input === "i" || input === "q") { api.close(); return; }
    if (key.tab || key.rightArrow) { setWho((w) => (w + 1) % gs.party.length); setIdx(0); setNote(null); return; }
    if (key.leftArrow) { setWho((w) => (w - 1 + gs.party.length) % gs.party.length); setIdx(0); setNote(null); return; }
    const ni = listKey(input, key, i, inv.length);
    if (ni !== null) { setIdx(ni); setNote(null); return; }
    if (input === "m") { startGiving("coin"); return; }
    if (!cur || !item) return;
    if ((input === "e" || input === "o") && !canAct) { setNote({ text: "Not during a fight.", color: "red" }); return; }
    if (input === "e" || input === "o") {
      try { equip(data, member, cur.name, input === "o" ? "offHand" : undefined); setNote({ text: `${member.name} equips ${cur.name}.`, color: "green" }); } catch (e) { setNote({ text: (e as Error).message, color: "red" }); }
      setV((v) => v + 1);
      return;
    }
    if (input === "r") {
      const s = slotOf(member, cur.name);
      if (!s) { setNote({ text: "Not equipped.", color: "yellow" }); return; }
      if (!canAct) { setNote({ text: "Not during a fight.", color: "red" }); return; }
      delete member.equipment[s];
      setNote({ text: `${member.name} stows ${cur.name}.`, color: "gray" });
      setV((v) => v + 1);
      return;
    }
    if (input === "u") {
      if (!healingDice(data, cur.name)) { setNote({ text: "Only healing potions can be used from here.", color: "yellow" }); return; }
      if (!canAct) { setNote({ text: "In a fight, use p on your turn.", color: "yellow" }); return; }
      if (member !== gs.party[0]) { setNote({ text: "Only the hero's pack holds usable potions here.", color: "yellow" }); return; }
      setUsing(cur.name);
    }
    if (input === "g" || input === "G") { startGiving(input === "G" ? "stack" : "item"); return; }
  });

  const listW = Math.max(24, Math.floor((width - 4) * 0.45));
  const detW = width - 4 - listW - 2;
  const items = inv.map((e) => {
    const it = data.items.find(e.name);
    const slot = slotOf(member, e.name);
    return { label: `${e.name}${e.qty > 1 ? ` x${e.qty}` : ""}`, hint: slot ? (slot === "mainHand" ? "[main]" : slot === "offHand" ? "[off]" : "[worn]") : "", color: it?.rarity ? RARITY_COLOR[it.rarity] : (it ? "white" : "gray") as Color };
  });
  const sigil = cur ? generateSigil({ name: cur.name, kind: item?.kind ?? "other", rarity: item?.rarity ?? "common" }, g.ascii ? "ascii" : "unicode") : null;
  const sigColor: Color = item?.rarity ? RARITY_COLOR[item.rarity] : "white";
  const w = carriedWeight(data, member);
  const cap = carryCapacity(member);
  return (
    <Frame title={`Inventory: ${member.name} (${gs.party.indexOf(member) + 1}/${gs.party.length})`} g={g} width={width} height={height}
      footer={giving ? [["1-" + gs.party.length, `give ${giving === "coin" ? "all coin" : giving === "stack" ? `all ${cur?.name ?? ""}` : `1 ${cur?.name ?? ""}`} to ${gs.party.map((c, n) => `${n + 1} ${c.name}`).join(", ")}`], ["Esc", "cancel"]] : using ? [["1-" + gs.party.length, `give ${using} to ${gs.party.map((c, n) => `${n + 1} ${c.name}`).join(", ")}`]] : [["up/down", "pick"], ["Tab", "next member"], ["e", "equip"], ["o", "off hand"], ["r", "unequip"], ["u", "drink potion"], ["g", "give one"], ["G", "give stack"], ["m", "give coin"], ["Esc", "back"]]}>
      <Text wrap="truncate"><Text color="gray">{`AC ${armorClass(data, member)}  `}</Text><Text color={w > cap ? "red" : "gray"}>{`Load ${w.toFixed(1)}/${cap} lb  `}</Text><Text color="yellow">{formatCopper(member.cp) || "no coin"}</Text><Text color="gray">{`  Main: ${member.equipment.mainHand ?? "-"}  Off: ${member.equipment.offHand ?? "-"}  Armor: ${member.equipment.armor ?? "-"}`}</Text></Text>
      <Box flexDirection="row" marginTop={1} flexGrow={1}>
        <Box width={listW} flexDirection="column">
          <SelectList items={items} index={i} height={Math.max(3, height - 8)} width={listW} g={g} />
        </Box>
        <Box width={detW} marginLeft={2} flexDirection="column">
          {cur ? (
            <>
              <Text bold color={sigColor} wrap="truncate">{cur.name}</Text>
              {sigil ? sigil.lines.map((l, n) => <Text key={`${n}`} color={sigColor}>{l}</Text>) : null}
              {item ? itemFacts(item).map((f, n) => <Text key={`f${n}`} color="cyan" wrap="truncate">{clip(f, detW, g)}</Text>) : <Text color="gray">Not in the item catalog.</Text>}
              {item ? wrap(item.summary, detW).slice(0, Math.max(2, height - 10 - (sigil?.height ?? 0) - 4)).map((l, n) => <Text key={`s${n}`}>{l}</Text>) : null}
              {item?.magic?.properties.slice(0, 2).map((p, n) => <Text key={`p${n}`} color="magenta" wrap="truncate">{clip(`${p.name}: ${p.text}`, detW, g)}</Text>)}
              {item ? <Text color="gray">{`${bookShort(item.source.book)} p.${item.source.page}`}</Text> : null}
            </>
          ) : <Text color="gray">Empty pack.</Text>}
        </Box>
      </Box>
      {note ? <Text color={note.color} wrap="truncate">{note.text}</Text> : null}
    </Frame>
  );
}
