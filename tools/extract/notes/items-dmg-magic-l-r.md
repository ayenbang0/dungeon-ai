# items-dmg-magic-l-r — extraction notes

Slice: every DMG chapter 7 (Magic Items) entry whose name starts L–R,
plus the chapter's Moonblade (sentient sample, p217) and Orb of Dragonkind
(artifact sample, p225). 92 headings in scope, 92 entries, validator 0 missing.

## Expected (192 names)
Built independently from Magic Item Tables A–I (pp144–149, dice/name
columns re-paired) union the chapter's alphabetical headings (pp179–197,
217, 225). Excluded from expected: figurine sub-rows (Bronze griffon,
Ebony fly, Golden lions, Ivory goats, Marble elephant, Onyx dog,
Serpentine owl) and armor sub-rows (Magic armor roll d12, Plate armor of
resistance) — those belong to the Figurine of Wondrous Power / armor
slices. Table-only variant spellings are covered by aliases: Oath bow,
6 giant-strength potions, greater/superior/supreme healing,
4 elemental-command rings, pact keeper +1/+2/+3.

## Text-layer issues handled
- Split headings re-joined across blocks (Mace of Terror, Ioun→loun,
  0athbow, ~od rods); category lines split across blocks hardcoded for
  the three garbled rods (Pact Keeper, Resurrection, Rulership).
- "Potion of invu lnerabil ity", "Potion of fl ying", "Magic armor (roll
  dl2)" repaired to canonical names.
- All-caps art captions (e.g. "Foe LUCAN", "BANOORE") rejected from
  expected via a Title-Case row rule.
- "Potions of Healing" plural table title is NOT an entry; its table is
  transcribed into Potion of Healing's properties.

## Judgement calls
- Ring of Shooting Stars ball-lightning table is garbled in the text
  layer, so per-sphere damage is described qualitatively (no invented
  numbers); DCs and charge costs are exact.
- Luck Blade wish charges (1d4-1, no recharge stated) are described in
  properties rather than forced into magic.charges.
- Nine Lives Stealer: charges max 9 (1d8+1), no recharge.
- Moonblade: bonus +1 (first rune; table can raise it); kind "sentient",
  baseItem "longsword". Orb of Dragonkind: kind/rarity "artifact".

## Fixes 2026-12-06 (data worker)
- status.py matched variant names only through aliases; variants are now real entries (VARIANTS in the parser, summaries in own words): Potion of Greater/Superior/Supreme Healing (uncommon/rare/very rare, 4d4 + 4 / 8d4 + 8 / 10d4 + 20, Potions of Healing table p.188); Potion of Hill (uncommon), Frost/Stone/Fire (rare), Cloud (very rare), Storm (legendary) Giant Strength with scores 21/23/23/25/27/29 (table p.187, image-checked); Ring of Air/Earth/Fire/Water Elemental Command (legendary, pp.190-191); Rod of the Pact Keeper +1/+2/+3 (uncommon/rare/very rare, bonus, by a warlock, p.197).
- Potion of Healing parent rarity set to common (table p.188); its summary now gives 2d4 + 2 so the game's healing-dice regex finds it. Judgement call: the parent heading says "rarity varies".
- Table F "Oath bow" fixed to Oathbow (p.148 image); "Rod of the pact keeper, + 1" spacing fixed.
