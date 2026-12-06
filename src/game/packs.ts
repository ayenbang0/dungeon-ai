/**
 * Equipment packs opened into their contents. The contents and quantities are the Player's Handbook's "Equipment Packs" list
 * (PHB p. 151); the catalog's pack entries only name the items, so the quantities are transcribed here from that page.
 * Only items the item catalog has are added; the pack itself is removed.
 */
import { type Character, addItem, removeItem } from "../engine/character.js";
import type { GameData } from "../engine/data.js";

type Contents = readonly (readonly [string, number])[];

export const PACK_CONTENTS: Readonly<Record<string, Contents>> = {
  "burglar's pack": [["Backpack", 1], ["Ball bearings (bag of 1,000)", 1], ["String (10 feet)", 1], ["Bell", 1], ["Candle", 5], ["Crowbar", 1], ["Hammer", 1], ["Piton", 10], ["Lantern, hooded", 1], ["Oil (flask)", 2], ["Rations (1 day)", 5], ["Tinderbox", 1], ["Waterskin", 1], ["Rope, hempen (50 feet)", 1]],
  "diplomat's pack": [["Chest", 1], ["Case, map or scroll", 2], ["Clothes, fine", 1], ["Ink (1 ounce bottle)", 1], ["Ink pen", 1], ["Lamp", 1], ["Oil (flask)", 2], ["Paper (one sheet)", 5], ["Perfume (vial)", 1], ["Sealing wax", 1], ["Soap", 1]],
  "dungeoneer's pack": [["Backpack", 1], ["Crowbar", 1], ["Hammer", 1], ["Piton", 10], ["Torch", 10], ["Tinderbox", 1], ["Rations (1 day)", 10], ["Waterskin", 1], ["Rope, hempen (50 feet)", 1]],
  "entertainer's pack": [["Backpack", 1], ["Bedroll", 1], ["Clothes, costume", 2], ["Candle", 5], ["Rations (1 day)", 5], ["Waterskin", 1], ["Disguise kit", 1]],
  "explorer's pack": [["Backpack", 1], ["Bedroll", 1], ["Mess kit", 1], ["Tinderbox", 1], ["Torch", 10], ["Rations (1 day)", 10], ["Waterskin", 1], ["Rope, hempen (50 feet)", 1]],
  "priest's pack": [["Backpack", 1], ["Blanket", 1], ["Candle", 10], ["Tinderbox", 1], ["Alms box", 1], ["Block of incense", 2], ["Censer", 1], ["Vestments", 1], ["Rations (1 day)", 2], ["Waterskin", 1]],
  "scholar's pack": [["Backpack", 1], ["Book", 1], ["Ink (1 ounce bottle)", 1], ["Ink pen", 1], ["Parchment (one sheet)", 10], ["Little bag of sand", 1], ["Small knife", 1]],
};

/** Resolves a pack line to a catalog item name, trying the exact name, then without the parenthetical. */
function resolve(data: GameData, name: string): string | undefined {
  const exact = data.items.find(name) ?? data.items.find(name.replace(/\s*\(.*\)$/, ""));
  return exact?.name;
}

/** Replaces every equipment pack in the character's inventory with its contents. Returns the names that were added. */
export function openPacks(data: GameData, ch: Character): string[] {
  const added: string[] = [];
  for (const entry of [...ch.inventory]) {
    const contents = PACK_CONTENTS[entry.name.toLowerCase()];
    if (!contents) continue;
    const times = entry.qty;
    removeItem(ch, entry.name, times);
    for (const [name, qty] of contents) {
      const real = resolve(data, name);
      if (!real) continue;
      addItem(data, ch, real, qty * times);
      added.push(real);
    }
  }
  return added;
}
